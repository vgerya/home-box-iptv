/* Demo only: scales the 1920x1080 stage and draws a remote for touch and mouse. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, NS = 'http://www.w3.org/2000/svg';
  var box = document.getElementById('tvbox'), app = document.getElementById('app'), rem = document.getElementById('remote');
  function fit() {
    var w = document.documentElement.clientWidth, h = window.innerHeight, land = w > h * 1.05 && w >= 560, b = document.body, tw;
    b.className = 'demo ' + (land ? 'land' + (h < 520 ? ' low' : '') : 'port');
    if (land) tw = Math.min(w - 212 - 44, (h - 16) * 16 / 9); else tw = Math.min(w - 16, (h - 380) * 16 / 9 > 300 ? (h - 380) * 16 / 9 : w - 16);
    tw = Math.floor(tw); box.style.width = tw + 'px'; box.style.height = Math.round(tw * 9 / 16) + 'px';
    app.style.transform = 'scale(' + tw / 1920 + ')';
  }
  function mk(tag, cls, p, s) { var e = document.createElement(tag); if (cls) e.className = cls; if (s) e.textContent = s; if (p) p.appendChild(e); return e; }
  function key(p, a, label, cls, title) {
    var b = mk('button', 'rb ' + (cls || ''), p); b.type = 'button'; b.setAttribute('aria-label', title || label || a);
    if (/^M/.test(label)) { var s = document.createElementNS(NS, 'svg'), d = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', '0 0 24 24'); d.setAttribute('d', label); d.setAttribute('fill', 'none'); d.setAttribute('stroke', 'currentColor'); d.setAttribute('stroke-width', '2.4'); d.setAttribute('stroke-linecap', 'round'); d.setAttribute('stroke-linejoin', 'round'); s.appendChild(d); b.appendChild(s); } else if (label) b.appendChild(document.createTextNode(label));
    var t1, t2, on = false;
    function down(e) {
      e.preventDefault(); if (on) return; on = true; b.classList.add('down'); ui.down(a, false);
      if (/^(up|down|left|right|chup|chdown)$/.test(a)) t1 = setTimeout(function () { t2 = setInterval(function () { ui.down(a, true); }, 90); }, 420);
    }
    function up() { if (!on) return; on = false; b.classList.remove('down'); clearTimeout(t1); clearInterval(t2); ui.up(a); }
    if (window.PointerEvent) { b.addEventListener('pointerdown', down); ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { b.addEventListener(n, up); }); }
    else { b.addEventListener('touchstart', down); b.addEventListener('touchend', up); b.addEventListener('mousedown', down); b.addEventListener('mouseup', up); }
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    /* a focused remote button must not press itself with Enter: the TV gets the keyboard */
    b.tabIndex = -1;
    return b;
  }
  var echo, col, wrap, note, words = {
    ru: { back: 'Назад', fav: 'Избранное', search: 'Поиск', lists: 'Плейлисты', order: 'Порядок', note: 'Удерживайте OK на канале, чтобы добавить его в избранное. Каналы выдуманы.' },
    en: { back: 'Back', fav: 'Favourite', search: 'Search', lists: 'Playlists', order: 'Order', note: 'Hold OK on a channel to add it to favourites. All channels are invented.' }
  };
  function build() {
    var w = words[HB.i18n.lang]; rem.textContent = ''; wrap = mk('div', 'rc-in', rem);
    echo = mk('div', 'echo', wrap);
    var mid = mk('div', 'rc-row mid', wrap);
    col = mk('div', 'col top-col', mid); key(col, 'back', w.back); key(col, 'info', 'Info');
    var pad = mk('div', 'pad', mid);
    key(pad, 'up', 'M6 15l6-6 6 6', 'u', 'Up'); key(pad, 'left', 'M15 6l-6 6 6 6', 'l', 'Left'); key(pad, 'ok', 'OK', 'ok'); key(pad, 'right', 'M9 6l6 6-6 6', 'r', 'Right'); key(pad, 'down', 'M6 9l6 6 6-6', 'd', 'Down');
    var c2 = mk('div', 'col col-ch', mid); key(c2, 'chup', 'CH +'); key(c2, 'chdown', 'CH −');
    var cs = mk('div', 'rc-row colors', wrap);
    [['red', '#e5484d', w.order], ['green', '#46a758', w.lists], ['yellow', '#f5c33b', w.fav], ['blue', '#5b8def', w.search]].forEach(function (x) { var b = key(cs, x[0], x[2]), i = document.createElement('i'); i.style.background = x[1]; b.insertBefore(i, b.firstChild); });
    var dg = mk('div', 'rc-row digits', wrap); '1234567890'.split('').forEach(function (d) { key(dg, 'digit:' + d, d); });
    note = mk('div', 'note', wrap, w.note);
  }
  /* On a phone the TV text is tiny: repeat the focused item in readable size. */
  setInterval(function () {
    if (!echo) return;
    var l = app.querySelectorAll('.dlg-wrap.show .btn.on, .sheet.open .card.on, .screen.show .live .row.on, .side .live .row.on, .navbtn.on, .screen.show .kb-key.on, .add.show .btn.on, .sheet.info .d-name'), e = l[l.length - 1], s = '', c = ui.current && ui.current();
    if (e) {
      var parts = e.querySelectorAll('.r-name,.r-now,.g-name,.card-name,.card-now,.p-time,.p-title,.s-t,.s-v,.btn-t,.btn-v'); s = parts.length ? [].map.call(parts, function (x) { return x.textContent; }).filter(Boolean).join(', ') : e.textContent;
      if (c && c.id === 'search' && c.col === 'kb') s = (c.q ? '«' + c.q + '»  ' : '') + s;
    }
    if (echo.textContent !== s) echo.textContent = s;
  }, 200);
  HB.demo.relabel = build;
  ui.onExit = function () { ui.go('home', {}, 'all'); };
  build(); fit(); window.addEventListener('resize', fit);
  document.addEventListener('keydown', function (e) { if (e.keyCode === 13 || e.keyCode === 32) e.preventDefault(); });
})();
