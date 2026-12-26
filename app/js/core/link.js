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
 * HB.link.fetchEpg(url, channels) -> Promise<{channelId: [[start,stop,title,desc,category],...]}>
 * HB.link.fetchText(url, {userAgent, referrer}) -> Promise<ArrayBuffer>  raw playlist bytes, for when XHR is refused (CORS)
 *     both reject with Error{code}: 'NO_LINK','NET','TIMEOUT','HTTP_xxx','EMPTY','NOT_M3U','BAD_XML','TOO_BIG'
 * HB.link.available : boolean      HB.link.info : {url,key,ip,port}|null
 */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  var PORT_FIRST = 8899, PORT_LAST = 8909, WAIT_MS = 8000;
  var base = null, info = null, boot = null, lastId = 0;
  var onCommand = null, startPromise = null, running = false;
  var lastAddId = null, lastState = {}, wake = null;

  function fail(code, message) { var e = new Error(message || code); e.code = code; return e; }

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
    try {
      app.launchAppControl(new root.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'),
        id, function () {}, plain);
    } catch (e) { plain(); }
  }

  function probeOne(candidate) {
    return request('GET', candidate + '/tv/info', { timeout: 2000 }).then(function (xhr) {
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
        ready = request('GET', base + '/tv/text?id=' + cmd.id, { binary: true, timeout: 60000 }).then(function (xhr) {
          if (xhr.status === 200) cmd.text = decode(xhr.response);
          else if (xhr.status !== 404) throw fail('NET');
        });
      }
      delete cmd.hasText;
    }
    return ready.then(function () {
      lastId = cmd.id;                     // confirmed to the service by the next poll
      if (cmd.type === 'add' && cmd.source.type === 'text' && !cmd.text) {
        HB.link.report({ status: 'error', code: 'EMPTY', addId: cmd.id });
        return;
      }
      dispatch(cmd);
    });
  }

  function pollOnce() {
    if (!base) return Promise.reject(fail('NO_LINK'));
    return request('GET', base + '/tv/poll?ack=' + encodeURIComponent(boot + ':' + lastId), { timeout: 40000 })
      .then(function (xhr) {
        if (xhr.status !== 200) throw fail('NET');
        var data = JSON.parse(xhr.responseText);
        if (data.boot !== boot) throw fail('RESTARTED');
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
      if (oldBoot !== boot) send(lastState);   // a fresh service knows no playlists yet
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

  function send(state) {
    if (!base) return Promise.resolve(false);
    return request('POST', base + '/tv/state', { body: JSON.stringify(state) })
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
      if (found) { adopt(found); send(lastState); }
      if (!running) { running = true; loop(found ? 0 : 1); }
      return found ? info : null;
    });
    return startPromise;
  }

  function report(state) {
    var out = {}, k;
    for (k in state) if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    if (out.status && out.addId === undefined && lastAddId !== null) out.addId = lastAddId;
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

  function fetchEpg(url, channels) {
    if (!base) return Promise.reject(fail('NO_LINK'));
    var body = JSON.stringify({
      url: url,
      channels: channels.map(function (c) { return { id: c.id, tvgId: c.tvgId || '', name: c.tvgName || c.name || '', alt: c.name || '' }; })
    });
    return request('POST', base + '/tv/epg', { body: body, timeout: 660000 }).then(function (xhr) {
      if (xhr.status !== 200) throw errorFrom(xhr);
      return JSON.parse(xhr.responseText);
    });
  }

  function fetchText(url, opts) {
    if (!base) return Promise.reject(fail('NO_LINK'));
    var q = '?url=' + encodeURIComponent(url);
    if (opts && opts.userAgent) q += '&ua=' + encodeURIComponent(opts.userAgent);
    if (opts && opts.referrer) q += '&ref=' + encodeURIComponent(opts.referrer);
    return request('GET', base + '/tv/fetch' + q, { binary: true, timeout: 130000 }).then(function (xhr) {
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
