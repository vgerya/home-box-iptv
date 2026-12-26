/* A stand-in for the Android app in a desktop browser: load it before every other script (dev/serve.js does).
 * ?mode=tv|touch  ?font=1.3  ?safe=1 shows a phone with a notch and a gesture bar.
 * The "video" is a drawn canvas under the page. Channel addresses with "fail", "drop", "slow" behave like that.
 * From a test or the console: HBMock.back(), .share('http://...'), .shareFile(text,name), .key('chup'), .pip(true),
 * .phone({type:'add',...}), .pauseFromSystem(), .calls (list of what the page asked for), .rect */
(function () {
  'use strict';
  if (window.HBNative) return;
  var q = new URLSearchParams(location.search), mode = q.get('mode') || 'touch', safe = q.get('safe') ? { top: 44, bottom: 34, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 };
  var files = {}, lists = {}, n = 0, calls = [], cancelled = {}, cmdId = 0;
  var S = { gen: 0, timers: [], loop: 0, seed: 1, t: 0, tries: 0, audio: 0, text: -1, cv: null, rect: null, url: '' };

  function emit(evt, d) { setTimeout(function () { if (window.HB && HB.native) HB.native._emit(evt, JSON.stringify(d)); }, 0); }
  function log(name, a) { calls.push([name].concat(a)); if (calls.length > 500) calls.shift(); }

  /* /dl/<token> */
  var realFetch = window.fetch;
  window.fetch = function (u, o) {
    var m = /\/dl\/([^/?#]+)$/.exec(String(u)), body;
    if (!m) return realFetch.call(window, u, o);
    body = files[m[1]]; delete files[m[1]];
    return Promise.resolve(body === undefined ? new Response('', { status: 404 }) : new Response(body));
  };
  function keep(body) { var t = 'mock' + (++n); files[t] = body; return t; }

  /* picture */
  function canvas() {
    if (S.cv) return S.cv;
    var c = S.cv = document.createElement('canvas');
    c.width = 480; c.height = 270;
    c.style.cssText = 'position:fixed;z-index:-1;background:#000;display:none';
    document.documentElement.appendChild(c);
    return c;
  }
  function draw() {
    var g = canvas().getContext('2d'), h = S.seed * 47 % 360, t = S.t++ / 15, i, sky = g.createLinearGradient(0, 0, 0, 270);
    sky.addColorStop(0, 'hsl(' + (h + 220) % 360 + ',45%,22%)'); sky.addColorStop(1, 'hsl(' + (h + 20) % 360 + ',60%,52%)');
    g.fillStyle = sky; g.fillRect(0, 0, 480, 270);
    for (i = 0; i < 10; i++) {
      g.fillStyle = 'hsla(' + (h + i * 14) % 360 + ',65%,62%,.4)'; g.beginPath();
      g.arc(240 + Math.cos(t * 0.25 + i * 0.9) * (40 + i * 16), 135 + Math.sin(t * 0.3 + i * 1.3) * (20 + i * 8), 14 + i * 3, 0, 7); g.fill();
    }
  }
  function place(r) {
    S.rect = window.HBMock.rect = r;
    var c = canvas().style;
    c.transition = r.ms ? 'all ' + r.ms + 'ms' : 'none';
    c.left = r.x + 'px'; c.top = r.y + 'px'; c.width = r.w + 'px'; c.height = r.h + 'px';
  }
  function halt() { S.timers.forEach(clearTimeout); S.timers = []; clearInterval(S.loop); canvas().style.display = 'none'; }
  function after(ms, f) { S.timers.push(setTimeout(f, ms)); }
  function run() { clearInterval(S.loop); draw(); canvas().style.display = 'block'; S.loop = setInterval(draw, 66); }
  function open() {
    var gen = S.gen;
    if (/fail/.test(S.url)) return after(300, function () { lost(gen, 'NET'); });
    after(/slow/.test(S.url) ? 3000 : 250, function () {
      run();
      emit('player', { gen: gen, state: 'playing', w: 1920, h: 1080 });
      if (/drop/.test(S.url)) after(4000, function () { lost(gen, 'DROP'); });
    });
  }
  function lost(gen, code) {
    halt();
    if (S.tries >= 4) return emit('player', { gen: gen, state: 'error', code: code, attempt: 4 });
    var wait = 1000 << S.tries++;
    emit('player', { gen: gen, state: 'loading', attempt: S.tries, delay: wait, code: code });
    after(wait, open);
  }

  function guide(channels) {
    var out = [], map = {}, H = 3600e3, from = Math.floor(Date.now() / H) * H - 3 * H, names = ['Новости', 'Кино вечера', 'Путешествия', 'Матч дня', 'Музыка дома', 'Наука рядом'], i, k, p;
    channels.forEach(function (c, i) { if (i % 7 !== 6) map[c.id] = 'k' + i % 200; });
    out.push(JSON.stringify({ m: map }));
    for (i = 0; i < Math.min(200, channels.length); i++) {
      p = [];
      for (k = 0; k < 36; k++) p.push([from + k * H, from + (k + 1) * H, names[(i + k) % 6], 'Описание передачи: о чём она, кто в ней участвует и почему её стоит посмотреть. Выпуск ' + (k + 1) + '.', '']);
      out.push(JSON.stringify({ k: 'k' + i, p: p }));
    }
    out.push(JSON.stringify({ end: 1, from: from, to: from + 36 * H }));
    return out.join('\n') + '\n';
  }

  var api = {
    info: function () { return JSON.stringify({ mode: mode, sdk: 35, version: 'mock', lang: navigator.language, pip: mode === 'touch', fontScale: +q.get('font') || 1, setting: 'auto', touchscreen: true, safe: safe }); },
    ready: function () {},
    play: function (s) {
      var o = JSON.parse(s), k;
      halt();
      S.gen = o.gen; S.url = o.url; S.tries = 0; S.audio = 0; S.text = -1; S.seed = 1;
      for (k = 0; k < o.id.length; k++) S.seed = (S.seed * 31 + o.id.charCodeAt(k)) % 9973;
      place(o.rect); open();
    },
    setRect: function (s) { place(JSON.parse(s)); },
    stop: halt,
    pause: function () { clearInterval(S.loop); }, resume: run,
    tracks: function () {
      return JSON.stringify([['AUDIO', 0, 'rus'], ['AUDIO', 1, 'eng'], ['TEXT', 0, 'rus']].map(function (t) {
        return { type: t[0], index: t[1], lang: t[2], label: t[2], selected: (t[0] === 'AUDIO' ? S.audio : S.text) === t[1] };
      }));
    },
    setTrack: function (t, i) { if (t === 'AUDIO') S.audio = i; else S.text = i; return true; },
    aspect: function (a) { canvas().style.objectFit = { fit: 'contain', fill: 'fill', zoom: 'cover' }[a]; },
    meta: function () {},
    fetchText: function (id, url) {
      if (!/^https?:/.test(url)) return emit('net', { reqId: id, ok: false, code: 'BAD_URL' });
      realFetch.call(window, url).then(function (r) {
        if (!r.ok) throw r.status;
        return r.arrayBuffer();
      }).then(function (b) { if (!cancelled[id]) emit('net', { reqId: id, ok: true, token: keep(b) }); },
        function (e) { emit('net', { reqId: id, ok: false, code: typeof e === 'number' ? 'HTTP_' + e : 'NET' }); });
    },
    cancel: function (id) { cancelled[id] = 1; },
    drop: function (t) { delete files[t]; },
    postOpen: function () { var t = 'list' + (++n); lists[t] = ''; return t; },
    postAppend: function (t, s) { lists[t] += s; },
    fetchEpg: function (id, url, t) {
      var l = lists[t].split('\n').filter(Boolean).map(JSON.parse); delete lists[t];
      setTimeout(function () { emit('epg', { reqId: id, ok: true, token: keep(guide(l)) }); }, 300);
    },
    linkStart: function () { if (mode === 'tv') setTimeout(function () { emit('link', { url: 'http://192.168.1.50:8899/?k=482913', key: '482913', ip: '192.168.1.50', port: 8899 }); }, 200); },
    linkReport: function () {}, linkAck: function () {},
    exit: function () {}, setMode: function () {}, pickFile: function () { emit('file', { token: keep('#EXTM3U\n#EXTINF:-1 group-title="Файл",Канал из файла\nhttp://mock/1.m3u8\n'), name: 'list.m3u' }); },
    paste: function () { return window.HBMock.clipboard; },
    orientation: function () {}, immersive: function () {}, keepScreenOn: function () {}, haptic: function () {}, openUrl: function () {}
  };
  window.HBNative = {};
  Object.keys(api).forEach(function (k) {
    window.HBNative[k] = function () { var a = [].slice.call(arguments); log(k, a); return api[k].apply(null, a); };
  });
  window.HBMock = {
    calls: calls, rect: null, clipboard: 'http://example.com/playlist.m3u',
    back: function () { emit('back', {}); },
    share: function (s) { emit('shared', { text: s }); },
    shareFile: function (s, name) { emit('shared', { token: keep(s), name: name || 'list.m3u' }); },
    noAudio: function () { emit('player', { gen: S.gen, state: 'notice', code: 'NO_AUDIO' }); },
    key: function (name) { emit('key', { name: name, down: true, repeat: false }); emit('key', { name: name, down: false, repeat: false }); },
    pip: function (on) { emit('pip', { active: !!on }); },
    safe: function (s) { emit('safe', s); },
    pauseFromSystem: function () { clearInterval(S.loop); emit('player', { gen: S.gen, state: 'pause', paused: true }); },
    phone: function (c) {
      c = Object.assign({ id: ++cmdId, at: Date.now() }, c);
      if (c.text) { c.token = keep(c.text); delete c.text; }
      emit('link', { cmd: c });
    }
  };
})();
