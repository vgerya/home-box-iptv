/* Home Box IPTV: playlists, favourites, recents, settings.
   Small things live in localStorage (synchronous, survives a power cut), channels and guide in IndexedDB
   as chunks of JSON text, so reading 20 000 channels never blocks for long. Both fall back to memory. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var CHUNK = 250, DB = 'homebox', OS = 'kv', IDLE_MS = 20000, TOTAL_MS = 240000, MAX_BYTES = 80 * 1024 * 1024;

  function err(code, m) { var e = new Error(m || code); e.code = code; return e; }
  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  /* ---------- events ---------- */
  var subs = {};
  function on(evt, cb) {
    (subs[evt] = subs[evt] || []).push(cb);
    return function () { subs[evt] = subs[evt].filter(function (f) { return f !== cb; }); };
  }
  function emit(evt, data) {
    (subs[evt] || []).slice().forEach(function (f) {
      try { f(data); } catch (e) { if (root.console) console.error(e); }
    });
  }

  /* ---------- localStorage with a memory twin ---------- */
  var mem = {};
  function lsGet(key, ok, def) {
    if (key in mem) return mem[key];
    var v;
    try { v = JSON.parse(root.localStorage.getItem(key)); } catch (e) { v = null; }
    if (!ok(v)) v = def;
    mem[key] = v;
    return v;
  }
  function lsSet(key, v) {
    mem[key] = v;
    try { root.localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function strings(v) { return v.filter(function (x) { return typeof x === 'string' && x; }); }

  /* ---------- IndexedDB key-value; every call has a deadline ---------- */
  var db = null, dbMem = new Map();

  function deadline(p, ms) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(err('DB_TIMEOUT')); }, ms);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }

  function openDb() {
    var late = false;
    return deadline(new Promise(function (res, rej) {
      var rq = root.indexedDB.open(DB, 1);
      rq.onupgradeneeded = function () {
        if (!rq.result.objectStoreNames.contains(OS)) rq.result.createObjectStore(OS);
      };
      rq.onsuccess = function () { if (late) rq.result.close(); else res(rq.result); };
      rq.onerror = function () { rej(rq.error || err('DB')); };
    }), 4000).then(function (d) {
      db = d;
      d.onversionchange = d.onclose = function () { try { d.close(); } catch (e) { /* gone */ } if (db === d) db = null; };
    }, function (e) { late = true; db = null; throw e; });
  }

  function tx(mode, fn) {
    if (!db) return Promise.reject(err('DB'));
    return deadline(new Promise(function (res, rej) {
      var t = db.transaction(OS, mode), rq = fn(t.objectStore(OS));
      t.oncomplete = function () { res(rq && rq.result); };
      t.onerror = t.onabort = function () { rej(t.error || err('DB')); };
    }), 15000);
  }

  function range(prefix) { return root.IDBKeyRange.bound(prefix, prefix + '\uffff'); }

  /* kv.write saves a list of values under prefix, one short transaction each; memory takes over when the database fails */
  var kv = {
    write: async function (prefix, chunks) {
      var i;
      try {
        for (i = 0; i < chunks.length; i++) {
          await tx('readwrite', put(prefix + five(i), chunks[i]));
        }
        dbMem.delete(prefix);
        return true;
      } catch (e) {
        dbMem.set(prefix, chunks);
        if (db) kv.erase(prefix, true);
        return false;
      }
    },
    /* Calls fn(value, n) in order; false stops. Never the whole cache in one piece: that froze the TV for 400 ms.
       The next pieces are being read while fn works on the present ones. */
    each: async function (prefix, batch, fn) {
      var list = dbMem.get(prefix), i, n = 0, t = Date.now(), next = null, part;
      function ask(from) {
        var p = tx('readonly', function (s) { return s.getAll(root.IDBKeyRange.bound(prefix + five(from), prefix + five(from + batch - 1))); });
        p.catch(noop);
        return p;
      }
      if (!list) next = ask(0);
      do {
        part = list || await next;
        if (!list && part.length === batch) next = ask(n + batch);
        for (i = 0; i < part.length; i++) {
          if (Date.now() - t > 6) { await pause(); t = Date.now(); }
          if (fn(part[i], n++) === false) return;
        }
      } while (!list && part.length === batch);
    },
    erase: function (prefix, keepMem) {
      if (!keepMem) dbMem.delete(prefix);
      return tx('readwrite', function (s) { return s.delete(range(prefix)); }).then(noop, noop);
    }
  };
  function five(i) { return ('0000' + i).slice(-5); }
  function put(k, v) { return function (s) { return s.put(v, k); }; }
  function noop() {}

  /* ---------- playlists ---------- */
  var META = 'hb.playlists', ACTIVE = 'hb.active', FAV = 'hb.favorites', REC = 'hb.recent', SET = 'hb.settings';
  var metas = [], active = null, loaded = null, activeGen = 0, writing = {}, ready = null;

  function pub(m) {
    return {
      id: m.id, name: m.name, source: { type: m.source.type, url: m.source.url }, epgUrl: m.epgUrl || '',
      addedAt: m.addedAt, updatedAt: m.updatedAt, count: m.memVer ? m.memCount : m.count
    };
  }
  function find(id) { return metas.filter(function (m) { return m.id === id; })[0] || null; }
  /* memVer/memCount describe a copy that exists only in memory: never written down */
  function saveMetas() {
    lsSet(META, metas.map(function (m) { return Object.assign({}, m, { memVer: undefined, memCount: undefined }); }));
  }
  function prefixOf(id, ver) { return 'ch/' + id + '/' + ver + '/'; }

  function init() {
    if (ready) return ready;
    metas = lsGet(META, Array.isArray, []).filter(function (m) {
      return isObj(m) && typeof m.id === 'string' && isObj(m.source);
    }).map(function (m) {
      m.name = String(m.name || 'IPTV');
      m.count = +m.count || 0;
      return m;
    });
    active = lsGet(ACTIVE, function (v) { return typeof v === 'string'; }, null);
    if (!find(active)) active = metas.length ? metas[0].id : null;
    mem[FAV] = strings(lsGet(FAV, Array.isArray, []));
    mem[REC] = strings(lsGet(REC, Array.isArray, [])).slice(0, 30);
    lsGet(SET, isObj, {});
    ready = Promise.resolve().then(openDb).then(function () {
      var t = setTimeout(sweep, 20000);
      if (t && t.unref) t.unref();
    }, noop);
    return ready;
  }

  /* remove chunks left by an interrupted save */
  function sweep() {
    tx('readonly', function (s) { return s.getAllKeys(); }).then(function (keys) {
      var bad = {};
      keys.forEach(function (k) {
        var p = String(k).split('/'), m = find(p[1]), pre = p.slice(0, 3).join('/') + '/';
        if (p[0] === 'ch' && !(m && String(m.ver) === p[2]) && !writing[pre]) bad[pre] = 1;
        if (p[0] === 'epg' && !m) bad['epg/' + p[1] + '/'] = 1;
      });
      return Object.keys(bad).reduce(function (q, pre) { return q.then(function () { return kv.erase(pre); }); }, Promise.resolve());
    }).catch(noop);
  }

  function check(signal) { if (signal && signal.cancelled) throw err('CANCELLED'); }

  /* rows are arrays, group names and headers are kept once per chunk */
  async function pack(channels, signal) {
    var chunks = [], i, j, c, g, groups, idx, rows;
    for (i = 0; i < channels.length; i += CHUNK) {
      groups = []; idx = new Map(); rows = [];
      for (j = i; j < channels.length && j < i + CHUNK; j++) {
        c = channels[j];
        g = idx.get(c.group);
        if (g === undefined) { g = groups.length; idx.set(c.group, g); groups.push(c.group); }
        rows.push([c.id, c.name, c.url, c.logo, g, c.tvgId, c.tvgName === c.name ? 0 : c.tvgName, c.catchup || 0, c.headers || 0]);
      }
      chunks.push(JSON.stringify({ g: groups, r: rows }));
      await pause();
      check(signal);
    }
    return chunks;
  }

  async function unpack(prefix) {
    var out = [], names = new Map();
    await kv.each(prefix, 2, function (text) {
      var o = JSON.parse(text), i, r, c;
      var g = o.g.map(function (n) { if (!names.has(n)) names.set(n, n); return names.get(n); });
      for (i = 0; i < o.r.length; i++) {
        r = o.r[i];
        c = {
          id: r[0], name: r[1], url: r[2], logo: r[3], group: g[r[4]], tvgId: r[5],
          tvgName: r[6] === 0 ? r[1] : r[6], num: out.length + 1
        };
        if (typeof c.id !== 'string' || typeof c.url !== 'string' || typeof c.name !== 'string' || typeof c.group !== 'string') throw err('CORRUPT');
        if (r[7]) c.catchup = r[7];
        if (r[8]) c.headers = r[8];
        out.push(c);
      }
    });
    return out;
  }

  async function readChannels(m) {
    var pre = m.memVer ? prefixOf(m.id, m.memVer) : '', want = m.memCount, list;
    if (!pre || !dbMem.has(pre)) {
      if (!m.ver) return null;
      pre = prefixOf(m.id, m.ver);
      want = m.count;
    }
    try { list = await unpack(pre); } catch (e) { return null; }
    /* an incomplete cache is not a playlist */
    return list.length && list.length === want ? list : null;
  }

  /* ---------- download ---------- */
  /* in pieces: 5 MB in one go would freeze the picture on a TV */
  async function decodeAs(label, u8, seen, signal) {
    var d = new TextDecoder(label), out = '', part, i, step = 262144, t = Date.now();
    for (i = 0; i < u8.length; i += step) {
      part = d.decode(u8.subarray(i, i + step), { stream: true });
      if (seen && !seen.bad && part.indexOf('\ufffd') !== -1) seen.bad = true;
      out += part;
      if (Date.now() - t > 8) { await pause(); check(signal); t = Date.now(); }
    }
    return out + d.decode();
  }

  async function decodeBytes(buf, signal) {
    var u8 = new Uint8Array(buf);
    if (u8[0] === 0xff && u8[1] === 0xfe) return decodeAs('utf-16le', u8);
    if (u8[0] === 0xfe && u8[1] === 0xff) return decodeAs('utf-16be', u8);
    var seen = {}, text = await decodeAs('utf-8', u8, seen, signal), bad = 0, good = 0, i, c, end = Math.min(text.length, 400000);
    if (!seen.bad) return text;
    for (i = 0; i < end; i++) {
      c = text.charCodeAt(i);
      if (c === 0xfffd) bad++; else if (c > 127) good++;
    }
    /* old Russian lists come in windows-1251: then almost no letter is valid UTF-8 */
    if (bad > good) { try { return await decodeAs('windows-1251', u8); } catch (e) { /* keep utf-8 */ } }
    return text;
  }

  function xhrBytes(url, onProgress, signal) {
    return new Promise(function (res, rej) {
      var x = new root.XMLHttpRequest(), idle, total, poll, over = false;
      function finish(e, v) {
        if (over) return;
        over = true;
        clearTimeout(idle); clearTimeout(total); clearInterval(poll);
        if (e) { try { x.abort(); } catch (e2) { /* done */ } rej(e); } else res(v);
      }
      function alive() {
        clearTimeout(idle);
        idle = setTimeout(function () { finish(err('TIMEOUT')); }, IDLE_MS);
      }
      total = setTimeout(function () { finish(err('TIMEOUT')); }, TOTAL_MS);
      if (signal) poll = setInterval(function () { if (signal.cancelled) finish(err('CANCELLED')); }, 50);
      alive();
      try {
        x.open('GET', url, true);
        x.responseType = 'arraybuffer';
      } catch (e) { return finish(err('NET', String(e.message))); }
      x.onreadystatechange = function () {
        if (x.readyState !== 2) return;
        alive();
        var type = '';
        try { type = x.getResponseHeader('Content-Type') || ''; } catch (e) { /* not allowed */ }
        if (x.status >= 200 && x.status < 300 && /^video\/(mp2t|mp4|x-matroska)/i.test(type)) finish(err('NOT_M3U'));
      };
      x.onprogress = function (e) {
        alive();
        /* somebody pasted the address of an endless live stream */
        if (e && e.loaded > MAX_BYTES) return finish(err('NOT_M3U'));
        if (onProgress && e) { try { onProgress({ stage: 'download', loaded: e.loaded, total: e.lengthComputable ? e.total : 0 }); } catch (e2) { /* ui */ } }
      };
      x.onerror = function () { finish(err('NET')); };
      x.ontimeout = function () { finish(err('TIMEOUT')); };
      x.onabort = function () { finish(err('NET')); };
      x.onload = function () {
        if (over) return;
        if (x.status && (x.status < 200 || x.status >= 300)) return finish(err('HTTP_' + x.status));
        finish(null, x.response || new ArrayBuffer(0));
      };
      try { x.send(); } catch (e) { finish(err('NET', String(e.message))); }
    });
  }

  /* The service on the TV downloads what the web engine cannot. null = there is no service now. */
  function viaLink(url, signal) {
    var l = HB.link;
    if (!l || !l.available || typeof l.fetchText !== 'function') return Promise.resolve(null);
    return Promise.resolve(l.fetchText(url, { signal: signal })).catch(function (e) {
      if (e && e.code === 'NO_LINK') return null;
      throw e && e.code ? e : err('NET');
    });
  }

  async function download(url, onProgress, signal) {
    /* the web engine drops user:pass@ from the address, the service keeps it.
       link.direct (Android): the page may not read other sites at all */
    var login = /^https?:\/\/[^/?#]*@/i.test(url), direct = !!(HB.link && HB.link.direct), data = login || direct ? await viaLink(url, signal) : null, u8, other;
    check(signal);
    if (data === null) {
      try { data = await xhrBytes(url, onProgress, signal); } catch (e) {
        /* CORS or TLS trouble; or the service has started only now */
        if (e.code !== 'NET' && !(login && e.code === 'HTTP_401')) throw e;
        data = await viaLink(url, signal);
        if (data === null) throw e;
      }
      check(signal);
      if (typeof data !== 'string') {
        u8 = new Uint8Array(data);
        /* a .gz file: only the service can unpack it */
        if (u8[0] === 0x1f && u8[1] === 0x8b) {
          other = await viaLink(url, signal);
          check(signal);
          if (other === null) throw err('NOT_M3U');
          data = other;
        }
      }
    }
    return typeof data === 'string' ? data : decodeBytes(data, signal);
  }

  function cleanUrl(u) {
    u = String(u || '').trim();
    if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'http://' + u.replace(/^\/+/, '');
    return u;
  }

  function nameFor(url) {
    var m = /^[a-z]+:\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(url || '');
    return m ? m[1].replace(/^www\./, '') : 'IPTV';
  }

  async function obtain(source, text, onProgress, signal) {
    check(signal);
    if (source.type === 'url' && text == null) text = await download(source.url, onProgress, signal);
    var res = await HB.m3u.parse(text, {
      signal: signal,
      onProgress: onProgress && function (p, n) { onProgress({ stage: 'parse', progress: p, count: n }); }
    });
    check(signal);
    return res;
  }

  /* New version is written completely before the old one is dropped.
     No await may stand between the end of save() and commit(): that is the last moment to cancel. */
  async function save(m, res, signal) {
    var ver = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    var pre = prefixOf(m.id, ver), chunks, kept;
    writing[pre] = 1;
    try {
      chunks = await pack(res.channels, signal);
      kept = await kv.write(pre, chunks);
    } finally { delete writing[pre]; }
    return { ver: ver, kept: kept, count: res.channels.length, pre: pre };
  }

  /* ---------- shared work ----------
     Two requests for one address do the work once. A caller that cancels leaves at once;
     the work itself stops when nobody waits for it any more. */
  var jobs = {};
  function share(key, signal, onProgress, start) {
    var j = jobs[key], me = { signal: signal, onProgress: onProgress };
    function gone(w) { return !!(w.signal && w.signal.cancelled); }
    if (!j || j.signal.cancelled) {
      j = jobs[key] = { waiters: [me], stopped: false };
      j.signal = {};
      Object.defineProperty(j.signal, 'cancelled', {
        get: (function (job) { return function () { return job.stopped = job.stopped || job.waiters.every(gone); }; })(j)
      });
      j.promise = start(j.signal, (function (job) {
        return function (p) {
          job.waiters.forEach(function (w) { if (w.onProgress && !gone(w)) { try { w.onProgress(p); } catch (e) { /* ui */ } } });
        };
      })(j));
      (function (job) {
        function free() { if (jobs[key] === job) delete jobs[key]; }
        job.promise.then(free, free);
      })(j);
    } else j.waiters.push(me);
    if (!signal) return j.promise;
    return new Promise(function (res, rej) {
      var poll = setInterval(function () { if (gone(me)) { clearInterval(poll); rej(err('CANCELLED')); } }, 50);
      j.promise.then(function (v) { clearInterval(poll); res(v); },
        function (e) { clearInterval(poll); rej(gone(me) ? err('CANCELLED') : e); });
    });
  }

  function commit(m, saved, res) {
    var oldVer = m.ver, oldMem = m.memVer;
    if (saved.kept) { m.ver = saved.ver; m.count = saved.count; m.memVer = undefined; }
    else { m.memVer = saved.ver; m.memCount = saved.count; } /* the older saved copy stays for the next start */
    m.updatedAt = Date.now();
    if (!m.epgFixed) m.epgUrl = res.epgUrl || m.epgUrl || '';
    saveMetas();
    if (saved.kept && oldVer) kv.erase(prefixOf(m.id, oldVer));
    if (oldMem) dbMem.delete(prefixOf(m.id, oldMem));
    if (loaded && loaded.id === m.id) loaded = null;
  }

  async function addPlaylist(o) {
    await init();
    o = o || {};
    check(o.signal);
    var source = o.source || (o.url ? { type: 'url', url: o.url } : { type: 'text' });
    var url = source.type === 'url' ? cleanUrl(source.url) : '';
    if (source.type === 'url' && !url) throw err('EMPTY');
    if (!url) return doAdd(o, '', o.onProgress, o.signal);
    /* the same address again: update that playlist, do not make a twin */
    var twin = metas.filter(function (m) { return m.source.url === url; })[0], key = 'add ' + url;
    var joined = !!twin || !!(jobs[key] && !jobs[key].signal.cancelled), p;
    if (twin) p = await refresh(twin.id, o.onProgress, { signal: o.signal });
    else p = await share(key, o.signal, o.onProgress, function (signal, progress) { return doAdd(o, url, progress, signal); });
    return joined ? describe(p, o) : p;
  }

  /* the later request's own name and guide address apply only once its download has worked */
  function describe(p, o) {
    var m = find(p.id), name = String(o.name || '').trim().slice(0, 80), epg = o.epgUrl ? cleanUrl(o.epgUrl) : '';
    if (!m) throw err('NOT_FOUND');
    if ((name && name !== m.name) || (epg && epg !== m.epgUrl)) {
      if (name) m.name = name;
      if (epg) { m.epgUrl = epg; m.epgFixed = true; }
      saveMetas();
      emit('playlists', { id: m.id, type: 'rename' });
    }
    return pub(m);
  }

  async function doAdd(o, url, onProgress, signal) {
    var res = await obtain({ type: url ? 'url' : 'text', url: url }, o.text, onProgress, signal);
    var m = {
      id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      name: String(o.name || '').trim().slice(0, 80) || nameFor(url),
      source: url ? { type: 'url', url: url } : { type: 'text' },
      epgUrl: o.epgUrl ? cleanUrl(o.epgUrl) : '', epgFixed: !!o.epgUrl,
      addedAt: Date.now(), updatedAt: Date.now(), count: 0, ver: ''
    };
    var saved = await save(m, res, signal);
    if (signal && signal.cancelled) { kv.erase(saved.pre); throw err('CANCELLED'); }
    metas.push(m);
    commit(m, saved, res);
    if (!active) { active = m.id; lsSet(ACTIVE, active); }
    emit('playlists', { id: m.id, type: 'add' });
    return pub(m);
  }

  function refresh(id, onProgress, opts) {
    return share('refresh ' + id, opts && opts.signal, onProgress, function (signal, progress) { return doRefresh(id, progress, signal); });
  }

  async function doRefresh(id, onProgress, signal) {
    await init();
    var m = find(id);
    if (!m) throw err('NOT_FOUND');
    if (m.source.type !== 'url') throw err('NO_SOURCE');
    var res = await obtain(m.source, null, onProgress, signal);
    if (!find(id)) throw err('NOT_FOUND');
    var old = favorites().length || recent().length ? await readChannels(m) : null;
    var saved = await save(m, res, signal);
    if (!find(id) || signal.cancelled) { kv.erase(saved.pre); throw err(find(id) ? 'CANCELLED' : 'NOT_FOUND'); }
    commit(m, saved, res);
    if (old) carryOver(old, res.channels);
    emit('playlists', { id: id, type: 'refresh' });
    return pub(m);
  }

  /* The provider renamed or moved a channel: follow it by guide id, then by name. */
  function carryOver(old, fresh) {
    var used = {}, i, c, lost = [], have = new Set(), byTvg = new Map(), byName = new Map(), moved = {}, any = false;
    favorites().concat(recent()).forEach(function (id) { used[id] = 1; });
    for (i = 0; i < fresh.length; i++) have.add(fresh[i].id);
    for (i = 0; i < old.length; i++) if (used[old[i].id] && !have.has(old[i].id)) lost.push(old[i]);
    if (!lost.length) return;
    for (i = 0; i < fresh.length; i++) {
      c = fresh[i];
      /* a guide id shared by several channels says nothing about which one it was */
      if (c.tvgId) byTvg.set(c.tvgId, byTvg.has(c.tvgId) ? null : c.id);
      var n = c.name.toLowerCase();
      if (!byName.has(n)) byName.set(n, c.id);
    }
    lost.forEach(function (o) {
      var to = byName.get(o.name.toLowerCase()) || (o.tvgId && byTvg.get(o.tvgId));
      if (to) { moved[o.id] = to; any = true; }
    });
    if (!any) return;
    function swap(list) {
      var seen = {};
      return list.map(function (id) { return moved[id] || id; }).filter(function (id) {
        if (seen[id]) return false;
        seen[id] = 1;
        return true;
      });
    }
    lsSet(FAV, swap(favorites()));
    lsSet(REC, swap(recent()));
    emit('favorites', favorites());
  }

  async function setActive(id) {
    await init();
    var m = find(id), mine = ++activeGen, channels, fresh = false;
    if (!m) throw err('NOT_FOUND');
    if (loaded && loaded.id === id) channels = loaded.channels;
    else {
      channels = await readChannels(m);
      if (!channels) {
        if (m.source.type !== 'url') throw err('NO_CACHE');
        await refresh(id);
        channels = await readChannels(m);
        if (!channels) throw err('NO_CACHE');
        fresh = true;
      }
    }
    if (mine === activeGen && find(id)) {
      loaded = { id: id, channels: channels };
      if (active !== id) { active = id; lsSet(ACTIVE, id); }
    }
    return { playlist: pub(m), channels: channels, groups: HB.m3u.groupsOf(channels), refreshed: fresh };
  }

  async function remove(id) {
    await init();
    var m = find(id);
    if (!m) return false;
    metas = metas.filter(function (x) { return x.id !== id; });
    saveMetas();
    if (loaded && loaded.id === id) loaded = null;
    if (active === id) { active = metas.length ? metas[0].id : null; lsSet(ACTIVE, active); }
    dbMem.delete(prefixOf(id, m.memVer));
    emit('playlists', { id: id, type: 'remove' });
    await kv.erase('ch/' + id + '/');
    await kv.erase('epg/' + id + '/');
    return true;
  }

  function rename(id, name) {
    var m = find(id);
    name = String(name || '').trim().slice(0, 80);
    if (!m || !name) return Promise.resolve(false);
    m.name = name;
    saveMetas();
    emit('playlists', { id: id, type: 'rename' });
    return Promise.resolve(true);
  }

  /* ---------- favourites, recents, settings ---------- */
  var favSet = null, favFor = null;
  function favorites() { return lsGet(FAV, Array.isArray, []).slice(); }
  function isFavorite(id) {
    var l = lsGet(FAV, Array.isArray, []);
    if (favFor !== l) { favFor = l; favSet = new Set(l); }
    return favSet.has(id);
  }
  function toggleFavorite(id) {
    if (!id) return false;
    var l = favorites(), i = l.indexOf(id);
    if (i === -1) l.push(id); else l.splice(i, 1);
    lsSet(FAV, l);
    emit('favorites', l.slice());
    return i === -1;
  }
  /* dir: -1 up, 1 down. visibleIds: the favourites on the screen; the others (from another playlist)
     may stand between them and are stepped over. */
  function moveFavorite(id, dir, visibleIds) {
    var l = favorites(), i = l.indexOf(id), step = dir < 0 || dir === 'up' ? -1 : 1, j = i + step;
    var seen = visibleIds ? new Set(visibleIds) : null;
    if (i === -1) return false;
    while (seen && j >= 0 && j < l.length && !seen.has(l[j])) j += step;
    if (j < 0 || j >= l.length) return false;
    l.splice(i, 1);
    l.splice(j, 0, id);
    lsSet(FAV, l);
    emit('favorites', l.slice());
    return true;
  }
  function recent() { return lsGet(REC, Array.isArray, []).slice(); }
  function pushRecent(id) {
    if (!id) return;
    var l = recent();
    if (l[0] === id) return;
    lsSet(REC, [id].concat(l.filter(function (x) { return x !== id; })).slice(0, 30));
  }
  function get(key, def) {
    var s = lsGet(SET, isObj, {});
    return Object.prototype.hasOwnProperty.call(s, key) && s[key] !== null ? s[key] : def;
  }
  function set(key, val) {
    var s = Object.assign({}, lsGet(SET, isObj, {}));
    if (val === undefined) delete s[key]; else s[key] = val;
    lsSet(SET, s);
  }

  HB.store = {
    init: init,
    playlists: function () { return metas.map(pub); },
    setActive: setActive, addPlaylist: addPlaylist, refresh: refresh, remove: remove, rename: rename,
    favorites: favorites, isFavorite: isFavorite, toggleFavorite: toggleFavorite, moveFavorite: moveFavorite,
    recent: recent, pushRecent: pushRecent, get: get, set: set, on: on,
    _kv: kv, _decode: decodeBytes
  };
  Object.defineProperty(HB.store, 'activeId', { enumerable: true, get: function () { return active; } });
  Object.defineProperty(HB.store, 'persistent', { enumerable: true, get: function () { return !!db; } });
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.store;
})(typeof window !== 'undefined' ? window : global);
