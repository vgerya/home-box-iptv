'use strict';
const test = require('node:test'), assert = require('node:assert'), net = require('net');
const { execFileSync } = require('child_process'), path = require('path'), vm = require('vm'), fs = require('fs');
const { startService, call, lan, sleep, KEY, SERVICE } = require('./helper');

async function withService(limits, fn, env) {
  const s = await startService(limits, env);
  try { await fn(s); assert.ok(s.alive(), 'service must survive'); } finally { if (s.alive()) await s.stop(); }
}
const poll = async (s, ack) => (await call(s, 'GET', '/tv/poll' + (ack ? '?ack=' + ack : ''))).json;

test('phone page is inlined, up to date and has no external resources', () => {
  execFileSync(process.execPath, [path.join(__dirname, '../../tools/inline-phone.js'), '--check']);
  const html = fs.readFileSync(path.join(path.dirname(SERVICE), 'phone.html'), 'utf8');
  assert.ok(!/(src|href)="(?!data:)/.test(html));
});

test('auth: key needed, page itself is open, no CORS for the phone API', () => withService({}, async (s) => {
  const page = await call(s, 'GET', '/?k=000000');
  assert.equal(page.status, 200);
  assert.ok(!page.buf.toString().includes(KEY), 'page never contains the key');
  assert.match(page.buf.toString(), /function extractUrl/);
  assert.equal((await call(s, 'GET', '/api/state', { key: null })).status, 401);
  assert.equal((await call(s, 'GET', '/api/state', { key: '000000' })).json.code, 'BAD_KEY');
  const ok = await call(s, 'GET', '/api/state');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['access-control-allow-origin'], undefined);
}));

test('lockout after 8 wrong codes, then released; success resets the counter', () => withService({ lockMs: 700 }, async (s) => {
  for (let i = 0; i < 7; i += 1) assert.equal((await call(s, 'GET', '/api/state', { key: '00000' + i })).status, 401);
  assert.equal((await call(s, 'GET', '/api/state')).status, 200);
  for (let i = 0; i < 7; i += 1) assert.equal((await call(s, 'GET', '/api/state', { key: '00000' + i })).status, 401);
  assert.equal((await call(s, 'GET', '/api/state', { key: '000009' })).status, 429);
  const locked = await call(s, 'GET', '/api/state');
  assert.equal(locked.json.code, 'LOCKED');
  await sleep(750);
  assert.equal((await call(s, 'GET', '/api/state')).status, 200);
}));

test('Host and Origin checks', () => withService({}, async (s) => {
  for (const host of ['evil.example', 'evil.example:8899', '127.0.0.1.evil.example', '.']) {
    assert.equal((await call(s, 'GET', '/api/state', { headers: { Host: host } })).status, 403, host);
    assert.equal((await call(s, 'GET', '/tv/info', { headers: { Host: host } })).status, 403, host);
  }
  for (const host of ['192.168.1.5:8899', 'localhost', '[::1]:8899']) assert.equal((await call(s, 'GET', '/tv/info', { headers: { Host: host } })).status, 200, host);
  assert.equal((await call(s, 'GET', '/tv/info', { headers: { Origin: 'https://site.example' } })).status, 403);
  assert.equal((await call(s, 'GET', '/tv/info', { headers: { Origin: 'http://localhost.evil.example' } })).status, 403);
  for (const o of ['null', 'file://', 'http://localhost:8080']) {
    const r = await call(s, 'GET', '/tv/info', { headers: { Origin: o } });
    assert.equal(r.status, 200);
    assert.equal(r.headers['access-control-allow-origin'], '*');
  }
}));

test('/tv/* : the TV may use its own LAN address', { skip: !lan() }, () => withService({}, async (s) => {
  assert.equal((await call(s, 'GET', '/tv/info', { host: lan() })).json.app, 'homebox');
}));

