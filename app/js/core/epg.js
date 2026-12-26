/* Home Box IPTV: programme guide.
   A day of guide for thousands of channels is tens of megabytes of objects. Here every guide is one piece of
   windows-1251 JSON bytes (a Russian letter takes 1 byte), shared by all channels that use it, kept in 64 KB blocks
   that go to the database as they are. Only the guides on the screen are unpacked. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};
  var FRESH = 4 * 3600e3, RETRY = [30e3, 120e3, 600e3], NO_LINK_RETRY = 5e3;
  var VERSION = 2, BLOCK = 65536, MAP_PART = 1000, UNPACKED = 80;

  var gen = 0, playlist = null, reps = [], fetchedAt = 0, timer = null, fails = 0;
  var guide = null;        /* {map: {representative id: key}, at: Map(key -> [block, n]), blocks: []} */
  var prepared = null;     /* channels that are grouped and whose cache has been tried */
  var running = null;      /* {id, url, channels, promise, again} */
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

  /* ---------- packed guides ---------- */
  var codes = null, decoder = null, scratch = null, open = new Map();

  function charset() {
    decoder = new TextDecoder('windows-1251');
    codes = new Uint8Array(65536);
    var b = new Uint8Array(1), i;
    for (i = 1; i < 128; i++) codes[i] = i;
    for (i = 128; i < 256; i++) { b[0] = i; codes[decoder.decode(b).charCodeAt(0)] = i; }
  }

  /* writes text into scratch from pos on; what windows-1251 lacks becomes a \uXXXX escape of JSON */
  function encode(text, pos) {
    var need = pos + text.length * 6, i, k, c, b, bigger, hex;
    if (!scratch || scratch.length < need) {
      bigger = new Uint8Array(Math.max(need, BLOCK * 2));
      if (scratch) bigger.set(scratch.subarray(0, pos));
      scratch = bigger;
    }
    for (i = 0; i < text.length; i++) {
      c = text.charCodeAt(i);
      b = codes[c];
      if (b) scratch[pos++] = b;
      else {
        hex = '\\u' + ('000' + c.toString(16)).slice(-4);
        for (k = 0; k < 6; k++) scratch[pos++] = hex.charCodeAt(k);
      }
    }
    return pos;
  }

  function newGuide() { return { map: {}, at: new Map(), blocks: [] }; }

  function addBlock(g, b) {
    g.blocks.push(b);
    for (var i = 0; i < b.k.length; i++) g.at.set(b.k[i], [b, i]);
  }

  function unpack(key) {
    var rows = open.get(key), at;
    if (rows) { open.delete(key); open.set(key, rows); return rows; }
    at = guide && guide.at.get(key);
    if (!at) return null;
    try { rows = JSON.parse(decoder.decode(at[0].b.subarray(at[1] ? at[0].e[at[1] - 1] : 0, at[0].e[at[1]]))); } catch (e) { return null; }
    open.set(key, rows);
    if (open.size > UNPACKED) open.delete(open.keys().next().value);
    return rows;
  }

  function use(g) { guide = g; open = new Map(); }

  function rowsOf(channel) {
    if (!channel || !guide) return null;
    var id = keyMemo && keyMemo.get(channel);
    if (id === undefined) {
      id = repByKey.get(keyOf(channel));
      if (id === undefined) id = channel.id;
      if (keyMemo) keyMemo.set(channel, id);
    }
    var key = guide.map[id];
    return key === undefined ? null : unpack(key);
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

  /* Adds an answer of the service to g. Channels that already have a guide keep it. false = no longer needed. */
  async function ingest(g, raw, source, mine) {
    var shows = raw.shows, map = raw.map, ids, want = new Map(), t = Date.now(), i, k, key, rows, block, end = 0, id;
    if (!shows) { shows = raw; map = null; }          /* plain {channelId: rows} */
    ids = Object.keys(map || shows);
    for (i = 0; i < ids.length; i++) {
      id = ids[i];
      k = String(map ? map[id] : id);
      if (g.map[id] !== undefined || !Object.prototype.hasOwnProperty.call(shows, k)) continue;
      if (want.has(k)) want.get(k).push(id); else want.set(k, [id]);
    }
    if (!codes) charset();
    function flush() {
      if (!block || !block.k.length) return;
      block.b = scratch.slice(0, end);
      addBlock(g, block);
      block = null;
      end = 0;
    }
    ids = Array.from(want.keys());
    for (i = 0; i < ids.length; i++) {
      k = ids[i];
      rows = tidy(shows[k]);
      shows[k] = null;                                 /* let the big answer go bit by bit */
      if (rows) {
        key = source + k;
        block = block || { k: [], e: [], b: null };
        end = encode(JSON.stringify(rows), end);
        block.k.push(key);
        block.e.push(end);
        want.get(k).forEach(function (c) { g.map[c] = key; });
        if (end >= BLOCK) flush();
      }
      if (Date.now() - t > 6) { await pause(); if (mine !== gen) return false; t = Date.now(); }
    }
    flush();
    scratch = null;
    return true;
  }

  function prefix(id) { return 'epg/' + id + '/'; }

  async function saveCache(id, url, g, mine) {
    var kv = HB.store && HB.store._kv, ids = Object.keys(g.map), stamp = fetchedAt, chunks = [null], i, part, j;
    if (!kv) return;
    for (i = 0; i < ids.length; i += MAP_PART) {
      part = {};
      for (j = i; j < ids.length && j < i + MAP_PART; j++) part[ids[j]] = g.map[ids[j]];
      chunks.push({ s: stamp, m: JSON.stringify(part) });
      await pause();
      if (mine !== gen) return;
    }
    g.blocks.forEach(function (b) { chunks.push({ s: stamp, k: b.k, e: b.e, b: b.b }); });
    chunks[0] = { v: VERSION, s: stamp, url: url, n: chunks.length };
    await kv.erase(prefix(id));
    if (mine !== gen) return;
    /* the guide can be fetched again: do not keep a second copy in memory when the database is off */
    if (!(await kv.write(prefix(id), chunks))) kv.erase(prefix(id));
  }

  /* Piece by piece; a cache that is old, of another format or damaged is erased. */
  async function readCache(id, url, mine) {
    var kv = HB.store && HB.store._kv, g = newGuide(), head = null, n = 0, ok = true;
    if (!kv) return false;
    try {
      if (!codes) charset();
      await kv.each(prefix(id), 4, function (c) {
        if (mine !== gen) return false;
        if (n++ === 0) {
          head = c;
          ok = !!c && c.v === VERSION && c.url === url && Date.now() - c.s < 36 * 3600e3;
        } else if (!c || c.s !== head.s) ok = false;
        else if (c.m) Object.assign(g.map, JSON.parse(c.m));
        else if (c.b instanceof Uint8Array && c.k.length === c.e.length) addBlock(g, { k: c.k, e: c.e, b: c.b });
        else ok = false;
        return ok;
      });
    } catch (e) { ok = false; }
    if (mine !== gen) return false;
    if (!n) return false;
    if (!ok || head.n !== n || !g.blocks.length) { await kv.erase(prefix(id)); return false; }
    use(g);
    fetchedAt = head.s > Date.now() ? 0 : head.s;
    return true;
  }

  /* One piece of work at a time; the same question asked again gets the promise that is already running. */
  function start(channels, work) {
    var job = { id: playlist.id, url: playlist.epgUrl, channels: channels, again: false }, mine = gen;
    running = job;
    job.promise = (async function () {
      await work();
      /* somebody asked while this attempt was failing, most likely because the link has come up */
      while (job.again && mine === gen && status === 'error') { job.again = false; await update(mine); }
    })();
    function done() { if (running === job) running = null; }
    job.promise.then(done, done);
    return job.promise;
  }

  function load(pl, channels) {
    var url = pl && pl.epgUrl || '', same = !!playlist && !!pl && playlist.id === pl.id && playlist.epgUrl === url;
    channels = channels || [];
    if (url && same && running && running.channels === channels) {
      running.again = true;
      return running.promise;
    }
    var mine = ++gen;
    running = null;
    clearTimeout(timer);
    playlist = pl;
    fails = 0;
    if (!same) { use(null); fetchedAt = 0; prepared = null; }
    if (!url) {
      use(null); reps = []; repByKey = new Map(); prepared = null; status = 'none'; emit();
      return Promise.resolve();
    }
    if (!guide) status = 'loading';
    return start(channels, async function () {
      if (prepared !== channels) {
        if (keyMemo) keyMemo = new WeakMap();
        if (!(await group(channels, mine))) return;
        if (!guide && await readCache(pl.id, url, mine)) { status = 'ready'; emit(); }
        if (mine !== gen) return;
        prepared = channels;
      }
      await update(mine);
    });
  }

  function again(ms, mine) {
    later(ms, function () {
      if (mine === gen && !running) start(prepared, function () { return update(mine); });
    });
  }

  async function update(mine) {
    if (mine !== gen) return;
    clearTimeout(timer);
    var age = Date.now() - fetchedAt, url = playlist.epgUrl;
    if (guide && age >= 0 && age < FRESH) { again(FRESH - age, mine); return; }
    var urls = url.split(/,(?=https?:)/).slice(0, 3), g = newGuide(), got = false, noLink = false, k, raw;
    if (!guide) { status = 'loading'; emit(); }
    for (k = 0; k < urls.length; k++) {
      try {
        if (!HB.link || typeof HB.link.fetchEpg !== 'function') throw Object.assign(new Error('NO_LINK'), { code: 'NO_LINK' });
        raw = await HB.link.fetchEpg(urls[k], reps);
        if (mine !== gen) return;
        if (raw && typeof raw === 'object') {
          if (!(await ingest(g, raw, k ? k + ':' : '', mine))) return;
          got = true;
        }
      } catch (e) {
        if (mine !== gen) return;
        noLink = noLink || !!e && e.code === 'NO_LINK';
      }
      raw = null;
    }
    if (got) {
      fails = 0;
      fetchedAt = Date.now();
      if (g.blocks.length) use(g);                     /* an empty answer does not wipe a good guide */
      status = guide ? 'ready' : 'none';
      emit();
      if (g.blocks.length) await saveCache(playlist.id, url, g, mine);
      if (mine === gen) again(FRESH, mine);
      return;
    }
    if (!guide) { status = 'error'; emit(); }
    /* the service on the TV needs some seconds to start: that is not a broken address */
    if (noLink && fails < 12) { fails++; again(NO_LINK_RETRY, mine); } else again(RETRY[Math.min(fails++ % 12, RETRY.length - 1)], mine);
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
