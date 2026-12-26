/* Home Box IPTV: programme guide. Keeps compact arrays, makes objects only when asked. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var FRESH = 4 * 3600e3, RETRY = [30e3, 120e3, 600e3], PER_CHUNK = 100;

  var gen = 0, playlist = null, reps = [], data = {}, fetchedAt = 0, timer = null, fails = 0;
  var status = 'idle', subs = [];

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function emit() {
    subs.slice().forEach(function (f) { try { f(status); } catch (e) { if (root.console) console.error(e); } });
  }
  function later(ms, fn) {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
    if (timer && timer.unref) timer.unref();
  }

  /* "Первый HD", "Первый FHD" and "Первый" with one guide id share one programme list */
  function plain(name) {
    return name.toLowerCase().replace(/ё/g, 'е').replace(/(^|[\s([])(uhd|fhd|hd|sd|4k|hevc|h\.?265|50\s?fps|orig(?:inal)?)(?=$|[\s)\]])/g, ' ')
      .replace(/[^a-zа-я0-9\u0400-\u04ff\u00c0-\u024f+]+/g, ' ').trim();
  }
  function keyOf(c) { return c.tvgId + '|' + plain(c.name); }

  var repByKey = new Map(), keyMemo = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  async function group(channels, mine) {
    var map = new Map(), list = [], i, c, k, t = Date.now();
    for (i = 0; i < channels.length; i++) {
      c = channels[i];
      k = keyOf(c);
      if (!map.has(k)) { map.set(k, c.id); list.push({ id: c.id, tvgId: c.tvgId, name: c.name }); }
      if ((i & 63) === 0 && Date.now() - t > 8) {
        await pause();
        if (mine !== gen) return false;
        t = Date.now();
      }
    }
    repByKey = map;
    reps = list;
    return true;
  }

  function rowsOf(channel) {
    if (!channel) return null;
    var id = keyMemo && keyMemo.get(channel);
    if (id === undefined || !data[id]) {
      id = repByKey.get(keyOf(channel));
      if (id === undefined) id = channel.id;
      if (keyMemo) keyMemo.set(channel, id);
    }
    return data[id] || null;
  }

  /* sort, drop broken rows, close gaps in stop times and cut overlaps */
  function tidy(rows) {
    if (!Array.isArray(rows)) return null;
    var out = rows.filter(function (r) { return Array.isArray(r) && r[0] > 0 && isFinite(r[0]) && r[2]; }), i;
    for (i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][0]) { out.sort(function (a, b) { return a[0] - b[0]; }); break; }
    out = out.filter(function (r, k) { return k === 0 || r[0] !== out[k - 1][0]; });
    for (i = 0; i < out.length; i++) {
      var next = out[i + 1];
      if (!(out[i][1] > out[i][0])) out[i][1] = next ? next[0] : out[i][0] + 3600e3;
      if (next && out[i][1] > next[0]) out[i][1] = next[0];
    }
    return out.length ? out : null;
  }

  async function ingest(raw, mine) {
    var out = {}, ids = Object.keys(raw || {}), i, r, t = Date.now(), n = 0;
    for (i = 0; i < ids.length; i++) {
      r = tidy(raw[ids[i]]);
      if (r) { out[ids[i]] = r; n++; }
      if (Date.now() - t > 8) { await pause(); if (mine !== gen) return -1; t = Date.now(); }
    }
    if (n) data = out;
    return n;
  }

  function prefix(id) { return 'epg/' + id + '/'; }

  async function saveCache(id, url, mine) {
    var kv = HB.store && HB.store._kv, ids = Object.keys(data), src = data, chunks, i, part;
    if (!kv) return;
    chunks = [JSON.stringify({ at: fetchedAt, url: url, n: Math.ceil(ids.length / PER_CHUNK) })];
    for (i = 0; i < ids.length; i += PER_CHUNK) {
      part = {};
      ids.slice(i, i + PER_CHUNK).forEach(function (k) { part[k] = src[k]; });
      chunks.push(JSON.stringify(part));
      await pause();
      if (mine !== gen) return;
    }
    await kv.erase(prefix(id));
    if (mine !== gen) return;
    /* the guide can be fetched again: do not keep a second copy in memory when the database is off */
    if (!(await kv.write(prefix(id), chunks))) kv.erase(prefix(id));
  }

  async function readCache(id, url, mine) {
    var kv = HB.store && HB.store._kv, chunks, head, raw = {}, i;
    if (!kv) return false;
    try {
      chunks = await kv.read(prefix(id));
      if (!chunks.length) return false;
      head = JSON.parse(chunks[0]);
      if (head.url !== url || head.n !== chunks.length - 1 || Date.now() - head.at > 36 * 3600e3) return false;
      for (i = 1; i < chunks.length; i++) {
        Object.assign(raw, JSON.parse(chunks[i]));
        if (i % 4 === 0) await pause();
        if (mine !== gen) return false;
      }
    } catch (e) { return false; }
    if ((await ingest(raw, mine)) <= 0) return false;
    fetchedAt = head.at > Date.now() ? 0 : head.at;
    return true;
  }

  async function load(pl, channels) {
    var mine = ++gen, url = pl && pl.epgUrl || '', same = playlist && pl && playlist.id === pl.id && playlist.epgUrl === url;
    clearTimeout(timer);
    playlist = pl;
    fails = 0;
    if (!same) { data = {}; fetchedAt = 0; }
    if (keyMemo) keyMemo = new WeakMap();
    if (!url) { data = {}; reps = []; repByKey = new Map(); status = 'none'; emit(); return; }
    status = Object.keys(data).length ? 'ready' : 'loading';
    if (!(await group(channels || [], mine))) return;
    if (status !== 'ready') {
      if (await readCache(pl.id, url, mine)) { status = 'ready'; emit(); }
      if (mine !== gen) return;
    }
    await update(mine);
  }

  async function update(mine) {
    if (mine !== gen) return;
    var age = Date.now() - fetchedAt, url = playlist.epgUrl;
    if (status === 'ready' && age >= 0 && age < FRESH) { later(FRESH - age, function () { update(mine); }); return; }
    var link = HB.link, urls = url.split(/,(?=https?:)/).slice(0, 3), merged = {}, got = false, k, raw;
    if (status !== 'ready') { status = 'loading'; emit(); }
    for (k = 0; k < urls.length; k++) {
      try {
        if (!link || typeof link.fetchEpg !== 'function') throw new Error('no link');
        raw = await link.fetchEpg(urls[k], reps);
        if (mine !== gen) return;
        if (raw && typeof raw === 'object') {
          got = true;
          Object.keys(raw).forEach(function (id) { if (!merged[id] || !merged[id].length) merged[id] = raw[id]; });
        }
      } catch (e) { if (mine !== gen) return; }
    }
    if (got) {
      var n = await ingest(merged, mine);
      if (mine !== gen) return;
      fails = 0;
      fetchedAt = Date.now();
      status = Object.keys(data).length ? 'ready' : 'none';
      emit();
      if (n > 0) await saveCache(playlist.id, url, mine);
      if (mine === gen) later(FRESH, function () { update(mine); });
      return;
    }
    if (status !== 'ready') { status = 'error'; emit(); }
    later(RETRY[Math.min(fails++, RETRY.length - 1)], function () { update(mine); });
  }

  function programme(r) {
    var p = { start: r[0], stop: r[1], title: r[2] || '', desc: r[3] || '' };
    if (r[4]) p.category = r[4];
    return p;
  }

  /* index of the last row that has started by t, or -1 */
  function indexAt(rows, t) {
    var lo = 0, hi = rows.length - 1, mid, at = -1;
    while (lo <= hi) {
      mid = (lo + hi) >> 1;
      if (rows[mid][0] <= t) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return at;
  }

  function now(channel, t) {
    var rows = rowsOf(channel), i;
    if (!rows) return null;
    t = t || Date.now();
    i = indexAt(rows, t);
    return i >= 0 && rows[i][1] > t ? programme(rows[i]) : null;
  }

  function next(channel, n, t) {
    var rows = rowsOf(channel), i;
    if (!rows) return [];
    i = indexAt(rows, t || Date.now()) + 1;
    return rows.slice(i, i + (n === undefined ? 1 : n)).map(programme);
  }

  function day(channel) {
    var rows = rowsOf(channel);
    return rows ? rows.map(programme) : [];
  }

  function on(evt, cb) {
    if (evt !== 'update') return function () {};
    subs.push(cb);
    return function () { subs = subs.filter(function (f) { return f !== cb; }); };
  }

  HB.epg = { load: load, now: now, next: next, day: day, on: on };
  Object.defineProperty(HB.epg, 'status', { enumerable: true, get: function () { return status; } });
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.epg;
})(typeof window !== 'undefined' ? window : global);
