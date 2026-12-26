/* Small tools: native calls, buttons, sheets, toasts, long press, windowed list with native scrolling. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, t = M.t;
  var IC = {
    tv: ['s', 'M4 9.500h16v10H4zM8.500 4.500 12 9l3.500-4.500'], expand: ['s', 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'], collapse: ['s', 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'],
    more: ['f', 'M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'], back: ['s', 'M20 12H5M11 5.500 4.500 12l6.500 6.500'],
    chev: ['s', 'M9 5.500 15.500 12 9 18.500'], chevl: ['s', 'M15 5.500 8.500 12l6.500 6.500'], chevd: ['s', 'M5.500 9 12 15.500 18.500 9'], close: ['s', 'M6 6l12 12M18 6 6 18'],
    paste: ['s', 'M9 5H6v15h12V5h-3M9 3.500h6v3.500H9z'], file: ['s', 'M7 3.500h7l4 4V20.500H7zM14 3.500v4h4M12.500 11v6M9.800 14.500l2.700 2.700 2.700-2.700'], grip: ['s', 'M5 9h14M5 15h14'],
    prev: ['f', 'M7 5h2.500v14H7zM19 5.700v12.600a.6.6 0 0 1-1 .5L10 12.500a.6.6 0 0 1 0-1l8-6.300a.6.6 0 0 1 1 .5z'], next: ['f', 'M17 5h-2.500v14H17zM5 5.700v12.600a.6.6 0 0 0 1 .5l8-6.300a.6.6 0 0 0 0-1L6 5.200a.6.6 0 0 0-1 .5z'],
    eye: ['s', 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z']
  };
  Object.keys(IC).forEach(function (k) { ui.icons[k] = IC[k]; });

  /* ---------- native side ---------- */
  /* HB.native exists only inside the app (or with dev/native-mock.js) */
  M.has = function (name) { return !!(HB.native && typeof HB.native[name] === 'function'); };
  M.call = function (name) { return M.has(name) ? HB.native[name].apply(HB.native, [].slice.call(arguments, 1)) : undefined; };
  M.onNative = function (evt, cb) { if (HB.native) HB.native.on(evt, cb); };
  M.haptic = function () { M.call('haptic'); };
  M.info = function () { return (HB.native && HB.native.info) || {}; };

  /* ---------- buttons ---------- */
  /* label and text may be given as {k: key}: then they follow the language */
  var keyed = [];
  M.relabelButtons = function () { keyed.forEach(function (x) { if (x.label) M.aria(x.b, t(x.label)); if (x.text) ui.text(x.b.label, t(x.text)); }); };
  M.btn = function (parent, cls, icon, label, fn, text) {
    var lk = label && label.k, tk = text && text.k; if (lk) label = t(lk); if (tk) text = t(tk);
    var b = el('button', cls, parent); b.type = 'button';
    if (icon) ui.icon(icon, b);
    if (text !== undefined) b.label = el('span', 'lbl', b, text);
    M.aria(b, label); if (lk || tk) keyed.push({ b: b, label: lk, text: tk });
    if (fn) b.addEventListener('click', function (e) { e.stopPropagation(); fn(e); });
    return b;
  };
  M.aria = function (e, s) { if (s && e._a !== s) { e._a = s; e.setAttribute('aria-label', s); } };
  M.heart = function (parent, cls, get) {
    var b = M.btn(parent, 'ib heart ' + (cls || ''), 'heartline', '', function () { var c = get(); if (c) M.fav(c); });
    ui.icon('heart', b);
    b.set = function (ch) { var on = !!ch && HB.store.isFavorite(ch.id); ui.cls(b, 'on', on); if (b._p !== on) { b._p = on; b.setAttribute('aria-pressed', on); } M.aria(b, ch ? t(on ? 'favDel' : 'favAdd') + ': ' + ch.name : ''); };
    return b;
  };
  M.fav = function (ch) { var on = HB.store.toggleFavorite(ch.id); M.haptic(); M.toast(t(on ? 'favAdded' : 'favRemoved'), on ? 'heart' : 'heartline'); return on; };

  /* After a long press the finger is still down, and what has just appeared lies under it: the click that follows its
     release belongs to nobody. Also notices a screen reader: its clicks come without any pointer or key. */
  var down = false, hold = 0, lastInput = 0;
  M.guard = function () { if (down) hold = Infinity; };
  document.addEventListener('pointerdown', function () { down = true; hold = 0; lastInput = Date.now(); }, true);
  ['pointerup', 'pointercancel', 'touchend', 'touchcancel'].forEach(function (n) { document.addEventListener(n, function (e) { if (n.charAt(0) === 't' && e.touches.length) return; if (n === 'pointercancel' && hold === Infinity) return; down = false; lastInput = Date.now(); if (hold === Infinity) hold = Date.now() + 400; }, true); });
  document.addEventListener('keydown', function () { lastInput = Date.now(); }, true);
  document.addEventListener('click', function (e) {
    if (hold && Date.now() < hold) { hold = 0; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.isTrusted && Date.now() - lastInput > 1500) M.reader = true;
  }, true);
  /* Recycled nodes stand in the page in any order, a screen reader goes by that order: sort them when all is still. */
  M.order = function (host, a) {
    if (down) return false; a = a.filter(function (r) { return r.i >= 0; }).sort(function (x, y) { return x.i - y.i; });
    var kids = [].slice.call(host.children), last = -1, bad = a.some(function (r) { var k = kids.indexOf(r.el), b = k < last; last = k; return b; }); if (!bad) return true;
    /* the focused node stays where it is, or it would lose the focus */
    var f = a.filter(function (r) { return r.el.contains(document.activeElement); })[0] || a[0], seen = false;
    a.forEach(function (r) { if (r === f) seen = true; else if (seen) host.appendChild(r.el); else host.insertBefore(r.el, f.el); });
    return true;
  };

  /* Tap and long press on one element; a scroll cancels both. */
  M.press = function (host, find, tap, long) {
    var tm = 0, x = 0, y = 0, at = 0;
    function stop() { clearTimeout(tm); tm = 0; }
    function fire(r) { at = Date.now(); M.guard(); long(r); }
    host.addEventListener('pointerdown', function (e) {
      stop(); if (e.button) return;
      var r = find(e.target); if (!r) return; x = e.clientX; y = e.clientY;
      tm = setTimeout(function () { tm = 0; M.haptic(); fire(r); }, 480);
    });
    host.addEventListener('pointermove', function (e) { if (tm && Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 12) stop(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { host.addEventListener(n, stop); });
    host.addEventListener('contextmenu', function (e) { e.preventDefault(); var r = find(e.target); if (r && Date.now() - at > 900) { stop(); fire(r); } });
    host.addEventListener('click', function (e) { var r = find(e.target); if (r) tap(r, e); }, true);
  };

  /* ---------- toast ---------- */
  var tt;
  M.toast = function (s, icon, ms) {
    var b = M.toastEl; ui.empty(b); if (icon) ui.icon(icon, b); el('span', '', b, s);
    ui.cls(b, 'show', true); clearTimeout(tt); tt = setTimeout(function () { ui.cls(b, 'show', false); }, ms || 2200);
  };

  /* ---------- bottom sheet; the newest one gets Back ---------- */
  M.layers = [];
  M.sheet = function (o) {
    clearTimeout(tt); ui.cls(M.toastEl, 'show', false);
    var wrap = el('div', 'sheet-wrap', M.layer), box = el('div', 'sheet' + (o.tall ? ' tall' : ''), wrap), grab = el('div', 'grab', box), s = { box: box }, before = document.activeElement;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.tabIndex = -1; if (o.title) box.setAttribute('aria-label', o.title);
    if (o.title) { var h = el('div', 'sheet-h', box); if (o.ch) new ui.Tile(h).set(o.ch, 0); var hb = el('div', 'sheet-hb', h); el('div', 'sheet-t', hb, o.title); if (o.sub) el('div', 'sheet-s', hb, o.sub); }
    var body = s.body = el('div', 'sheet-b', box);
    if (o.text) el('p', 'sheet-p', body, o.text);
    (o.items || []).filter(Boolean).forEach(function (it) {
      var b = M.btn(body, 'item' + (it.danger ? ' danger' : '') + (it.on ? ' on' : ''), it.icon, it.v ? it.t + ', ' + it.v : it.t, function () { if (!it.keep) s.close(); if (it.f) it.f(b); }, it.t);
      if (it.v !== undefined) b.val = el('span', 'val', b, it.v);
      if (it.on !== undefined) { b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', !!it.on); if (it.on) ui.icon('check', b, 'tick'); }
    });
    s.close = s.back = function () {
      var k = M.layers.indexOf(s); if (k < 0) return; M.layers.splice(k, 1);
      ui.cls(wrap, 'show', false); setTimeout(function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 240);
      if (o.onClose) o.onClose(); if (before && before.focus && document.contains(before)) before.focus({ preventScroll: true });
    };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) s.close(); });
    /* pull down to close */
    var y0 = null, dy = 0;
    box.addEventListener('touchstart', function (e) { y0 = body.scrollTop <= 0 || !body.contains(e.target) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    box.addEventListener('touchmove', function (e) {
      if (y0 === null) return; dy = e.touches[0].clientY - y0;
      if (dy < 0) { if (!s.dragging) { y0 = null; } dy = 0; }
      if (dy > 6 || s.dragging) { s.dragging = true; if (e.cancelable) e.preventDefault(); box.style.transition = 'none'; box.style.transform = 'translate3d(0,' + dy + 'px,0)'; }
    }, { passive: false });
    box.addEventListener('touchend', function () { if (!s.dragging) return; s.dragging = false; y0 = null; box.style.transition = ''; box.style.transform = ''; if (dy > 90) s.close(); });
    M.layers.push(s); void wrap.offsetWidth; ui.cls(wrap, 'show', true); box.focus({ preventScroll: true });
    return s;
  };
  M.ask = function (o) { return M.sheet({ title: o.title, text: o.text, items: [{ t: t('cancel') }, { t: o.ok, danger: o.danger, f: o.f }] }); };

  /* Full description and the schedule of a channel. */
  M.guide = function (ch) {
    var now = Date.now(), cur = ui.now(ch), all = [];
    try { all = HB.epg.day(ch) || []; } catch (e) {}
    all = all.filter(function (p) { return p.stop > now - 3 * 3600e3; });
    var s = M.sheet({ title: ch.name, sub: t('channelNo', { n: ch.num }) + (ch.group ? ', ' + ch.group : ''), ch: ch, tall: all.length > 3 }), day = '', on = null;
    if (!all.length) { el('p', 'sheet-p', s.body, t('noGuide')); return s; }
    all.forEach(function (p) {
      var d = new Date(p.start).toDateString();
      if (day && d !== day) el('div', 'g-day', s.body, new Date(p.start).toLocaleDateString(HB.i18n.lang === 'en' ? 'en-GB' : 'ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }));
      day = d;
      var live = cur && p.start === cur.start, r = el('div', 'g-p' + (live ? ' on' : p.stop <= now ? ' past' : ''), s.body);
      el('div', 'g-t', r, HB.i18n.time(p.start)); var b = el('div', 'g-b', r); el('div', 'g-n', b, p.title);
      if (live) { on = r; var pr = el('div', 'prog', b); ui.scaleX(el('i', '', pr), (now - p.start) / (p.stop - p.start)); }
      if (p.desc) el('div', 'g-d', b, p.desc);
    });
    if (on) s.body.scrollTop = Math.max(0, on.offsetTop - s.body.offsetTop - 8);
    return s;
  };

  /* ---------- windowed list inside a natively scrolling box ----------
     Rows are absolutely placed in a box of the full height, so the finger moves real pixels and the browser keeps its fling.
     o: {scroller, create(row)->refs, bind(refs,item,i,row), tap(i), long(i), bubble(item)} */
  function List(host, o) {
    var v = this; v.o = o; v.items = []; v.host = host; v.rows = []; v.sc = o.scroller; v.from = 0; v.to = 0;
    host.classList.add('rows'); host.setAttribute('role', 'list');
    v.sc.addEventListener('scroll', function () { if (!v.raf) v.raf = requestAnimationFrame(function () { v.raf = 0; v.draw(); v.thumbSync(true); }); }, { passive: true });
    M.press(host, function (n) { if (n.closest('.ib,.grip')) return null; var r = n.closest('.row'); return r && r._i !== undefined ? r : null; }, function (r) { o.tap(r._i); }, function (r) { o.long(r._i); });
    v.thumb();
  }
  M.List = List;
  var P = List.prototype;
  P.set = function (items, keep) { this.items = items; ui.cls(this.host, 'big-list', items.length > 60); this.host.style.height = items.length * M.rowH + 'px'; this.rows.forEach(function (r) { r.i = -1; }); if (!keep) this.top = null; this.draw(); this.thumbSync(false); };
  P.offset = function () { return this.host.getBoundingClientRect().top - this.sc.getBoundingClientRect().top + this.sc.scrollTop; };
  P.draw = function () {
    var v = this, H = M.rowH, h = v.sc.clientHeight; if (!h || !v.host.offsetParent) return;
    var st = v.sc.scrollTop - v.offset(), n = v.items.length, vis = Math.ceil(h / H), over = Math.max(6, vis);
    var from = Math.max(0, Math.floor(st / H) - over), to = Math.min(n, Math.ceil((st + h) / H) + over), ring = vis + over * 2 + 2, i, r;
    while (v.rows.length < ring) { var e = el('div', 'row', v.host); e.setAttribute('role', 'button'); e.tabIndex = 0; v.rows.push({ el: e, refs: v.o.create(e), i: -1 }); }
    ring = v.rows.length; v.from = from; v.to = to;
    for (i = from; i < to; i++) {
      r = v.rows[i % ring];
      if (r.i !== i) { r.i = r.el._i = i; r.el.style.transform = 'translate3d(0,' + i * H + 'px,0)'; if (r.off) { r.off = false; r.el.style.display = ''; } v.o.bind(r.refs, v.items[i], i, r.el); }
    }
    for (i = 0; i < ring; i++) { r = v.rows[i]; if ((r.i < from || r.i >= to) && !r.off) { r.off = true; r.i = -1; r.el._i = undefined; r.el.style.display = 'none'; } }
    clearTimeout(v.ot); v.ot = setTimeout(function again() { if (!v.drag && !M.order(v.host, v.rows)) v.ot = setTimeout(again, 300); }, 260);
  };
  P.refresh = function () { var v = this; v.rows.forEach(function (r) { if (r.i >= 0 && v.items[r.i]) v.o.bind(r.refs, v.items[r.i], r.i, r.el); }); };
  /* pad: what covers the top of the box (sticky chips) */
  P.show = function (i, pad) {
    var v = this, y = v.offset() + i * M.rowH, st = v.sc.scrollTop, h = v.sc.clientHeight; pad = pad || 0;
    if (y < st + pad) v.sc.scrollTop = y - pad - M.rowH * 0.5; else if (y + M.rowH > st + h) v.sc.scrollTop = y - h + M.rowH * 1.5;
    v.draw();
  };
  /* A thumb to cross thousands of channels in one move. */
  P.thumb = function () {
    var v = this, box = v.sc.parentNode, th = v.th = el('div', 'thumb', box), y0 = 0, s0 = 0; el('i', '', th); v.bub = el('div', 'bubble', th); th.setAttribute('aria-hidden', 'true');
    th.addEventListener('pointerdown', function (e) { e.preventDefault(); try { th.setPointerCapture(e.pointerId); } catch (x) {} v.drag = true; y0 = e.clientY; s0 = v.sc.scrollTop; ui.cls(th, 'drag', true); M.haptic(); v.thumbSync(true); });
    th.addEventListener('pointermove', function (e) { if (!v.drag) return; var room = v.sc.clientHeight - th.offsetHeight - 16; v.sc.scrollTop = s0 + (e.clientY - y0) / room * (v.sc.scrollHeight - v.sc.clientHeight); });
    ['pointerup', 'pointercancel'].forEach(function (n) { th.addEventListener(n, function () { v.drag = false; ui.cls(th, 'drag', false); v.thumbSync(true); }); });
  };
  P.thumbSync = function (moved) {
    var v = this, sc = v.sc, max = sc.scrollHeight - sc.clientHeight, big = v.items.length > 60 && !!v.host.offsetParent;
    if (!big) return ui.cls(v.th, 'show', false);
    v.th.style.transform = 'translate3d(0,' + (sc.offsetTop + 8 + (sc.clientHeight - v.th.offsetHeight - 16) * (max ? sc.scrollTop / max : 0)).toFixed(1) + 'px,0)';
    if (v.drag) { var i = Math.max(0, Math.min(v.items.length - 1, Math.round((sc.scrollTop - v.offset()) / M.rowH))); ui.text(v.bub, v.o.bubble(v.items[i])); }
    if (moved) { ui.cls(v.th, 'show', true); clearTimeout(v.tm); if (!v.drag) v.tm = setTimeout(function () { ui.cls(v.th, 'show', false); }, 1400); }
  };
})();
