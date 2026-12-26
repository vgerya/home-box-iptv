/* Home Box IPTV: playlists, favourites, recents, settings.
   Small things live in localStorage (synchronous, survives a power cut), channels and guide in IndexedDB
   as chunks of JSON text, so reading 20 000 channels never blocks for long. Both fall back to memory. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var CHUNK = 1000, DB = 'homebox', OS = 'kv', IDLE_MS = 20000, TOTAL_MS = 240000, MAX_BYTES = 80 * 1024 * 1024;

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

  /* kv.write saves a list of strings under prefix; memory takes over when the database fails */
  var kv = {
    write: async function (prefix, chunks) {
      var i;
      try {
        for (i = 0; i < chunks.length; i++) {
          await tx('readwrite', put(prefix + ('0000' + i).slice(-5), chunks[i]));
        }
        dbMem.delete(prefix);
        return true;
      } catch (e) {
        dbMem.set(prefix, chunks);
        if (db) kv.erase(prefix, true);
        return false;
      }
    },
    read: async function (prefix) {
      if (dbMem.has(prefix)) return dbMem.get(prefix);
      try { return await tx('readonly', function (s) { return s.getAll(range(prefix)); }); } catch (e) { return []; }
    },
    erase: function (prefix, keepMem) {
      if (!keepMem) dbMem.delete(prefix);
      return tx('readwrite', function (s) { return s.delete(range(prefix)); }).then(noop, noop);
    }
  };
  function put(k, v) { return function (s) { return s.put(v, k); }; }
  function noop() {}

  /* ---------- playlists ---------- */
  var META = 'hb.playlists', ACTIVE = 'hb.active', FAV = 'hb.favorites', REC = 'hb.recent', SET = 'hb.settings';
  var metas = [], active = null, loaded = null, activeGen = 0, busy = {}, writing = {}, ready = null;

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

  /* rows are arrays, group names and headers are kept once per chunk */
  async function pack(channels) {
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
    }
    return chunks;
  }

  async function unpack(chunks) {
    var out = [], names = new Map(), k, o, i, r, c, g, t = Date.now();
    for (k = 0; k < chunks.length; k++) {
      o = JSON.parse(chunks[k]);
      g = o.g.map(function (n) { if (!names.has(n)) names.set(n, n); return names.get(n); });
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
      if (Date.now() - t > 10) { await pause(); t = Date.now(); }
    }
    return out;
  }

  async function readChannels(m) {
    var pre = m.memVer ? prefixOf(m.id, m.memVer) : '', want = m.memCount, list;
    if (!pre || !dbMem.has(pre)) {
      if (!m.ver) return null;
      pre = prefixOf(m.id, m.ver);
      want = m.count;
    }
    try { list = await unpack(await kv.read(pre)); } catch (e) { return null; }
    /* an incomplete cache is not a playlist */
    return list.length && list.length === want ? list : null;
  }

  /* ---------- download ---------- */
  /* in pieces: 5 MB in one go would freeze the picture on a TV */
  async function decodeAs(label, u8, seen) {
    var d = new TextDecoder(label), out = '', part, i, step = 262144, t = Date.now();
    for (i = 0; i < u8.length; i += step) {
      part = d.decode(u8.subarray(i, i + step), { stream: true });
      if (seen && !seen.bad && part.indexOf('\ufffd') !== -1) seen.bad = true;
      out += part;
      if (Date.now() - t > 8) { await pause(); t = Date.now(); }
    }
    return out + d.decode();
  }

  async function decodeBytes(buf) {
    var u8 = new Uint8Array(buf);
    if (u8[0] === 0xff && u8[1] === 0xfe) return decodeAs('utf-16le', u8);
    if (u8[0] === 0xfe && u8[1] === 0xff) return decodeAs('utf-16be', u8);
    var seen = {}, text = await decodeAs('utf-8', u8, seen), bad = 0, good = 0, i, c, end = Math.min(text.length, 400000);
    if (!seen.bad) return text;
    for (i = 0; i < end; i++) {
      c = text.charCodeAt(i);
      if (c === 0xfffd) bad++; else if (c > 127) good++;
    }
    /* old Russian lists come in windows-1251: then almost no letter is valid UTF-8 */
    if (bad > good) { try { return await decodeAs('windows-1251', u8); } catch (e) { /* keep utf-8 */ } }
    return text;
  }

  function xhrBytes(url, onProgress) {
    return new Promise(function (res, rej) {
      var x = new root.XMLHttpRequest(), idle, total, over = false;
      function finish(e, v) {
        if (over) return;
        over = true;
        clearTimeout(idle); clearTimeout(total);
        if (e) { try { x.abort(); } catch (e2) { /* done */ } rej(e); } else res(v);
      }
      function alive() {
        clearTimeout(idle);
        idle = setTimeout(function () { finish(err('TIMEOUT')); }, IDLE_MS);
      }
      total = setTimeout(function () { finish(err('TIMEOUT')); }, TOTAL_MS);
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

  function download(url, onProgress) {
    return xhrBytes(url, onProgress).catch(function (e) {
      /* CORS or TLS trouble in the web engine: the service on the TV can still fetch it */
      var l = HB.link;
      if (e.code !== 'NET' || !l || !l.available || typeof l.fetchText !== 'function') throw e;
      return Promise.resolve(l.fetchText(url)).catch(function (e2) { throw e2 && e2.code && e2.code !== 'NO_LINK' ? e2 : e; });
    }).then(function (r) { return typeof r === 'string' ? r : decodeBytes(r); });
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

  async function obtain(source, text, onProgress) {
    if (source.type === 'url' && text == null) text = await download(source.url, onProgress);
    return HB.m3u.parse(text, {
      onProgress: onProgress && function (p, n) { onProgress({ stage: 'parse', progress: p, count: n }); }
    });
  }

  /* new version is written completely before the old one is dropped */
  async function save(m, res) {
    var ver = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    var pre = prefixOf(m.id, ver), chunks, kept;
    writing[pre] = 1;
    try {
      chunks = await pack(res.channels);
      kept = await kv.write(pre, chunks);
    } finally { delete writing[pre]; }
    return { ver: ver, kept: kept, count: res.channels.length };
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
    var source = o.source || (o.url ? { type: 'url', url: o.url } : { type: 'text' });
    var url = source.type === 'url' ? cleanUrl(source.url) : '';
    if (source.type === 'url' && !url) throw err('EMPTY');
    /* the same address again: update that playlist, do not make a twin */
    var twin = url && metas.filter(function (m) { return m.source.url === url; })[0];
    if (twin) {
      if (o.name && String(o.name).trim()) twin.name = String(o.name).trim().slice(0, 80);
      if (o.epgUrl) { twin.epgUrl = cleanUrl(o.epgUrl); twin.epgFixed = true; }
      saveMetas();
      return refresh(twin.id, o.onProgress);
    }
    var res = await obtain({ type: source.type, url: url }, o.text, o.onProgress);
    var m = {
      id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      name: String(o.name || '').trim().slice(0, 80) || nameFor(url),
      source: url ? { type: 'url', url: url } : { type: 'text' },
      epgUrl: o.epgUrl ? cleanUrl(o.epgUrl) : '', epgFixed: !!o.epgUrl,
      addedAt: Date.now(), updatedAt: Date.now(), count: 0, ver: ''
    };
    var saved = await save(m, res);
    metas.push(m);
    commit(m, saved, res);
    if (!active) { active = m.id; lsSet(ACTIVE, active); }
    emit('playlists', { id: m.id, type: 'add' });
    return pub(m);
  }

  function refresh(id, onProgress) {
    if (busy[id]) return busy[id];
    var p = doRefresh(id, onProgress);
    busy[id] = p;
    function free() { delete busy[id]; }
    p.then(free, free);
    return p;
  }

  async function doRefresh(id, onProgress) {
    await init();
    var m = find(id);
    if (!m) throw err('NOT_FOUND');
    if (m.source.type !== 'url') return pub(m);
    var res = await obtain(m.source, null, onProgress);
    if (!find(id)) throw err('NOT_FOUND');
    var old = favorites().length || recent().length ? await readChannels(m) : null;
    var saved = await save(m, res);
    if (!find(id)) { kv.erase(prefixOf(id, saved.ver)); throw err('NOT_FOUND'); }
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
  /* dir: -1 up, 1 down */
  function moveFavorite(id, dir) {
    var l = favorites(), i = l.indexOf(id), j = i + (dir < 0 || dir === 'up' ? -1 : 1);
    if (i === -1 || j < 0 || j >= l.length) return false;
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
