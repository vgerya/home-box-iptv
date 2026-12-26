/* Shell: stage layers, router, key dispatch, preview window, toasts, dialogs, channel data. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, el = ui.el, t = function (k, p) { return HB.i18n.t(k, p); };
  var PREVIEW = { x: 1204, y: 128, w: 656, h: 369 }, FULL = { x: 0, y: 0, w: 1920, h: 1080 };
  ui.PREVIEW = PREVIEW;

  /* ---------- stage ---------- */
  ui.build = function (root) {
    ui.root = root; ui.empty(root);
    ui.video = el('div', 'video', root); ui.video.id = 'video';
    ui.win.build(root);
    ui.shell = el('div', 'shell', root);
    ui.header = el('div', 'header', ui.shell);
    ui.brand(ui.header);
    ui.nav = el('div', 'nav', ui.header);
    var right = el('div', 'head-right', ui.header);
    ui.off = el('div', 'offline', right); ui.icon('offline', ui.off); ui.offText = el('span', '', ui.off);
    ui.clock = el('div', 'clock', right);
    ui.hintBar = el('div', 'hints', ui.shell);
    ui.top = el('div', 'top', root);
    ui.toastEl = el('div', 'toast', ui.top);
    ui.numEl = el('div', 'number', ui.top); ui.numBig = el('div', 'number-big', ui.numEl); ui.numName = el('div', 'number-name', ui.numEl);
    ui.busyEl = el('div', 'busy', ui.top);
    var b = el('div', 'busy-in', ui.busyEl); ui.mark(b); ui.busyText = el('div', 'busy-text', b); var bb = el('div', 'busy-bar', b); el('i', '', bb);
    ui.tickClock(); setInterval(ui.tickClock, 5000);
    var net = function () { ui.cls(ui.off, 'show', navigator.onLine === false && !window.HB_DEMO); ui.text(ui.offText, t('offline')); };
    window.addEventListener('online', net); window.addEventListener('offline', net); net();
  };
  ui.tickClock = function () { ui.cls(ui.root, 'h12', HB.i18n.h12); ui.text(ui.clock, HB.i18n.time(Date.now())); };

  /* ---------- hints ---------- */
  ui.hints = function (list) {
    ui.empty(ui.hintBar);
    (list || []).forEach(function (h) {
      if (!h) return;
      var b = el('div', 'hint' + (h.side ? ' hint-side' : ''), ui.hintBar);
      if (/^(red|green|yellow|blue)$/.test(h.k)) el('i', 'key key-' + h.k, b); else el('span', 'cap', b, h.k);
      el('span', '', b, h.t);
      if (h.a) b.addEventListener('click', function () { ui.press(h.a); });
    });
  };

  /* ---------- router ---------- */
  var stack = [], overlays = [];
  ui.screens = {};
  ui.current = function () { return stack[stack.length - 1]; };
  ui.go = function (id, params, replace) {
    var from = ui.current(), to = ui.screens[id];
    if (replace === 'all') stack = []; else if (replace) stack.pop();
    var at = stack.indexOf(to); if (at >= 0) stack = stack.slice(0, at);
    stack.push(to); swap(from, to, params);
  };
  ui.back = function () {
    if (stack.length < 2) return ui.confirmExit();
    var from = stack.pop(); swap(from, ui.current(), null, true);
  };
  function swap(from, to, params, back) {
    if (from && from !== to) { if (from.el) ui.cls(from.el, 'show', false); if (from.leave) from.leave(to); }
    if (!to.built) { to.built = true; to.build(); }
    ui.root.setAttribute('data-screen', to.id);
    if (to.el) ui.cls(to.el, 'show', true);
    ui.hints(to.hints ? to.hints() : []);
    to.enter(params || {}, !!back, from);
  }
  ui.rehint = function () { var c = ui.current(); if (c) ui.hints(c.hints ? c.hints() : []); };
  ui.confirmExit = function () {
    ui.dialog({ title: t('exitQ'), items: [{ t: t('stay') }, { t: t('exit'), f: ui.exit }] });
  };
  ui.exit = function () {
    try { HB.player.stop(); } catch (e) {}
    try { window.tizen.application.getCurrentApplication().exit(); return; } catch (e) {}
    if (ui.onExit) ui.onExit();
  };

  /* ---------- keys: OK acts on release where a long press means something ---------- */
  var ok = { down: false, at: 0, timer: 0, long: false }, last = { a: null, at: 0 };
  function target() { return overlays[overlays.length - 1] || ui.current(); }
  ui.down = function (a, rep) {
    var now = Date.now(), s = target();
    if (!s || ui.busy) { if (a === 'back' && ui.busy && !rep && ui.onBusyBack) ui.onBusyBack(); return; }
    if (a === 'ok') {
      if (ok.down && (rep || now - ok.at < 700)) { ok.at = now; if (s.okRepeat && s.okRepeat()) s.key('ok', true); return; }
      ok.down = true; ok.at = now; ok.long = false; ok.s = null; clearTimeout(ok.timer);
      if (s.long && (!s.canLong || s.canLong())) {
        ok.s = s;
        ok.timer = setTimeout(function () { ok.long = true; if (target() === ok.s) ok.s.long(); ok.s = null; }, 550);
      } else s.key('ok', false);
      return;
    }
    if (!rep) rep = last.a === a && now - last.at < 130 && last.held;
    last.held = true; last.a = a; last.at = now;
    if (rep && !/^(up|down|left|right|chup|chdown)$/.test(a)) return;
    s.key(a, !!rep);
  };
  ui.up = function (a) {
    if (a !== 'ok') { last.held = false; return; }
    clearTimeout(ok.timer);
    var s = ok.s; ok.down = false; ok.s = null;
    if (s && !ok.long && target() === s && !ui.busy) s.key('ok', false);
  };
  ui.press = function (a) { ui.down(a, false); ui.up(a); };
  ui.bindKeys = function () {
    document.addEventListener('keydown', function (e) {
      var a = HB.keys.map(e); if (!a) return;
      e.preventDefault(); ui.down(a, e.repeat);
    });
    document.addEventListener('keyup', function (e) { var a = HB.keys.map(e); if (a) ui.up(a); });
    window.addEventListener('blur', function () { clearTimeout(ok.timer); ok.down = false; ok.s = null; last.held = false; });
  };

  /* ---------- toast, busy, number entry ---------- */
  var toastTimer;
  ui.toast = function (s, icon, ms) {
    ui.empty(ui.toastEl); if (icon) ui.icon(icon, ui.toastEl, 'toast-' + icon); el('span', '', ui.toastEl, s);
    ui.cls(ui.toastEl, 'show', true); clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.cls(ui.toastEl, 'show', false); }, ms || 2400);
  };
  ui.setBusy = function (s, onBack) { ui.busy = !!s; ui.onBusyBack = onBack || null; if (s) ui.text(ui.busyText, s); ui.cls(ui.busyEl, 'show', !!s); };

  var num = { s: '', timer: 0, cb: null };
  ui.digit = function (d, cb) {
    if (num.s.length >= 5) num.s = '';
    if (!num.s && d === '0') return;
    num.s += d; num.cb = cb;
    var c = ui.data.byNum(+num.s);
    ui.text(ui.numBig, num.s); ui.text(ui.numName, c ? c.name : t('noChannel'));
    ui.cls(ui.numEl, 'show', true); clearTimeout(num.timer);
    num.timer = setTimeout(ui.digitDone, 1500);
  };
  ui.digitDone = function () {
    if (!num.s) return false;
    clearTimeout(num.timer);
    var c = ui.data.byNum(+num.s), cb = num.cb; num.s = '';
    ui.cls(ui.numEl, 'show', false);
    if (c && cb) cb(c);
    return true;
  };
  ui.digitCancel = function () { if (!num.s) return false; clearTimeout(num.timer); num.s = ''; ui.cls(ui.numEl, 'show', false); return true; };

  /* ---------- dialog and menu ---------- */
  ui.dialog = function (o) {
    var d = { i: o.index || 0 }, wrap = el('div', 'dlg-wrap', ui.top), box = el('div', 'dlg' + (o.wide ? ' dlg-wide' : ''), wrap), btns = [];
    if (o.title) el('div', 'dlg-title', box, o.title);
    if (o.sub) el('div', 'dlg-sub', box, o.sub);
    if (o.text) el('div', 'dlg-text', box, o.text);
    var list = el('div', 'dlg-list', box);
    d.items = o.items;
    function draw() {
      btns.forEach(function (b, i) { ui.cls(b.el, 'on', i === d.i); ui.text(b.v, typeof d.items[i].v === 'function' ? d.items[i].v() : d.items[i].v); });
    }
    o.items.forEach(function (it, i) {
      var b = el('div', 'btn' + (it.danger ? ' btn-danger' : ''), list);
      el('span', 'btn-t', b, it.t);
      btns.push({ el: b, v: el('span', 'btn-v', b) });
      b.addEventListener('click', function () { d.i = i; draw(); d.key('ok'); });
    });
    d.close = function () { var k = overlays.indexOf(d); if (k < 0) return; overlays.splice(k, 1); ui.cls(wrap, 'show', false); setTimeout(function () { ui.top.removeChild(wrap); }, 180); if (o.onClose) o.onClose(); };
    d.key = function (a) {
      if (a === 'up') d.i = Math.max(0, d.i - 1);
      else if (a === 'down') d.i = Math.min(btns.length - 1, d.i + 1);
      else if (a === 'back') { d.close(); if (o.onBack) o.onBack(); return; }
      else if (a === 'ok') { var it = d.items[d.i]; if (!it.keep) d.close(); if (it.f) it.f(); if (!it.keep) return; }
      draw();
    };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) d.key('back'); });
    overlays.push(d); draw(); void wrap.offsetWidth; ui.cls(wrap, 'show', true);
    return d;
  };
  ui.closeDialogs = function () { overlays.slice().forEach(function (d) { d.close(); }); };
  ui.overlayOpen = function () { return overlays.length > 0; };

  /* ---------- the window: live picture showing through a hole in the room ----------
     Four solid "curtains" surround the hole. Full screen = they slide off along the same curve,
     so the window grows from its place while only transforms are animated. The page itself stays
     transparent, as AVPlay paints beneath it. */
  var W = ui.win = { ch: null, want: null, state: 'idle', full: false, timer: 0 };
  W.build = function (root) {
    W.cover = el('div', 'cover', root);
    var c = W.coverIn = el('div', 'cover-in', W.cover);
    W.tile = new ui.Tile(c, 'tile-xl'); W.msg = el('div', 'cover-msg', c); W.sub = el('div', 'cover-sub', c); W.bar = el('div', 'cover-bar', c); el('i', '', W.bar);
    W.room = el('div', 'room', root);
    ['t', 'l', 'r', 'b'].forEach(function (k) { el('div', 'curtain curtain-' + k, W.room); });
    W.frame = el('div', 'frame', W.room);
    W.solid = el('div', 'solid', W.room);
    W.frame.addEventListener('click', function () { var s = ui.current(); if (s && s.openFull) s.openFull(); });
    W.cover.addEventListener('click', function () { if (W.full) ui.press('ok'); });
    ui.video.addEventListener('click', function () { if (W.full) ui.press('ok'); });
  };
  W.attach = function () {
    HB.player.init(ui.video); W.subtitles();
    ui.cls(ui.root, 'plane', HB.player.kind === 'avplay');
    HB.player.on('state', function (s, info) {
      if (s && typeof s === 'object') { info = s; s = s.state; }
      W.state = s === 'idle' && info && info.ended ? 'error' : s; W.info = info || {}; W.paint();
      if (W.onState) W.onState(s, W.info);
    });
  };
  /* Text subtitles that the TV hands over instead of drawing. */
  W.subtitles = function () {
    var b = el('div', 'subs', ui.top), tm; ui.top.insertBefore(b, ui.top.firstChild);
    try { HB.player.on('subtitle', function (s) {
      ui.text(b, String((s && s.text) || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));
      clearTimeout(tm); if (s && s.duration > 0) tm = setTimeout(function () { ui.text(b, ''); }, s.duration);
    }); } catch (e) {}
  };
  W.open = function (on) { ui.cls(W.solid, 'show', !on); if (!on) { clearTimeout(W.timer); W.want = null; } };
  W.rect = function () { return W.full ? FULL : PREVIEW; };
  /* The focused channel changed: cover the picture now, start the stream only when focus rests. */
  W.focus = function (ch, rest) {
    clearTimeout(W.timer); W.want = ch;
    if (ch && W.ch && ch.id === W.ch.id && W.state !== 'idle') return W.paint();
    W.paint();
    if (ch) W.timer = setTimeout(function () { W.tune(ch); }, rest || 450);
  };
  W.tune = function (ch, force) {
    clearTimeout(W.timer); W.want = ch;
    if (!force && W.ch && W.ch.id === ch.id && W.state !== 'idle' && W.state !== 'error') return W.paint();
    W.ch = ch; W.state = 'loading'; W.info = {}; W.paint();
    try { HB.player.play(ch, W.rect()); } catch (e) { W.state = 'error'; W.paint(); }
  };
  W.stop = function () { clearTimeout(W.timer); W.want = null; W.ch = null; W.state = 'idle'; try { HB.player.stop(); } catch (e) {} };
  W.setFull = function (on) {
    if (W.full === on) return;
    W.full = on; ui.cls(ui.root, 'is-full', on);
    if (W.ch && W.state !== 'idle') { try { HB.player.setRect(W.rect()); } catch (e) {} }
    W.paint();
  };
  W.paint = function () {
    var ch = W.want || W.ch, same = ch && W.ch && ch.id === W.ch.id, live = same && W.state === 'playing';
    ui.cls(W.cover, 'off', live);
    if (!ch) { W.tile.set(null); ui.text(W.msg, ''); ui.text(W.sub, ''); ui.cls(W.bar, 'show', false); return; }
    W.tile.set(ch, 0);
    var err = same && W.state === 'error', n = same && W.info && (W.info.attempt || W.info.retry);
    ui.cls(W.cover, 'err', err);
    ui.text(W.msg, err ? t(W.info.ended ? 'ended' : 'errTitle') : n ? t('reconnect', { n: n }) : same && W.state === 'buffering' ? t('buffering') : t('loadingCh'));
    ui.text(W.sub, err ? t(W.full ? 'errRetry' : 'errText') : '');
    ui.cls(W.bar, 'show', !err && !live);
  };

  /* ---------- channel data of the open playlist ---------- */
  var D = ui.data = { channels: [], byId: Object.create(null), groups: [], map: Object.create(null), sort: 'num', playlist: null };
  var sorted = Object.create(null);
  D.load = function (r) {
    D.playlist = r.playlist; D.channels = r.channels || []; D.byId = Object.create(null); D.map = Object.create(null); D.nums = Object.create(null); sorted = Object.create(null);
    D.channels.forEach(function (c) { D.byId[c.id] = c; D.nums[c.num] = c; var g = 'g:' + (c.group || ''); (D.map[g] || (D.map[g] = [])).push(c); });
    D.groups = (r.groups || []).map(function (g) { var k = 'g:' + (g.name || ''); return { key: k, name: g.name || '', count: (D.map[k] || []).length }; }).filter(function (g) { return g.count; });
  };
  D.byNum = function (n) { return D.nums && D.nums[n]; };
  D.pick = function (ids) { return ids.map(function (i) { return D.byId[i]; }).filter(Boolean); };
  D.sections = function () {
    return [{ key: '*fav', name: t('fav'), icon: 'heartline', count: D.pick(HB.store.favorites()).length }, { key: '*recent', name: t('recent'), icon: 'clock', count: D.pick(HB.store.recent()).length },
      { key: '*all', name: t('all'), icon: 'grid', count: D.channels.length, last: true }].concat(D.groups.map(function (g) { return g.name ? g : { key: g.key, name: t('nogroup'), count: g.count }; }));
  };
  D.list = function (key) {
    if (key === '*fav') return D.pick(HB.store.favorites());
    if (key === '*recent') return D.pick(HB.store.recent());
    var l = key === '*all' ? D.channels : D.map[key] || [];
    if (D.sort !== 'name') return l;
    if (!sorted[key]) { var c = window.Intl && Intl.Collator ? new Intl.Collator(HB.i18n.lang, { numeric: true, sensitivity: 'base' }) : null; sorted[key] = l.slice().sort(function (a, b) { return c ? c.compare(a.name, b.name) : a.name < b.name ? -1 : 1; }); }
    return sorted[key];
  };
  ui.now = function (ch, at) { try { return ch ? HB.epg.now(ch, at) || null : null; } catch (e) { return null; } };
  ui.nextOf = function (ch, n) { try { return ch ? HB.epg.next(ch, n) || [] : []; } catch (e) { return []; } };
  ui.toggleFav = function (ch) {
    if (!ch) return;
    var on = HB.store.toggleFavorite(ch.id);
    if (typeof on !== 'boolean') on = HB.store.isFavorite(ch.id);
    ui.toast(t(on ? 'favAdded' : 'favRemoved'), on ? 'heart' : 'heartline');
    return on;
  };

  /* ---------- pieces shared by several screens ---------- */
  ui.channelRow = {
    create: function (r) {
      var o = {}; o.num = el('span', 'r-num', r); o.tile = new ui.Tile(r); var b = el('span', 'r-body', r);
      o.name = el('span', 'r-name', b); o.now = el('span', 'r-now', b); var p = el('span', 'r-prog', b); o.prog = p; o.bar = el('i', '', p); o.fav = ui.icon('heart', r, 'r-fav'); return o;
    },
    bind: function (o, ch, i, r) {
      ui.text(o.num, ch.num); o.tile.set(ch); ui.text(o.name, ch.name);
      var p = ui.now(ch), n = Date.now();
      ui.text(o.now, p ? p.title : ch.group || '');
      ui.cls(r, 'bare', !p);
      if (p) ui.scaleX(o.bar, (n - p.start) / (p.stop - p.start));
      ui.cls(r, 'fav', HB.store.isFavorite(ch.id));
    }
  };
  /* Name, programme, time, progress, description. Used beside the preview and over the full picture. */
  ui.Details = function (host) {
    var d = this;
    d.name = el('div', 'd-name', host); d.title = el('div', 'd-title', host);
    var tr = el('div', 'd-time', host); d.time = el('span', 'd-span', tr); d.prog = el('span', 'd-prog', tr); d.bar = el('i', '', d.prog); d.left = el('span', 'd-left', tr);
    d.trow = tr; d.desc = el('div', 'd-desc', host);
  };
  ui.Details.prototype.set = function (ch, p) {
    var d = this, n = Date.now(), cur = ui.now(ch); p = p || cur;
    ui.text(d.name, ch ? ch.name : '');
    if (!ch || !p) { ui.text(d.title, ch ? t('noEpg') : ''); ui.text(d.desc, ch ? t('noEpgText') : ''); ui.cls(d.trow, 'hide', true); ui.cls(d.title, 'dim', true); return; }
    ui.cls(d.title, 'dim', false); ui.cls(d.trow, 'hide', false);
    var on = p.start <= n && p.stop > n;
    ui.text(d.title, p.title); ui.text(d.time, HB.i18n.span(p)); ui.cls(d.prog, 'hide', !on);
    ui.scaleX(d.bar, (n - p.start) / (p.stop - p.start)); ui.text(d.left, on ? HB.i18n.left(p.stop - n) : '');
    ui.text(d.desc, p.desc || t('noDesc'));
  };
  ui.programmeDialog = function (ch, p) {
    p = p || ui.now(ch); if (!ch) return;
    ui.dialog({ wide: true, title: p ? p.title : ch.name, sub: p ? ch.name + ', ' + HB.i18n.span(p) : null, text: p ? p.desc || t('noDesc') : t('noEpgText'), items: [{ t: t('close') }] });
  };
  /* Opens a playlist and goes home. */
  ui.openPlaylist = function (id, toast) {
    ui.closeDialogs(); ui.setBusy(t('loadingList'));
    return HB.store.setActive(id).then(function (r) {
      ui.win.stop(); D.load(r); HB.search.build(D.channels);
      try { var e = HB.epg.load(r.playlist, D.channels); if (e && e.catch) e.catch(function () {}); } catch (x) {}
      ui.setBusy(null); ui.go('home', { fresh: true }, 'all');
      if (toast) ui.toast(toast, 'check', 3500);
    }, function (e) { ui.setBusy(null); ui.loadError(e, function () { ui.openPlaylist(id, toast); }); throw e; });
  };
  ui.loadError = function (e, retry, extra) {
    var items = extra ? [extra] : []; if (retry) items.push({ t: t('tryAgain'), f: retry }); items.push({ t: t('close') });
    ui.dialog({ title: t('failed'), text: HB.i18n.error(e && e.code), items: items });
  };
  ui.addPlaylist = function (o, retry, extra) {
    ui.closeDialogs(); ui.setBusy(t('loadingPl'));
    return HB.store.addPlaylist(o).then(function (p) {
      return ui.openPlaylist(p.id, t('readyPl', { n: HB.i18n.channels(p.count) })).then(function () { return p; });
    }, function (e) { ui.setBusy(null); ui.loadError(e, retry, extra); throw e; });
  };
})();
