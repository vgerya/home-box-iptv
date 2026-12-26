/* Channels, favourites and search. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, D = ui.data, V = M.video, t = M.t;
  var L = M.lists = { group: '*all', tab: 'channels', pos: Object.create(null), edit: false };

  /* one row, everywhere the same */
  function create(r) {
    var o = {}; el('span', 'plate', r); o.tile = new ui.Tile(r); var b = el('span', 'r-b', r); o.name = el('span', 'r-n', b); o.now = el('span', 'r-p', b); var p = el('span', 'prog', b); o.prog = p; o.bar = el('i', '', p);
    o.heart = M.heart(r, '', function () { return o.ch; }); o.grip = el('span', 'grip', r); ui.icon('grip', o.grip); return o;
  }
  function bind(o, ch, i, r) {
    var p = ui.now(ch), n = Date.now(), on = !!V.ch && V.ch.id === ch.id; o.ch = ch;
    o.tile.set(ch, 90); ui.text(o.name, ch.name); ui.text(o.now, p ? p.title : ch.group || t('channelNo', { n: ch.num })); ui.cls(o.prog, 'gone', !p);
    if (p) ui.scaleX(o.bar, (n - p.start) / (p.stop - p.start));
    ui.cls(r, 'on', on); o.heart.set(ch); M.aria(r, ch.name + (p ? ', ' + p.title : '') + (on ? ', ' + t('nowOn') : ''));
  }
  function choose(list, i) {
    if (L.edit) return; var ch = list[i]; if (!ch) return;
    if (V.ch && V.ch.id === ch.id && V.state !== 'idle' && V.state !== 'error') { V.ctx = { list: list, index: i }; V.paint(); V.paintInfo(); return V.full(true); }
    V.set(list, i, true); V.flash(); if (M.wide) M.marks(true);
  }
  function menu(list, i) {
    var ch = list[i], f = HB.store.isFavorite(ch.id), inFav = L.tab === 'fav' && list === L.list.items, ids = list.map(function (c) { return c.id; });
    if (L.edit && !inFav) return;
    M.sheet({ title: ch.name, sub: t('channelNo', { n: ch.num }) + (ch.group ? ', ' + ch.group : ''), ch: ch, items: [
      { icon: 'expand', t: t('expand'), f: function () { V.set(list, i, true); V.full(true); } },
      { icon: f ? 'heart' : 'heartline', t: t(f ? 'favDel' : 'favAdd'), f: function () { M.fav(ch); } },
      { icon: 'clock', t: t('guide'), f: function () { M.guide(ch); } },
      inFav && i > 0 ? { icon: 'left', t: t('up'), f: function () { HB.store.moveFavorite(ch.id, -1, ids); } } : null,
      inFav && i < list.length - 1 ? { icon: 'down', t: t('down'), f: function () { HB.store.moveFavorite(ch.id, 1, ids); } } : null,
      inFav && list.length > 1 ? { icon: 'grip', t: t('edit'), f: function () { L.setEdit(true); } } : null
    ] });
  }
  ui.icons.left = ['s', 'M12 19V5M6 11l6-6 6 6']; ui.icons.down = ['s', 'M12 5v14M6 13l6 6 6-6'];

  L.build = function () {
    var v = L.el = el('div', 'view list', M.main), sc = L.sc = el('div', 'scroll', v);
    L.head = el('div', 'sticky', sc);
    var c = L.chipsBox = el('div', 'chips-row', L.head); L.all = M.btn(c, 'ib', 'grid', { k: 'tabChannels' }, L.chooser); L.chips = el('div', 'chips', c);
    var f = L.favHead = el('div', 'fav-row', L.head); L.favT = el('h2', 'h2', f); L.editB = M.btn(f, 'tbtn', null, '', function () { L.setEdit(!L.edit); }, '');
    L.hint = el('div', 'edit-hint', L.head);
    L.empty = el('div', 'empty', sc); L.eIco = el('div', 'e-ico', L.empty); L.eT = el('div', 'e-t', L.empty); L.eP = el('div', 'e-p', L.empty);
    L.list = new M.List(el('div', '', sc), { scroller: sc, create: create, bind: function (o, ch, i, r) { bind(o, ch, i, r); ui.cls(r, 'ghost', L.drag && L.drag.ch === ch); },
      tap: function (i) { choose(L.list.items, i); }, long: function (i) { menu(L.list.items, i); }, bubble: function (ch) { return ch ? ch.num + '  ' + ch.name : ''; } });
    L.dragging(); sc.addEventListener('scroll', function () { ui.cls(L.head, 'stuck', L.scrolled()); }, { passive: true });
    /* search */
    var s = L.sEl = el('div', 'view search', M.main), box = el('div', 'sbox', s), ss = L.ssc = el('div', 'scroll', s);
    ui.icon('search', box); L.q = el('input', 's-in', box); L.q.type = 'search'; L.q.setAttribute('enterkeyhint', 'search'); L.q.autocomplete = 'off'; L.q.spellcheck = false; L.q.setAttribute('autocapitalize', 'off');
    L.qx = M.btn(box, 'ib gone', 'close', { k: 'clearField' }, function () { L.q.value = ''; L.run(); L.q.focus(); });
    L.sHead = el('div', 'res-h', ss); L.sCnt = el('span', 's-cnt'); box.insertBefore(L.sCnt, L.qx); L.sCnt.setAttribute('role', 'status'); L.sEmpty = el('div', 'empty', ss); ui.icon('search', el('div', 'e-ico', L.sEmpty)); L.sT = el('div', 'e-t', L.sEmpty); L.sP = el('div', 'e-p', L.sEmpty);
    L.res = new M.List(el('div', '', ss), { scroller: ss, create: create, bind: bind, tap: function (i) { L.q.blur(); choose(L.res.items, i); }, long: function (i) { L.q.blur(); menu(L.res.items, i); }, bubble: function (ch) { return ch ? ch.name : ''; } });
    ss.addEventListener('scroll', function () { if (M.tab === 'search') L.sKeep = ss.scrollTop; }, { passive: true });
    L.q.addEventListener('input', function () { L.run(); }); L.q.addEventListener('keydown', function (e) { if (e.keyCode === 13) L.q.blur(); });
    ss.addEventListener('touchmove', function () { if (document.activeElement === L.q) L.q.blur(); }, { passive: true });
    HB.store.on('favorites', L.favChanged); HB.epg.on('update', L.tick);
  };
  L.words = function () {
    ui.text(L.favT, t('fav')); L.q.placeholder = t('searchHint'); M.aria(L.q, t('searchHint')); 
    ui.text(L.editB.label, t(L.edit ? 'done' : 'edit')); ui.text(L.hint, t('editHint'));
  };
  L.tick = function () { L.list.refresh(); L.res.refresh(); V.paintInfo(); if (M.full.on) M.full.paint(); };
  M.recentChanged = function () { if (L.shown === '*recent') return; if (M.tab === 'search' && !L.q.value.trim()) return; };
  /* the light plate moves to the new channel; after a swipe the list follows if it is what the eye sees */
  M.marks = function (follow) {
    L.list.refresh(); L.res.refresh();
    var sl = M.wide && follow && L.shownList(); if (sl && V.ctx.list === sl.items) return sl.show(V.ctx.index, sl === L.list ? L.head.offsetHeight : 0);
    if (follow && L.scrolled() && V.ctx.list === L.list.items) L.list.show(V.ctx.index, L.head.offsetHeight);
  };
  L.scrolled = function () { return L.sc.scrollTop > (V.infoEl.parentNode === L.sc && V.infoEl.offsetHeight ? V.infoEl.offsetHeight - 40 : M.tab === 'fav' ? 4 : 40); };
  /* the list on the screen */
  L.shownList = function () { return M.tab === 'search' ? L.res : M.tab === 'playlists' ? null : L.list; };

  /* ---------- groups ---------- */
  L.sections = function () { return D.sections().filter(function (g) { return g.key !== '*fav'; }).sort(function (a, b) { return (a.key === '*all' ? 0 : a.key === '*recent' ? 1 : 2) - (b.key === '*all' ? 0 : b.key === '*recent' ? 1 : 2); }); };
  L.fillChips = function () {
    var a = L.sections(), cut = a.slice(0, 60); if (!cut.some(function (g) { return g.key === L.group; })) cut = cut.concat(a.filter(function (g) { return g.key === L.group; }));
    ui.empty(L.chips); L.chipEls = Object.create(null);
    cut.forEach(function (g) { var b = M.btn(L.chips, 'chip', null, g.name + ', ' + HB.i18n.channels(g.count), function () { L.pick(g.key); }, g.name); L.chipEls[g.key] = b; });
    ui.cls(L.all, 'gone', a.length < 7); L.markChip(false);
  };
  L.markChip = function (smooth) {
    Object.keys(L.chipEls || {}).forEach(function (k) { var on = k === L.group; ui.cls(L.chipEls[k], 'on', on); L.chipEls[k].setAttribute('aria-pressed', on); });
    var b = L.chipEls && L.chipEls[L.group]; if (!b) return; var x = b.offsetLeft - (L.chips.clientWidth - b.offsetWidth) / 2;
    if (smooth && L.chips.scrollTo) { try { L.chips.scrollTo({ left: x, behavior: 'smooth' }); return; } catch (e) {} } L.chips.scrollLeft = x;
  };
  L.chooser = function () {
    M.sheet({ title: t('tabChannels'), tall: true, items: L.sections().map(function (g) { return { t: g.name, v: HB.i18n.num(g.count), on: g.key === L.group, f: function () { L.pick(g.key); } }; }) });
  };
  L.pick = function (key) {
    if (key === L.group) { L.sc.scrollTop = Math.min(L.sc.scrollTop, L.listTop()); return; }
    L.keep(); L.group = key; if (!L.chipEls[key]) L.fillChips(); L.markChip(true); L.fill(); V.save();
  };
  /* where the list starts when the chips are stuck */
  L.listTop = function () { return Math.max(0, L.list.offset() - L.head.offsetHeight); };
  L.keep = function () { if (L.shown) L.pos[L.shown] = L.sc.scrollTop - L.listTop(); };
  L.fill = function () {
    var key = L.tab === 'fav' ? '*fav' : L.group, items = D.list(key), was = L.sc.scrollTop, top = L.listTop(), none = !items.length, k = key === '*fav' ? 'Fav' : key === '*recent' ? 'Recent' : 'Group';
    var same = L.shown === key; L.shown = key; L.list.set(items);
    ui.cls(L.empty, 'show', none);
    if (none) { ui.empty(L.eIco); ui.icon(k === 'Fav' ? 'heartline' : k === 'Recent' ? 'clock' : 'grid', L.eIco); ui.text(L.eT, t('empty' + k)); ui.text(L.eP, t(k === 'Fav' ? 'favHint' : 'empty' + k + 'Text')); }
    ui.cls(L.editB, 'gone', L.tab !== 'fav' || items.length < 2);
    /* a new group opens from its first channel, a visited one from its old place; the description stays if it was in view */
    if (!same) { var p = L.pos[key]; L.sc.scrollTop = was < top - 4 && !(p > 0) ? was : top + Math.max(0, p || 0); }
    L.list.draw();
  };
  L.fresh = function () { L.pos = Object.create(null); L.shown = null; L.q.value = ''; L.setEdit(false); L.fillChips(); L.fill(); L.sc.scrollTop = 0; L.run(); };
  L.enter = function (tab) {
    L.sTop = L.sKeep;
    if (L.tab !== tab && (tab === 'fav' || tab === 'channels')) { L.setEdit(false); L.tab = tab; ui.cls(L.chipsBox, 'gone', tab === 'fav'); ui.cls(L.favHead, 'gone', tab !== 'fav'); L.fill(); }
    L.list.draw(); if (tab === 'search') { if (L.q.value.trim()) L.res.draw(); else L.run(true); L.ssc.scrollTop = L.sTop || 0; L.res.draw(); }
  };
  L.favChanged = function () {
    if (L.quiet) return;
    if (L.tab === 'fav' && L.shown === '*fav') { var st = L.sc.scrollTop, items = D.list('*fav'); if (V.ctx.list === L.list.items && V.ch) { var i = items.indexOf(V.ch); if (i >= 0) V.ctx = { list: items, index: i }; } L.fill(); L.sc.scrollTop = st; if (items.length < 2) L.setEdit(false); if (M.tab === 'fav') V.rebase(); }
    L.list.refresh(); L.res.refresh(); V.iHeart.set(V.ch); if (M.full.on) M.full.paint();
  };

  /* ---------- rearranging favourites ---------- */
  L.setEdit = function (on) { L.edit = !!on; ui.cls(L.el, 'edit', L.edit); L.words(); };
  L.dragging = function () {
    var v = L.list, g = null;
    v.host.addEventListener('pointerdown', function (e) {
      if (!L.edit) return; var h = e.target.closest('.grip'), r = h && h.closest('.row'); if (!r || r._i === undefined) return;
      e.preventDefault(); var b = r.getBoundingClientRect(), i = r._i, c = r.cloneNode(true);
      try { v.host.setPointerCapture(e.pointerId); } catch (x) {}
      c.className = 'row lift'; c.style.transform = ''; c.style.left = b.left + 'px'; c.style.top = b.top + 'px'; c.style.width = b.width + 'px'; M.app.appendChild(c); M.haptic();
      g = L.drag = { ch: v.items[i], from: i, at: i, el: c, y: e.clientY, last: e.clientY, off: e.clientY - b.top, ids: v.items.map(function (x) { return x.id; }), w: { list: v.items } }; v.items = v.items.slice(); v.refresh();
      g.tm = setInterval(function () { var s = L.sc.getBoundingClientRect(), z = 70, d = g.last < s.top + z + L.head.offsetHeight ? -9 : g.last > s.bottom - z ? 9 : 0; if (d) { L.sc.scrollTop += d; move(g.last); } }, 16);
    });
    function move(y) {
      g.last = y; g.el.style.transform = 'translate3d(0,' + Math.max(y - g.y, L.sc.getBoundingClientRect().top - g.y + g.off) + 'px,0)';
      var i = Math.max(0, Math.min(v.items.length - 1, Math.floor((y - L.sc.getBoundingClientRect().top + L.sc.scrollTop - v.offset()) / M.rowH)));
      if (i === g.at) return; v.items.splice(i, 0, v.items.splice(g.at, 1)[0]); g.at = i; v.rows.forEach(function (r) { r.i = -1; }); v.draw(); M.haptic();
    }
    v.host.addEventListener('pointermove', function (e) { if (g) { e.preventDefault(); move(e.clientY); } });
    function drop() {
      if (!g) return; var x = g, d = x.at > x.from ? 1 : -1, k; clearInterval(x.tm); g = L.drag = null; if (x.el.parentNode) x.el.parentNode.removeChild(x.el);
      L.quiet = true; for (k = x.from; k !== x.at; k += d) HB.store.moveFavorite(x.ch.id, d, x.ids); L.quiet = false; L.favChanged();
    }
    v.host.addEventListener('pointerup', drop); v.host.addEventListener('pointercancel', drop);
    v.host.addEventListener('touchmove', function (e) { if (g && e.cancelable) e.preventDefault(); }, { passive: false });
  };

  /* ---------- search ---------- */
  L.run = function (keep) {
    var q = L.q.value.trim(), l = q ? HB.search.query(q, 300) : D.list('*recent'); ui.cls(L.qx, 'gone', !L.q.value);
    L.res.set(l); if (!keep) L.ssc.scrollTop = L.sTop = L.sKeep = 0; L.res.draw();
    ui.text(L.sHead, !l.length || q ? '' : t('recentHere')); ui.text(L.sCnt, !q || !l.length ? '' : l.length >= 300 ? '300+' : HB.i18n.channels(l.length)); if (M.tab === 'search') V.rebase();
    ui.cls(L.sEmpty, 'show', !l.length); ui.text(L.sT, t(q ? 'nothing' : 'emptySearch')); ui.text(L.sP, t(q ? 'nothingText' : 'startSearchText'));
  };
})();
