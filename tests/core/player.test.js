'use strict';
const test = require('node:test'), assert = require('node:assert');
const H = require('./helpers');
const C = (n, extra) => Object.assign({ id: n, name: n, url: 'http://h/' + n }, extra);
const FULL = { x: 0, y: 0, w: 1920, h: 1080 }, WIN = { x: 1100, y: 80, w: 760, h: 428 };

function boot(t, kind) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1e12 });
  const av = H.fakeAvplay(), doc = H.fakeDocument(), saver = [];
  const HB = H.fresh(['player'], {
    document: doc, HB_DEMO: undefined,
    webapis: { avplay: av, appcommon: { AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 }, setScreenSaver: (s) => saver.push(s) } }
  });
  const host = H.fakeEl('div'), P = HB.player.create(kind), states = [];
  P.on('state', (s, x) => states.push(s + (x.attempt ? ':' + x.attempt : '') + (s === 'error' ? ':' + x.code : '')));
  P.init(host);
  return { av, doc, saver, P, host, states, HB, tick: (ms) => t.mock.timers.tick(ms) };
}
const started = (e, ch, r) => { e.P.play(ch, r || WIN); e.tick(300); e.av.prepares.pop().ok(); };

test('avplay: normal order, rect, headers, no call in a wrong state', (t) => {
  const e = boot(t);
  assert.equal(e.P.kind, 'avplay');
  assert.equal(e.host.children[0].attrs.type, 'application/avplayer');
  e.P.play(C('a', { headers: { userAgent: 'UA' } }), WIN);
  assert.deepEqual(e.av.log, [], 'opening waits for the frame to paint');
  e.tick(20);
  assert.ok(e.av.log.includes('USER_AGENT=UA'));
  assert.equal(e.host.children[0].style.left, '1100px');
  assert.equal(e.av.rects.at(-1), '1100,80,760,428');
  e.av.l.onbufferingstart();
  e.av.prepares[0].ok();
  assert.deepEqual(e.states, ['loading', 'buffering', 'playing']);
  const opens = e.av.log.length;
  e.P.setRect(FULL);
  assert.equal(e.av.log.length, opens, 'going full screen does not restart');
  assert.equal(e.av.rects.at(-1), '0,0,1920,1080');
  assert.equal(e.saver.at(-1), 0);
  e.P.stop();
  assert.equal(e.saver.at(-1), 1);
  assert.equal(e.av.state, 'NONE');
  assert.deepEqual(e.av.violations, []);
});
test('avplay: the small preview has a picture, the whole screen keeps the chosen size', (t) => {
  const e = boot(t), fit = 'PLAYER_DISPLAY_MODE_LETTER_BOX', fill = 'PLAYER_DISPLAY_MODE_FULL_SCREEN';
  started(e, C('a')); assert.equal(e.av.dark, false); assert.equal(e.av.method, fill);
  e.P.setRect(FULL); assert.equal(e.av.method, fit); assert.equal(e.av.dark, false);
  e.P.setRect(WIN); assert.equal(e.av.dark, false); assert.equal(e.av.rects.at(-1), '1100,80,760,428');
  e.P.setAspect('zoom'); assert.equal(e.av.dark, false, 'changing the size does not black out the preview');
  e.P.setRect(FULL); assert.equal(e.av.method, 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO');
  e.P.setAspect('fit'); assert.equal(e.av.method, fit);
  started(e, C('b')); assert.equal(e.av.dark, false);
  started(e, C('c'), FULL); assert.equal(e.av.method, fit);
  assert.deepEqual(e.av.violations, []);
});
test('avplay: held channel key opens only the last channel', (t) => {
  const e = boot(t);
  e.P.play(C('0'), FULL); e.tick(20);
  for (let i = 1; i <= 20; i++) { e.P.play(C(String(i))); e.tick(100); }
  e.tick(300);
  assert.deepEqual(e.av.log.filter((x) => /^open/.test(x)), ['open http://h/0', 'open http://h/20']);
});
test('avplay: late success and late error of the old stream are ignored', (t) => {
  const e = boot(t);
  e.P.play(C('a'), FULL); e.tick(20);
  const oldL = e.av.l, old = e.av.prepares[0];
  e.tick(500);
  e.P.play(C('b')); e.tick(20);
  old.okStale(); old.bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' }); oldL.onerror('PLAYER_ERROR_INVALID_OPERATION'); oldL.onstreamcompleted(); oldL.onbufferingcomplete(); oldL.oncurrentplaytime(5);
  assert.equal(e.P.getState(), 'loading');
  assert.ok(!e.av.log.some((x) => /^play/.test(x)));
  e.av.prepares[1].ok();
  assert.equal(e.av.log.at(-1), 'play http://h/b');
  assert.equal(e.P.getState(), 'playing');
  e.P.stop(); e.av.prepares[1].okStale();
  assert.equal(e.P.getState(), 'idle'); assert.equal(e.av.state, 'NONE');
});
test('avplay: live drop -> stop, reconnect 1 2 4 8 s, then error; stable play resets', (t) => {
  const e = boot(t);
  started(e, C('a'), FULL);
  e.tick(5000);
  e.av.l.onstreamcompleted();
  assert.equal(e.av.state, 'NONE');
  for (const s of [1000, 2000, 4000, 8000]) {
    const n = e.av.prepares.length;
    e.tick(s - 1); assert.equal(e.av.prepares.length, n);
    e.tick(1); assert.equal(e.av.prepares.length, n + 1);
    e.av.prepares.at(-1).bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  }
  assert.deepEqual(e.states, ['loading', 'playing', 'loading:1', 'loading:2', 'loading:3', 'loading:4', 'error:4:NET']);
  e.tick(60000); assert.equal(e.P.getState(), 'error');
  started(e, C('a'));
  e.av.l.onerror('PLAYER_ERROR_CONNECTION_FAILED'); e.tick(1000); e.av.prepares.at(-1).ok();
  for (let i = 0; i < 12; i++) { e.tick(1000); e.av.l.oncurrentplaytime(i * 1000); }
  e.av.l.onstreamcompleted();
  assert.equal(e.states.at(-1), 'loading:1');
  assert.deepEqual(e.av.violations, []);
});
test('avplay: fatal errors, throwing open, file end', (t) => {
  const e = boot(t);
  e.P.play(C('a'), FULL); e.tick(20);
  e.av.prepares[0].bad({ name: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' });
  assert.equal(e.states.at(-1), 'error:FORMAT');
  e.av.failOpen = 'InvalidValuesError'; e.P.play(C('b')); e.tick(300);
  assert.equal(e.states.at(-1), 'error:BAD_URL');
  e.av.failOpen = null; e.av.duration = 5000; started(e, C('c'));
  e.av.l.onstreamcompleted();
  assert.equal(e.P.getState(), 'idle'); assert.equal(e.av.state, 'NONE');
});
test('avplay: a channel that needs a referrer says so, unless it has played', (t) => {
  const e = boot(t), ch = C('a', { headers: { referrer: 'http://r/' } });
  const seen = []; e.P.on('state', (s, x) => { if (s === 'error') seen.push(x.code + '/' + x.cause); });
  const lose = () => { for (const s of [1000, 2000, 4000, 8000]) { e.av.prepares.at(-1).bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' }); e.tick(s); } e.av.prepares.at(-1).bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' }); };
  e.P.play(ch, FULL); e.tick(300); lose();
  e.P.play(C('b')); e.tick(300); lose();
  e.P.play(ch); e.tick(300); e.av.prepares.at(-1).ok(); e.av.l.onstreamcompleted(); e.tick(1000);
  for (const s of [2000, 4000, 8000]) { e.av.prepares.at(-1).bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' }); e.tick(s); }
  e.av.prepares.at(-1).bad({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.deepEqual(seen, ['REFERRER/NET', 'NET/NET', 'NET/NET']);
});
test('avplay: silent hangs are noticed (prepare, buffering, frozen playback)', (t) => {
  const e = boot(t);
  e.P.play(C('a'), FULL); e.tick(20); e.tick(20000);
  assert.equal(e.states.at(-1), 'loading:1');
  e.tick(1000); e.av.prepares.at(-1).ok(); e.av.l.onbufferingstart(); e.tick(20000);
  assert.equal(e.states.at(-1), 'loading:2');
  e.tick(2000); e.av.prepares.at(-1).ok(); e.tick(20000);
  assert.equal(e.states.at(-1), 'loading:3');
});
test('avplay: buffering ends without its event, pause is not a stall', (t) => {
  const e = boot(t);
  started(e, C('a'));
  e.av.l.oncurrentplaytime(10); e.av.l.onbufferingstart(); e.av.l.oncurrentplaytime(10);
  assert.equal(e.P.getState(), 'buffering');
  e.av.l.oncurrentplaytime(510);
  assert.equal(e.P.getState(), 'playing');
  assert.equal(e.P.pause(), true); e.tick(120000);
  assert.equal(e.P.getState(), 'playing'); assert.equal(e.P.isPaused(), true);
  assert.equal(e.P.resume(), true); assert.equal(e.av.state, 'PLAYING');
});
test('avplay: hide and show', (t) => {
  const e = boot(t);
  started(e, C('a'), FULL);
  e.doc.setHidden(true); assert.equal(e.av.log.at(-1), 'suspend');
  e.tick(5000); e.doc.setHidden(false);
  assert.equal(e.av.log.at(-1), 'restore'); assert.equal(e.P.getState(), 'playing');
  e.doc.setHidden(true); e.tick(600000); e.doc.setHidden(false);
  assert.equal(e.av.log.at(-1), 'open http://h/a', 'live is reopened after a long sleep');
  e.doc.setHidden(true); assert.equal(e.av.state, 'NONE', 'hidden while opening');
  const n = e.av.prepares.length; e.tick(60000); assert.equal(e.av.prepares.length, n);
  e.doc.setHidden(false); e.av.prepares.at(-1).ok(); assert.equal(e.P.getState(), 'playing');
  e.av.failRestore = true; e.doc.setHidden(true); e.doc.setHidden(false);
  assert.equal(e.P.getState(), 'loading');
  e.P.stop(); e.doc.setHidden(true); e.doc.setHidden(false); assert.equal(e.P.getState(), 'idle');
  assert.deepEqual(e.av.violations, []);
});
test('avplay: tracks, info, aspect', (t) => {
  const e = boot(t);
  assert.deepEqual([e.P.tracks('AUDIO'), e.P.info().width, e.P.setTrack('AUDIO', 1)], [[], 0, false]);
  started(e, C('a'));
  const a = e.P.tracks('AUDIO');
  assert.deepEqual(a.map((x) => [x.index, x.lang, x.selected]), [[1, 'rus', true], [2, '', false]]);
  assert.equal(e.P.tracks('TEXT')[0].selected, false);
  assert.equal(e.P.info().width, 1920);
  assert.equal(e.P.setTrack('AUDIO', 2), true); assert.equal(e.av.log.at(-1), 'track AUDIO2');
  const subs = []; e.P.on('subtitle', (s) => subs.push(s.text));
  e.av.l.onsubtitlechange('100', 'no'); e.P.setTrack('TEXT', 3); e.av.l.onsubtitlechange('100', 'yes'); e.P.setTrack('TEXT', -1);
  assert.deepEqual(subs, ['yes']); assert.equal(e.av.silent, true);
  e.P.setAspect('fill'); assert.equal(e.av.method, 'PLAYER_DISPLAY_MODE_FULL_SCREEN');
  e.tick(500); started(e, C('b')); assert.equal(e.av.method, 'PLAYER_DISPLAY_MODE_FULL_SCREEN');
});
test('html5: unsupported and supported sources', (t) => {
  const e = boot(t, 'html5'), v = e.host.children[0];
  for (const u of ['http://h/a.ts', 'http://h/a.m3u8?x=1', 'udp://@1.1.1.1:1']) { e.P.play({ id: 'x', url: u }, WIN); e.tick(300); assert.equal(e.states.at(-1), 'error:FORMAT', u); }
  e.P.play({ id: 'y', url: 'http://h/a.mp4' }, WIN); e.tick(300);
  v.fire('playing'); assert.equal(e.P.getState(), 'playing');
  v.error = { code: 2 }; v.fire('error'); assert.equal(e.states.at(-1), 'loading:1');
  e.tick(1000); v.fire('playing'); v.duration = Infinity; v.fire('ended'); assert.equal(e.states.at(-1), 'loading:2');
  e.P.stop(); v.fire('playing'); assert.equal(e.P.getState(), 'idle');
});
test('demo: plays, fails, drops; listeners move to a new player', (t) => {
  const e = boot(t, 'demo');
  e.P.play({ id: 'd', url: 'demo://1' }, WIN); e.tick(600); e.tick(1000);
  assert.equal(e.P.getState(), 'playing');
  e.P.play({ id: 'f', url: 'demo://fail' }); e.tick(300);
  for (let i = 0; i < 60; i++) e.tick(500);
  assert.equal(e.states.at(-1), 'error:4:NET');
  e.P.play({ id: 'd', url: 'demo://drop' }); e.tick(300); e.tick(300); e.tick(4001);
  assert.equal(e.states.at(-1), 'loading:1');
  const P2 = e.HB.player.create('demo'); P2.init(e.host);
  e.HB.player.play({ id: 'd', url: 'demo://1' }, WIN); e.tick(300); e.tick(300);
  assert.equal(e.states.at(-1), 'playing');
  e.HB.player.stop();
});
