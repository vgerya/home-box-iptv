/* Full screen: few big controls, zapping by swipe, a strip of neighbouring channels with their descriptions. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, V = M.video, t = M.t, CW = 224, STEP = 234;
  var F = M.full = { on: false, shown: false, at: 0 };

  F.build = function () {
    var f = F.el = el('div', 'full', M.app); F.subs = el('div', 'f-subs', f);
    F.wait = el('div', 'f-wait', f); F.wTile = new ui.Tile(F.wait, 'tile-xl'); F.wT = el('div', 'f-wt', F.wait); F.wP = el('div', 'f-wp', F.wait); F.wBar = el('div', 'load', F.wait); el('i', '', F.wBar); F.wait.setAttribute('role', 'status');
    F.pad = el('div', 'f-pad', f); F.pad.setAttribute('role', 'button'); F.pad.tabIndex = 0;
    F.next = el('div', 'f-next', f); F.nIco = el('span', '', F.next); F.nT = el('span', 'f-nt', F.next);
    var c = F.ctl = el('div', 'f-ctl', f), top = el('div', 'f-top', c), mid = el('div', 'f-mid', c), bot = el('div', 'f-bot', c);
    M.btn(top, 'ib big', 'back', { k: 'collapse' }, function () { F.set(false); }); var n = el('div', 'f-names', top); F.name = el('div', 'f-name', n); F.num = el('div', 'f-num', n);
    F.heart = M.heart(top, 'big', function () { return F.seen(); }); F.more = M.btn(top, 'ib big', 'more', { k: 'sound' }, F.menu);
    M.btn(mid, 'round', 'prev', { k: 'prev' }, function () { F.zap(-1); }); F.play = M.btn(mid, 'round rplay', 'pause', t('pause'), function () { if (V.state === 'error') V.start(); else V.togglePause(); F.state(); F.show(); }); ui.icon('play', F.play); M.btn(mid, 'round', 'next', { k: 'nextCh' }, function () { F.zap(1); });
    var d = F.desc = M.btn(bot, 'f-desc', null, '', function () { M.guide(F.seen()); }); F.title = el('span', 'f-title', d); F.time = el('span', 'in-time', d); F.span = el('span', '', F.time); F.prog = el('span', 'prog', F.time); F.bar = el('i', '', F.prog); F.left = el('span', '', F.time); F.text = el('span', 'f-text', d);
    F.strip = el('div', 'f-strip', bot); F.in = el('div', 'f-in', F.strip); F.cards = []; F.strip.setAttribute('aria-label', t('neighbours'));
    F.strip.addEventListener('scroll', function () { F.show(); if (!F.raf) F.raf = requestAnimationFrame(function () { F.raf = 0; F.draw(); }); }, { passive: true });
    F.gestures();
  };
  F.seen = function () { return V.ctx.list[F.at] || V.ch; };

  F.set = function (on, auto) {
    if (F.on === on || (on && !V.ch)) return;
    F.on = on; ui.cls(M.app, 'is-full', on);
    if (on) { F.forced = !auto && window.innerHeight > window.innerWidth; F.wide = F.forced ? 'landscape' : 'auto'; if (F.forced) M.call('orientation', 'landscape'); F.center(); F.paint(); F.state(); F.show(); if (document.activeElement) document.activeElement.blur(); }
    else { clearTimeout(F.tm); F.hide(); M.call('orientation', 'auto'); M.lists.list.refresh(); }
    M.call('immersive', on); M.shell.setAttribute('aria-hidden', on); V.paint(); V.place();
    if (!on) V.flash();
  };
  F.padLabel = function () { M.aria(F.pad, t(V.state === 'error' ? 'tryAgain' : F.shown ? 'hideCtl' : 'showCtl')); };
  F.show = function () { F.shown = true; F.padLabel(); ui.cls(F.el, 'show', true); clearTimeout(F.tm); F.tm = setTimeout(function () { if (!V.paused && !M.layers.length && !M.reader && !M.info().reader && V.state !== 'error') F.hide(); }, 4500); };
  F.hide = function () { F.shown = false; F.padLabel(); ui.cls(F.el, 'show', false); if (F.at !== V.ctx.index) { F.center(); F.paint(); } };
  F.zap = function (d) { V.step(d, true); F.center(true); F.show(); };

  F.paint = function () {
    if (!F.on) return; var ch = F.seen(), p = ui.now(ch), n = Date.now(); if (!ch) return;
    var err = V.state === 'error' && F.at === V.ctx.index; F.strip.setAttribute('aria-label', t('neighbours')); ui.cls(F.desc, 'err', err); ui.text(F.name, ch.name); ui.text(F.num, ch.num); F.heart.set(ch); ui.text(F.title, p ? p.title : t('noEpg')); ui.cls(F.time, 'gone', !p); ui.text(F.text, p ? p.desc || t('noDesc') : t('noGuide'));
    if (p) { ui.text(F.span, HB.i18n.span(p)); ui.scaleX(F.bar, (n - p.start) / (p.stop - p.start)); ui.text(F.left, HB.i18n.left(p.stop - n)); }
    M.aria(F.desc, M.say(ch, p));
    /* the reason stays readable next to the controls */
    if (err) { var et = t(V.info.ended ? 'ended' : 'errTitle'), er = M.streamError(V.info.code); ui.text(F.title, et); ui.cls(F.time, 'gone', true); ui.text(F.text, er); M.aria(F.desc, et + '. ' + er); }
    F.draw(true);
  };
  F.state = function () {
    if (!F.on) return; var err = V.state === 'error', a = V.info && V.info.attempt, wait = V.state !== 'playing';
    ui.cls(F.wait, 'show', wait); ui.cls(F.wait, 'soft', V.state === 'buffering'); F.wTile.set(V.ch, 0); ui.cls(F.wBar, 'show', !err);
    ui.text(F.wT, err ? t(V.info.ended ? 'ended' : 'errTitle') : a ? t('reconnect', { n: a }) : t(V.state === 'buffering' ? 'buffering' : 'loadingCh')); ui.text(F.wP, err ? M.streamError(V.info.code) : '');
    ui.cls(F.play, 'paused', V.paused || err); M.aria(F.play, t(err ? 'tryAgain' : V.paused ? 'play' : 'pause')); F.padLabel(); if (err !== F.err) { F.err = err; F.paint(); } if (err) { F.show(); clearTimeout(F.tm); }
  };
  F.subtitle = function (s) { clearTimeout(F.st); ui.text(F.subs, String((s && s.text) || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')); if (s && s.duration > 0) F.st = setTimeout(function () { ui.text(F.subs, ''); }, s.duration); };

  /* ---------- strip: windowed, native horizontal scrolling; looking through it does not switch the channel ---------- */
  F.center = function (smooth) {
    F.at = V.ctx.index; var n = V.ctx.list.length, pad = Math.max(0, (F.strip.clientWidth - CW) / 2); F.pad0 = pad; F.in.style.width = n * STEP - 10 + pad * 2 + 'px';
    var x = F.at * STEP; if (smooth && F.strip.scrollTo && Math.abs(F.strip.scrollLeft - x) < 900) { try { F.strip.scrollTo({ left: x, behavior: 'smooth' }); return; } catch (e) {} } F.strip.scrollLeft = x; F.draw(true);
  };
  F.draw = function (all) {
    var l = V.ctx.list, w = F.strip.clientWidth, i, c, x = F.strip.scrollLeft, from = Math.max(0, Math.floor((x - F.pad0) / STEP) - 2), to = Math.min(l.length, Math.ceil((x - F.pad0 + w) / STEP) + 2), ring = Math.ceil(w / STEP) + 6, now = Date.now();
    if (!F.on) return;
    while (F.cards.length < ring) (function () {
      var o = { el: el('button', 'f-card', F.in), i: -1 }; o.tile = new ui.Tile(o.el); var b = el('span', 'fc-b', o.el); o.name = el('span', 'fc-n', b); o.now = el('span', 'fc-p', b); o.prog = el('span', 'prog', o.el); o.bar = el('i', '', o.prog);
      o.el.style.display = 'none'; o.el.addEventListener('click', function () { if (o.i < 0) return; F.show(); if (o.i === V.ctx.index) return F.hide(); V.set(V.ctx.list, o.i, true); F.center(true); F.paint(); }); F.cards.push(o);
    })();
    ring = F.cards.length; var at = Math.max(0, Math.min(l.length - 1, Math.round(x / STEP))), moved = at !== F.at; F.at = at;
    for (i = from; i < to; i++) {
      c = F.cards[i % ring]; if (c.i !== i || all || c.ch !== l[i]) {
        c.i = i; c.ch = l[i]; c.el.style.transform = 'translate3d(' + (F.pad0 + i * STEP) + 'px,0,0)'; c.el.style.display = ''; c.tile.set(l[i], 60); ui.text(c.name, l[i].name);
        var p = ui.now(l[i]); ui.text(c.now, p ? p.title : l[i].group || ''); ui.cls(c.prog, 'gone', !p); if (p) ui.scaleX(c.bar, (now - p.start) / (p.stop - p.start)); M.aria(c.el, l[i].name + (p ? ', ' + p.title : ''));
      }
      ui.cls(c.el, 'on', i === V.ctx.index); ui.cls(c.el, 'at', i === at);
    }
    F.cards.forEach(function (o) { if (o.i >= 0 && (o.i < from || o.i >= to)) { o.i = -1; o.el.style.display = 'none'; } });
    clearTimeout(F.ot); F.ot = setTimeout(function () { M.order(F.in, F.cards); }, 300);
    if (moved) F.paint();
  };

  /* ---------- tap shows the controls, a swipe changes the channel ---------- */
  F.gestures = function () {
    var x0, y0, t0, ax = 0, d = 0;
    function reset() { F.next.style.transition = ''; F.next.style.transform = ''; ui.cls(F.next, 'show', false); ui.cls(F.next, 'ready', false); ax = 0; }
    [F.pad].forEach(function (h) { h.addEventListener('click', function () { if (V.state === 'error') return V.start(); if (F.shown) F.hide(); else { F.center(); F.paint(); F.show(); } }); });
    /* a swipe may begin on a button too; then the button is not pressed */
    F.el.addEventListener('click', function (e) { if (F.swiped && Date.now() - F.swiped < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
    [F.el].forEach(function (h) {
      h.addEventListener('touchstart', function (e) { if (e.touches.length > 1 || F.strip.contains(e.target)) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); ax = 0; d = 0; }, { passive: true });
      h.addEventListener('touchmove', function (e) {
        if (x0 === null || x0 === undefined || V.ctx.list.length < 2) return; var dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0; if (e.cancelable) e.preventDefault();
        if (!ax) { if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return; ax = Math.abs(dx) > Math.abs(dy) ? 1 : 2; }
        d = ax === 1 ? dx : dy; var dir = d < 0 ? 1 : -1, ch = V.near(dir), ready = Math.abs(d) > 70;
        if (F.dir !== dir) { F.dir = dir; ui.empty(F.nIco); ui.icon(dir > 0 ? 'chev' : 'chevl', F.nIco); } ui.text(F.nT, ch.name); ui.cls(F.next, 'show', true); if (ready && !F.next._cready) M.haptic(); ui.cls(F.next, 'ready', ready);
        var m = Math.max(-90, Math.min(90, d * 0.6)); F.next.style.transition = 'none'; F.next.style.transform = 'translate3d(-50%,-50%,0) translate3d(' + (ax === 1 ? m : 0) + 'px,' + (ax === 2 ? m : 0) + 'px,0)';
      }, { passive: false });
      h.addEventListener('touchend', function () { if (!ax) return; F.swiped = Date.now(); var go = Math.abs(d) > 70 || (Math.abs(d) > 30 && Math.abs(d) / (Date.now() - t0) > 0.6); reset(); if (go) F.zap(d < 0 ? 1 : -1); });
      h.addEventListener('touchcancel', reset);
    });
  };

  F.menu = function () {
    var P = HB.player, ch = V.ch, asp = HB.store.get('aspect', 'fit'), items = [];
    function tracks(k) { try { return P.tracks(k) || []; } catch (e) { return []; } }
    var LANG = { rus: 'Русский', ru: 'Русский', eng: 'English', en: 'English', ukr: 'Українська', uk: 'Українська', bel: 'Беларуская', be: 'Беларуская', kaz: 'Қазақша', kk: 'Қазақша', deu: 'Deutsch', ger: 'Deutsch', de: 'Deutsch', fra: 'Français', fre: 'Français', fr: 'Français', spa: 'Español', es: 'Español', tur: 'Türkçe', tr: 'Türkçe' };
    function name(x, i) { return LANG[String(x.lang || '').toLowerCase()] || x.label || x.lang || t('track', { n: i + 1 }); }
    function pickTrack(type, key, off) {
      var a = tracks(type), cur = -1; if (!a.length || (a.length < 2 && !off)) return; a.forEach(function (x, i) { if (x.selected || x.active) cur = i; }); if (cur < 0 && !off) cur = 0;
      items.push({ icon: type === 'AUDIO' ? 'gear' : 'grid', t: t(key), v: cur < 0 ? t('subsOff') : name(a[cur], cur), f: function () {
        M.sheet({ title: t(key), items: (off ? [{ t: t('subsOff'), on: cur < 0, f: function () { P.setTrack(type, -1); F.subtitle(null); } }] : []).concat(a.map(function (x, i) { return { t: name(x, i), on: i === cur, f: function () { P.setTrack(type, x.index === undefined ? i : x.index); } }; })) });
      } });
    }
    items.push({ icon: 'expand', t: t('aspect'), v: t(asp), f: M.pickAspect }); pickTrack('AUDIO', 'audio', false); pickTrack('TEXT', 'subs', true);
    items.push({ icon: 'clock', t: t('guide'), f: function () { M.guide(ch); } });
    M.sheet({ title: t('sound'), sub: ch.name, items: items });
  };
  M.pickAspect = function () {
    var cur = HB.store.get('aspect', 'fit');
    M.sheet({ title: t('aspect'), items: ['fit', 'fill', 'zoom'].map(function (a) { return { t: t(a), on: a === cur, f: function () { HB.store.set('aspect', a); try { HB.player.setAspect(a); } catch (e) {} if (M.setup) M.setup.fill(); } }; }) });
  };
})();
