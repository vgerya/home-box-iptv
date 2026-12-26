/* Full screen: picture, information sheet, flip-through strip with previous and next channels. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, el = ui.el, D = ui.data, t = function (k, p) { return HB.i18n.t(k, p); };
  var STEP = 440, CARDS = 7;
  var S = { id: 'full', mode: 'off', at: 0, timer: 0 };
  ui.screens.full = S;

  S.build = function () {
    S.el = el('div', 'screen full', ui.root);
    ui.root.insertBefore(S.el, ui.top);
    var sh = S.sheet = el('div', 'sheet', S.el);
    var top = el('div', 'sheet-top', sh);
    S.tile = new ui.Tile(top, 'tile-l'); S.num = el('div', 'sheet-num', top);
    S.details = new ui.Details(el('div', 'sheet-info', top));
    var n = el('div', 'sheet-next', top); S.nextHead = el('div', 'sheet-next-h', n);
    S.next = [0, 1, 2, 3].map(function () { var r = el('div', 'sheet-p', n); return { el: r, time: el('span', 'p-time', r), title: el('span', 'p-title', r) }; });
    S.fav = ui.icon('heart', top, 'sheet-fav');
    var st = el('div', 'strip', sh); S.track = el('div', 'track', st);
    S.cards = [];
    for (var i = 0; i < CARDS; i++) S.cards.push(card(S.track));
    S.foot = el('div', 'sheet-foot', sh);
    S.pause = el('div', 'paused', S.el); ui.icon('pause', S.pause);
  };
  function card(p) {
    var c = { el: el('div', 'card', p) }, h = el('div', 'card-h', c.el);
    c.tile = new ui.Tile(h); var b = el('div', 'card-b', h); c.num = el('span', 'card-num', b); c.name = el('div', 'card-name', b); c.on = el('div', 'card-on', c.el);
    c.now = el('div', 'card-now', c.el); c.prog = el('div', 'card-prog', c.el); c.bar = el('i', '', c.prog);
    c.el.addEventListener('click', function () { if (c.off === 0) S.key('ok'); else if (c.off) S.flip(c.off); });
    return c;
  }
  function wrap(i) { var n = ui.ctx.list.length; return ((i % n) + n) % n; }

  S.enter = function (p, back) {
    var ch = ui.ctx.list[ui.ctx.index];
    ui.cls(S.pause, 'show', S.paused = false);
    ui.win.open(true); ui.win.onState = S.state; ui.win.setFull(true); ui.win.tune(ch);
    if (!back) HB.store.pushRecent(ch.id);
    ui.saveSoon();
    S.show('info', 4500);
    clearInterval(S.tick); S.tick = setInterval(function () { if (S.mode !== 'off') S.paint(); }, 15000);
  };
  S.leave = function () { S.hide(); clearInterval(S.tick); clearTimeout(S.rt); ui.win.onState = null; ui.digitCancel(); if (S.paused) S.togglePause(false); };
  /* The error screen explains itself; the strip stays, as the way to another channel. */
  S.state = function (s) { if (s === 'error' && S.mode === 'info') S.hide(); else if (S.mode !== 'off') S.footer(); };

  S.current = function () { return ui.ctx.list[S.mode === 'strip' ? S.at : ui.ctx.index]; };
  S.show = function (mode, ms) {
    var was = S.mode; S.mode = mode;
    if (mode === 'strip' && was !== 'strip') { S.at = ui.ctx.index; S.shift = 0; S.place(false); }
    ui.cls(S.sheet, 'info', mode === 'info'); ui.cls(S.sheet, 'open', mode === 'strip'); ui.cls(ui.root, 'sheet-on', true);
    S.paint(); S.footer();
    clearTimeout(S.timer); S.timer = setTimeout(S.hide, ms || (mode === 'strip' ? 20000 : 6000));
  };
  S.hide = function () { clearTimeout(S.timer); S.mode = 'off'; ui.cls(S.sheet, 'info', false); ui.cls(S.sheet, 'open', false); ui.cls(ui.root, 'sheet-on', false); };
  S.paint = function () {
    var ch = S.current(); if (!ch) return;
    S.tile.set(ch, 60); ui.text(S.num, ch.num); S.details.set(ch);
    ui.cls(S.fav, 'show', HB.store.isFavorite(ch.id));
    var nx = ui.nextOf(ch, 4); ui.cls(S.sheet, 'alone', !nx.length); S.details.fit(true); ui.text(S.nextHead, nx.length ? t('next') : '');
    S.next.forEach(function (r, i) { var p = nx[i]; ui.text(r.time, p ? HB.i18n.time(p.start) : ''); ui.text(r.title, p ? p.title : ''); });
  };
  S.footer = function () {
    var f = S.foot, ch = S.current(), strip = S.mode === 'strip'; ui.empty(f);
    [!strip && ui.win.state === 'error' ? ['OK', t('tryAgain'), 'ok'] : strip ? ['OK', t(S.at === ui.ctx.index ? 'close' : 'watch'), 'ok'] : ['OK', t('neighbours'), 'ok'], [strip ? '↓' : 'red', t('menu'), 'menu'], ['yellow', t(ch && HB.store.isFavorite(ch.id) ? 'favDel' : 'favAdd'), 'yellow'], ['blue', t('search'), 'blue']].forEach(function (h) {
      var b = el('div', 'hint', f); if (h[0].length > 2) el('i', 'key key-' + h[0], b); else ui.cap(b, h[0]); el('span', '', b, h[1]);
      b.addEventListener('click', function (e) { e.stopPropagation(); if (h[2] === 'menu') S.menu(); else ui.press(h[2]); });
    });
  };
  /* Cards sit on a ring; only the one that enters gets new content. */
  S.place = function (anim) {
    var n = ui.ctx.list.length, half = Math.min(3, Math.floor((n - 1) / 2)), tr = anim ? 'transform 170ms cubic-bezier(.2,.7,.3,1)' : 'none';
    if (n === 2) half = 1;
    S.track.style.transition = tr; S.track.style.transform = 'translate3d(' + (-S.shift * STEP) + 'px,0,0)';
    for (var o = -3; o <= 3; o++) {
      var slot = S.shift + o, c = S.cards[((slot % CARDS) + CARDS) % CARDS], hide = Math.abs(o) > half || (n === 2 && o < 0);
      ui.cls(c.el, 'gone', hide); c.off = o;
      if (c.slot !== slot) { c.slot = slot; c.el.style.transform = 'translate3d(' + slot * STEP + 'px,0,0)'; c.ch = null; }
      if (hide) continue;
      var i = wrap(S.at + o), ch = ui.ctx.list[i];
      if (c.ch !== ch) {
        c.ch = ch; c.tile.set(ch); ui.text(c.num, ch.num); ui.text(c.name, ch.name);
        var p = ui.now(ch); ui.text(c.now, p ? p.title : t('noEpg')); ui.cls(c.prog, 'hide', !p); if (p) ui.scaleX(c.bar, (Date.now() - p.start) / (p.stop - p.start));
      }
      ui.text(c.on, i === ui.ctx.index ? t('playingNow') : ''); ui.cls(c.el, 'on', o === 0);
    }
  };
  S.flip = function (d, rep) {
    if (S.mode !== 'strip') { S.show('strip'); }
    if (ui.ctx.list.length < 2) return;
    S.at = wrap(S.at + d); S.shift += d; S.place(!rep);
    S.show('strip');
  };
  /* Zapping: name and programme change at once; the stream starts a moment later while a key is held. */
  S.zap = function (i, rep) {
    ui.ctx.index = wrap(i); var ch = ui.ctx.list[ui.ctx.index];
    if (S.paused) S.togglePause(false);
    clearTimeout(S.rt); S.rt = setTimeout(function () { HB.store.pushRecent(ch.id); }, 3000);
    ui.saveSoon();
    if (rep) ui.win.focus(ch); else ui.win.tune(ch);
    S.show('info', 4500);
  };
  S.togglePause = function (on) {
    S.paused = on; ui.cls(S.pause, 'show', on);
    try { if (on) HB.player.pause(); else HB.player.resume(); } catch (e) {}
  };
  S.toggleFav = function () { ui.toggleFav(S.current()); if (S.mode !== 'off') { S.paint(); S.footer(); } };
  S.canLong = function () { return ui.win.state !== 'error' || S.mode !== 'off'; };
  S.long = function () { S.toggleFav(); };

  S.menu = function () {
    var P = HB.player, items = [], ch = ui.ctx.list[ui.ctx.index];
    function names(type) { var a = []; try { a = P.tracks(type) || []; } catch (e) {} return a; }
    var LANG = { rus: 'Русский', ru: 'Русский', eng: 'English', en: 'English', ukr: 'Українська', uk: 'Українська', bel: 'Беларуская', be: 'Беларуская', kaz: 'Қазақша', kk: 'Қазақша', deu: 'Deutsch', ger: 'Deutsch', de: 'Deutsch', fra: 'Français', fre: 'Français', fr: 'Français', spa: 'Español', es: 'Español', tur: 'Türkçe', tr: 'Türkçe' };
    function label(x, i) { return LANG[String(x.lang || '').toLowerCase()] || x.label || x.name || x.lang || x.language || t('track', { n: i + 1 }); }
    function cycle(type, key, off) {
      var a = names(type); if (!a.length || (a.length < 2 && !off)) return;
      var cur = off ? -1 : 0; a.forEach(function (x, i) { if (x.active || x.selected) cur = i; });
      items.push({ t: t(key), keep: true, v: function () { return cur < 0 ? t('subsOff') : label(a[cur], cur); }, f: function () {
        cur++; if (cur >= a.length) cur = off ? -1 : 0;
        try { P.setTrack(type, cur < 0 ? -1 : a[cur].index === undefined ? cur : a[cur].index); } catch (e) {}
      } });
    }
    S.hide();
    items.push({ t: t('aspect'), keep: true, v: function () { return t(HB.store.get('aspect', 'fit')); }, f: function () { ui.nextAspect(); } });
    cycle('AUDIO', 'audio', false); cycle('TEXT', 'subs', true);
    items.push({ t: t(HB.store.isFavorite(ch.id) ? 'favDel' : 'favAdd'), f: function () { ui.toggleFav(ch); } });
    items.push({ t: t('details'), f: function () { ui.programmeDialog(ch); } });
    items.push({ t: t('close') });
    ui.dialog({ title: t('menu'), sub: ch.name, items: items });
  };
  ui.nextAspect = function () {
    var o = ['fit', 'fill', 'zoom'], v = o[(o.indexOf(HB.store.get('aspect', 'fit')) + 1) % 3];
    HB.store.set('aspect', v); try { HB.player.setAspect(v); } catch (e) {}
  };

  S.key = function (a, rep) {
    var m = S.mode;
    if (a.indexOf('digit:') === 0) { S.hide(); return ui.digit(a.slice(6), function (ch) {
      if (ui.current() !== S) return;
      var i = ui.ctx.list.indexOf(ch); if (i < 0) { ui.ctx.list = D.channels; i = D.channels.indexOf(ch); }
      S.zap(i);
    }); }
    if (a === 'ok' && ui.digitDone()) return;
    if (a === 'back' && ui.digitCancel()) return;
    switch (a) {
      case 'ok':
        if (ui.win.state === 'error' && m !== 'strip') return ui.win.tune(ui.ctx.list[ui.ctx.index], true);
        if (S.paused && m !== 'strip') return S.togglePause(false);
        if (m === 'off') S.show('info'); else if (m === 'info') S.show('strip');
        else if (S.at === ui.ctx.index) S.hide(); else S.zap(S.at);
        return;
      case 'info': case 'guide': if (m === 'info') ui.programmeDialog(S.current()); else S.show('info', 8000); return;
      case 'left': S.flip(-1, rep); return;
      case 'right': S.flip(1, rep); return;
      /* the same directions as in the list; CH+ is the next number */
      case 'down': if (m === 'strip') { if (!rep) S.menu(); return; } S.zap(ui.ctx.index + 1, rep); return;
      case 'up': if (m === 'strip') { S.show('info'); return; } S.zap(ui.ctx.index - 1, rep); return;
      case 'chup': S.zap(ui.ctx.index + 1, rep); return;
      case 'chdown': S.zap(ui.ctx.index - 1, rep); return;
      case 'back': if (m !== 'off') S.hide(); else ui.back(); return;
      case 'yellow': S.toggleFav(); return;
      case 'red': S.menu(); return;
      case 'blue': case 'search': ui.go('search'); return;
      case 'green': ui.go('settings'); return;
      case 'list': ui.go('home'); return;
      case 'play': S.togglePause(false); return;
      case 'pause': S.togglePause(true); return;
      case 'playpause': S.togglePause(!S.paused); return;
      case 'stop': ui.back();
    }
  };
})();
