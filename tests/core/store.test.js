'use strict';
const test = require('node:test'), assert = require('node:assert');
const H = require('./helpers');
const L = (tok, names) => '#EXTM3U url-tvg="http://e/x.xml"\n' + names.map((n) => `#EXTINF:-1 tvg-id="id-${n}" group-title="G",${n}\nhttp://h/${tok}/${encodeURIComponent(n)}.ts`).join('\n');
const code = (p, c) => assert.rejects(p, (e) => { assert.equal(e.code, c); return true; });

function boot(o) {
  o = o || {};
  const env = { ls: o.ls || H.fakeStorage(), idb: o.idb || H.fakeIDB(), routes: o.routes || {} };
  const HB = H.fresh(['m3u', 'store'], { localStorage: env.ls, indexedDB: env.idb, IDBKeyRange: H.IDBKeyRange, XMLHttpRequest: H.fakeXHR(env.routes) });
  if (o.link) HB.link = o.link;
  return Object.assign(env, { HB, S: HB.store });
}
const url = (u) => ({ name: 'N', source: { type: 'url', url: u } });

test('add, restart, read back the same channels', async () => {
  const e = boot({ routes: { 'http://p/': { body: H.bigList(2500) } } });
  await e.S.init();
  const events = [];
  e.S.on('playlists', (x) => events.push(x.type));
  const p = await e.S.addPlaylist(url('http://p/'));
  assert.equal(p.count, 2500);
  assert.equal(e.S.activeId, p.id);
  assert.equal(p.epgUrl, 'http://epg.example/x.xml.gz');
  const direct = (await e.HB.m3u.parse(H.bigList(2500))).channels;
  const e2 = boot({ ls: e.ls, idb: e.idb });
  await e2.S.init();
  const r = await e2.S.setActive(e2.S.activeId);
  assert.deepEqual(r.channels, direct);
  assert.equal(r.groups.length, 8);
  assert.deepEqual(events, ['add']);
});
test('headers and catchup survive the cache', async () => {
  const e = boot();
  const p = await e.S.addPlaylist({ name: '', source: { type: 'text' }, text: '#EXTINF:-1 catchup="shift" tvg-name="Z",A\n#EXTVLCOPT:http-user-agent=UA\nhttp://h/1' });
  const c = (await e.S.setActive(p.id)).channels[0];
  assert.deepEqual([c.catchup, c.headers, c.tvgName, p.name], ['shift', { userAgent: 'UA' }, 'Z', 'IPTV']);
});
test('favourites survive refresh, token change, rename and move of a channel', async () => {
  const routes = { 'http://p/': { body: L('t1', ['A', 'B', 'C', 'D']) } };
  const e = boot({ routes });
  const p = await e.S.addPlaylist(url('http://p/'));
  let ch = (await e.S.setActive(p.id)).channels;
  assert.equal(e.S.toggleFavorite(ch[2].id), true);
  e.S.toggleFavorite(ch[0].id); e.S.toggleFavorite(ch[1].id); e.S.pushRecent(ch[1].id);
  routes['http://p/'] = { body: L('t2', ['X', 'A', 'C']) + '\n#EXTINF:-1 tvg-id="id-B" group-title="New",B plus\nhttp://h/t2/b' };
  await e.S.refresh(p.id);
  ch = (await e.S.setActive(p.id)).channels;
  const by = (id) => ch.find((c) => c.id === id).name;
  assert.deepEqual(e.S.favorites().map(by), ['C', 'A', 'B plus']);
  assert.deepEqual(e.S.recent().map(by), ['B plus']);
  assert.match(ch.find((c) => c.name === 'A').url, /t2/);
  assert.ok(e.S.isFavorite(e.S.favorites()[0]));
  assert.equal(e.S.moveFavorite(e.S.favorites()[2], -1), true);
  assert.deepEqual(e.S.favorites().map(by), ['C', 'B plus', 'A']);
  assert.equal(e.S.moveFavorite(e.S.favorites()[0], -1), false);
  assert.equal(new Set([...e.idb.data.keys()].filter((k) => /^ch/.test(k)).map((k) => k.split('/')[2])).size, 1, 'old version removed');
});
test('error codes; a failed refresh keeps the old playlist', async () => {
  const routes = { 'http://p/': { body: L('t', ['A']) }, 'http://401': { status: 401 }, 'http://403': { status: 403 }, 'http://500': { status: 500 }, 'http://html': { body: '<html>' }, 'http://empty': { body: '' }, 'http://ts': { type: 'video/mp2t', body: 'x' }, 'http://endless': { loaded: 1e9 } };
  const e = boot({ routes });
  for (const [u, c] of [['http://401', 'HTTP_401'], ['http://403', 'HTTP_403'], ['http://500', 'HTTP_500'], ['http://html', 'NOT_M3U'], ['http://empty', 'EMPTY'], ['http://nowhere', 'NET'], ['http://ts', 'NOT_M3U'], ['http://endless', 'NOT_M3U'], ['bad://x', 'NET'], ['', 'EMPTY']]) await code(e.S.addPlaylist(url(u)), c);
  assert.equal(e.S.playlists().length, 0);
  const p = await e.S.addPlaylist(url('http://p/'));
  for (const r of [{ status: 404 }, { error: true }, { body: '<html>' }, { body: '#EXTM3U' }]) {
    routes['http://p/'] = r;
    await assert.rejects(e.S.refresh(p.id));
    assert.equal((await e.S.setActive(p.id)).channels[0].name, 'A');
  }
  assert.equal(e.S.playlists()[0].count, 1);
});
test('timeout of a silent server', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const e = boot({ routes: { 'http://p/': { hang: true } } });
  const p = code(e.S.addPlaylist(url('http://p/')), 'TIMEOUT');
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
  t.mock.timers.tick(20001);
  await p;
});
test('no database: works from memory, downloads again after restart', async () => {
  for (const mode of ['failOpen', 'failPut']) {
    const idb = H.fakeIDB(), routes = { 'http://p/': { body: L('t', ['A', 'B']) } };
    idb[mode] = true;
    const e = boot({ idb, routes });
    const p = await e.S.addPlaylist(url('http://p/'));
    assert.equal((await e.S.setActive(p.id)).channels.length, 2);
    const t = await e.S.addPlaylist({ name: 'T', source: { type: 'text' }, text: L('q', ['Q']) });
    assert.equal((await e.S.setActive(t.id)).channels.length, 1);
    const e2 = boot({ ls: e.ls, idb: H.fakeIDB(), routes });
    const r = await e2.S.setActive(p.id);
    assert.equal(r.channels.length, 2);
    assert.equal(r.refreshed, true);
    await code(e2.S.setActive(t.id), 'NO_CACHE');
  }
});
test('refresh that cannot be saved leaves the saved copy for the next start', async () => {
  const routes = { 'http://p/': { body: L('t1', ['A']) } }, e = boot({ routes });
  const p = await e.S.addPlaylist(url('http://p/'));
  e.idb.failPut = true;
  routes['http://p/'] = { body: L('t2', ['A', 'B']) };
  assert.equal((await e.S.refresh(p.id)).count, 2);
  assert.equal((await e.S.setActive(p.id)).channels.length, 2);
  e.idb.failPut = false;
  const e2 = boot({ ls: e.ls, idb: e.idb });
  assert.equal((await e2.S.setActive(p.id)).channels.length, 1);
});
test('a database that never answers does not hang the start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const idb = H.fakeIDB(); idb.hang = true;
  const e = boot({ idb }), p = e.S.init();
  await new Promise(setImmediate);
  t.mock.timers.tick(4001);
  await p;
});
test('corrupted caches', async () => {
  for (const bad of ['{', 'null', '[]', '{"a":1}', '[1,null,{"id":5}]']) {
    const ls = H.fakeStorage({ 'hb.playlists': bad, 'hb.favorites': bad, 'hb.recent': bad, 'hb.settings': bad, 'hb.active': bad });
    const e = boot({ ls });
    await e.S.init();
    assert.deepEqual(e.S.playlists(), []);
    assert.equal(e.S.get('x', 7), 7);
    e.S.set('x', 1); assert.equal(e.S.get('x'), 1);
    assert.equal(e.S.toggleFavorite('q'), true);
  }
  const routes = { 'http://p/': { body: H.bigList(1500) } }, e = boot({ routes });
  const p = await e.S.addPlaylist(url('http://p/'));
  const keys = [...e.idb.data.keys()];
  e.idb.data.delete(keys[1]);
  assert.equal((await boot({ ls: e.ls, idb: e.idb, routes }).S.setActive(p.id)).channels.length, 1500, 'lost chunk');
  e.idb.data.set([...e.idb.data.keys()][0], '{"g":[1],"r":[[null]]}');
  assert.equal((await boot({ ls: e.ls, idb: e.idb, routes }).S.setActive(p.id)).channels.length, 1500, 'broken chunk');
});
test('localStorage denied: still works in memory', async () => {
  const ls = H.fakeStorage(); ls.broken = true;
  const e = boot({ ls });
  await e.S.init();
  e.S.set('a', { b: 1 }); e.S.toggleFavorite('z');
  assert.deepEqual([e.S.get('a').b, e.S.favorites()], [1, ['z']]);
});
test('same address twice is one playlist; concurrent refresh is one download; remove during refresh', async () => {
  let n = 0;
  const e = boot({ routes: { 'http://p/': () => { n++; return { body: L('t', ['A']) }; } } });
  const a = await e.S.addPlaylist(url('http://p/')), b = await e.S.addPlaylist({ name: 'New', source: { type: 'url', url: ' http://p/ ' } });
  assert.deepEqual([a.id === b.id, b.name, e.S.playlists().length, n], [true, 'New', 1, 2]);
  const r = [e.S.refresh(a.id), e.S.refresh(a.id)];
  await Promise.all(r);
  assert.equal(n, 3);
  const late = e.S.refresh(a.id);
  const gone = code(late, 'NOT_FOUND');
  await e.S.remove(a.id);
  await gone;
  await H.tick(20);
  assert.deepEqual([e.S.playlists().length, e.S.activeId, e.idb.data.size], [0, null, 0]);
});
test('setActive race: the last one wins', async () => {
  const e = boot();
  const a = await e.S.addPlaylist({ name: 'a', source: { type: 'text' }, text: H.bigList(3000) });
  const b = await e.S.addPlaylist({ name: 'b', source: { type: 'text' }, text: L('t', ['A']) });
  const r = await Promise.all([e.S.setActive(a.id), e.S.setActive(b.id)]);
  assert.equal(e.S.activeId, b.id);
  assert.deepEqual(r.map((x) => x.channels.length), [3000, 1]);
});
test('windows-1251 lists and the service fallback', async () => {
  const cp = Buffer.from([...'#EXTM3U\n#EXTINF:-1,'].map((c) => c.charCodeAt(0)).concat([0xcf, 0xe5, 0xf0, 0xe2, 0xfb, 0xe9], [...'\nhttp://h/1'].map((c) => c.charCodeAt(0))));
  const link = { available: true, fetchText: async () => cp.buffer.slice(cp.byteOffset, cp.byteOffset + cp.length) };
  const e = boot({ routes: { 'http://p/': { body: cp } }, link });
  for (const u of ['http://p/', 'http://cors/']) {
    const p = await e.S.addPlaylist(url(u));
    assert.equal((await e.S.setActive(p.id)).channels[0].name, 'Первый');
  }
  e.HB.link.fetchText = async () => { throw Object.assign(new Error(), { code: 'HTTP_403' }); };
  await code(e.S.addPlaylist(url('http://cors2/')), 'HTTP_403');
});
test('moving a favourite steps over the hidden ones', () => {
  const e = boot(), S = e.S;
  ['a', 'x', 'y', 'b', 'z', 'c'].forEach((i) => S.toggleFavorite(i));
  const vis = () => S.favorites().filter((i) => 'abc'.includes(i)).join('');
  assert.equal(S.moveFavorite('b', -1, ['a', 'b', 'c']), true); assert.equal(vis(), 'bac');
  assert.equal(S.moveFavorite('b', 1, ['b', 'a', 'c']), true); assert.equal(vis(), 'abc');
  assert.equal(S.moveFavorite('b', 1, ['a', 'b', 'c']), true); assert.equal(vis(), 'acb');
  assert.equal(S.moveFavorite('b', 1, ['a', 'c', 'b']), false);
  assert.equal(S.moveFavorite('a', -1, ['a', 'c', 'b']), false);
  assert.equal(S.favorites().length, 6);
});
test('cancel: during download, parse and saving; nothing is saved or switched', async () => {
  const hang = { hang: true }, routes = { 'http://slow/': hang, 'http://big/': { body: H.bigList(20000) }, 'http://p/': { body: L('t', ['A']) } };
  const e = boot({ routes });
  await e.S.init();
  let s = { cancelled: false };
  let p = code(e.S.addPlaylist(Object.assign(url('http://slow/'), { signal: s })), 'CANCELLED');
  for (let i = 0; i < 200 && !hang.sent; i++) await H.tick(5);
  s.cancelled = true; await p;
  for (let i = 0; i < 200 && !hang.aborted; i++) await H.tick(5);
  assert.equal(hang.aborted, true, 'request aborted');
  await code(e.S.addPlaylist(Object.assign(url('http://p/'), { signal: { cancelled: true } })), 'CANCELLED');
  s = { cancelled: false };
  const steps = [];
  await code(e.S.addPlaylist(Object.assign(url('http://big/'), { signal: s, onProgress: (x) => { steps.push(x.stage); if (x.stage === 'parse') s.cancelled = true; } })), 'CANCELLED');
  assert.equal(steps.filter((x) => x === 'parse').length, 1, 'parse stops at the next slice');
  const put = e.idb.data.set;
  s = { cancelled: false };
  e.idb.data.set = function (k, v) { s.cancelled = true; return put.call(this, k, v); };
  await code(e.S.addPlaylist({ source: { type: 'text' }, text: H.bigList(3000), signal: s }), 'CANCELLED');
  delete e.idb.data.set;
  await H.tick(80);
  assert.deepEqual([e.S.playlists().length, e.S.activeId, e.idb.data.size], [0, null, 0]);
  const a = await e.S.addPlaylist(url('http://p/')), before = JSON.stringify(e.S.playlists());
  routes['http://p/'] = { hang: true };
  s = { cancelled: false };
  p = code(e.S.refresh(a.id, null, { signal: s }), 'CANCELLED');
  const p2 = code(e.S.addPlaylist({ name: 'Other', source: { type: 'url', url: 'http://p/' }, signal: s }), 'CANCELLED');
  await H.tick(10); s.cancelled = true; await p; await p2;
  assert.equal(JSON.stringify(e.S.playlists()), before);
  assert.equal((await e.S.setActive(a.id)).channels.length, 1);
  routes['http://p/'] = { body: L('t', ['A', 'B']) };
  assert.equal((await e.S.refresh(a.id)).count, 2, 'works again at once');
});
test('one address added twice at the same time: one download, one playlist; cancel by one keeps the other', async () => {
  let n = 0;
  const e = boot({ routes: { 'http://p/': () => { n++; return { body: L('t', ['A']) }; }, 'http://q/': { body: H.bigList(5000) } } });
  const r = await Promise.all([e.S.addPlaylist(url('http://p/')), e.S.addPlaylist({ name: 'Two', source: { type: 'url', url: 'http://p/' } })]);
  assert.deepEqual([n, r[0].id === r[1].id, e.S.playlists().map((p) => p.name)], [1, true, ['Two']]);
  const s = { cancelled: false };
  const a = code(e.S.addPlaylist(Object.assign(url('http://q/'), { signal: s })), 'CANCELLED'), b = e.S.addPlaylist(url('http://q/'));
  s.cancelled = true; await a;
  assert.equal((await b).count, 5000);
  assert.equal(e.S.playlists().length, 2);
});
test('addresses with a login go through the service', async () => {
  const asked = [], u = 'http://user:pa%40ss@h/list.m3u', link = { available: true, fetchText: async (x) => { asked.push(x); return Buffer.from(L('t', ['A'])); } };
  const routes = { [u]: { status: 401 }, 'http://h/a@b.m3u': { body: L('t', ['B']) }, 'http://401/': { status: 401 } };
  const e = boot({ routes, link });
  assert.equal((await e.S.addPlaylist(url(u))).count, 1);
  assert.deepEqual(asked, [u]);
  await e.S.addPlaylist(url('http://h/a@b.m3u'));
  await code(e.S.addPlaylist(url('http://401/')), 'HTTP_401');
  assert.equal(asked.length, 1, 'no detour without a login');
  link.fetchText = async () => { throw Object.assign(new Error(), { code: 'HTTP_401' }); };
  await code(e.S.refresh(e.S.playlists()[0].id), 'HTTP_401');
  await code(boot({ routes }).S.addPlaylist(url(u)), 'HTTP_401');
});
test('a gzip file is unpacked by the service', async () => {
  const gz = require('node:zlib').gzipSync(L('t', ['A', 'B'])), routes = { 'http://p/l.m3u.gz': { body: gz } };
  const link = { available: true, fetchText: async () => Buffer.from(L('t', ['A', 'B'])) };
  assert.equal((await boot({ routes, link }).S.addPlaylist(url('http://p/l.m3u.gz'))).count, 2);
  await code(boot({ routes }).S.addPlaylist(url('http://p/l.m3u.gz')), 'NOT_M3U');
});
test('a playlist from a file cannot be refreshed', async () => {
  const e = boot(), p = await e.S.addPlaylist({ name: 'f', source: { type: 'text' }, text: L('t', ['A']) });
  await code(e.S.refresh(p.id), 'NO_SOURCE');
  await code(e.S.refresh('nope'), 'NOT_FOUND');
  assert.equal((await e.S.setActive(p.id)).channels.length, 1);
});
test('recent is unique and at most 30', () => {
  const e = boot();
  for (let i = 0; i < 40; i++) e.S.pushRecent('c' + i);
  e.S.pushRecent('c20');
  assert.equal(e.S.recent().length, 30);
  assert.deepEqual(e.S.recent().slice(0, 2), ['c20', 'c39']);
});
test('benchmark open cached 20000', async (t) => {
  const e = boot();
  const p = await e.S.addPlaylist({ name: 'a', source: { type: 'text' }, text: H.bigList(20000) });
  let worst = 0, last = performance.now();
  const iv = setInterval(() => { const x = performance.now(); worst = Math.max(worst, x - last); last = x; }, 1);
  const t0 = performance.now();
  await e.S.setActive(p.id);
  const ms = performance.now() - t0;
  clearInterval(iv);
  t.diagnostic(`cached 20000: ${ms.toFixed(0)} ms, longest block ${worst.toFixed(1)} ms`);
  assert.ok(ms < 800);
});