test('/tv/* refuses other devices', () => {
  // The decision is made from socket addresses only: run the real server code with a socket that claims another peer.
  const http = require('http'), real = http.createServer;
  let handler;
  http.createServer = (h) => { handler = h; const srv = real(h); srv.listen = () => srv; return srv; };
  try {
    delete require.cache[SERVICE];
    const svc = require(SERVICE);
    svc.onStart();
    const answer = (remote, url) => {
      let status;
      const res = { on() {}, writeHead(st) { status = st; }, end() {}, headersSent: false, finished: false };
      handler({ on() {}, resume() {}, method: 'GET', url, headers: { host: '192.168.1.5:8899' }, socket: { remoteAddress: remote, localAddress: '::ffff:192.168.1.5' } }, res);
      return status;
    };
    assert.equal(answer('::ffff:192.168.1.77', '/tv/info'), 403);
    assert.equal(answer('192.168.1.77', '/tv/fetch?url=http://x.tv/a.m3u'), 403);
    assert.equal(answer('::ffff:192.168.1.5', '/tv/info'), 200);
    svc.onStop();
  } finally { http.createServer = real; delete require.cache[SERVICE]; }
});

test('limits: body size, wrong JSON, bad edits', () => withService({ jsonBody: 1000, textBody: 5000 }, async (s) => {
  assert.equal((await call(s, 'POST', '/api/rename', { body: { id: 'x', name: 'y'.repeat(2000) } })).status, 413);
  assert.equal((await call(s, 'POST', '/api/add?name=a', { body: '#EXTM3U\n' + 'x'.repeat(6000), headers: { 'Content-Type': 'text/plain' } })).json.code, 'TOO_BIG');
  const chunked = await call(s, 'POST', '/api/add', { body: '#EXTM3U' + 'x'.repeat(9000), headers: { 'Content-Type': 'text/plain', 'Transfer-Encoding': 'chunked' } });
  assert.equal(chunked.status, 413);
  assert.equal((await call(s, 'POST', '/api/add', { body: '{oops' })).status, 400);
  assert.equal((await call(s, 'POST', '/api/add', { body: '[]' })).status, 400);
  assert.equal((await call(s, 'POST', '/api/add', { body: { url: 'javascript:alert(1)' } })).json.code, 'BAD_URL');
  assert.equal((await call(s, 'POST', '/api/add', { body: { server: 'x.tv', user: '', pass: '' } })).json.code, 'BAD_LOGIN');
  assert.equal((await call(s, 'POST', '/api/remove', { body: { id: 'nope' } })).json.code, 'NO_PLAYLIST');
  assert.equal((await call(s, 'GET', '/api/nothing')).status, 404);
  assert.equal((await call(s, 'GET', '/../../etc/passwd')).status, 404);
}));

test('queue is limited', () => withService({ queue: 3 }, async (s) => {
  for (let i = 0; i < 3; i += 1) assert.equal((await call(s, 'POST', '/api/add', { body: { url: 'http://a.tv/' + i } })).status, 200);
  assert.equal((await call(s, 'POST', '/api/add', { body: { url: 'http://a.tv/9' } })).json.code, 'BUSY');
}));

test('long poll: several commands, lost answer is repeated, ack clears, result reaches the phone', () => withService({ pollMs: 400 }, async (s) => {
  const empty = await poll(s);
  assert.deepEqual(empty.commands, []);
  const a = (await call(s, 'POST', '/api/add', { body: { name: 'A', url: 'http://a.tv/1.m3u' } })).json;
  const b = (await call(s, 'POST', '/api/add', { body: { name: 'B', url: 'http://a.tv/2.m3u' } })).json;
  assert.deepEqual((await poll(s)).commands.map((c) => c.id), [a.id, b.id]);
  assert.deepEqual((await poll(s)).commands.map((c) => c.id), [a.id, b.id], 'not confirmed: sent again');
  assert.deepEqual((await poll(s, 'ffff:' + b.id)).commands.length, 2, 'ack of another run is ignored');
  assert.deepEqual((await poll(s, empty.boot + ':' + a.id)).commands.map((c) => c.id), [b.id]);
  assert.equal((await call(s, 'GET', '/api/state?id=' + a.id)).json.status, 'loading');
  assert.equal((await call(s, 'GET', '/api/state?id=' + b.id)).json.status, 'waiting');
  await call(s, 'POST', '/tv/state', { body: { status: 'ok', count: 1248, addId: a.id } });
  await call(s, 'POST', '/tv/state', { body: { status: 'error', code: 'HTTP_403', addId: b.id } });
  assert.equal((await call(s, 'GET', '/api/state?id=' + a.id)).json.count, 1248);
  assert.equal((await call(s, 'GET', '/api/state?id=' + b.id)).json.code, 'HTTP_403');
}));

