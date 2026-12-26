/* Home Box IPTV for Android: the page's side of the bridge. Load it after js/core/*.js and before js/ui or mobile/*.
 *
 * Nothing here runs unless window.HBNative exists (the app, or dev/native-mock.js in a desktop browser).
 *
 * HB.native
 *   .info            {mode:'tv'|'touch', sdk, version, lang, pip:boolean, reader:boolean (TalkBack), fontScale:0.85..1.3, safe:{top,bottom,left,right}} CSS px, kept up to date
 *                    (when fontScale changes the window gets a 'resize' event)
 *   .on(event, cb)   -> function that unsubscribes. Events:
 *       'back'       the system Back. Return true when handled; when nobody does, the app closes (TV: Back goes to the TV UI).
 *       'safe'       {top,bottom,left,right, keyboard} the insets changed (rotation, keyboard height)
 *       'shared'     {text} | {token,name}   a link or a file came from another app. Kept until somebody subscribes.
 *       'file'       {token,name} | {cancelled:true}  answer to pickFile()
 *       'pip'        {active}   small window: the page is hidden by the app, nothing to draw
 *       'key'        {name, down, repeat}   HB.keys names. In touch mode only 'chup'/'chdown' (headset, small window, lock screen).
 *       'orientation' {landscape:boolean}
 *   .readFile(token) -> Promise<ArrayBuffer>    contents of a shared or picked file; a token works once
 *                       Rejects with code 'TOO_BIG' above 60 MB.
 *                       (give the text to HB.store.addPlaylist: HB.native.readText(token) -> Promise<string>)
 *   .pickFile()  .paste() -> string (call it from a tap)  .exit()
 *   .setMode('auto'|'tv'|'touch')   which page to show; the app starts the other page at once and remembers it.
 *                       .info.setting is the present choice, .info.touchscreen says whether there is a touch screen
 *   .orientation('auto'|'landscape'|'portrait')  .immersive(bool)  .keepScreenOn(bool)  .haptic()  .openUrl(url)
 *   .meta({title, subtitle})   what the small window and the lock screen show; the channel name is set by play()
 *
 * HB.player is replaced: same API as on the TV, kind 'android'. 'pause' may also come while a channel is loading (a phone
 * call): resume() tries again. on('notice', {code:'NO_AUDIO'}): no sound can be decoded; native.js shows the toast. The video lies UNDER the page: whatever covers its
 * rectangle must be transparent; rounded corners are painted by the page over it. setRect(rect, ms) may be animated.
 * HB.link is replaced: same API as on the TV. In touch mode start() resolves to null, fetchText and fetchEpg work.
 */
