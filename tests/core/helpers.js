'use strict';
/* Tiny fakes: localStorage, IndexedDB, XMLHttpRequest, DOM element, AVPlay */
const path = require('path');
const CORE = path.join(__dirname, '../../app/js/core/');

function fresh(names, globals) {
  delete global.HB;
  Object.assign(global, globals || {});
  names.forEach((n) => { delete require.cache[require.resolve(CORE + n + '.js')]; require(CORE + n + '.js'); });
  return global.HB;
}

function fakeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return {
    map: m, broken: false,
    getItem(k) { if (this.broken) throw new Error('denied'); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (this.broken) throw new Error('QuotaExceeded'); m.set(k, String(v)); },
    removeItem(k) { m.delete(k); }
  };
}

class KR { constructor(a, b) { this.a = a; this.b = b; } has(k) { return k >= this.a && k <= this.b; } }
const IDBKeyRange = { bound: (a, b) => new KR(a, b) };

function fakeIDB(data) {
  data = data || new Map();
  const idb = {
    data, failOpen: false, hang: false, failPut: false,
    open() {
      const rq = {};
      if (idb.hang) return rq;
      setImmediate(() => {
        if (idb.failOpen) { rq.error = new Error('no idb'); return rq.onerror && rq.onerror(); }
        let has = true;
        rq.result = {
          close() {}, objectStoreNames: { contains: () => has }, createObjectStore() {},
          transaction() {
            const t = {};
            let failed = false;
            t.objectStore = () => ({
              put(v, k) { if (idb.failPut) failed = true; else data.set(k, v); return {}; },
              getAll(r) { return { result: [...data.keys()].filter((k) => r.has(k)).sort().map((k) => data.get(k)) }; },
              getAllKeys() { return { result: [...data.keys()] }; },
              delete(r) { [...data.keys()].filter((k) => r.has(k)).forEach((k) => data.delete(k)); return {}; }
            });
            setImmediate(() => { if (failed) { t.error = new Error('Quota'); t.onabort(); } else t.oncomplete(); });
            return t;
          }
        };
        rq.onupgradeneeded && rq.onupgradeneeded();
        rq.onsuccess();
      });
      return rq;
    }
  };
  return idb;
}

/* routes: url -> {status, body, error, hang, type} | function */
function fakeXHR(routes) {
  return class {
    open(m, url) { this.url = url; if (/^bad:/.test(url)) throw new Error('syntax'); }
    getResponseHeader() { return this.r.type || ''; }
    abort() { this.aborted = true; if (this.r) this.r.aborted = true; }
    send() {
      let r = routes[this.url];
      if (typeof r === 'function') r = r();
      this.r = r || { error: true };
      this.r.sent = true;
      if (this.r.hang) return;
      setImmediate(() => {
        if (this.aborted) return;
        if (this.r.error) { this.status = 0; return this.onerror(); }
        this.status = this.r.status || 200;
        this.readyState = 2; this.onreadystatechange();
        if (this.aborted) return;
        const b = Buffer.isBuffer(this.r.body) ? this.r.body : Buffer.from(this.r.body || '');
        this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
        this.onprogress({ loaded: this.r.loaded || b.length, total: b.length, lengthComputable: true });
        if (this.aborted) return;
        this.readyState = 4; this.onload();
      });
    }
  };
}

function fakeEl(tag) {
  const ls = {}, attrs = {};
  return {
    tag, style: {}, children: [], attrs, paused: true, calls: [],
    setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return k === 'src' ? this.src || null : attrs[k] || null; },
    removeAttribute(k) { if (k === 'src') this.src = ''; delete attrs[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); },
    querySelector() { return this.children[0] || null; },
    addEventListener(n, f) { (ls[n] = ls[n] || []).push(f); },
    fire(n) { (ls[n] || []).forEach((f) => f({})); },
    play() { this.paused = false; this.calls.push('play'); return Promise.resolve(); },
    pause() { this.paused = true; this.calls.push('pause'); }, load() { this.calls.push('load'); },
    canPlayType() { return ''; },
    getContext() {
      return new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
    }
  };
}

function fakeDocument() {
  const ls = {};
  return {
    hidden: false, createElement: fakeEl,
    addEventListener(n, f) { (ls[n] = ls[n] || []).push(f); },
    removeEventListener(n, f) { ls[n] = (ls[n] || []).filter((x) => x !== f); },
    setHidden(h) { this.hidden = h; (ls.visibilitychange || []).forEach((f) => f()); }
  };
}

