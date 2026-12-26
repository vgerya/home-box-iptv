'use strict';
const test = require('node:test'), assert = require('node:assert');
const { fresh, bigList } = require('./helpers');
const M = fresh(['m3u']).m3u;
const one = async (s) => (await M.parse(s)).channels[0];
const code = (p, c) => assert.rejects(p, (e) => e.code === c);
const U = '\nhttp://h/a.ts\n';

test('BOM, CRLF, EPG address, comma in a quoted group', async () => {
  const r = await M.parse('\ufeff#EXTM3U x-tvg-url="http://e/1.xml,http://e/2.xml.gz"\r\n#EXTINF:-1 tvg-id="a" group-title="Кино, сериалы" tvg-logo="http://l/x.png",Кино, Зал\r\nhttp://h/1.m3u8\r\n\r\n');
  const c = r.channels[0];
  assert.equal(r.epgUrl, 'http://e/1.xml,http://e/2.xml.gz');
  assert.deepEqual([c.name, c.group, c.tvgId, c.logo, c.num, c.url], ['Кино, Зал', 'Кино, сериалы', 'a', 'http://l/x.png', 1, 'http://h/1.m3u8']);
  assert.deepEqual(r.groups, [{ name: 'Кино, сериалы', count: 1 }]);
});
test('odd attributes', async () => {
  let c = await one('#EXTINF:-1 tvg-name="Some "best" TV" group-title="G",N' + U);
  assert.deepEqual([c.tvgName, c.group, c.name], ['Some "best" TV', 'G', 'N']);
  c = await one('#EXTINF:0 tvg-id=abc group-title=News,CNN, live' + U);
  assert.deepEqual([c.tvgId, c.group, c.name], ['abc', 'News', 'CNN, live']);
  c = await one("#EXTINF:-1 group-title='A, B',Rock'n'Roll" + U);
  assert.deepEqual([c.group, c.name], ['A, B', "Rock'n'Roll"]);
  c = await one('#EXTINF:-1 group-title="News,Channel 1' + U);
  assert.deepEqual([c.group, c.name], ['News', 'Channel 1']);
  c = await one('#EXTINF:-1 tvg-id="a"tvg-logo="http://l/1.png"group-title="G",N' + U);
  assert.deepEqual([c.tvgId, c.logo, c.group, c.name], ['a', 'http://l/1.png', 'G', 'N']);
  c = await one('#EXTINF:-1 tvg-id="a", group-title="G", N' + U);
  assert.deepEqual([c.tvgId, c.group, c.name], ['a', 'G', 'N']);
  c = await one('#EXTINF:-1,Name a=b' + U);
  assert.equal(c.name, 'Name a=b');
  c = await one('#EXTINF:-1 TVG-ID="Q" Group-Title="G;H",A &amp; B' + U);
  assert.deepEqual([c.tvgId, c.group, c.name], ['Q', 'G', 'A & B']);
  c = await one('#EXTINF:-1 tvg-logo="javascript:alert(1)",N' + U);
  assert.equal(c.logo, '');
});
test('EXTGRP, headers, pipes', async () => {
  let c = await one('#EXTM3U\n#EXTINF:-1,A\n#EXTGRP:Спорт\n#EXTVLCOPT:http-user-agent=UA/1 (x=y)\n#EXTVLCOPT:http-referrer=http://r/\nhttp://h/1?a=1');
  assert.deepEqual([c.group, c.headers], ['Спорт', { userAgent: 'UA/1 (x=y)', referrer: 'http://r/' }]);
  c = await one('#EXTINF:-1,A\nhttp://h/1.ts|User-Agent=My%20UA&Referer=http%3A%2F%2Fr');
  assert.deepEqual([c.url, c.headers], ['http://h/1.ts', { userAgent: 'My UA', referrer: 'http://r' }]);
  const r = await M.parse('#EXTM3U\n#EXTGRP:A\n#EXTINF:-1,1\nhttp://h/1\n#EXTINF:-1,2\nhttp://h/2');
  assert.deepEqual(r.channels.map((x) => x.group), ['A', '']);
});
test('missing names, stray text, duplicates, stable ids', async () => {
  const src = (t) => `#EXTM3U\n#EXTINF:-1 tvg-name="T",\nhttp://h/${t}/1\n#EXTINF:-1\nhttp://h/live/sport.m3u8?t=${t}\njunk line\n#EXTINF:-1,Dup\n\nstray\nhttp://h/${t}/2\n#EXTINF:-1,Dup\nhttp://h/${t}/3\nhttp://h/x/index.m3u8`;
  const a = (await M.parse(src('tok1'))).channels, b = (await M.parse(src('tok2'))).channels;
  assert.deepEqual(a.map((c) => c.name), ['T', 'sport', 'Dup', 'Dup', 'x']);
  assert.equal(new Set(a.map((c) => c.id)).size, 5);
  assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
});
test('rejects what is not a playlist', async () => {
  await code(M.parse(''), 'EMPTY');
  await code(M.parse(' \r\n\ufeff'), 'EMPTY');
  await code(M.parse(null), 'EMPTY');
  await code(M.parse('#EXTM3U\n'), 'EMPTY');
  await code(M.parse('<!DOCTYPE html><a href="x">\nhttp://h/1'), 'NOT_M3U');
  await code(M.parse('{"error":1}'), 'NOT_M3U');
  await code(M.parse('hello world'), 'NOT_M3U');
  await code(M.parse('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nhttp://h/seg1.ts'), 'NOT_M3U');
});
test('hostile input stays fast', async () => {
  const t = Date.now();
  await M.parse('#EXTINF:-1 ' + 'a="'.repeat(5000) + '\nhttp://h/1');
  await M.parse('#EXTINF:-1 tvg-name="' + '" '.repeat(8000) + ',N\nhttp://h/1');
  await code(M.parse('#EXTM3U\n' + 'x'.repeat(5e6)), 'EMPTY');
  await M.parse('#EXTINF:-1 __proto__="x" constructor="y",N\nhttp://h/1');
  assert.ok(Date.now() - t < 1500, 'took ' + (Date.now() - t));
});
for (const n of [20000, 50000]) test('benchmark parse ' + n, async (t) => {
  const text = bigList(n);
  let worst = 0, last = performance.now();
  const iv = setInterval(() => { const x = performance.now(); worst = Math.max(worst, x - last); last = x; }, 1);
  const t0 = performance.now(), r = await M.parse(text), ms = performance.now() - t0;
  clearInterval(iv);
  t.diagnostic(`parse ${n}: ${ms.toFixed(0)} ms, longest block ${worst.toFixed(1)} ms`);
  assert.equal(r.channels.length, n);
  assert.equal(new Set(r.channels.map((c) => c.id)).size, n);
  assert.ok(worst < 50, 'block ' + worst);
});
