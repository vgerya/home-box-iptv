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
