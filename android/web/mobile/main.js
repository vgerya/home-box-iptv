/* Touch interface: layout, tabs, Back, start-up. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, D = ui.data, V = M.video, t = M.t;
  M.tab = 'channels';
  var TABS = [['channels', 'tv', 'tabChannels'], ['fav', 'heartline', 'fav'], ['search', 'search', 'search'], ['playlists', 'gear', 'settings']];

  function build() {
    var a = M.app = document.getElementById('app'); ui.root = a;
    M.videoEl = el('div', 'video', a); M.videoEl.id = 'video';
    M.shell = el('div', 'shell', a); M.side = el('div', 'side', M.shell); M.main = el('div', 'main', M.shell);
    M.layer0 = el('div', 'layer0', a);
    M.sideBody = el('div', 'side-b'); V.build(); M.side.appendChild(M.sideBody);
    M.lists.build(); M.setup.build();
    var n = M.nav = el('nav', 'nav', M.shell); M.tabs = {};
    TABS.forEach(function (x) { var b = M.tabs[x[0]] = M.btn(n, 'nv', null, '', function () { M.go(x[0], true); }); ui.icon(x[1], el('span', 'nv-i', b)); b.label = el('span', 'nv-l', b); });
    M.full.build(); M.layer = el('div', 'layer', a); M.toastEl = el('div', 'toast', a); M.toastEl.setAttribute('role', 'status'); M.off = el('div', 'off', M.shell); ui.icon('offline', M.off); M.offT = el('span', '', M.off);
    M.relabel(); M.lists.enter('channels'); ui.cls(M.lists.favHead, 'gone', true);
  }
  M.relabel = function () { TABS.forEach(function (x) { ui.text(M.tabs[x[0]].label, t(x[2])); M.aria(M.tabs[x[0]], t(x[2])); }); ui.text(M.offT, t('offline')); M.relabelButtons(); M.lists.words(); if (M.full.on) { M.full.state(); M.full.paint(); } if (D.playlist) { M.lists.fillChips(); M.lists.run(); M.lists.tick(); } M.setup.fill(); V.paint(); };

  M.go = function (tab, tapped) {
    if (tapped && tab === M.tab) { var sc = tab === 'search' ? M.lists.ssc : tab === 'playlists' ? M.setup.sc : M.lists.sc; if (sc.scrollTo) { try { sc.scrollTo({ top: 0, behavior: sc.scrollTop < 4000 ? 'smooth' : 'auto' }); } catch (e) { sc.scrollTop = 0; } } if (tab === 'search') M.lists.q.focus(); return; }
    if (V.anim) V.anim();
    if (M.tab === 'channels') V.home = V.ctx.list;
    if (M.tab === 'channels' || M.tab === 'fav') M.lists.keep();
    M.tab = tab; M.app.setAttribute('data-tab', tab); M.widen(true); TABS.forEach(function (x) { var on = x[0] === tab; ui.cls(M.tabs[x[0]], 'on', on); if (on) M.tabs[x[0]].setAttribute('aria-current', 'page'); else M.tabs[x[0]].removeAttribute('aria-current'); });
    M.lists.enter(tab); if (tab === 'playlists') M.setup.fill(); if (tab === 'search' && tapped && !M.lists.q.value) M.lists.q.focus(); V.rebase(); V.place();
  };

  /* ---------- layout ---------- */
  /* Search and favourites while something is on: the picture on top from edge to edge, the list under it.
     With nothing on, the list has the whole screen. */
  M.widen = function (quiet) {
    var on = !M.split && !!V.ch && V.state !== 'idle' && (M.tab === 'search' || M.tab === 'fav') && !(M.typing && M.cramped), k = on + '|' + !!M.typing;
    if (k === M.wideKey) return; M.wideKey = k; M.wide = on; ui.cls(M.app, 'wide', on); if (on) ui.cls(V.cap, 'show', false); V.layout(); if (quiet) return;
    [M.lists.list, M.lists.res].forEach(function (l) { if (l) l.draw(); }); V.place();
  };
  var tall = 0, lastW = 0;
  /* WebView may enlarge texts by itself (textZoom): then only the rows have to become taller */
  function zoom() { var p = el('span', '', M.app, 'x'), r; p.style.cssText = 'position:absolute;visibility:hidden;font-size:100px;line-height:1;display:block'; r = p.offsetHeight / 100; M.app.removeChild(p); return r > 0.5 && r < 3 ? r : 1; }
  M.layout = function () {
    if (M.pip) return;   /* the app shows only the picture */
    var w = window.innerWidth, h = window.innerHeight, i = M.info(), s = i.safe || {}, z = zoom(), fs = Math.max(0.85, Math.min(1.3, +i.fontScale || +window.HB_FONT || 1)), st = document.documentElement.style;
    if (w !== lastW) { tall = 0; lastW = w; } tall = Math.max(tall, h);
    st.setProperty('--kb', (M.kb || 0) + 'px');
    var act = document.activeElement, field = !!act && /^(INPUT|TEXTAREA)$/.test(act.tagName), typing = !!M.kb || (h < tall * 0.8 && field), side = w > h && h < 560, land = w > h && !typing;
    if (typing) land = M.split; st.fontSize = 16 * fs + 'px'; M.rowH = Math.round(68 * Math.max(1, fs * z));
    ['top', 'bottom', 'left', 'right'].forEach(function (k) { if (s[k] !== undefined) st.setProperty('--s' + k.charAt(0), s[k] + 'px'); });
    M.split = land && w >= 560; ui.cls(M.app, 'split', M.split); ui.cls(M.app, 'typing', typing); ui.cls(M.app, 'low', h < 480); ui.cls(M.app, 'tiny', h < 390); M.typing = typing; M.cramped = h - (M.kb || 0) - (+s.top || 0) < 380; ui.cls(M.app, 'cramped', M.cramped); M.widen(true);
    var home = M.split ? M.sideBody : M.lists.sc; if (V.infoEl.parentNode !== home) home.insertBefore(V.infoEl, home.firstChild);
    /* turning a phone on its side while watching opens the full picture, turning it back closes it */
    var phone = land && h < 560; if (phone && !M.wasPhone && V.ch && V.state !== 'idle' && !M.addOpen() && !field) M.full.set(true, true); else if (!phone && M.wasPhone && M.full.on && !typing) M.full.set(false);
    M.wasPhone = typing ? side : phone;
    V.layout(); V.paintInfo(); if (M.lists.list) { var L = M.lists.list, R = M.lists.res; [L, R].forEach(function (x) { x.host.style.setProperty('--row', M.rowH + 'px'); x.host.style.height = x.items.length * M.rowH + 'px'; x.rows.forEach(function (r) { r.i = -1; }); x.draw(); }); }
    if (M.wide && V.follow) { V.follow = false; M.marks(true); }   /* zapped on its side: find the marked row again */
    if (M.full.on) { M.full.center(); M.full.paint(); } V.place(0);
    if (typing) M.reveal();
  };
  /* the field being filled in stays above the keyboard */
  M.reveal = function () { var a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.closest('.add,.sheet')) a.scrollIntoView({ block: 'center' }); };

  /* ---------- Back ---------- */
  M.closeAll = function () { M.layers.slice().forEach(function (l) { l.back(); }); };
  M.back = function () {
    if (M.layers.length) M.layers[M.layers.length - 1].back();
    else if (M.addOpen() && !M.add.root) M.add.hide();
    else if (M.full.on) M.full.set(false);
    else if (M.lists.edit) M.lists.setEdit(false);
    else if (M.addOpen() || M.tab === 'channels') { V.save(); return false; }   /* the app closes */
    else M.go('channels');
    return true;
  };

  function boot() {
    var i = M.info(); HB.i18n.set(window.HB_DEMO && !window.HB_LANG ? 'ru' : i.lang ? (/^(ru|uk|be|kk)/i.test(i.lang) ? 'ru' : 'en') : HB.i18n.detect()); if (window.HB_LANG) HB.i18n.set(window.HB_LANG);
    HB.store.init().then(function () {
      var l = HB.store.get('lang', null); if (l) HB.i18n.set(l); HB.i18n.setClock(HB.store.get('clock', 'h24')); D.sort = HB.store.get('sort', 'num');
      build(); M.layout(); V.attach(); try { HB.player.setAspect(HB.store.get('aspect', 'fit')); } catch (e) {}
      window.addEventListener('resize', M.layout); document.addEventListener('focusin', function () { if (M.kb) setTimeout(M.reveal, 0); }); M.onNative('font', function (d) { if (HB.native && d.fontScale) HB.native.info.fontScale = d.fontScale; M.layout(); }); M.onNative('safe', function (d) { M.kb = d.keyboard > 80 ? d.keyboard : 0; M.layout(); });
      M.onNative('pip', function (d) { M.pip = !!d.active; if (M.pip) M.closeAll(); else M.layout(); }); M.onNative('key', function (k) { if (k.down && V.ch && /^ch(up|down)$/.test(k.name)) V.step(k.name === 'chup' ? 1 : -1, true); }); M.onNative('back', M.back); M.onNative('shared', M.add.shared); M.onNative('file', function (e) { if (e && e.token) { M.full.set(false); if (!M.addOpen()) M.add.show(!D.playlist); M.add.choose('file'); M.add.token(e); } });
      if (!window.HBNative) document.addEventListener('keydown', function (e) { if (e.keyCode === 27) M.back(); });
      document.addEventListener('visibilitychange', function () { if (document.hidden) V.save(); else M.lists.tick(); }); window.addEventListener('pagehide', V.save);
      function net() { ui.cls(M.off, 'show', navigator.onLine === false && !window.HB_DEMO); } window.addEventListener('online', net); window.addEventListener('offline', net); net();
      setInterval(function () { if (!document.hidden) M.lists.tick(); }, 20000);
      return window.HB_DEMO && HB.demo ? HB.demo.prepare() : null;
    }).then(function () {
      var pl = HB.store.playlists(), id = HB.store.activeId; try { var s = HB.link && HB.link.start && HB.link.start(function () {}); if (s && s.catch) s.catch(function () {}); } catch (e) {}
      if (!pl.length) return M.add.show(true); if (!pl.some(function (p) { return p.id === id; })) id = pl[0].id; return M.openPlaylist(id);
    }).then(function () { ui.cls(document.body, 'ready', true); if (M.onReady) M.onReady(); }).catch(function (e) { if (window.console) console.error(e); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
