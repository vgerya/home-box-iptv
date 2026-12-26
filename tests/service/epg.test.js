'use strict';
const test = require('node:test'), assert = require('node:assert'), zlib = require('zlib');
const { startService, call, upstream, stamp, sleep, SERVICE } = require('./helper');
const { EpgCollector, xmltvTime, normalName, xmlText } = require(SERVICE).internals;
const H = 3600000;
const now = Math.floor(Date.now() / 1000) * 1000;

const show = (ch, from, to, title, more) => `<programme start="${stamp(now + from * H, 180)}" stop="${stamp(now + to * H, 180)}" channel="${ch}"><title lang="ru">${title}</title>${more || ''}</programme>\n`;
const doc = (body) => '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n<tv generator-info-name="x>y">\n' + body + '</tv>';
const XML = doc('<channel id="Perviy.ru"><display-name lang="ru">Первый канал</display-name><icon src="a"/></channel>\n<channel id="r1"><display-name>Россия 1 HD</display-name></channel>\n' +
  show('Perviy.ru', -5, -4, 'Старое') +
  show('Perviy.ru', -1, 1, 'Новости &amp; погода 😀', '<desc>Главное <![CDATA[за <день> & ночь]]> &#1078;&#x436;</desc><category>Новости</category>') +
  show('Perviy.ru', 1, 2, 'Кино') + show('Perviy.ru', 60, 61, 'Далеко') +
  show('r1', 0, 1, 'Вести') + show('other', 0, 1, 'Чужое'));
const CH = [{ id: 'c1', tvgId: 'perviy.RU', name: 'x' }, { id: 'c2', tvgId: '', name: 'Россия-1 FHD' }, { id: 'c3', tvgId: 'zzz', name: 'нет' }];

function collect(xml, channels, step) {
  const c = new EpgCollector(channels, now), buf = Buffer.isBuffer(xml) ? xml : Buffer.from(xml);
  c.newFile();
  for (let i = 0; i < buf.length; i += step || buf.length) c.write(buf.subarray(i, i + (step || buf.length)));
  c.endFile();
  const g = c.finish(), shows = {}, out = {};
  g.guides.forEach((id) => { shows[id] = JSON.parse(g.line(id)).p; });
  g.map.forEach((p) => Object.defineProperty(out, p[0], { value: shows[p[1]], enumerable: true }));
  return out;
}

// the answer of /tv/epg, checked against the contract
function ndjson(r) {
  assert.match(r.headers['content-type'], /^application\/x-ndjson/);
  const text = r.buf.toString(), lines = text.split('\n').slice(0, -1).map(JSON.parse), out = { map: {}, shows: {}, lines };
  assert.ok(text.endsWith('\n'));
  const end = lines.pop();
  assert.equal(end.end, 1);
  let part = 0;
  for (const l of lines) {
    if (l.m) { assert.equal(part, 0, 'maps come first'); assert.ok(Object.keys(l.m).length <= 500); Object.assign(out.map, l.m); continue; }
    part = 1;
    assert.ok(!(l.k in out.shows), 'every guide once');
    assert.ok(l.p.every((p, i) => p.length === 5 && p[1] > p[0] && p[0] < end.to && p[1] > end.from && (!i || p[0] >= l.p[i - 1][1])));
    out.shows[l.k] = l.p;
  }
  assert.deepEqual([...new Set(Object.values(out.map))].sort(), Object.keys(out.shows).sort());
  out.byId = Object.fromEntries(Object.entries(out.map).map(([id, k]) => [id, out.shows[k]]));
  return Object.assign(out, { from: end.from, to: end.to });
}

function check(out) {
  assert.deepEqual(Object.keys(out), ['c1', 'c2']);
  assert.deepEqual(out.c1.map((p) => p[2]), ['Новости & погода 😀', 'Кино']);
  assert.deepEqual(out.c1[0], [now - H, now + H, 'Новости & погода 😀', 'Главное за <день> & ночь жж', 'Новости']);
  assert.equal(out.c2[0][2], 'Вести');
}

