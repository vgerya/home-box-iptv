/* Home Box IPTV: one player API over Samsung AVPlay, HTML5 video and a drawn demo.
   Session holds what is common (last play() wins, reconnect, sleep, screensaver); backends only drive media. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  var DELAYS = [1000, 2000, 4000, 8000];
  var ZAP_GAP = 250;          /* faster zapping than this opens only the last channel */
  var OPEN_TIMEOUT = 20000, STALL_TIMEOUT = 20000, STABLE = 10000;
  var FATAL = { FORMAT: 1, BAD_URL: 1 };

  function attempt(fn, def) { try { return fn(); } catch (e) { return def; } }
  function noop() {}
  function px(el, r) {
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px';
    el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
  }
  function goodRect(r) {
    return { x: Math.round(+r.x || 0), y: Math.round(+r.y || 0), w: Math.max(1, Math.round(+r.w || 1)), h: Math.max(1, Math.round(+r.h || 1)) };
  }

  /* ================= session ================= */
  function Session(kind, makeBackend) {
    var self = this, subs = {};
    var gen = 0, channel = null, rect = { x: 0, y: 0, w: 1920, h: 1080 }, aspect = 'fit';
    var state = 'idle', tries = 0, lastOpen = -1e9, lastTick = 0, played = false, opened = false, paused = false, hidden = false, hiddenAt = 0;
    var openTimer = null, retryTimer = null, watchTimer = null, stableTimer = null;
    var backend = makeBackend();

    self.kind = kind;
    self.channel = null;

    function emit(evt, a, b) {
      (subs[evt] || []).slice().forEach(function (f) {
        try { f(a, b); } catch (e) { if (root.console) console.error(e); }
      });
    }
    function setState(s, extra) {
      if (state === s && !extra) return;
      state = s;
      emit('state', s, extra || {});
      saver();
    }
    function clearAll() {
      clearTimeout(openTimer); clearTimeout(retryTimer); clearTimeout(watchTimer); clearTimeout(stableTimer);
      openTimer = retryTimer = watchTimer = stableTimer = null;
    }
    function watch(ms, code) {
      clearTimeout(watchTimer);
      var g = gen;
      watchTimer = setTimeout(function () { if (g === gen) fail(code); }, ms);
    }

    function closeBackend() {
      if (opened) { opened = false; attempt(backend.close); }
    }

    function open() {
      var g = ++gen;                        /* callbacks of the previous stream are now stale */
      clearAll();
      closeBackend();
      if (hidden || !channel) return;
      lastOpen = Date.now();
      opened = true;
      paused = false;
      watch(OPEN_TIMEOUT, 'TIMEOUT');
      function live(fn) { return function (a) { if (g === gen) fn(a); }; }
      try {
        backend.open(channel, rect, aspect, {
          playing: live(onPlaying),
          buffering: live(function () { if (!paused) { clearTimeout(stableTimer); stableTimer = null; setState('buffering'); watch(STALL_TIMEOUT, 'STALL'); } }),
          tick: live(function (moved) {
            if (paused) return;
            lastTick = Date.now();
            if (state !== 'playing') { if (moved) onPlaying(); } else if (backend.ticks) watch(STALL_TIMEOUT, 'STALL');
          }),
          ended: live(function () { clearAll(); closeBackend(); setState('idle', { ended: true }); }),
          fail: live(fail),
          subtitle: live(function (s) { emit('subtitle', s); })
        });
      } catch (e) {
        if (g === gen) fail(e && e.code && typeof e.code === 'string' ? e.code : 'OPEN');
      }
    }

    /* a stream that drops every second must not reconnect for ever: the count restarts after real playback only */
    function armStable() {
      var g = gen;
      stableTimer = setTimeout(function () {
        if (g !== gen) return;
        if (!backend.ticks || Date.now() - lastTick < 3000) tries = 0; else armStable();
      }, STABLE);
    }

    function onPlaying() {
      played = true;
      clearTimeout(watchTimer);
      if (backend.ticks) watch(STALL_TIMEOUT, 'STALL');
      if (!stableTimer) armStable();
      setState('playing');
    }

    function fail(code) {
      gen++;
      clearAll();
      closeBackend();                       /* avplay needs stop() after the end or an error */
      if (FATAL[code] || tries >= DELAYS.length) {
        /* never started and wants a Referer, which the player cannot send: say that instead of "no connection" */
        var ref = backend.noReferrer && !played && channel && channel.headers && channel.headers.referrer;
        setState('error', { code: ref ? 'REFERRER' : code || 'NET', cause: code || 'NET', attempt: tries });
        return;
      }
      var wait = DELAYS[tries++];
      setState('loading', { reconnect: true, attempt: tries, code: code, delay: wait });
      if (!hidden) retryTimer = setTimeout(open, wait);
    }

    /* the system screensaver would cover a film after a few minutes */
    var saverOff = false;
    function saver() {
      var want = rect.w >= 1900 && !paused && (state === 'playing' || state === 'buffering' || state === 'loading');
      if (want === saverOff) return;
      saverOff = want;
      attempt(function () {
        var ac = root.webapis.appcommon, S = ac.AppCommonScreenSaverState;
        ac.setScreenSaver(want ? S.SCREEN_SAVER_OFF : S.SCREEN_SAVER_ON, noop, noop);
      });
    }

    function onVisibility() {
      var h = !!root.document.hidden;
      if (h === hidden) return;
      hidden = h;
      if (h) {
        hiddenAt = Date.now();
        clearTimeout(watchTimer); clearTimeout(stableTimer); clearTimeout(retryTimer); clearTimeout(openTimer);
        watchTimer = stableTimer = retryTimer = openTimer = null;
        /* still opening: nothing to suspend, start again on return */
        if (opened && !((state === 'playing' || state === 'buffering') && attempt(backend.suspend, false))) { gen++; closeBackend(); }
        return;
      }
      if (!channel || state === 'idle' || state === 'error') return;
      var restored = opened && Date.now() - hiddenAt < 15000 && attempt(backend.restore, false);
      if (restored) { if (!paused) watch(STALL_TIMEOUT, 'STALL'); return; }
      if (opened && paused) { attempt(backend.restore, false); return; }
      tries = 0;                            /* after a long sleep a live stream is stale */
      setState('loading');
      open();
    }
    if (root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', onVisibility);

    function onOnline() {
      if (state === 'error' && channel && !hidden) { tries = 0; setState('loading'); open(); }
    }
    if (root.addEventListener) root.addEventListener('online', onOnline);

    self.init = function (host) { attempt(function () { backend.init(host); }); return self; };

    self.play = function (ch, r) {
      if (!ch || !ch.url) return;
      if (r) self.setRect(r);
      gen++;
      clearAll();
      channel = self.channel = ch;
      tries = 0;
      played = false;
      paused = false;
      setState('loading', { channel: ch });
      if (hidden) return;
      /* closing a stream may hold the TV for 100+ ms: let the pressed key paint first */
      var since = Date.now() - lastOpen;
      lastOpen = Date.now();
      openTimer = setTimeout(open, since < ZAP_GAP ? ZAP_GAP : 20);
    };

    self.setRect = function (r) {
      if (!r) return;
      rect = goodRect(r);
      attempt(function () { backend.setRect(rect); });
      saver();
    };

    self.stop = function () {
      gen++;
      clearAll();
      closeBackend();
      channel = self.channel = null;
      paused = false;
      setState('idle');
    };

    self.pause = function () {
      if (paused || (state !== 'playing' && state !== 'buffering')) return false;
      if (attempt(backend.pause, false) === false) return false;
      paused = true;
      clearTimeout(watchTimer);
      saver();
      emit('pause', true);
      return true;
    };
    self.resume = function () {
      if (!paused) return false;
      paused = false;
      emit('pause', false);
      saver();
      if (attempt(backend.resume, false) === false) { tries = 0; setState('loading'); open(); }
      else watch(STALL_TIMEOUT, 'STALL');
      return true;
    };
    self.isPaused = function () { return paused; };
    self.retry = function () { if (channel) self.play(channel); };

    self.on = function (evt, cb) {
      (subs[evt] = subs[evt] || []).push(cb);
      return function () { subs[evt] = subs[evt].filter(function (f) { return f !== cb; }); };
    };
    self.getState = function () { return state; };
    self.getRect = function () { return { x: rect.x, y: rect.y, w: rect.w, h: rect.h }; };
    self.info = function () { return opened && attempt(backend.info) || { width: 0, height: 0 }; };
    self.tracks = function (type) { return opened && attempt(function () { return backend.tracks(type); }) || []; };
    self.setTrack = function (type, index) {
      return !!opened && attempt(function () { return backend.setTrack(type, index); }, false) !== false;
    };
    self.setAspect = function (a) {
      if (a !== 'fit' && a !== 'fill' && a !== 'zoom') return;
      aspect = a;
      attempt(function () { backend.setAspect(a, rect); });
    };
    self.getAspect = function () { return aspect; };
    self.destroy = function () {
      self.stop();
      attempt(backend.destroy);
      if (root.document && root.document.removeEventListener) root.document.removeEventListener('visibilitychange', onVisibility);
      if (root.removeEventListener) root.removeEventListener('online', onOnline);
    };
    /* listeners move to the next player when the app switches kind */
    self._subs = function (v) { if (v) subs = v; return subs; };
  }

  /* ================= Samsung AVPlay ================= */
  function avplayBackend() {
    var av = root.webapis.avplay, el = null, listenerOn = false, silent = true, serial = 0;
    var METHOD = { fit: 'PLAYER_DISPLAY_MODE_LETTER_BOX', fill: 'PLAYER_DISPLAY_MODE_FULL_SCREEN', zoom: 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO' };

    function st() { return attempt(function () { return av.getState(); }, 'NONE'); }
    function can() { var s = st(); return s === 'IDLE' || s === 'READY' || s === 'PLAYING' || s === 'PAUSED'; }
    function active() { var s = st(); return s === 'READY' || s === 'PLAYING' || s === 'PAUSED'; }

    /* Some sets (reported on 2020 and 2022 models) show no picture, only sound, for a letterboxed stream in a rect
       smaller than the screen, without an error. So the preview always uses the full-screen method, which fills its rect; the chosen picture size
       applies to the whole screen. The method that shows a picture in both rects is the one in force while they change. */
    var shape = 'fit', box = null;
    function rect(r) { attempt(function () { av.setDisplayRect(r.x, r.y, r.w, r.h); }); }
    function method(a) { attempt(function () { av.setDisplayMethod(METHOD[a]); }); }
    function place(r) {
      var small = r.w < 1920 || r.h < 1080;
      box = r;
      if (el) px(el, r);
      if (!can()) return;
      if (small) { method('fill'); rect(r); } else { rect(r); method(shape); }
    }
    function setShape(a) { shape = a; if (box) place(box); }
    function code(e) {
      var s = String(e && (e.name || e.message) || e || '');
      if (/NOT_SUPPORTED|NotSupported/i.test(s)) return 'FORMAT';
      if (/INVALID_URI|INVALID_PARAMETER|TypeMismatch|InvalidValues/i.test(s)) return 'BAD_URL';
      if (/NO_SUCH_FILE/.test(s)) return 'NOT_FOUND';
      if (/CONNECTION/.test(s)) return 'NET';
      return 'PLAYER';
    }
    function extra(t) {
      var x = attempt(function () { return typeof t.extra_info === 'string' ? JSON.parse(t.extra_info) : t.extra_info; });
      return x || {};
    }
    function current(type) {
      return (attempt(function () { return av.getCurrentStreamInfo(); }) || []).filter(function (t) { return t.type === type; })[0];
    }
    function close() {
      serial++;
      if (st() !== 'NONE') {
        attempt(function () { av.stop(); });
        attempt(function () { av.close(); });
      }
    }

    return {
      ticks: true,
      noReferrer: true,
      init: function (host) {
        var doc = root.document;
        el = host.querySelector && host.querySelector('object[type="application/avplayer"]');
        if (!el) {
          el = doc.createElement('object');
          el.setAttribute('type', 'application/avplayer');
          host.appendChild(el);
        }
        el.style.position = 'absolute';
      },
      open: function (ch, r, aspect, cb) {
        var started = false, h = ch.headers || {}, me, last = -1;
        close();                             /* the player is one for the whole app */
        me = serial;
        try { av.open(ch.url); } catch (e) { return cb.fail(code(e)); }
        function begin() { started = true; cb.playing(); }
        attempt(function () {
          av.setListener({
            onbufferingstart: function () { cb.buffering(); },
            onbufferingprogress: noop,
            onbufferingcomplete: function () { if (started) cb.playing(); },
            oncurrentplaytime: function (ms) { var moved = ms !== last; last = ms; if (started) cb.tick(moved); },
            onstreamcompleted: function () {
              /* a file has a length and simply ends; a live stream was cut off */
              var d = attempt(function () { return av.getDuration(); }, 0);
              if (d > 0) cb.ended(); else cb.fail('DROP');
            },
            onevent: noop,
            onerror: function (e) { cb.fail(code(e)); },
            ondrmevent: noop,
            onresourceconflicted: function () { cb.fail('BUSY'); },
            onsubtitlechange: function (duration, text) { if (!silent) cb.subtitle({ text: text || '', duration: +duration || 0 }); }
          });
          listenerOn = true;
        });
        shape = aspect;
        place(r);
        /* the next calls are legal in IDLE only */
        attempt(function () { av.setTimeoutForBuffering(10); });
        attempt(function () { av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 2); });
        attempt(function () { av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4); });
        if (h.userAgent) attempt(function () { av.setStreamingProperty('USER_AGENT', h.userAgent); });
        silent = true;
        try {
          av.prepareAsync(function () {
            if (me !== serial) return;       /* a late success of a closed stream must not touch the new one */
            try { av.play(); } catch (e) { return cb.fail(code(e)); }
            attempt(function () { av.setSilentSubtitle(true); });
            begin();
          }, function (e) { if (me === serial) cb.fail(code(e)); });
        } catch (e) { cb.fail(code(e)); }
      },
      close: close,
      setRect: place,
      setAspect: setShape,
      pause: function () { if (st() !== 'PLAYING') return false; av.pause(); return true; },
      resume: function () { if (st() !== 'PAUSED') return false; av.play(); return true; },
      suspend: function () { if (!active()) return false; av.suspend(); return true; },
      restore: function () { av.restore(); return active(); },
      info: function () {
        var x = extra(current('VIDEO'));
        return { width: +(x.Width || x.width) || 0, height: +(x.Height || x.height) || 0, codec: x.fourCC || '', bitrate: +(x.Bit_rate || x.bit_rate) || 0 };
      },
      tracks: function (type) {
        if (!active()) return [];
        var cur = current(type);
        return av.getTotalTrackInfo().filter(function (t) { return t.type === type; }).map(function (t, n) {
          var x = extra(t), lang = String(x.language || x.track_lang || '').trim();
          if (/^(und|unknown|null)$/i.test(lang)) lang = '';
          return {
            index: t.index, lang: lang, label: lang || String(n + 1), channels: +x.channels || 0, codec: x.fourCC || '',
            selected: type === 'TEXT' && silent ? false : !!cur && cur.index === t.index
          };
        });
      },
      setTrack: function (type, index) {
        if (type === 'TEXT') {
          silent = index < 0;
          attempt(function () { av.setSilentSubtitle(silent); });
          if (silent) { return true; }
        }
        av.setSelectTrack(type, index);
        return true;
      },
      destroy: function () {
        close();
        if (listenerOn) attempt(function () { av.setListener({}); });
        if (el && el.parentNode) el.parentNode.removeChild(el);
      }
    };
  }

  /* ================= HTML5 video (desktop, emulator) ================= */
  function html5Backend() {
    var v = null, cb = null, FIT = { fit: 'contain', fill: 'fill', zoom: 'cover' }, wasPlaying = false;
    function mk(tag) { var e = root.document.createElement(tag); e.style.position = 'absolute'; return e; }
    function start() {
      var p = attempt(function () { return v.play(); });
      if (p && p.catch) {
        p.catch(function (e) {
          if (e && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; start(); }
        });
      }
    }
    function listen() {
      v.addEventListener('playing', function () { if (cb) cb.playing(); });
      v.addEventListener('waiting', function () { if (cb) cb.buffering(); });
      v.addEventListener('timeupdate', function () { if (cb && !v.paused && v.currentTime > 0) cb.tick(true); });
      v.addEventListener('ended', function () { if (cb) { if (isFinite(v.duration)) cb.ended(); else cb.fail('DROP'); } });
      v.addEventListener('error', function () {
        if (!cb || !v.getAttribute('src')) return;
        var c = v.error && v.error.code;
        cb.fail(c === 2 ? 'NET' : 'FORMAT');
      });
    }
    return {
      ticks: false,
      noReferrer: true,
      init: function (host) {
        v = mk('video');
        v.setAttribute('playsinline', '');
        v.style.background = '#000';
        host.appendChild(v);
        listen();
      },
      open: function (ch, r, aspect, c) {
        if (!/^https?:/i.test(ch.url)) return c.fail('FORMAT');
        var path = ch.url.replace(/[?#].*$/, '');
        if (/\.m3u8?$/i.test(path) && !v.canPlayType('application/vnd.apple.mpegurl')) return c.fail('FORMAT');
        if (/\.(ts|mpd|flv)$/i.test(path)) return c.fail('FORMAT');
        cb = c;
        px(v, r);
        v.style.objectFit = FIT[aspect];
        v.style.display = 'block';
        v.src = ch.url;
        start();
      },
      close: function () {
        cb = null;
        v.pause();
        v.removeAttribute('src');
        v.load();                            /* really drops the connection */
        v.style.display = 'none';
      },
      setRect: function (r) { if (v) px(v, r); },
      setAspect: function (a) { if (v) v.style.objectFit = FIT[a]; },
      pause: function () { v.pause(); return true; },
      resume: function () { start(); return true; },
      suspend: function () { wasPlaying = !v.paused; v.pause(); return true; },
      restore: function () { if (wasPlaying) start(); return true; },
      info: function () { return { width: v.videoWidth || 0, height: v.videoHeight || 0 }; },
      tracks: function (type) {
        var l = type === 'TEXT' ? v.textTracks : v.audioTracks, out = [], k;
        for (k = 0; l && k < l.length; k++) {
          out.push({ index: k, lang: l[k].language || '', label: l[k].label || l[k].language || String(k + 1), selected: type === 'TEXT' ? l[k].mode === 'showing' : l[k].enabled });
        }
        return out;
      },
      setTrack: function (type, index) {
        var l = type === 'TEXT' ? v.textTracks : v.audioTracks, k;
        for (k = 0; l && k < l.length; k++) {
          if (type === 'TEXT') l[k].mode = k === index ? 'showing' : 'disabled'; else l[k].enabled = k === index;
        }
        return !!l;
      },
      destroy: function () { if (v && v.parentNode) v.parentNode.removeChild(v); }
    };
  }

  /* ================= demo: a drawn picture, no network =================
     "fail" in the address never opens, "drop" breaks off after 4 s, "slow" opens in 3 s. */
  function demoBackend() {
    var W = 480, H = 270, cv = null, g = null, loop = null, timers = [], seed = 0, frame = 0, track = 0, sub = -1, scene = 0;
    var FIT = { fit: 'contain', fill: 'fill', zoom: 'cover' };

    function rnd(n) { var x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }
    function hsl(h, s, l, a) { return 'hsla(' + (h % 360) + ',' + s + '%,' + l + '%,' + (a === undefined ? 1 : a) + ')'; }

    function hills(t, hue) {
      var k, x;
      g.fillStyle = hsl(hue + 40, 85, 72);
      g.beginPath(); g.arc(W * (0.2 + rnd(1) * 0.6), 95 + Math.sin(t / 9) * 8, 28 + rnd(2) * 16, 0, 7); g.fill();
      for (k = 0; k < 4; k++) {
        g.fillStyle = hsl(hue + k * 9, 42 - k * 4, 44 - k * 9);
        g.beginPath(); g.moveTo(0, H);
        for (x = 0; x <= W; x += 24) {
          g.lineTo(x, 135 + k * 32 + Math.sin((x + t * (6 + k * 9)) / (70 - k * 8) + k * 2 + rnd(k)) * (22 - k * 3));
        }
        g.lineTo(W, H); g.fill();
      }
    }
    function city(t, hue) {
      var k, j, x, w, h;
      for (k = 0; k < 14; k++) {
        w = 34 + rnd(k) * 22; h = 60 + rnd(k + 20) * 120;
        x = ((k * 46 - t * 7) % (W + 60) + W + 60) % (W + 60) - 60;
        g.fillStyle = hsl(hue, 34, 15 + rnd(k + 5) * 9);
        g.fillRect(x, H - h, w, h);
        g.fillStyle = hsl(42, 90, 68, 0.85);
        for (j = 0; j < 7; j++) if (rnd(k * 9 + j) > 0.45) g.fillRect(x + 6 + (j % 3) * 9, H - h + 10 + j * 13, 5, 7);
      }
    }
    function pitch(t, hue) {
      var k;
      for (k = 0; k < 9; k++) {
        g.fillStyle = hsl(hue, 38, k % 2 ? 34 : 38);
        g.fillRect((k * 60 - t * 5) % 60 + k * 60 - 60, 70, 60, H);
      }
      g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2;
      g.beginPath(); g.arc(W / 2, 170, 48, 0, 7); g.moveTo(W / 2, 70); g.lineTo(W / 2, H); g.stroke();
      for (k = 0; k < 10; k++) {
        g.fillStyle = k % 2 ? hsl(hue + 180, 70, 70) : '#fff3df';
        g.beginPath(); g.arc(W * rnd(k) + Math.sin(t * 0.7 + k) * 34, 95 + rnd(k + 30) * 150 + Math.cos(t * 0.6 + k * 2) * 14, 5, 0, 7); g.fill();
      }
    }
    function orbs(t, hue) {
      var k;
      for (k = 0; k < 12; k++) {
        g.fillStyle = hsl(hue + k * 14, 65, 60, 0.35);
        g.beginPath();
        g.arc(W / 2 + Math.cos(t * 0.25 + k * 0.9) * (40 + k * 16), H / 2 + Math.sin(t * 0.3 + k * 1.3) * (20 + k * 8), 14 + rnd(k) * 26, 0, 7);
        g.fill();
      }
    }
    var SCENES = [hills, city, pitch, orbs], sky = null;

    function draw() {
      var t = frame++ / 15, hue = Math.floor(rnd(99) * 360);
      if (!sky) {
        sky = g.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, hsl(hue + 220, 45, 20)); sky.addColorStop(1, hsl(hue + 20, 60, 52));
      }
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      SCENES[scene](t, hue);
    }
    function run() { clearInterval(loop); loop = setInterval(draw, 66); }
    function after(ms, fn) { timers.push(setTimeout(fn, ms)); }

    return {
      ticks: false,
      init: function (host) {
        cv = root.document.createElement('canvas');
        cv.width = W; cv.height = H;
        cv.style.position = 'absolute'; cv.style.display = 'none';
        host.appendChild(cv);
        g = cv.getContext('2d', { alpha: false });
      },
      open: function (ch, r, aspect, cb) {
        var k, s = String(ch.id || ch.url);
        seed = 7;
        for (k = 0; k < s.length; k++) seed = (seed * 31 + s.charCodeAt(k)) % 99991;
        scene = seed % SCENES.length; frame = Math.floor(rnd(3) * 900); sky = null; track = 0; sub = -1;
        px(cv, r);
        cv.style.objectFit = FIT[aspect];
        if (/fail/i.test(ch.url)) return after(400, function () { cb.fail('NET'); });
        after(/slow/i.test(ch.url) ? 3000 : 250, function () {
          draw();
          cv.style.display = 'block';
          run();
          cb.playing();
          if (/drop/i.test(ch.url)) after(4000, function () { cb.fail('DROP'); });
        });
      },
      close: function () {
        clearInterval(loop); loop = null;
        timers.forEach(clearTimeout); timers = [];
        cv.style.display = 'none';
      },
      setRect: function (r) { if (cv) px(cv, r); },
      setAspect: function (a) { if (cv) cv.style.objectFit = FIT[a]; },
      pause: function () { clearInterval(loop); return true; },
      resume: function () { run(); return true; },
      suspend: function () { clearInterval(loop); return true; },
      restore: function () { run(); return true; },
      info: function () { return { width: 1920, height: 1080, codec: 'DEMO' }; },
      tracks: function (type) {
        return (type === 'TEXT' ? ['rus'] : ['rus', 'eng']).map(function (l, k) {
          return { index: k, lang: l, label: l, selected: (type === 'TEXT' ? sub : track) === k };
        });
      },
      setTrack: function (type, index) { if (type === 'TEXT') sub = index; else track = index; return true; },
      destroy: function () { if (cv && cv.parentNode) cv.parentNode.removeChild(cv); }
    };
  }

  /* ================= public face ================= */
  var BACKENDS = { avplay: avplayBackend, html5: html5Backend, demo: demoBackend }, current = null;

  function create(kind) {
    if (!kind) kind = root.HB_DEMO ? 'demo' : root.webapis && root.webapis.avplay ? 'avplay' : 'html5';
    var subs = null;
    if (current) { subs = current._subs(); current.destroy(); }
    current = new Session(kind, BACKENDS[kind]);
    if (subs) current._subs(subs);
    return current;
  }

  HB.player = { create: create };
  ['init', 'play', 'setRect', 'stop', 'pause', 'resume', 'isPaused', 'retry', 'on', 'getState', 'getRect', 'info',
    'tracks', 'setTrack', 'setAspect', 'getAspect'].forEach(function (m) {
    HB.player[m] = function () { var p = current || create(); return p[m].apply(p, arguments); };
  });
  Object.defineProperty(HB.player, 'kind', { enumerable: true, get: function () { return (current || create()).kind; } });
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.player;
})(typeof window !== 'undefined' ? window : global);
