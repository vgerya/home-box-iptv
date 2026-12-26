'use strict';
const test = require('node:test'), assert = require('node:assert');
const { fresh, bigList } = require('./helpers');
const HB = fresh(['m3u', 'search']), S = HB.search;
const NAMES = ['Детский мир', 'Первый канал', 'Первый HD', 'Россия 1', 'Россия 10', 'Россия-24', 'МУЗ-ТВ', 'Матч! Футбол 1', 'РЕН ТВ', 'Children TV', 'Привет ТВ',
  'Звёзды', 'Eurosport 1', 'Discovery Channel', 'Пятый канал', 'CNN International', 'Кинохит', 'Кино Первый', 'НТВ', 'НТВ Плюс', 'Щелково ТВ', 'Télé Monte', 'Юмор Box', 'Netflix'];
S.build(NAMES.map((name, i) => ({ id: 'c' + i, name, num: i + 1 })));
const q = (s, l) => S.query(s, l).map((c) => c.name);

test('direct, prefix first, ё, accents, punctuation', () => {
  assert.deepEqual(q('первый').slice(0, 3), ['Первый канал', 'Первый HD', 'Кино Первый']);
  assert.equal(q('ПЕРВ кан')[0], 'Первый канал');
  assert.equal(q('канал перв')[0], 'Первый канал');
  assert.equal(q('звезды')[0], 'Звёзды');
  assert.equal(q('звёз')[0], 'Звёзды');
  assert.equal(q('tele')[0], 'Télé Monte');
  assert.equal(q('матч футбол')[0], 'Матч! Футбол 1');
  assert.equal(q('ТНТ').length, 0);
  assert.equal(q('ren')[0], 'РЕН ТВ');
  assert.ok(q('ren').includes('Children TV'));
});
test('digits glued to words', () => {
  assert.equal(q('россия1')[0], 'Россия 1');
  assert.equal(q('россия24')[0], 'Россия-24');
  assert.equal(q('музтв')[0], 'МУЗ-ТВ');
});
test('wrong keyboard layout both ways', () => {
  assert.equal(q('ghbdtn')[0], 'Привет ТВ');
  assert.equal(q('gthdsq')[0], 'Первый канал');
  assert.equal(q('vfnx!')[0], 'Матч! Футбол 1');
  assert.equal(q('.vjh')[0], 'Юмор Box');
  assert.equal(q('сттт').length, 0);
  assert.equal(q('стт')[0], 'CNN International');
});
test('transliteration both ways', () => {
  for (const s of ['pervyi', 'perviy', 'pervyy', 'pervy', 'PERVYJ']) assert.equal(q(s)[0], 'Первый канал', s);
  assert.equal(q('rossiya')[0], 'Россия 1');
  assert.equal(q('kinohit')[0], 'Кинохит');
  assert.equal(q('kinokhit')[0], 'Кинохит');
  assert.equal(q('schelkovo')[0], 'Щелково ТВ');
  assert.equal(q('match')[0], 'Матч! Футбол 1');
  assert.equal(q('евроспорт')[0], 'Eurosport 1');
  assert.equal(q('нетфликс')[0], 'Netflix');
  assert.equal(q('дискавери')[0], 'Discovery Channel');
});
test('number, limits, junk', () => {
  assert.equal(q('7')[0], 'МУЗ-ТВ');
  assert.equal(q('1')[0], 'Детский мир');
  assert.deepEqual(q(''), []);
  assert.deepEqual(q('   '), []);
  assert.deepEqual(q('!!!'), []);
  assert.deepEqual(q('.*+?^${}()|[]\\'), []);
  assert.equal(q('тв', 2).length, 2);
  assert.deepEqual(q(null), []);
  assert.equal(new Set(q('к')).size, q('к').length);
});
test('query before the index is ready, rebuild replaces', async () => {
  const p = S.build([{ id: 'a', name: 'Альфа', num: 1 }]);
  assert.equal(q('аль')[0], 'Альфа');
  const p2 = S.build([{ id: 'b', name: 'Бета', num: 1 }]);
  await Promise.all([p, p2]);
  assert.deepEqual(q('аль'), []);
  assert.equal(q('бет')[0], 'Бета');
});
for (const n of [20000, 50000]) test('benchmark search ' + n, async (t) => {
  const { channels } = await HB.m3u.parse(bigList(n));
  let t0 = performance.now();
  await S.build(channels);
  const b = performance.now() - t0, times = {};
  let max = 0;
  for (const s of ['п', 'пе', 'перв', 'первый 12', 'gthdsq', 'pervyi', 'zzzqqq', 'еврос', '5', 'hd']) {
    t0 = performance.now(); S.query(s); times[s] = +(performance.now() - t0).toFixed(1); max = Math.max(max, times[s]);
  }
  t.diagnostic(`index ${n}: ${b.toFixed(0)} ms (sliced); query ms ${JSON.stringify(times)}`);
  assert.ok(max < (n === 20000 ? 100 : 250), 'max ' + max);
});
