/* The lit window: a carousel with the live picture in the middle and the neighbours at its sides, the mini player,
   and the one place that tells the player where the picture is.
   The native video lies under the page. It never follows a finger: while the cards move, the middle card is covered by
   its poster, and the picture appears again when it stands still. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, D = ui.data, t = M.t, GAP = 10;
  var V = M.video = { ch: null, ctx: { list: [], index: 0 }, state: 'idle', info: {}, where: '' };

  V.build = function () {
    V.stage = el('div', 'stage', M.side);
    V.frame = el('div', 'win', V.stage); el('div', 'win-glow', V.frame);
    V.track = el('div', 'track', V.stage);
    V.cards = [-2, -1, 0, 1, 2].map(function (o) {
      var c = { el: el('div', 'pcard', V.track), off: o };
      c.tile = new ui.Tile(c.el, 'tile-xl'); c.msg = el('div', 'pc-msg', c.el); c.sub = el('div', 'pc-sub', c.el); c.bar = el('div', 'load', c.el); el('i', '', c.bar);
      if (Math.abs(o) === 1) c.edge = new ui.Tile(c.el, 'tile-edge ' + (o < 0 ? 'te-l' : 'te-r'));
      c.el.setAttribute('aria-hidden', o !== 0); return c;
    });
    V.mid = V.cards[2]; ui.cls(V.mid.el, 'mid', true);
    V.edge = el('div', 'win-edge', V.stage);
    V.big = M.btn(V.edge, 'ib expand', 'expand', { k: 'expand' }, function () { V.full(true); });
    V.cap = el('div', 'win-cap', V.edge); V.capN = el('div', 'cap-n', V.cap); V.capP = el('div', 'cap-p', V.cap);
    V.mid.el.addEventListener('click', V.tap); V.mid.el.setAttribute('role', 'button'); V.mid.el.tabIndex = 0;
    V.swipe(V.stage);
    /* mini player over the bottom bar */
    var m = V.mini = el('div', 'mini', M.shell); V.slot = el('div', 'mini-slot', el('div', 'mini-cell', m)); V.mTile = new ui.Tile(V.slot);
    V.mBody = M.btn(m, 'mini-b', null, { k: 'expand' }, function () { V.full(true); }); V.mName = el('span', 'mini-n', V.mBody); V.mNow = el('span', 'mini-p', V.mBody);
    V.mPrev = M.btn(m, 'ib', 'chevl', { k: 'prev' }, function () { V.step(-1); }); V.mNext = M.btn(m, 'ib', 'chev', { k: 'nextCh' }, function () { V.step(1); });
    m.addEventListener('click', function (e) { if (V.slot.contains(e.target)) V.full(true); });
    /* search and favourites: what is on, right under the wide picture */
    var w = V.wbar = el('div', 'wbar', M.side); V.wBody = M.btn(w, 'wb-b', null, t('guide'), function () { if (V.ch) M.guide(V.ch); }); V.wName = el('span', 'wb-n', V.wBody); V.wNow = el('span', 'wb-p', V.wBody);
    V.wPrev = M.btn(w, 'ib', 'chevl', { k: 'prev' }, function () { V.step(-1); }); V.wNext = M.btn(w, 'ib', 'chev', { k: 'nextCh' }, function () { V.step(1); });
    V.wProg = el('div', 'wprog', V.edge); V.wBar = el('i', '', V.wProg);
    V.buildInfo();
  };

  /* ---------- the description under the window ---------- */
  V.buildInfo = function () {
    var n = V.infoEl = el('div', 'info', M.sideBody), row = el('div', 'nb', n), h, x;
    V.nbL = M.btn(row, 'nbb', 'chevl', '', function () { V.step(-1); }, ''); V.nbR = M.btn(row, 'nbb nbr', null, '', function () { V.step(1); }, ''); ui.icon('chev', V.nbR);
    h = el('div', 'in-h', n); V.iName = el('h1', 'in-name', h); V.iNum = el('span', 'in-num', h); V.iHeart = M.heart(h, '', function () { return V.ch; });
    x = V.iMore = M.btn(n, 'in-more', null, t('guide'), function () { if (V.ch) M.guide(V.ch); });
    V.iTitle = el('span', 'in-title', x); V.iTime = el('span', 'in-time', x); V.iSpan = el('span', '', V.iTime); V.iProg = el('span', 'prog', V.iTime); V.iBar = el('i', '', V.iProg); V.iLeft = el('span', '', V.iTime);
    V.iDesc = el('span', 'in-desc', x); V.iNext = el('span', 'in-next', x);
    V.swipe(n);
  };
  V.paintInfo = function () {
    var ch = V.ch, p = ui.now(ch), n = Date.now(), nx = ui.nextOf(ch, M.split && window.innerHeight > 560 ? 6 : 1), l = V.near(-1), r = V.near(1);
    ui.cls(V.infoEl, 'none', !ch); if (!ch) return;
    ui.text(V.iName, ch.name); ui.text(V.iNum, ch.num); V.iHeart.set(ch);
    ui.text(V.iTitle, p ? p.title : t('noEpg')); ui.cls(V.iTitle, 'dim', !p); ui.cls(V.iTime, 'gone', !p);
    if (p) { ui.text(V.iSpan, HB.i18n.span(p)); ui.scaleX(V.iBar, (n - p.start) / (p.stop - p.start)); ui.text(V.iLeft, HB.i18n.left(p.stop - n)); }
    ui.text(V.iDesc, p ? p.desc || t('noDesc') : t('noGuide')); M.aria(V.iMore, M.say(ch, p)); var key = nx.map(function (x) { return x.start + x.title; }).join() + HB.i18n.h12 + HB.i18n.lang;
    if (V.nxKey !== key) { V.nxKey = key; ui.empty(V.iNext); nx.forEach(function (x, i) { el('span', '', V.iNext, (nx.length === 1 ? t('next') + ' ' : '') + HB.i18n.time(x.start) + '  ' + x.title); }); } ui.cls(V.iNext, 'gone', !nx.length);
    ui.cls(V.infoEl, 'solo', !l);
    ui.text(V.nbL.label, l ? l.name : ''); ui.text(V.nbR.label, r ? r.name : ''); M.aria(V.nbL, l ? t('prev') + ': ' + l.name : ''); M.aria(V.nbR, r ? t('nextCh') + ': ' + r.name : '');
    ui.text(V.mName, ch.name); ui.text(V.mNow, p ? p.title : ch.group || ''); V.mTile.set(ch);
    ui.text(V.wName, ch.name); ui.text(V.wNow, p ? p.title : ch.group || t('channelNo', { n: ch.num })); M.aria(V.wBody, M.say(ch, p)); ui.cls(V.wPrev, 'gone', !l); ui.cls(V.wNext, 'gone', !r);
    ui.cls(V.wProg, 'gone', !p); if (p) ui.scaleX(V.wBar, (n - p.start) / (p.stop - p.start));
  };
  /* what a screen reader says about the description block */
  M.say = function (ch, p) { return t('guide') + ', ' + ch.name + ': ' + (p ? p.title + ', ' + HB.i18n.span(p) + ', ' + HB.i18n.left(p.stop - Date.now()) + '. ' + (p.desc || t('noDesc')) : t('noGuide')); };
  V.near = function (o) { var l = V.ctx.list, n = l.length; return n < 2 ? null : l[(((V.ctx.index + o) % n) + n) % n]; };

  /* In search and favourites the neighbours are the channels of the visible list: a swipe goes through what was found.
     A channel that is not in the list stands before its first and after its last one. */
  V.rebase = function () {
    var l = M.lists.shownList(); if (!l || !V.ch) return; var a = l.items, i = a.indexOf(V.ch);
    if (i >= 0) V.ctx = { list: a, index: i }; else if (M.tab !== 'channels') V.ctx = { list: [V.ch].concat(a), index: 0 };
    else {   /* back on Channels: the list it was playing from, not the favourites or results */
      var h = V.home && V.home.indexOf(V.ch) >= 0 ? V.home : D.list('*all'), k = h.indexOf(V.ch); if (k >= 0) V.ctx = { list: h, index: k };
    }
    if (!V.moving) V.paint(); V.paintInfo();
  };

  /* ---------- choosing a channel ---------- */
  V.set = function (list, i, play) {
    if (!list[i]) return;
    V.ctx = { list: list, index: i }; var ch = list[i], same = V.ch && V.ch.id === ch.id;
    V.ch = ch; clearTimeout(V.tm);
    if (play) { if (!same || V.state === 'idle' || V.state === 'error') V.start(); } else if (!same) V.halt();
    V.paint(); V.paintInfo(); M.marks(); if (M.full.on) M.full.paint();
    clearTimeout(V.sv); V.sv = setTimeout(V.save, 1000);
  };
  V.halt = function () { try { HB.player.stop(); } catch (e) {} V.state = 'idle'; V.info = {}; };
  V.start = function () {
    var ch = V.ch; if (!ch) return; V.state = 'loading'; V.info = {}; V.paused = false; M.widen();
    clearTimeout(V.rt); V.rt = setTimeout(function () { if (V.ch === ch) { HB.store.pushRecent(ch.id); if (M.recentChanged) M.recentChanged(); } }, 4000);
    V.place(0); try { HB.player.play(ch, V.rect); } catch (e) { V.state = 'error'; } V.paint();
  };
  V.save = function () { clearTimeout(V.sv); if (D.playlist && V.ch) { HB.store.set('lastChannel:' + D.playlist.id, V.ch.id); HB.store.set('lastGroup:' + D.playlist.id, M.lists ? M.lists.group : '*all'); } };
  V.tap = function () { if (!V.ch) return; if (V.state === 'idle' || V.state === 'error') V.start(); else V.full(true); };
  V.full = function (on) { if (on && document.activeElement === M.lists.q) M.lists.q.blur(); if (on && V.ch && (V.state === 'idle' || V.state === 'error')) V.start(); M.full.set(on); };
  /* Zapping by swipe or button. The stream waits a moment, so flipping quickly through five channels opens only the last. */
  V.step = function (d, slid) {
    if (V.ctx.list.length < 2) return;
    var go = function () {
      var n = V.ctx.list.length, i = (((V.ctx.index + d) % n) + n) % n;
      V.ctx.index = i; V.ch = V.ctx.list[i]; V.halt(); V.state = 'loading'; if (M.tab !== 'channels') V.rebase(); if (!M.wide) V.follow = true; V.paint(); V.paintInfo(); M.marks(true); if (M.full.on) M.full.paint();
      clearTimeout(V.tm); V.tm = setTimeout(V.start, 350); clearTimeout(V.sv); V.sv = setTimeout(V.save, 1000); V.flash();
    };
    if (slid || !V.stageOn()) return go();
    V.slide(d, go);
  };
  V.togglePause = function () { V.paused = !V.paused; try { if (V.paused) HB.player.pause(); else HB.player.resume(); } catch (e) {} };

  /* ---------- drawing ---------- */
  V.paint = function () {
    M.widen();
    var live = V.state === 'playing' && !V.moving, err = V.state === 'error', a = V.info && V.info.attempt;
    V.cards.forEach(function (c) {
      var ch = c.off ? V.near(c.off) : V.ch; ui.cls(c.el, 'void', !ch); if (!ch) return;
      if (c.ch !== ch) { c.ch = ch; c.tile.set(ch, c.off ? 60 : 0); if (c.edge) c.edge.set(ch, 60); }
      if (c.off || V.moving) { var p = ui.now(ch); ui.text(c.msg, ch.name); ui.text(c.sub, p ? p.title : ''); ui.cls(c.bar, 'show', false); }
    });
    if (!V.moving) {
      ui.text(V.mid.msg, err ? t(V.info.ended ? 'ended' : 'errTitle') : V.state === 'idle' ? t('tapToPlay') : a ? t('reconnect', { n: a }) : t(V.state === 'buffering' ? 'buffering' : 'loadingCh'));
      ui.text(V.mid.sub, err ? M.streamError(V.info.code) + ' ' + t('errTap') : ''); ui.cls(V.mid.bar, 'show', /loading|buffering/.test(V.state));
      M.aria(V.mid.el, V.ch ? V.ch.name + ', ' + (live ? t('expand') : V.mid.msg.textContent) : '');
    }
    ui.cls(V.mid.el, 'live', live); ui.cls(V.slot, 'live', live); ui.cls(M.app, 'playing', live); ui.cls(V.track, 'moving', !!V.moving); ui.cls(V.big, 'gone', !live);
    var awake = V.state !== 'idle' && !err && !V.paused; if (awake !== V.awake) { V.awake = awake; M.call('keepScreenOn', awake); }
  };
  /* The name over the picture, when the description has been scrolled away. */
  V.flash = function () {
    if (!V.stageOn() || M.split || M.wide || !M.lists.scrolled()) return ui.cls(V.cap, 'show', false);
    var p = ui.now(V.ch); ui.text(V.capN, V.ch.name); ui.text(V.capP, p ? p.title : ''); ui.cls(V.cap, 'show', true);
    clearTimeout(V.ct); V.ct = setTimeout(function () { ui.cls(V.cap, 'show', false); }, 3200);
  };

  /* ---------- swiping ---------- */
  V.shift = function (x, ms) { V.track.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.2,.8,.3,1)' : 'none'; V.track.style.transform = 'translate3d(' + x + 'px,0,0)'; };
  V.slide = function (d, done) {
    if (V.anim) V.anim(); V.moving = true; V.paint(); void V.track.offsetWidth;
    V.shift(-d * (V.w + GAP), 230);
    var fin = V.anim = function () { if (V.anim !== fin) return; V.anim = null; clearTimeout(tm); V.moving = false; V.shift(0, 0); done(); }, tm = setTimeout(fin, 235);
  };
  V.swipe = function (host) {
    var x0, y0, t0, on = null, dx = 0;
    host.addEventListener('touchstart', function (e) { if (e.touches.length > 1 || V.ctx.list.length < 2 || (M.wide && M.typing)) { x0 = null; return; } if (V.anim) V.anim(); x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); on = null; dx = 0; }, { passive: true });
    host.addEventListener('touchmove', function (e) {
      if (x0 === null || x0 === undefined || on === false) return;
      dx = e.touches[0].clientX - x0; var dy = e.touches[0].clientY - y0;
      if (on === null) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; on = Math.abs(dx) > Math.abs(dy) * 1.2; if (!on) return; V.moving = true; V.paint(); }
      if (e.cancelable) e.preventDefault(); V.shift(dx, 0);
    }, { passive: false });
    function end() {
      if (!on) return; on = null; var fast = Math.abs(dx) / (Date.now() - t0) > 0.45, d = dx < 0 ? 1 : -1; x0 = null;
      V.swiped = Date.now();
      if (Math.abs(dx) > V.w * 0.28 || (fast && Math.abs(dx) > 24)) { M.haptic(); V.slide(d, function () { V.step(d, true); }); }
      else { V.shift(0, 180); setTimeout(function () { if (on || V.anim) return; V.moving = false; V.paint(); }, 190); }
    }
    host.addEventListener('touchend', end); host.addEventListener('touchcancel', function () { if (on) { dx = 0; end(); } });
    host.addEventListener('click', function (e) { if (V.swiped && Date.now() - V.swiped < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
  };

  /* ---------- where the picture is ---------- */
  V.stageOn = function () { return !M.full.on && (M.split || M.tab === 'channels' || M.wide); };
  V.layout = function () {
    var W = M.side.clientWidth || M.app.clientWidth, peek = Math.max(34, Math.round(W * 0.09)), h = window.innerHeight, w = Math.min(W - peek * 2, M.split ? Math.round((h - 150) * 16 / 9) : Math.round(h * 0.42 * 16 / 9), 900), small = M.wide && M.typing;
    /* search and favourites: edge to edge; small beside the name while the keyboard is open */
    V.w = small ? 160 : M.wide ? Math.min(W, Math.round(h * 0.4 * 16 / 9)) : Math.max(200, w); V.h = Math.round(V.w * 9 / 16); V.x = small ? 12 : Math.round((W - V.w) / 2);
    V.stage.style.height = V.h + (small ? 16 : M.wide ? 0 : 22) + 'px';
    [V.frame, V.edge].forEach(function (e) { e.style.width = V.w + 'px'; e.style.height = V.h + 'px'; e.style.left = V.x + 'px'; });
    V.cards.forEach(function (c) { c.el.style.width = V.w + 'px'; c.el.style.height = V.h + 'px'; c.el.style.left = V.x + c.off * (V.w + GAP) + 'px'; });
  };
  V.place = function (ms) {
    var slot = null, r, rad = 0, where;
    if (M.full.on) where = 'full'; else if (V.stageOn()) { where = M.wide ? 'wide' : 'stage'; slot = V.frame; rad = M.wide ? (M.typing ? 12 : 0) : 18; } else if (V.ch && !M.addOpen() && V.mini.offsetParent) { where = 'mini'; slot = V.slot; rad = 8; } else where = 'none';
    if (slot) { var b = slot.getBoundingClientRect(); r = { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; }
    else r = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
    r.radius = rad; r.ms = where !== V.where && ms !== 0 ? 220 : 0;
    var k = JSON.stringify([r.x, r.y, r.w, r.h, rad]); V.where = where;
    M.app.setAttribute('data-video', where);
    if (k === V.key) return; V.key = k; V.rect = r;
    if (V.state !== 'idle') { try { HB.player.setRect(r, r.ms); } catch (e) {} }
  };
  V.attach = function () {
    HB.player.init(M.videoEl);
    HB.player.on('state', function (s, info) {
      if (s === 'idle' && !(info && info.ended)) return;
      V.state = s === 'idle' ? 'error' : s; V.info = info || {}; V.paint(); if (M.full.on) M.full.state();
    });
    HB.player.on('pause', function (p) { V.paused = !!p; V.paint(); if (M.full.on) M.full.state(); });
    HB.player.on('subtitle', function (s) { M.full.subtitle(s); });
  };
})();