(function (root) {
  'use strict';
  var N = root.HBNative, HB = root.HB = root.HB || {};
  if (!N) return;

  var subs = {}, kept = {}, KEEP = { shared: 1, file: 1 };

  function fail(code) { var e = new Error(code); e.code = code; return e; }
  function parse(s, def) { try { return JSON.parse(s) || def; } catch (e) { return def; } }
  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  function on(evt, cb) {
    (subs[evt] = subs[evt] || []).push(cb);
    var old = kept[evt];
    if (old) { delete kept[evt]; old.forEach(function (d) { setTimeout(function () { cb(d); }, 0); }); }
    return function () { subs[evt] = subs[evt].filter(function (f) { return f !== cb; }); };
  }
  /* the newest listener is asked first; true stops */
  function emit(evt, data) {
    var l = (subs[evt] || []).slice(), i;
    if (!l.length && KEEP[evt]) { (kept[evt] = kept[evt] || []).push(data); return false; }
    for (i = l.length - 1; i >= 0; i--) {
      try { if (l[i](data) === true) return true; } catch (e) { if (root.console) console.error(e); }
    }
    return false;
  }

  /* ---------- one answer to one request ---------- */
  var waiting = {}, lastReq = 0;
  function request(call, signal) {
    var id = 'r' + (++lastReq);
    return new Promise(function (res, rej) {
      var poll = signal ? setInterval(function () {
        if (!signal.cancelled) return;
        N.cancel(id);
        settle(id, { code: 'CANCELLED' });
      }, 50) : 0;
      waiting[id] = { res: res, rej: rej, poll: poll };
      try { call(id); } catch (e) { settle(id, { code: 'NET' }); }
    });
  }
  function settle(id, d) {
    var w = waiting[id];
    if (!w) { if (d.token) N.drop(d.token); return; }   /* came too late: free it */
    delete waiting[id];
    clearInterval(w.poll);
    if (d.ok) w.res(d.token); else w.rej(fail(d.code || 'NET'));
  }
  function dl(token) { return root.location.origin + '/dl/' + encodeURIComponent(token); }

  var MAX_FILE = 60 * 1024 * 1024, big = {};
  function readFile(token) {
    if (big[token]) { delete big[token]; N.drop(token); return Promise.reject(fail('TOO_BIG')); }
    return load(token).then(function (b) {
      if (b.byteLength > MAX_FILE) throw fail('TOO_BIG');
      return b;
    });
  }
  function load(token) {
    return root.fetch(dl(token)).then(function (r) {
      if (!r.ok) throw fail('NET');
      return r.arrayBuffer();
    }, function () { throw fail('NET'); });
  }
  function readText(token) {
    return readFile(token).then(function (b) {
      return HB.store && HB.store._decode ? HB.store._decode(b) : new TextDecoder('utf-8').decode(b);
    });
  }

  /* ---------- keys: the app sends every remote key, the TV page gets ordinary keyboard events ---------- */
  var DOM = {
    ok: 'Enter', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', back: 'XF86Back',
    chup: 'ChannelUp', chdown: 'ChannelDown', list: 'ChannelList', info: 'Info', guide: 'Guide', search: 'Search',
    red: 'ColorF0Red', green: 'ColorF1Green', yellow: 'ColorF2Yellow', blue: 'ColorF3Blue',
    play: 'MediaPlay', pause: 'MediaPause', playpause: 'MediaPlayPause', stop: 'MediaStop'
  };
  function type(k) {
    var key = k.name.indexOf('digit:') === 0 ? k.name.slice(6) : DOM[k.name];
    if (!key) return;
    (root.document.activeElement || root.document.body).dispatchEvent(new KeyboardEvent(k.down ? 'keydown' : 'keyup', {
      key: key, repeat: !!k.repeat, bubbles: true, cancelable: true
    }));
  }

  /* ---------- player ---------- */
  var P = { subs: {}, state: 'idle', gen: Date.now() % 1e9 * 1000, rect: { x: 0, y: 0, w: 1920, h: 1080 }, aspect: 'fit', paused: false, w: 0, h: 0, ch: null };
  function pOn(evt, cb) {
    (P.subs[evt] = P.subs[evt] || []).push(cb);
    return function () { P.subs[evt] = P.subs[evt].filter(function (f) { return f !== cb; }); };
  }
  /* the toast of whichever page is shown */
  function say(key) {
    var show = HB.m && HB.m.toast || HB.ui && HB.ui.toast;
    if (show) show(HB.i18n.t(key), null, 5000);
  }
  function pEmit(evt, a, b) {
    (P.subs[evt] || []).slice().forEach(function (f) { try { f(a, b); } catch (e) { if (root.console) console.error(e); } });
  }
  function pPaused(v) { if (P.paused !== v) { P.paused = v; pEmit('pause', v); } }
  /* the page may be scaled (TV) or zoomed: the app turns these into device pixels by its own width */
  function rectJson(r, ms) {
    return JSON.stringify({ x: r.x, y: r.y, w: r.w, h: r.h, radius: r.radius || 0, ms: ms || 0, vw: root.innerWidth });
  }
  function setRect(r, ms) {
    if (!r) return;
    P.rect = { x: +r.x || 0, y: +r.y || 0, w: Math.max(1, +r.w || 1), h: Math.max(1, +r.h || 1), radius: +r.radius || 0 };
    N.setRect(rectJson(P.rect, ms));
  }
  function playerEvent(e) {
    if (e.gen !== P.gen) return;                       /* about a channel that has been left already */
    if (e.state === 'pause') return pPaused(!!e.paused);
    if (e.state === 'notice') {
      if (e.code === 'NO_AUDIO' && P.noAudio !== P.ch.id) { P.noAudio = P.ch.id; say('noAudio'); }   /* once, not after every reconnect */
      return pEmit('notice', { code: e.code });
    }
    if (e.state === 'subtitle') return pEmit('subtitle', { text: e.text || '', duration: 0 });
    if (e.w) { P.w = e.w; P.h = e.h; }
    if (e.state === 'size') return;
    var info = {};
    if (e.state === 'ended') { P.state = 'idle'; info.ended = true; }
    else {
      P.state = e.state;
      if (e.code) { info.code = e.code; info.cause = e.code; }
      if (e.attempt) info.attempt = e.attempt;
      if (e.state === 'loading' && e.attempt) { info.reconnect = true; info.delay = e.delay; }
    }
    pEmit('state', P.state, info);
  }
  var player = {
    init: function (host) {
      /* the page must not paint over the video */
      if (host && host.style) host.style.setProperty('background', 'transparent', 'important');
      return player;
    },
    play: function (ch, r) {
      if (!ch || !ch.url) return;
      if (r) P.rect = { x: r.x, y: r.y, w: r.w, h: r.h, radius: r.radius || 0 };
      P.gen++;
      P.ch = player.channel = ch;
      P.w = P.h = 0;
      P.paused = false;
      P.state = 'loading';
      N.play(JSON.stringify({ gen: P.gen, id: ch.id, name: ch.name || '', url: ch.url, headers: ch.headers || {}, rect: parse(rectJson(P.rect)) }));
      pEmit('state', 'loading', { channel: ch });
    },
    setRect: setRect,
    stop: function () {
      P.gen++;
      P.ch = player.channel = null;
      P.paused = false;
      N.stop();
      if (P.state !== 'idle') { P.state = 'idle'; pEmit('state', 'idle', {}); }
    },
    pause: function () {
      if (P.paused || (P.state !== 'playing' && P.state !== 'buffering')) return false;
      N.pause();
      pPaused(true);
      return true;
    },
    resume: function () { if (!P.paused) return false; N.resume(); pPaused(false); return true; },
    isPaused: function () { return P.paused; },
    retry: function () { if (P.ch) player.play(P.ch); },
    on: pOn,
    getState: function () { return P.state; },
    getRect: function () { return { x: P.rect.x, y: P.rect.y, w: P.rect.w, h: P.rect.h }; },
    info: function () { return { width: P.w, height: P.h }; },
    tracks: function (t) { return P.ch ? parse(N.tracks(), []).filter(function (x) { return x.type === t; }) : []; },
    setTrack: function (t, i) { return P.ch ? N.setTrack(t, i) !== false : false; },
    setAspect: function (a) { if (/^(fit|fill|zoom)$/.test(a)) { P.aspect = a; N.aspect(a); } },
    getAspect: function () { return P.aspect; },
    create: function () { return player; },
    kind: 'android', channel: null
  };
  HB.player = player;

  /* ---------- HB.link: downloads, guide, and on a TV the page for the phone ---------- */
  var L = { cb: null, info: null, last: 0, lastAdd: null, start: null, came: null, state: {} };
  var tv = false;

  function savedBefore(cmd) {
    return HB.store.playlists().filter(function (p) {
      return p.source && p.source.type === 'text' && p.addedAt >= cmd.at && p.count > 0;
    })[0] || null;
  }
  /* The app repeats a command until linkAck (the page may have been restarted), so each id is worked on once. */
  var queue = Promise.resolve();
  function command(cmd) {
    queue = queue.then(function () {
      if (cmd.id !== undefined && cmd.id <= L.last) return null;
      var add = cmd.type === 'add', text = add && cmd.token ? readText(cmd.token) : Promise.resolve(cmd.text);
      if (add) L.lastAdd = cmd.id;
      return text.catch(function () { return ''; }).then(function (s) {
        if (add && cmd.token) cmd.text = s;
        delete cmd.token;
        var had = add && cmd.again && cmd.source.type === 'text' && savedBefore(cmd);
        if (cmd.id !== undefined) { L.last = cmd.id; N.linkAck(cmd.id); }
        if (had) return report({ status: 'ok', count: had.count, addId: cmd.id, playlists: HB.store.playlists() });
        if (add && cmd.source.type === 'text' && !cmd.text) return report({ status: 'error', code: 'EMPTY', addId: cmd.id });
        if (L.cb) { var r = L.cb(cmd); if (r && r.catch) r.catch(function () {}); }
        return null;
      });
    }).catch(function (e) { if (root.console) console.error(e); });
  }
  function linkEvent(d) {
    if (d.cmd) return command(d.cmd);
    var next = d.url ? { url: d.url, key: d.key, ip: d.ip, port: d.port } : null;
    var changed = next && L.info && next.url !== L.info.url, late = next && !L.info && !L.came;
    if (next) L.info = HB.link.info = next;
    if (L.came) { L.came(next); L.came = null; }
    else if ((changed || late) && L.cb) L.cb({ type: 'link', info: next });
  }
  function start(cb) {
    if (cb) L.cb = cb;
    if (!tv) return Promise.resolve(null);
    if (L.info) return Promise.resolve(L.info);
    if (L.start) return L.start;
    L.start = new Promise(function (res) {
      var t = setTimeout(function () { if (L.came) { L.came = null; L.start = null; res(null); } }, 8000);
      L.came = function (i) { clearTimeout(t); if (!i) L.start = null; res(i); };
    });
    if (HB.store && HB.store.on && !L.watch) {
      L.watch = HB.store.on('playlists', function () { report({ playlists: HB.store.playlists() }); });
    }
    N.linkStart();
    return L.start;
  }
  function report(state) {
    if (!tv) return Promise.resolve(false);
    var out = Object.assign({}, state);
    if (out.status && out.addId === undefined && L.lastAdd !== null) out.addId = L.lastAdd;
    if (out.playlists) {
      out.playlists = out.playlists.map(function (p) {
        return { id: p.id, name: p.name, count: p.count, updatedAt: p.updatedAt, source: p.source };
      });
    }
    N.linkReport(JSON.stringify(out));
    return Promise.resolve(true);
  }

  function fetchText(url, o) {
    return request(function (id) { N.fetchText(id, url, JSON.stringify({ userAgent: o && o.userAgent, referrer: o && o.referrer })); }, o && o.signal)
      .then(load);
  }

  /* NDJSON of the guide: {"m":{id:key}}, {"k":key,"p":[...]}, {"end":1,"from","to"}; read in slices of a few ms */
  function GuideReader() {
    var decoder = new TextDecoder('utf-8'), rest = '', ended = false;
    var out = { map: Object.create(null), shows: Object.create(null), from: 0, to: 0 };
    function line(s) {
      if (!s) return;
      var o = JSON.parse(s), id;
      if (o.m) for (id in o.m) out.map[id] = o.m[id];
      else if (o.k !== undefined) out.shows[o.k] = o.p;
      else if (o.end) { ended = true; out.from = o.from; out.to = o.to; }
    }
    this.add = async function (bytes) {
      var until = performance.now() + 4, at, i, lines;
      for (at = 0; at < bytes.length; at += 8192) {
        lines = (rest + decoder.decode(bytes.subarray(at, at + 8192), { stream: true })).split('\n');
        rest = lines.pop();
        for (i = 0; i < lines.length; i++) {
          if (performance.now() >= until) { await pause(); until = performance.now() + 4; }
          line(lines[i]);
        }
      }
    };
    this.finish = function () { if (!ended) throw fail('NET'); return out; };
  }

  async function fetchEpg(url, channels) {
    var list = N.postOpen(), i, token, res, reader, part, guide = new GuideReader();
    for (i = 0; i < channels.length; i += 500) {
      /* one JSON object per line */
      N.postAppend(list, channels.slice(i, i + 500).map(function (c) {
        var o = { id: c.id, name: c.tvgName || c.name || '' };
        if (c.tvgId) o.tvgId = c.tvgId;
        if (c.name && c.name !== o.name) o.alt = c.name;
        return JSON.stringify(o);
      }).join('\n') + '\n');
      await pause();
    }
    token = await request(function (id) { N.fetchEpg(id, url, list); });
    try {
      res = await root.fetch(dl(token));
      if (!res.ok) throw fail('NET');
      if (!res.body || !res.body.getReader) await guide.add(new Uint8Array(await res.arrayBuffer()));
      else {
        reader = res.body.getReader();
        while (!(part = await reader.read()).done) await guide.add(part.value);
      }
    } catch (e) { throw e.code && typeof e.code === 'string' ? e : fail('NET'); }
    return guide.finish();
  }

  /* direct: the page itself may not read other sites, every download goes through the app */
  HB.link = { start: start, report: report, fetchText: fetchText, fetchEpg: fetchEpg, available: true, direct: true, info: null };

  /* ---------- the face for the app and for the UI ---------- */
  var info = parse(N.info(), {});
  info.safe = info.safe || { top: 0, bottom: 0, left: 0, right: 0 };
  tv = info.mode === 'tv';

  function receive(evt, d) {
    if (typeof d === 'string') d = parse(d, {});
    d = d || {};
    if (evt === 'player') return playerEvent(d);
    if (evt === 'net' || evt === 'epg') return settle(d.reqId, d);
    if (evt === 'link') return linkEvent(d);
    if (evt === 'font') { info.fontScale = d.fontScale; root.dispatchEvent(new Event('resize')); return null; }
    if (evt === 'reader') { info.reader = !!d.reader; return null; }
    if (evt === 'safe') info.safe = { top: d.top, bottom: d.bottom, left: d.left, right: d.right };
    if (evt === 'key' && !emit('key', d)) { if (tv) type(d); return null; }
    if (evt === 'key') return null;
    if (evt === 'back') {
      if (emit('back', d)) return null;
      if (tv) { type({ name: 'back', down: true }); type({ name: 'back', down: false }); } else N.exit();
      return null;
    }
    if (d.token && d.size > MAX_FILE) big[d.token] = 1;
    emit(evt, d);
    return null;
  }

  HB.native = {
    info: info, on: on, _emit: receive, readFile: readFile, readText: readText,
    exit: function () { N.exit(); },
    setMode: function (m) { N.setMode(m); },
    pickFile: function () { N.pickFile(); },
    paste: function () { return N.paste() || ''; },
    orientation: function (o) { N.orientation(o); },
    immersive: function (b) { N.immersive(!!b); },
    keepScreenOn: function (b) { N.keepScreenOn(!!b); },
    haptic: function () { N.haptic(); },
    openUrl: function (u) { N.openUrl(String(u)); },
    meta: function (m) { N.meta(JSON.stringify(m || {})); }
  };

  /* The TV page closes through HB.ui.onExit; it is told that the page is ready when everything has been built. */
  function ready() {
    if (tv && HB.ui && !HB.ui.onExit) HB.ui.onExit = HB.native.exit;
    N.ready();
  }
  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', ready); else setTimeout(ready, 0);
})(window);