/* Strict like the TV: a call in a wrong state throws. */
function fakeAvplay() {
  /* like real sets: letterbox in a small rect gives sound without a picture */
  const look = () => { av.dark = !!av.small && av.method !== 'PLAYER_DISPLAY_MODE_FULL_SCREEN'; };
  const need = (name, ...ok) => { if (!ok.includes(av.state)) { av.violations.push(name + '@' + av.state); throw Object.assign(new Error(name), { name: 'InvalidStateError' }); } };
  const av = {
    state: 'NONE', log: [], violations: [], l: null, prepares: [], url: '', duration: 0, failUrls: {}, rects: [],
    getState: () => av.state,
    open(u) { need('open', 'NONE', 'IDLE'); if (av.failOpen) throw Object.assign(new Error(), { name: av.failOpen }); av.url = u; av.state = 'IDLE'; av.log.push('open ' + u); },
    close() { av.state = 'NONE'; av.log.push('close'); },
    stop() { if (av.state !== 'NONE') av.state = 'IDLE'; av.log.push('stop'); },
    setListener(l) { av.l = l; },
    setDisplayRect(x, y, w, h) { need('rect', 'IDLE', 'READY', 'PLAYING', 'PAUSED'); av.rects.push([x, y, w, h].join()); av.small = w < 1920 || h < 1080; look(); },
    setDisplayMethod(m) { need('method', 'IDLE', 'READY', 'PLAYING', 'PAUSED'); av.method = m; look(); },
    setTimeoutForBuffering() { need('tfb', 'IDLE', 'READY', 'PLAYING', 'PAUSED'); },
    setBufferingParam() { need('buf', 'IDLE'); },
    setStreamingProperty(k, v) { need('prop', 'IDLE'); av.log.push(k + '=' + v); },
    prepareAsync(ok, bad) { need('prepare', 'IDLE'); const url = av.url; av.prepares.push({ url, ok: () => { av.state = 'READY'; ok(); }, okStale: ok, bad }); },
    play() { need('play', 'READY', 'PLAYING', 'PAUSED'); av.state = 'PLAYING'; av.log.push('play ' + av.url); },
    pause() { need('pause', 'PLAYING', 'PAUSED'); av.state = 'PAUSED'; },
    suspend() { need('suspend', 'READY', 'PLAYING', 'PAUSED'); av.log.push('suspend'); av.was = av.state; },
    restore() { av.log.push('restore'); if (av.failRestore) throw new Error('x'); },
    getDuration: () => av.duration,
    setSilentSubtitle(v) { need('silent', 'IDLE', 'READY', 'PLAYING', 'PAUSED'); av.silent = v; },
    setSelectTrack(t, i) { need('track', 'READY', 'PLAYING', 'PAUSED'); av.log.push('track ' + t + i); },
    getTotalTrackInfo: () => [{ index: 0, type: 'VIDEO', extra_info: '{}' }, { index: 1, type: 'AUDIO', extra_info: '{"language":"rus","channels":"2"}' }, { index: 2, type: 'AUDIO', extra_info: 'broken' }, { index: 3, type: 'TEXT', extra_info: '{"track_lang":"eng"}' }],
    getCurrentStreamInfo: () => [{ index: 0, type: 'VIDEO', extra_info: '{"Width":"1920","Height":"1080"}' }, { index: 1, type: 'AUDIO', extra_info: '{}' }]
  };
  return av;
}

function bigList(n) {
  const cat = ['Новости', 'Кино, сериалы', 'Спорт', 'Детские', 'Музыка', 'UK | Sports', 'Познавательные', 'Региональные'];
  const w = ['Первый', 'Россия', 'Матч', 'Звезда', 'Sky', 'Discovery', 'Мир', 'Культура', 'Eurosport', 'Кинохит'];
  const out = ['#EXTM3U url-tvg="http://epg.example/x.xml.gz"'];
  for (let i = 0; i < n; i++) {
    const name = w[i % 10] + ' ' + (i % 977) + (i % 3 ? ' HD' : '');
    out.push(`#EXTINF:-1 tvg-id="ch${i % 5000}" tvg-name="${name}" tvg-logo="http://logo.example/i/${i}.png" group-title="${cat[i % 8]}",${name}`);
    out.push(`http://srv.example:8080/live/user12345/pass67890/${100000 + i}.ts`);
  }
  return out.join('\r\n');
}

const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));
module.exports = { fresh, fakeStorage, IDBKeyRange, fakeIDB, fakeXHR, fakeEl, fakeDocument, fakeAvplay, bigList, tick };