test('any chunk size gives the same result (cuts inside UTF-8 and tags)', () => {
  for (const step of [0, 1, 2, 3, 5, 7, 13, 64, 199, 200, 201, 333, 1000]) check(collect(XML, CH, step));
});

test('time zones', () => {
  const t = Date.UTC(2026, 0, 2, 3, 4, 5);
  assert.equal(xmltvTime('20260102060405 +0300'), t);
  assert.equal(xmltvTime('20260102060405 +03:00'), t);
  assert.equal(xmltvTime('20260101220405 -0500'), t);
  assert.equal(xmltvTime('20260102083405 +0530'), t);
  for (const s of ['20260102030405', '20260102030405 UTC', '20260102030405Z']) assert.equal(xmltvTime(s), t);
  assert.equal(xmltvTime('202601020304 +0000'), t - 5000);
  assert.ok(isNaN(xmltvTime('soon')) && isNaN(xmltvTime('')));
});

test('names: quality marks, punctuation and ё do not matter, +2 does', () => {
  assert.equal(normalName('Россия-1 HD'), normalName('россия 1'));
  assert.equal(normalName('Звёздный (FHD) 50fps'), normalName('Звездный'));
  assert.notEqual(normalName('Первый +2'), normalName('Первый'));
  assert.equal(normalName('HD'), 'hd');
});

test('malformed XML: loses only the broken programme', () => {
  const out = collect(doc('<channel id="a"><display-name>A</display-name></channel>' +
    `<programme start="${stamp(now)}" stop="${stamp(now + H)}" channel="a"><title>Не закрыт` +
    show('a', 1, 2, 'Хорошая') + '<programme channel="a"/><!-- ' + show('a', 2, 3, 'В комментарии') + ' -->' +
    '<programme start="bad" channel="a"><title>Без времени</title></programme><programme start=\'' + stamp(now + 3 * H) + "' channel='a'><title>Без конца & с <b>тегом</b></title></programme>" +
    show('a', 5, 6, 'После') + show('a', 5, 6, 'Повтор') + show('a', 5.5, 7, 'Внахлёст') + show('a', 8, 9, '')).replace('</tv>', '<programme start="2026'), [{ id: '__proto__', tvgId: 'a', name: '' }]);
  const list = Object.getOwnPropertyDescriptor(out, '__proto__').value;
  assert.deepEqual(list.map((p) => p[2]), ['Хорошая', 'Без конца & с тегом', 'После', 'Внахлёст']);
  assert.equal(list[1][1], now + 5 * H, 'missing end = next start');
  assert.equal(list[2][1], list[3][0], 'no overlap');
  assert.throws(() => collect('<html><body>404</body></html>', CH), { code: 'BAD_XML' });
  assert.throws(() => collect('', CH), { code: 'BAD_XML' });
  assert.deepEqual(collect('<tv></tv>', CH), {});
  assert.equal(xmlText('&#0;&#xD800;&unknown;&lt;'), '&unknown;<');
});

test('windows-1251, long descriptions, guide without <channel>', () => {
  const cp = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);   // Привет
  const [a, b] = show('a', 0, 1, '@@').replace('<title lang="ru">', '<title>').split('@@');
  assert.equal(collect(Buffer.concat([Buffer.from('<?xml version="1.0" encoding="windows-1251"?><tv>' + a), cp, Buffer.from(b + '</tv>')]), [{ id: 'x', tvgId: 'a' }]).x[0][2], 'Привет');
  const long = collect(doc(show('Матч ТВ', 0, 1, 'T', '<desc>' + 'слово '.repeat(3000) + '</desc>')), [{ id: 'x', tvgId: '', name: 'Матч ТВ HD' }]).x[0][3];
  assert.ok(long.length <= 400 && long.length > 350 && /слово…$/.test(long));
});

test('hostile input stays fast', () => {
  const t = Date.now();
  collect(doc('<programme '.repeat(20000)), CH, 65536);
  collect(doc('<!--'.repeat(50000)), CH, 65536);
  collect(doc(show('perviy.ru', 0, 1, 'x', '<'.repeat(200000))), CH, 65536);
  collect(doc(show('perviy.ru', 0, 1, 'x', '<desc>'.repeat(50000))), CH, 65536);
  collect(doc('<channel id="z">' + '<display-name>'.repeat(50000) + '</channel>'), CH, 65536);
  assert.ok(Date.now() - t < 3000, 'took ' + (Date.now() - t));
});

