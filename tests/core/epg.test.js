'use strict';
const test = require('node:test'), assert = require('node:assert');
const H = require('./helpers');
const h = 3600e3, T = Date.now();
const ch = (id, tvgId, name) => ({ id, tvgId, name });
const LIST = [ch('a', 'one', 'Первый'), ch('b', 'one', 'Первый HD'), ch('c', '', 'Кино')];
const DATA = () => ({ a: [[T + h, T + 2 * h, 'Next', 'd2'], [T - h, T + h + 5, 'Now', 'desc', 'cat'], [T + 2 * h, 0, 'Third', ''], [0, 1, 'bad'], null], c: [] });
function boot(o) {
  o = o || {};
  const ls = o.ls || H.fakeStorage(), idb = o.idb || H.fakeIDB();
  const HB = H.fresh(['m3u', 'store', 'epg'], { localStorage: ls, indexedDB: idb, IDBKeyRange: H.IDBKeyRange, XMLHttpRequest: H.fakeXHR({}) });
  HB.link = o.link;
  return { HB, E: HB.epg, ls, idb };
}
const PL = { id: 'p1', epgUrl: 'http://e/x.xml' };

test('now, next, day; unsorted, overlapping and broken rows; HD twin shares the guide', async () => {
  let sent;
  const { E } = boot({ link: { fetchEpg: async (u, c) => { sent = c; return DATA(); } } });
  let ups = 0; E.on('update', () => ups++);
  await E.load(PL, LIST);
  assert.equal(E.status, 'ready'); assert.ok(ups > 0);
  assert.deepEqual(sent.map((c) => c.id), ['a', 'c']);
  assert.deepEqual(E.now(LIST[0]), { start: T - h, stop: T + h, title: 'Now', desc: 'desc', category: 'cat' });
  assert.equal(E.now(LIST[1]).title, 'Now');
  assert.deepEqual(E.next(LIST[0], 5).map((p) => p.title), ['Next', 'Third']);
  assert.equal(E.next(LIST[0]).length, 1);
  assert.equal(E.now(LIST[0], T + 1.5 * h).title, 'Next');
  assert.equal(E.now(LIST[0], T + 99 * h), null);
  assert.equal(E.now(LIST[0], T - 9 * h), null);
  assert.equal(E.day(LIST[0]).length, 3);
  assert.equal(E.day(LIST[0])[2].stop, T + 3 * h);
  assert.equal(E.now(LIST[2]), null); assert.deepEqual(E.next(LIST[2]), []); assert.equal(E.now(null), null);
});
test('cache is used after restart without a request; corrupted cache is ignored', async () => {
  let n = 0;
  const link = { fetchEpg: async () => { n++; return DATA(); } };
  const e = boot({ link });
  await e.HB.store.init();
  await e.E.load(PL, LIST);
  let e2 = boot({ link, ls: e.ls, idb: e.idb });
  await e2.HB.store.init(); await e2.E.load(PL, LIST);
  assert.equal(n, 1); assert.equal(e2.E.now(LIST[0]).title, 'Now');
  [...e.idb.data.keys()].forEach((k) => e.idb.data.set(k, '{oops'));
  e2 = boot({ link, ls: e.ls, idb: e.idb });
  await e2.HB.store.init(); await e2.E.load(PL, LIST);
  assert.equal(n, 2); assert.equal(e2.E.status, 'ready');
});
const NEW = () => ({ map: { a: 'one', c: 'one' }, shows: { one: [[T - h, T + h, 'Қазақ «ё» — Ünï 😀 "q"', 'line\nбэк\\slash']], unused: [[T, T + h, 'x']] }, from: 0, to: 0 });
test('shared format: any text survives, one copy per guide, old cache is dropped', async () => {
  let n = 0;
  const link = { fetchEpg: async () => { n++; return NEW(); } }, e = boot({ link });
  await e.HB.store.init();
  e.idb.data.set('epg/p1/00000', '{"at":1,"url":"http://e/x.xml","n":1}'); e.idb.data.set('epg/p1/00001', '{}'); e.idb.data.set('epg/p1/00099', '{}');
  await e.E.load(PL, LIST);
  const p = { start: T - h, stop: T + h, title: 'Қазақ «ё» — Ünï 😀 "q"', desc: 'line\nбэк\\slash' };
  assert.deepEqual(e.E.now(LIST[0]), p); assert.deepEqual(e.E.now(LIST[2]), p);
  assert.ok(!e.idb.data.has('epg/p1/00099'));
  const e2 = boot({ link, ls: e.ls, idb: e.idb });
  await e2.HB.store.init(); await e2.E.load(PL, LIST);
  assert.equal(n, 1); assert.deepEqual(e2.E.now(LIST[1]), p);
});
test('two addresses: the first one wins, the second fills the gaps', async () => {
  const link = { fetchEpg: async (u) => (u === 'http://1' ? { map: { a: 'k' }, shows: { k: [[T - h, T + h, 'A1']] } } : { map: { a: 'k', c: 'k' }, shows: { k: [[T - h, T + h, 'B2']] } }) };
  const { E } = boot({ link });
  await E.load({ id: 'p', epgUrl: 'http://1,http://2' }, LIST);
  assert.deepEqual([E.now(LIST[0]).title, E.now(LIST[2]).title], ['A1', 'B2']);
});
test('load twice while loading is one piece of work; the link that comes up later is used', async (t) => {
  let n = 0, go;
  let e = boot({ link: { fetchEpg: () => { n++; return new Promise((r) => { go = r; }); } } });
  let a = e.E.load(PL, LIST), b = e.E.load(PL, LIST);
  assert.equal(a, b);
  await H.tick(5); assert.equal(e.E.load(Object.assign({}, PL), LIST), a);
  go(NEW()); await a; assert.equal(n, 1); assert.equal(e.E.status, 'ready');
  /* down at first, up at the moment of the second call */
  let up = false, reads = 0; n = 0;
  const no = () => Object.assign(new Error(), { code: 'NO_LINK' });
  const link = { fetchEpg: async () => { n++; if (!up) { throw no(); } return NEW(); } };
  e = boot({ link });
  await e.HB.store.init();
  const each = e.HB.store._kv.each; e.HB.store._kv.each = function () { reads++; return each.apply(this, arguments); };
  await e.E.load(PL, LIST); assert.equal(e.E.status, 'error');
  up = true; await e.E.load(PL, LIST);
  assert.deepEqual([e.E.status, reads, n], ['ready', 1, 2]);
  /* comes up while the first attempt is failing */
  let fail; n = 0;
  e = boot({ link: { fetchEpg: () => { n++; return n === 1 ? new Promise((r, j) => { fail = j; }) : Promise.resolve(NEW()); } } });
  a = e.E.load(PL, LIST); await H.tick(5); e.E.load(PL, LIST); fail(no()); await a;
  assert.deepEqual([e.E.status, n], ['ready', 2]);
});
test('nobody calls again: the guide still loads a few seconds after the link is up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let up = false;
  const e = boot({ link: { fetchEpg: async () => { if (!up) throw Object.assign(new Error(), { code: 'NO_LINK' }); return NEW(); } } });
  await e.E.load(PL, LIST); assert.equal(e.E.status, 'error');
  up = true; t.mock.timers.tick(5001);
  for (let i = 0; i < 50 && e.E.status !== 'ready'; i++) { await new Promise(setImmediate); t.mock.timers.tick(1); }
  assert.equal(e.E.status, 'ready');
});
test('benchmark guide: 20000 channels, 4000 guides', async (t) => {
  if (!global.gc) { require('node:v8').setFlagsFromString('--expose-gc'); global.gc = require('node:vm').runInNewContext('gc'); }
  const mem = async () => { await H.tick(5); gc(); gc(); const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers) / 1048576; };
  const list = [], map = {}, W = 'новости погода кино сериал детектив наука история природа спорт футбол матч музыка концерт семья дорога'.split(' ');
  for (let i = 0; i < 20000; i++) { list.push(ch('c' + i, 'id' + (i % 4000), 'Канал ' + (i % 4000) + (i < 4000 ? '' : ' v' + (i / 4000 | 0)))); map['c' + i] = 'id' + (i % 4000); }
  let seed = 1;
  const text = (n) => { let s = ''; while (s.length < n) { seed = (seed * 48271) % 2147483647; s += W[seed % W.length] + ' '; } return s; };
  const make = () => { const shows = {}; for (let i = 0; i < 4000; i++) { const r = shows['id' + i] = []; for (let k = 0; k < 39; k++) r.push([T + (k - 3) * h, T + (k - 2) * h, text(25), text(150), 'Кино']); } return JSON.stringify({ map, shows }); };
  let json = make();
  const mb = json.length / 1048576;
  const link = { fetchEpg: async () => JSON.parse(json) }, e = boot({ link });
  await e.HB.store.init();
  let worst = 0, last = 0;
  const watch = () => { worst = 0; last = performance.now(); return setInterval(() => { const x = performance.now(); worst = Math.max(worst, x - last); last = x; }, 1); };
  let t0 = performance.now();
  await e.E.load(PL, list);
  const first = performance.now() - t0;
  json = '';
  assert.equal(e.E.now(list[19999]).title.length > 10, true);
  /* structured clone, as the real database does */
  const copy = new Map([...e.idb.data].map(([k, v]) => [k, structuredClone(v)])), ls = e.ls;
  e.idb.data.clear();
  delete global.HB;
  const e2 = boot({ link: { fetchEpg: async () => { throw new Error('no'); } }, ls, idb: H.fakeIDB(copy) });
  await e2.HB.store.init();
  const iv = watch(); t0 = performance.now();
  await e2.E.load(PL, list);
  const cached = performance.now() - t0; clearInterval(iv);
  const block = worst;
  assert.equal(e2.E.status, 'ready');
  t0 = performance.now(); for (let i = 0; i < 20; i++) e2.E.now(list[i * 7]); const page = performance.now() - t0;
  copy.forEach((v, k) => copy.set(k, null));
  const full = await mem();
  await e2.E.load(null, []); copy.clear();
  const held = full - await mem();
  t.diagnostic(`guide 20000/4000 (156000 programmes, JSON ${mb.toFixed(0)}M chars): memory ${held.toFixed(1)} MB, first load ${first.toFixed(0)} ms, from cache ${cached.toFixed(0)} ms, longest block ${block.toFixed(1)} ms, 20 rows ${page.toFixed(1)} ms`);
  assert.ok(held < 50, 'memory ' + held);
});
test('no guide address, failure, stale answer', async () => {
  let e = boot();
  await e.E.load({ id: 'x' }, LIST); assert.equal(e.E.status, 'none');
  await e.E.load(PL, LIST); assert.equal(e.E.status, 'error');
  const wait = {};
  e = boot({ link: { fetchEpg: (u) => new Promise((r) => { wait[u] = r; }) } });
  const p1 = e.E.load({ id: 'p1', epgUrl: 'http://1' }, LIST); await H.tick(5);
  const p2 = e.E.load({ id: 'p2', epgUrl: 'http://2' }, LIST); await H.tick(5);
  wait['http://2']({ a: [[T - 1, T + h, 'Second']] }); await p2;
  wait['http://1']({ a: [[T - 1, T + h, 'First']] }); await p1;
  assert.equal(e.E.now(LIST[0]).title, 'Second');
});