test('long poll wakes at once and survives a dropped connection', () => withService({ pollMs: 5000 }, async (s) => {
  let req;
  const dropped = call(s, 'GET', '/tv/poll', { onReq: (r) => { req = r; } }).catch(() => null);
  await sleep(100);
  req.destroy();
  await dropped;
  await sleep(50);
  const waiting = call(s, 'GET', '/tv/poll');
  await sleep(100);
  assert.equal((await call(s, 'GET', '/api/state')).json.tv, true);
  const t = Date.now();
  await call(s, 'POST', '/api/add', { body: { url: 'a.tv/x' } });
  assert.equal((await waiting).json.commands[0].source.url, 'http://a.tv/x');
  assert.ok(Date.now() - t < 500);
}));

test('Xtream login and links', () => withService({}, async (s) => {
  const add = async (body) => { await call(s, 'POST', '/api/add', { body }); const p = await poll(s); await poll2(s, p); return p.commands[p.commands.length - 1]; };
  const poll2 = async (srv, p) => call(srv, 'GET', '/tv/poll?ack=' + p.boot + ':' + p.commands[p.commands.length - 1].id, { onReq: (r) => setTimeout(() => r.destroy(), 30) }).catch(() => null);
  let c = await add({ server: 'tv.example.com:8080/', user: 'иван', pass: 'p&s=1' });
  assert.equal(c.source.url, 'http://tv.example.com:8080/get.php?username=%D0%B8%D0%B2%D0%B0%D0%BD&password=p%26s%3D1&type=m3u_plus&output=ts');
  assert.equal(c.epgUrl, 'http://tv.example.com:8080/xmltv.php?username=%D0%B8%D0%B2%D0%B0%D0%BD&password=p%26s%3D1');
  assert.equal(c.name, 'tv.example.com');
  c = await add({ url: 'Ваш плейлист: http://tv.example.com/get.php?username=u&password=p&type=m3u&output=mpegts. Приятного просмотра!' });
  assert.equal(c.source.url, 'http://tv.example.com/get.php?username=u&password=p&type=m3u_plus&output=mpegts');
  assert.equal(c.epgUrl, 'http://tv.example.com/xmltv.php?username=u&password=p');
  c = await add({ url: 'http://tv.example.com/player_api.php?username=u&password=p' });
  assert.match(c.source.url, /\/get\.php\?username=u&password=p&type=m3u_plus/);
}));

test('file: raw text and JSON text, waits for the TV, freed after ack', () => withService({ pollMs: 200 }, async (s) => {
  const text = '\ufeff#EXTM3U\n#EXTINF:-1,Первый\nhttp://a.tv/1\n';
  const r = (await call(s, 'POST', '/api/add?name=' + encodeURIComponent('Мой.m3u8'), { body: text, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } })).json;
  const p = await poll(s);
  assert.equal(p.commands[0].name, 'Мой');
  assert.equal(p.commands[0].hasText, true);
  assert.equal((await call(s, 'GET', '/tv/text?id=' + r.id)).buf.toString(), text);
  await poll(s, p.boot + ':' + r.id);
  assert.equal((await call(s, 'GET', '/tv/text?id=' + r.id)).status, 404);
  assert.equal((await call(s, 'POST', '/api/add', { body: { name: 'x', text } })).status, 200);
  assert.equal((await call(s, 'POST', '/api/add', { body: { name: 'x', text: '<html></html>' } })).json.code, 'NOT_M3U');
  assert.equal((await call(s, 'POST', '/api/add', { body: { name: 'x', text: ' \n' } })).json.code, 'EMPTY');
}));

