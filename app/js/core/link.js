/* HB.link: TV-side client of the on-TV service (app/service/service.js).
 *
 * HB.link.start(onCommand) -> Promise<{url,key,ip,port}|null>
 *     Launches the Tizen service, waits up to 8 s, then long-polls for ever. null = no service now; it keeps
 *     trying quietly and sends {type:'link', info} when the service appears or its address/key changes
 *     (redraw the QR then).
 *   onCommand(cmd) gets:
 *     {type:'phone'}                                     a phone opened the page with a valid code
 *     {type:'add', id, name, source:{type:'url',url}|{type:'text'}, epgUrl?, text?}
 *                                                        pass as is to HB.store.addPlaylist(cmd)
 *     {type:'remove', playlistId}   {type:'rename', playlistId, name}
 *     {type:'link', info}
 * HB.link.report(state)   state: {status:'waiting'|'loading'|'ok'|'error', count?, code?, playlists?:[Playlist]}
 *     All fields optional; a report without `status` only updates the playlist list. `addId` (= cmd.id) is optional,
 *     the last add is assumed. URLs in playlists are reduced to a host name before a phone sees them.
 * HB.link.fetchEpg(url, channels) -> Promise<{map:{channelId:key}, shows:{key:[[start,stop,title,desc,category],...]}, from, to}>
 *     Channels that share a guide share a key. Read in slices of a few ms, the UI stays smooth.
 * HB.link.fetchText(url, {userAgent, referrer}) -> Promise<ArrayBuffer>  raw playlist bytes, for when XHR is refused (CORS)
 *     both reject with Error{code}: 'NO_LINK','NET','TIMEOUT','HTTP_xxx','EMPTY','NOT_M3U','BAD_XML','TOO_BIG'
 *     An add cut off by a restart of this app comes once more with the same id. `error` with code 'CANCELLED' = the
 *     person at the TV stopped the loading.
 * HB.link.available : boolean      HB.link.info : {url,key,ip,port}|null
 */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  var PORT_FIRST = 8899, PORT_LAST = 8909, WAIT_MS = 8000;
  var base = null, info = null, boot = null, lastId = 0;
  var onCommand = null, startPromise = null, running = false;
  var lastAddId = null, lastState = {}, results = [], wake = null;
  var appId = random(16), token = null;

  function fail(code, message) { var e = new Error(message || code); e.code = code; return e; }

  function random(bytes) {
    var a = new Uint8Array(bytes);
    root.crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (n) { return ('0' + n.toString(16)).slice(-2); }).join('');
  }

  /* The secret for the service (see takeToken in service.js). It is kept, so that the next start of the app knows the
   * service that is still running. Where it cannot be kept there is none, and the service does not ask for it. */
  function secret() {
    if (token !== null) return token;
    token = '';
    if (!isTizen() || typeof root.tizen.ApplicationControlData !== 'function') return token;
    try {
      var kept = root.localStorage.getItem('homebox.token');
      if (!/^hb1-[0-9a-f]{32}$/.test(kept || '')) {
        kept = 'hb1-' + random(16);
        root.localStorage.setItem('homebox.token', kept);
      }
      if (root.localStorage.getItem('homebox.token') === kept) token = kept;
    } catch (e) { /* no storage */ }
    return token;
  }

  function tv(host, path) {
    var t = secret();
    return host + path + (t ? (path.indexOf('?') < 0 ? '?' : '&') + 't=' + t : '');
  }

  function isTizen() { return !!(root.tizen && root.tizen.application); }

  function lanIp() {
    try { return root.webapis.network.getIp() || null; } catch (e) { return null; }
  }

  function request(method, url, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      if (opts.binary) xhr.responseType = 'arraybuffer';
      xhr.timeout = opts.timeout || 5000;
      xhr.onload = function () { resolve(xhr); };
      xhr.onerror = function () { reject(fail('NET')); };
      xhr.ontimeout = function () { reject(fail('TIMEOUT')); };
      // text/plain keeps this a "simple" request: no CORS preflight.
      if (opts.body !== undefined) xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
      xhr.send(opts.body === undefined ? null : opts.body);
    });
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      var t = setTimeout(done, ms);
      function done() { clearTimeout(t); if (wake === done) wake = null; resolve(); }
      wake = done;
    });
  }

  // ---- finding and launching the service

  function launch() {
    if (!isTizen()) return;
    var app = root.tizen.application, id;
    try { id = app.getCurrentApplication().appInfo.packageId + '.Service'; } catch (e) { return; }
    function plain() { try { app.launch(id, function () {}, function () {}); } catch (e) { /* no service on this set */ } }
    function control(data, failed) {
      var op = 'http://tizen.org/appcontrol/operation/service', T = root.tizen;
      try {
        app.launchAppControl(data ? new T.ApplicationControl(op, null, null, null, data) : new T.ApplicationControl(op),
          id, function () {}, failed);
      } catch (e) { failed(); }
    }
    function simple() { control(null, plain); }
    var data = null;
    try { if (secret()) data = [new root.tizen.ApplicationControlData('homebox.token', [secret()])]; } catch (e) { /* without */ }
    if (data) control(data, simple); else simple();
  }

  function probeOne(candidate) {
    return request('GET', tv(candidate, '/tv/info'), { timeout: 2000 }).then(function (xhr) {
      var data = xhr.status === 200 ? JSON.parse(xhr.responseText) : null;
      if (!data || data.app !== 'homebox') throw fail('NET');
      return { base: candidate, data: data };
    });
  }

  function firstOf(promises) {
    return new Promise(function (resolve) {
      var left = promises.length;
      promises.forEach(function (p) {
        p.then(resolve, function () { left -= 1; if (!left) resolve(null); });
      });
    });
  }

  // Loopback first. Some 2025 sets do not let apps reach 127.0.0.1, so the TV's own LAN address is tried as well.
  function probe(allPorts) {
    var hosts = ['127.0.0.1'], ip = isTizen() ? lanIp() : null, list = [];
    if (ip && ip !== '127.0.0.1') hosts.push(ip);
    var first = root.HB_LINK_PORT || PORT_FIRST;
    var last = allPorts && !root.HB_LINK_PORT ? PORT_LAST : first;
    hosts.forEach(function (h) {
      for (var p = first; p <= last; p += 1) list.push('http://' + h + ':' + p);
    });
    if (base && list.indexOf(base) < 0) list.push(base);
    return firstOf(list.map(probeOne));
  }

  function adopt(found) {
    var data = found.data, ip = lanIp() || data.ip, before = info;
    base = found.base;
    if (data.boot !== boot) { boot = data.boot; lastId = 0; }
    info = { url: 'http://' + ip + ':' + data.port + '/?k=' + data.key, key: data.key, ip: ip, port: data.port };
    HB.link.info = info;
    HB.link.available = true;
    return !before || before.url !== info.url;
  }

  function connect() {
    var until = Date.now() + WAIT_MS, round = 0;
    function attempt() {
      return probe(round > 0).then(function (found) {
        if (found) return found;
        if (round === 0) launch();
        round += 1;
        if (Date.now() >= until) return null;
        return new Promise(function (r) { setTimeout(r, 350); }).then(attempt);
      });
    }
    return attempt();
  }

  // ---- commands

  function dispatch(cmd) {
    if (!onCommand) return;
    try {
      var r = onCommand(cmd);
      if (r && typeof r.catch === 'function') r.catch(function (e) { setTimeout(function () { throw e; }); });
    } catch (e) { setTimeout(function () { throw e; }); }
  }

  function decode(buffer) { return new TextDecoder('utf-8').decode(buffer); }

  function handle(cmd) {
    if (cmd.id <= lastId) return Promise.resolve();
    var ready = Promise.resolve();
    if (cmd.type === 'add') {
      lastAddId = cmd.id;
      if (cmd.hasText) {
        ready = request('GET', tv(base, '/tv/text?id=' + cmd.id), { binary: true, timeout: 60000 }).then(function (xhr) {
          if (xhr.status === 200) cmd.text = decode(xhr.response);
          else if (xhr.status !== 404) throw fail('NET');
        });
      }
      delete cmd.hasText;
    }
    return ready.then(function () {
      var had = cmd.type === 'add' && cmd.again && savedBefore(cmd);
      lastId = cmd.id;                     // confirmed to the service by the next poll
      if (had) { report({ status: 'ok', count: had.count, addId: cmd.id, playlists: HB.store.playlists() }); return; }
      if (cmd.type === 'add' && cmd.source.type === 'text' && !cmd.text) {
        HB.link.report({ status: 'error', code: 'EMPTY', addId: cmd.id });
        return;
      }
      dispatch(cmd);
    });
  }

  // A repeated file that the previous run of the app managed to save. (For a link the store updates the same playlist.)
  function savedBefore(cmd) {
    if (cmd.source.type !== 'text' || !HB.store || !HB.store.playlists) return null;
    return HB.store.playlists().filter(function (p) {
      return p.source && p.source.type === 'text' && p.addedAt >= cmd.at && p.count > 0;
    })[0] || null;
  }

  // Too many wrong codes: the service has made a new one, the QR code on the screen must follow.
  function newKey(key) {
    info = { url: 'http://' + info.ip + ':' + info.port + '/?k=' + key, key: key, ip: info.ip, port: info.port };
    HB.link.info = info;
    dispatch({ type: 'link', info: info });
  }

  function pollOnce() {
    if (!base) return Promise.reject(fail('NO_LINK'));
    return request('GET', tv(base, '/tv/poll?app=' + appId + '&ack=' + encodeURIComponent(boot + ':' + lastId)), { timeout: 40000 })
      .then(function (xhr) {
        if (xhr.status !== 200) throw fail('NET');
        var data = JSON.parse(xhr.responseText);
        if (data.boot !== boot) throw fail('RESTARTED');
        if (data.key && data.key !== info.key) newKey(data.key);
        return data.commands.reduce(function (p, cmd) {
          return p.then(function () { return handle(cmd); });
        }, Promise.resolve());
      });
  }

  function reconnect() {
    return connect().then(function (found) {
      if (!found) { HB.link.available = false; return false; }
      var oldBoot = boot;
      if (adopt(found)) dispatch({ type: 'link', info: info });
      if (oldBoot !== boot) sendAll();         // a fresh service knows no playlists yet
      return true;
    });
  }

  function loop(failures) {
    pollOnce().then(function () { loop(0); }, function (err) {
      var n = failures + 1;
      if (n === 1 && err.code !== 'RESTARTED') return sleep(700).then(function () { loop(n); });
      return reconnect().then(function (ok) {
        if (ok) return loop(0);
        return sleep(root.document && root.document.hidden ? 60000 : Math.min(8000, 1000 * n)).then(function () { loop(n); });
      });
    });
  }

  function sendAll() {
    results.forEach(send);                 // a phone may still wait for one of these
    return send(lastState);
  }

  function send(state) {
    if (!base) return Promise.resolve(false);
    return request('POST', tv(base, '/tv/state'), { body: JSON.stringify(state) })
      .then(function (xhr) { return xhr.status === 200; }, function () { return false; });
  }

  // The phone's list follows the store whatever screen is open.
  var watching = false;
  function watchStore() {
    if (watching || !HB.store || typeof HB.store.on !== 'function') return;
    watching = true;
    function tell() { report({ playlists: HB.store.playlists() }); }
    HB.store.on('playlists', tell);
    tell();
  }

  // ---- public

  function start(cb) {
    if (cb) onCommand = cb;
    watchStore();
    if (startPromise) return startPromise.then(function () { return HB.link.available ? info : null; });
    startPromise = connect().then(function (found) {
      if (found) { adopt(found); sendAll(); }
      if (!running) { running = true; loop(found ? 0 : 1); }
      return found ? info : null;
    });
    return startPromise;
  }

  function report(state) {
    var out = {}, k;
    for (k in state) if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    if (out.status && out.addId === undefined && lastAddId !== null) out.addId = lastAddId;
    if (out.status && out.addId) {
      results = results.filter(function (r) { return r.addId !== out.addId; }).slice(-4);
      results.push({ status: out.status, count: out.count, code: out.code, addId: out.addId });
    }
    if (out.playlists) {
      out.playlists = out.playlists.map(function (p) {
        return { id: p.id, name: p.name, count: p.count, updatedAt: p.updatedAt, source: p.source };
      });
      lastState = { playlists: out.playlists };
    }
    return send(out);
  }

  function errorFrom(xhr, binary) {
    var code = 'NET';
    try { code = JSON.parse(binary ? decode(xhr.response) : xhr.responseText).code || code; } catch (e) { /* keep NET */ }
    return fail(code);
  }

  var SLICE_MS = 4;

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  /* NDJSON from the service: {"m":{id:key}}..., {"k":key,"p":[...]}..., {"end":1,"from","to"}.
   * Everything is done piece by piece, even turning bytes into text: 12 MB at once would stop the UI of a TV. */
  function GuideReader() {
    var decoder = new TextDecoder('utf-8'), rest = '';
    var out = { map: Object.create(null), shows: Object.create(null), from: 0, to: 0 }, ended = false;
    function line(text) {
      if (!text) return;
      var o = JSON.parse(text), id;
      if (o.m) for (id in o.m) out.map[id] = o.m[id];
      else if (o.k !== undefined) out.shows[o.k] = o.p;
      else if (o.end) { ended = true; out.from = o.from; out.to = o.to; }
    }
    this.add = async function (bytes) {
      var until = performance.now() + SLICE_MS, at, i, lines;
      for (at = 0; at < bytes.length; at += 8192) {
        lines = (rest + decoder.decode(bytes.subarray(at, at + 8192), { stream: true })).split('\n');
        rest = lines.pop();
        for (i = 0; i <= lines.length; i += 1) {
          if (performance.now() >= until) { await pause(); until = performance.now() + SLICE_MS; }
          if (i < lines.length) line(lines[i]);
        }
      }
    };
    this.finish = function () {
      if (!ended) throw fail('NET');       // cut off on the way
      return out;
    };
  }

  // Up to `ms`, whatever happens to the promise afterwards.
  function within(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(fail('TIMEOUT')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  async function guideBody(url, channels) {
    var encoder = new TextEncoder(), parts = [], size = 0, i, all;
    function add(text) { var b = encoder.encode(text); parts.push(b); size += b.length; }
    add('{"url":' + JSON.stringify(url) + ',"channels":[');
    for (i = 0; i < channels.length; i += 250) {
      add((i ? ',' : '') + JSON.stringify(channels.slice(i, i + 250).map(function (c) {
        var o = { id: c.id, name: c.tvgName || c.name || '' };
        if (c.tvgId) o.tvgId = c.tvgId;
        if (c.name && c.name !== o.name) o.alt = c.name;
        return o;
      })).slice(1, -1));
      if (i % 500 === 250) await pause();
    }
    add(']}');
    all = new Uint8Array(size);
    size = 0;
    parts.forEach(function (b) { all.set(b, size); size += b.length; });
    return all.buffer;
  }

  async function fetchEpg(url, channels) {
    if (!base) throw fail('NO_LINK');
    var body = await guideBody(url, channels), address = tv(base, '/tv/epg'), guide = new GuideReader();
    if (typeof root.fetch !== 'function' || !root.ReadableStream) {      // Chromium 56 has both
      var xhr = await request('POST', address, { body: body, binary: true, timeout: 660000 });
      if (xhr.status !== 200) throw errorFrom(xhr, true);
      await guide.add(new Uint8Array(xhr.response));
      return guide.finish();
    }
    // fetch, not XHR: the answer comes in small pieces instead of one 12 MB block
    var reader = null, part;
    try {
      var res = await within(root.fetch(address, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: body }), 660000);
      if (res.status !== 200) {
        var code = 'NET';
        try { code = (await within(res.json(), 10000)).code || code; } catch (e) { /* keep NET */ }
        throw fail(code);
      }
      reader = res.body.getReader();
      while (!(part = await within(reader.read(), 60000)).done) await guide.add(part.value);
      return guide.finish();
    } catch (e) {
      if (reader) reader.cancel().catch(function () {});
      throw e.code && typeof e.code === 'string' ? e : fail('NET');
    }
  }

  function fetchText(url, opts) {
    if (!base) return Promise.reject(fail('NO_LINK'));
    var q = '?url=' + encodeURIComponent(url);
    if (opts && opts.userAgent) q += '&ua=' + encodeURIComponent(opts.userAgent);
    if (opts && opts.referrer) q += '&ref=' + encodeURIComponent(opts.referrer);
    return request('GET', tv(base, '/tv/fetch' + q), { binary: true, timeout: 130000 }).then(function (xhr) {
      if (xhr.status !== 200) throw errorFrom(xhr, true);
      return xhr.response;
    });
  }

  if (root.document) {
    root.document.addEventListener('visibilitychange', function () {
      if (!root.document.hidden && wake) wake();
    });
  }

  HB.link = {
    start: start, report: report, fetchEpg: fetchEpg, fetchText: fetchText, available: false, info: null
  };
})(typeof window !== 'undefined' ? window : this);