test('download: plain, gz file, content-encoding, both, redirects, errors, timeouts', async () => {
  const s = await startService({ idleMs: 600, epgUnpacked: 3e6 });
  let lastHeaders;
  const up = await upstream((req, res) => {
    lastHeaders = req.headers;
    const gz = zlib.gzipSync(XML), go = (to) => { res.writeHead(302, { Location: to }); res.end(); };
    switch (req.url) {
      case '/plain': return res.end(XML);
      case '/file.gz': return res.end(gz);
      case '/enc': res.writeHead(200, { 'Content-Encoding': 'gzip' }); return res.end(gz);
      case '/both': res.writeHead(200, { 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(gz));
      case '/bytes': res.write(gz.subarray(0, 1)); return setTimeout(() => res.end(gz.subarray(1)), 30);
      case '/r1': return go('/r2');
      case '/r2': return go(up.url.replace('127.0.0.1', 'localhost') + '/file.gz');
      case '/loop': return go('/loop');
      case '/evil': return go('file:///etc/passwd');
      case '/403': res.writeHead(403); return res.end();
      case '/html': return res.end('<html>'.padEnd(500));
      case '/hang': return undefined;
      case '/stall': res.write(XML.slice(0, 200)); return undefined;
      case '/cut': res.writeHead(200, { 'Content-Length': 99999 }); res.write(XML); return setTimeout(() => res.destroy(), 100);
      case '/badgz': return res.end(Buffer.concat([gz.subarray(0, 40), Buffer.alloc(400, 7)]));
      case '/bomb': return res.end(zlib.gzipSync(Buffer.alloc(2e7, 32)));
      default: res.writeHead(404); return res.end();
    }
  });
  const epg = (url) => call(s, 'POST', '/tv/epg', { body: { url, channels: CH } });
  try {
    for (const p of ['/plain', '/file.gz', '/enc', '/both', '/bytes', '/r1', '/cut']) { const r = await epg(up.url + p); assert.equal(r.status, 200, p); check(ndjson(r).byId); }
    assert.match(lastHeaders['user-agent'], /Tizen/);
    check(ndjson(await epg(up.url + '/404,' + up.url + '/plain')).byId);
    for (const [p, code] of [['/403', 'HTTP_403'], ['/html', 'BAD_XML'], ['/hang', 'TIMEOUT'], ['/stall', 'TIMEOUT'], ['/loop', 'REDIRECTS'], ['/evil', 'BAD_URL'], ['/badgz', 'BAD_GZIP'], ['/bomb', 'TOO_BIG'], ['/none', 'HTTP_404']]) {
      const r = await epg(up.url + p);
      assert.equal(r.status, 502, p); assert.equal(r.json.code, code, p);
    }
    assert.equal((await epg('http://127.0.0.1:1/')).json.code, 'NET');
    assert.equal((await epg('nothing')).json.code, 'BAD_URL');
    // the app gives up while the server hangs: the next request must not wait for the dead one
    let req;
    call(s, 'POST', '/tv/epg', { body: { url: up.url + '/hang', channels: CH }, onReq: (r) => { req = r; } }).catch(() => {});
    await sleep(100); req.destroy();
    const t = Date.now();
    check(ndjson(await epg(up.url + '/plain')).byId);
    assert.ok(Date.now() - t < 400);
  } finally { up.close(); await s.stop(); }
});

test('/tv/fetch passes playlists only and not loopback targets', async () => {
  const M3U = '#EXTM3U\n' + '#EXTINF:-1,Канал\nhttp://a.tv/1\n'.repeat(30000);
  let headers;
  const up = await upstream((req, res) => { headers = req.headers; res.end(req.url === '/m' ? M3U : req.url === '/gz' ? zlib.gzipSync(M3U) : req.url === '/e' ? '' : '<html>router password</html>'); });
  const s = await startService(), strict = await startService({}, { HB_ALLOW_LOOPBACK: '' });
  const get = (srv, u, more) => call(srv, 'GET', '/tv/fetch?url=' + encodeURIComponent(u) + (more || ''));
  try {
    assert.equal((await get(s, up.url + '/m', '&ua=VLC%0d%0aX:1&ref=http%3A%2F%2Fr.tv')).buf.toString(), M3U);
    assert.equal(headers['user-agent'], 'VLCX:1');
    assert.equal(headers.referer, 'http://r.tv');
    assert.equal((await get(s, up.url + '/gz')).buf.toString(), M3U);
    const html = await get(s, up.url + '/x');
    assert.equal(html.json.code, 'NOT_M3U');
    assert.ok(!/router/.test(html.buf));
    assert.equal((await get(s, up.url + '/e')).json.code, 'EMPTY');
    for (const u of [up.url + '/m', up.url.replace('127.0.0.1', 'localhost') + '/m']) assert.equal((await get(strict, u)).json.code, 'BAD_URL');
  } finally { up.close(); await s.stop(); await strict.stop(); }
});

// [guides, channels]: a usual list; the size the judges measured (4 000 guides, 20 000 channels, up to 5 variants each)
for (const [N, WANTED, HOURS] of [[500, 1500, 60], [4000, 12000, 48], [4000, 20000, 48], [12000, 20000, 30]]) test(N + ' guides, ' + WANTED + ' channels: small answer, small memory, now and next described', async () => {
  const desc = (i) => '<desc lang="ru">' + ('Описание ' + i + ' передачи для зрителей. ').repeat(14) + '</desc>';
  let bytes = 0;
  const up = await upstream((req, res) => {
    let ch = 0;
    res.write(doc('').replace('</tv>', '') + Array.from({ length: N }, (_, i) => `<channel id="c${i}.guide"><display-name>Канал ${i}</display-name></channel>`).join('\n'));
    (function more() {
      while (ch < N) {
        let block = '';
        for (let h = -10; h < HOURS - 10; h += 1) block += show('c' + ch + '.guide', h + 0.25, h + 1.25, 'Передача номер ' + h, desc(h) + '<category lang="ru">Кино</category>');
        ch += 1;
        const b = Buffer.from(block);
        bytes += b.length;
        if (!res.write(b)) return res.once('drain', more);
      }
      res.end('</tv>');
    })();
  });
  const s = await startService();
  try {
    const t = Date.now();
    const channels = Array.from({ length: WANTED }, (_, i) => ({ id: 'id' + i.toString(36) + 'xxxxxxxx', tvgId: i % 2 ? 'c' + (i % N) + '.guide' : '', name: 'Канал ' + (i % N) + ' HD' }));
    const r = await call(s, 'POST', '/tv/epg', { body: { url: up.url, channels } });
    const ms = Date.now() - t, peak = s.peakMb();
    assert.equal(r.status, 200);
    const g = ndjson(r), lists = Object.values(g.shows);
    assert.equal(Object.keys(g.map).length, WANTED);
    assert.equal(lists.length, N);
    let shortest = 1e9;
    lists.forEach((l) => l.filter((p) => p[1] > now).slice(0, 2).forEach((p) => { shortest = Math.min(shortest, p[3].length); }));
    console.log(`# ${N} guides, ${WANTED} channels, ${(bytes / 1048576).toFixed(0)} MB XML: ${(ms / 1000).toFixed(1)} s, peak RSS ${peak.toFixed(0)} MB, answer ${(r.buf.length / 1048576).toFixed(1)} MB, window ${Math.round((g.to - now) / H)} h, ${lists[0].length} programmes each, shortest now/next description ${shortest}`);
    assert.ok(r.buf.length <= 12 * 1048576, 'answer ' + r.buf.length);
    assert.ok(shortest >= (N > 4000 ? 50 : 350), 'descriptions of now and next: ' + shortest);
    assert.ok(peak < 260, 'peak ' + peak);
  } finally { up.close(); await s.stop(); }
});