test('phone never sees addresses with passwords; nothing secret in the log', () => withService({}, async (s) => {
  const url = 'http://bob:hunter2@www.tv.example/tok3n/get.php?username=bob&password=s3cret';
  await call(s, 'POST', '/api/add', { body: { url } });
  await call(s, 'POST', '/tv/state', { body: { status: 'ok', count: 5, playlists: [{ id: 'p1', name: 'Дом', count: 5, source: { type: 'url', url } }, { id: 'p2', name: 'F', count: 1, source: { type: 'text' } }] } });
  const st = await call(s, 'GET', '/api/state');
  assert.deepEqual(st.json.playlists.map((p) => p.host), ['tv.example', '']);
  assert.ok(!/hunter2|s3cret|tok3n|bob/.test(st.buf.toString()));
  assert.ok(!/hunter2|s3cret|tok3n/.test(s.out));
  assert.equal((await call(s, 'POST', '/api/rename', { body: { id: 'p1', name: 'Дача' } })).status, 200);
  assert.equal((await call(s, 'POST', '/api/remove', { body: { id: 'p2' } })).status, 200);
  const cmds = (await poll(s)).commands;
  assert.deepEqual(cmds.slice(1).map((c) => [c.type, c.playlistId, c.name]), [['rename', 'p1', 'Дача'], ['remove', 'p2', undefined]]);
  assert.deepEqual((await call(s, 'GET', '/api/state')).json.playlists.map((p) => p.name), ['Дача']);
}));

test('messy pasted text', () => {
  const { extractUrl, parseXtream } = require(SERVICE).internals;
  const cases = [
    ['Привет! вот: https://iptv.tv/pl.m3u8?token=aB_1&amp;x=2, смотри', 'https://iptv.tv/pl.m3u8?token=aB_1&x=2'],
    ['сайт https://shop.tv/ плейлист http://1.2.3.4:8080/a/list.m3u', 'http://1.2.3.4:8080/a/list.m3u'],
    ['tv.example.com/list.m3u', 'http://tv.example.com/list.m3u'],
    ['10.0.0.5:8000/x', 'http://10.0.0.5:8000/x'],
    ['\u200bHTTP://A.tv/x\n', 'http://A.tv/x'],
    ['(http://a.tv/x)', 'http://a.tv/x'],
    ['**http://a.tv/x_**', 'http://a.tv/x_'],
    ['user:pw@host.tv/x', 'http://user:pw@host.tv/x'],
    ['плейлист.рф/тв', 'http://плейлист.рф/тв'],
    ['support@provider.tv', ''], ['playlist.m3u', ''], ['просто текст', ''], ['', ''], ['ftp://a.b', ''], ['http://', '']
  ];
  for (const [text, want] of cases) assert.equal(extractUrl(text), want, text);
  const t = Date.now();
  extractUrl('a-'.repeat(20000)); extractUrl('a.'.repeat(20000) + '!'); parseXtream('login '.repeat(4000));
  assert.ok(Date.now() - t < 1000);
  const plain = (o) => o && [o.server, o.user, o.pass];
  assert.deepEqual(plain(parseXtream('Сервер: http://x.tv:8080\nЛогин: abc\nПароль: X-1y')), ['http://x.tv:8080', 'abc', 'X-1y']);
  assert.deepEqual(plain(parseXtream('Host URL: x.tv:80 Username = abc Password = 123')), ['http://x.tv:80', 'abc', '123']);
  assert.deepEqual(plain(parseXtream('http://x.tv/get.php?username=a%20b&password=c')), ['http://x.tv', 'a b', 'c']);
  assert.equal(parseXtream('http://x.tv/list.m3u'), null);
});

test('takes the next port when 8899 is busy', { skip: process.env.CI_NO_PORT }, async () => {
  const blocker = net.createServer();
  const free = await new Promise((r) => { blocker.once('error', () => r(false)); blocker.listen(8899, '0.0.0.0', () => r(true)); });
  try {
    const s = await startService({}, { HB_PORT: '' });
    assert.match(s.out, /:89(0\d|10)\//);
    await s.stop();
  } finally { if (free) blocker.close(); }
});

test('Tizen 10 style host: no __dirname, module hooks called later', () => {
  const code = fs.readFileSync(SERVICE, 'utf8'), module = { exports: {} };
  vm.runInThisContext('(function (module, exports, require) {' + code + '\n})')(module, module.exports, (n) => { assert.ok(!/^\./.test(n)); return require(n); });
  assert.deepEqual(['onStart', 'onRequest', 'onStop'].map((k) => typeof module.exports[k]), ['function', 'function', 'function']);
});
