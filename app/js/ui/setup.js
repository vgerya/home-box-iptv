/* Add playlist (phone + QR), playlists and settings, commands from the phone. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, el = ui.el, D = ui.data, t = function (k, p) { return HB.i18n.t(k, p); };

  /* ---------- add playlist ---------- */
  var A = { id: 'add', info: undefined, i: 0, phone: false };
  ui.screens.add = A;
  A.build = function () {
    A.el = el('div', 'screen add', ui.shell);
    var q = el('div', 'qr', A.el); A.canvas = el('canvas', 'qr-c', q); A.qrWait = el('div', 'qr-wait', q); ui.icon('phone', A.qrWait); A.qrMsg = el('div', '', A.qrWait);
    var r = el('div', 'add-body', A.el);
    A.title = el('div', 'add-title', r);
    var ol = el('div', 'steps', r); A.steps = [1, 2, 3].map(function (n) { var s = el('div', 'step', ol); el('span', 'step-n', s, n); return el('span', 'step-t', s); });
    A.addr = el('div', 'addr', r); A.addrL = el('div', 'addr-l', A.addr); var line = el('div', 'addr-line', A.addr); A.url = el('span', 'addr-u', line); A.codeL = el('span', 'addr-cl', line); A.code = el('span', 'addr-c', line);
    A.status = el('div', 'status', r); A.dot = el('i', 'dot', A.status); A.statusT = el('span', '', A.status);
    A.note = el('div', 'add-note', r);
    A.btns = el('div', 'add-btns', r);
  };
  A.enter = function () {
    ui.win.stop(); ui.win.open(false);
    A.steps.forEach(function (s, i) { ui.text(s, t('step' + (i + 1))); }); ui.text(A.addrL, t('orOpen')); ui.text(A.codeL, t('code'));
    A.phone = false; A.i = 0; A.draw();
    if (!A.info) A.start();
  };
  A.start = function () {
    if (A.starting) return; A.starting = true; A.info = undefined; A.draw();
    var fin = function (i) {
      A.starting = false; A.info = i || null; A.draw(); ui.reportPlaylists();
      /* The guide is fetched through the same service: ask again now that it is up. */
      if (i && D.playlist && HB.epg.status !== 'ready' && HB.epg.status !== 'none') HB.epg.load(D.playlist, D.channels);
    };
    try { HB.link.start(ui.command).then(fin, function () { fin(null); }); } catch (e) { fin(null); }
  };
  A.draw = function () {
    if (!A.el) return;
    var i = A.info, none = i === null;
    ui.cls(A.canvas, 'hide', !i); ui.cls(A.qrWait, 'show', !i); ui.cls(A.addr, 'hide', !i); ui.cls(A.el, 'none', none);
    ui.text(A.qrMsg, t('linkStarting')); ui.text(A.note, t('linkNone')); ui.text(A.title, t(none ? 'addPlaylist' : 'addTitle'));
    if (i) { qr(A.canvas, i.url); ui.text(A.url, i.ip + ':' + i.port); ui.text(A.code, i.key); }
    ui.cls(A.status, 'hide', !i); ui.cls(A.status, 'here', A.phone); ui.text(A.statusT, t(A.phone ? 'phoneHere' : 'waitPhone'));
    var b = [];
    if (window.HB_DEMO && i) b.push({ t: t('simulate'), f: function () { if (HB.demo) HB.demo.phone(); } });
    if (none) b.push({ t: t('linkRetry'), f: A.start });
    b.push({ t: t('typeOnTv'), f: function () { ui.askUrl(); } });
    if (none) b.reverse();
    A.items = b; ui.empty(A.btns); A.i = Math.min(A.i, b.length - 1);
    A.els = b.map(function (x, k) { var e = el('div', 'btn', A.btns); el('span', 'btn-t', e, x.t); e.addEventListener('click', function () { A.i = k; A.focus(); x.f(); }); return e; });
    A.focus();
  };
  A.focus = function () { A.els.forEach(function (e, k) { ui.cls(e, 'on', k === A.i); }); };
  A.hints = function () { return [{ k: '↩', t: t(ui.isRoot() ? 'exit' : 'back'), a: 'back', side: true }]; };
  A.key = function (a) {
    if (a === 'up') A.i = Math.max(0, A.i - 1); else if (a === 'down') A.i = Math.min(A.items.length - 1, A.i + 1);
    else if (a === 'ok') return A.items[A.i].f(); else if (a === 'back') return ui.back();
    A.focus();
  };
  function qr(canvas, text) {
    if (canvas._q === text) return; canvas._q = text;
    var q = window.qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), px = Math.floor(560 / n), c, r, g; canvas.width = canvas.height = n * px; g = canvas.getContext('2d');
    g.fillStyle = '#1d1426'; for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(c * px, r * px, px, px);
  }
  var draft = '';
  ui.askUrl = function (value) {
    ui.go('input', { mode: 'url', title: t('urlTitle'), hint: t('urlHint'), value: value || draft,
      keep: function (v) { draft = /^(https?:\/*)?$/i.test(v) ? '' : v; },
      check: function (v) { if (/^(https?:\/*)?$/i.test(v)) return t('urlShort'); return /^https?:\/\/[^\s\/]+\.?[^\s]*$/i.test(v) && v.length > 10 ? '' : t('urlBad'); },
      done: function (v) {
        var name = ''; try { name = new URL(v).hostname.replace(/^www\./, ''); } catch (e) {}
        var go = function () { ui.addPlaylist({ name: name || t('myPlaylist'), source: { type: 'url', url: v } }, go, { t: t('fixUrl') }).then(function () { draft = ''; }).catch(function () {}); };
        go();
      } });
  };

  /* Commands sent by the phone work on any screen. */
  ui.command = function (c) {
    var rep = function (s) { try { var p = HB.link.report(s); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
    var fail = function (e) { rep({ status: 'error', code: (e && e.code) || 'NET', addId: c.id }); };
    if (c.type === 'link') { A.info = c.info; A.draw(); }
    else if (c.type === 'phone') { A.phone = true; if (ui.current() === A) A.draw(); else ui.toast(t('phoneHere'), 'phone'); }
    else if (c.type === 'add') {
      rep({ status: 'loading', addId: c.id }); A.phone = true;
      return (D.playlist && ui.current() !== A ? ui.addInBackground(c) : ui.addPlaylist(c)).then(function (p) { rep({ status: 'ok', count: p.count, addId: c.id, playlists: HB.store.playlists() }); }, fail);
    } else if (c.type === 'remove') return ui.removePlaylist(c.playlistId);
    else if (c.type === 'rename') return HB.store.rename(c.playlistId, c.name);
  };
  ui.reportPlaylists = function () { try { var p = HB.link.report({ playlists: HB.store.playlists() }); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
  ui.removePlaylist = function (id) {
    var active = HB.store.activeId === id;
    return Promise.resolve(HB.store.remove(id)).then(function () {
      ui.toast(t('removed'));
      var l = HB.store.playlists();
      if (!l.length) { ui.win.stop(); D.load({ channels: [], groups: [], playlist: null }); ui.go('add', {}, 'all'); } else if (active) return ui.openPlaylist(l[0].id); else if (ui.current() === S) S.fill();
    });
  };

  /* ---------- playlists and settings ---------- */
  var S = { id: 'settings', col: 'pl' };
  ui.screens.settings = S;
  function row(r) { var b; return { r: r, ico: el('span', 's-ico', r), b: b = el('span', 's-body', r), t: el('span', 's-t', b), s: el('span', 's-s', b), v: el('span', 's-v', r) }; }
  function bind(o, x) {
    if (o.i !== x.icon) { o.i = x.icon; ui.empty(o.ico); if (x.icon) ui.icon(x.icon, o.ico); }
    ui.text(o.t, x.t); ui.text(o.s, x.s || ''); ui.text(o.v, x.v || '');
  }
  S.build = function () {
    S.el = el('div', 'screen settings', ui.shell);
    var l = el('div', 'set-l', S.el), r = el('div', 'set-r', S.el); S.h1 = el('div', 'page-title', l); S.h2 = el('div', 'page-title', r);
    function list(p, col) { return new ui.VList(el('div', 'set-list', p), { rowH: 112, height: 672, cls: 'srow', create: row, bind: bind, oneClick: true, onPoint: function () { S.focus(col); }, onOk: function () { S.key('ok'); } }); }
    S.pl = list(l, 'pl'); S.op = list(r, 'op'); S.pl.selected = S.op.selected = false;
    HB.store.on('playlists', function () { if (ui.current() === S) S.fill(); ui.reportPlaylists(); });
  };
  S.enter = function (p, back) { ui.win.stop(); ui.win.open(false); S.fill(); S.focus(back ? S.col : 'pl'); };
  S.fill = function () {
    ui.text(S.h1, t('playlists')); ui.text(S.h2, t('settings'));
    var g = function (k, d) { return HB.store.get(k, d); };
    S.pl.setItems(HB.store.playlists().map(function (p) {
      var on = p.id === HB.store.activeId;
      return { p: p, icon: on ? 'check' : 'grid', t: p.name, s: HB.i18n.channels(p.count) + ', ' + t('updatedAt', { t: HB.i18n.when(p.updatedAt || p.addedAt) }), v: on ? t('active') : '' };
    }).concat([{ add: true, icon: 'plus', t: t('addPlaylist'), s: t('addFromPhone') }]), S.pl.index);
    S.op.setItems([
      { t: t('order'), v: t(D.sort === 'name' ? 'sortName' : 'sortNum'), f: function () { ui.setSort(D.sort === 'name' ? 'num' : 'name'); } },
      { t: t('aspect'), v: t(g('aspect', 'fit')), f: ui.nextAspect },
      { t: t('language'), v: HB.i18n.lang === 'ru' ? 'Русский' : 'English', f: function () { var l = HB.i18n.lang === 'ru' ? 'en' : 'ru'; HB.i18n.set(l); HB.store.set('lang', l); ui.rehint(); if (HB.demo && HB.demo.relabel) HB.demo.relabel(); } },
      { t: t('clock'), v: t(g('clock', 'h24')), f: function () { var v = g('clock', 'h24') === 'h24' ? 'h12' : 'h24'; HB.store.set('clock', v); HB.i18n.setClock(v); ui.tickClock(); } },
    ].concat(HB.native && HB.native.info.touchscreen ? [{ t: t('viewAs'), v: t('viewTv'), f: function () { HB.native.setMode('touch'); } }] : [], [
      { t: t('about'), f: function () { ui.dialog({ wide: true, title: 'Home Box IPTV', text: t('aboutText') + (window.HB_DEMO ? ' ' + t('demoNote') : ''), items: [{ t: t('close') }] }); } }
    ]), S.op.index);
    shrink(S.pl); shrink(S.op);
  };
  function shrink(v) { v.host.style.height = Math.min(v.items.length * 112, 672) + 'px'; }
  S.focus = function (c) { S.col = c; S.pl.setActive(c === 'pl'); S.op.setActive(c === 'op'); };
  S.hints = function () { return [{ k: '↩', t: t('back'), a: 'back', side: true }]; };
  S.menu = function (p) {
    ui.dialog({ title: p.name, items: [
      { t: t('open'), f: function () { if (p.id === HB.store.activeId && D.playlist) ui.go('home', {}, 'all'); else ui.openPlaylist(p.id).catch(function () {}); } },
      /* a file cannot be downloaded again: a new one has to be sent */
      p.source.type === 'url' ? { t: t('refresh'), f: function () { S.refresh(p); } } : null,
      { t: t('rename'), f: function () { ui.go('input', { mode: 'text', title: t('nameTitle'), value: p.name, done: function (v) { Promise.resolve(HB.store.rename(p.id, v)).then(function () { ui.back(); }); } }); } },
      { t: t('remove'), danger: true, f: function () { ui.dialog({ title: t('removeQ', { name: p.name }), text: t('removeText'), items: [{ t: t('cancel') }, { t: t('remove'), danger: true, f: function () { ui.removePlaylist(p.id); } }] }); } }
    ].filter(Boolean) });
  };
  S.refresh = function (p) {
    ui.job(t('loadingPl'), function (sig) { return HB.store.refresh(p.id, null, { signal: sig }); }).then(function (n) {
      var msg = t('refreshed', { n: HB.i18n.channels((n && n.count) || p.count) });
      if (p.id === HB.store.activeId) ui.openPlaylist(p.id, msg, true).catch(function () {}); else { S.fill(); ui.toast(msg, 'check'); }
    }, function (e) { ui.loadError(e, function () { S.refresh(p); }); });
  };
  S.key = function (a, rep) {
    var L = S.col === 'pl' ? S.pl : S.op, x = L.item();
    if (a === 'up' || a === 'down') L.move(a === 'up' ? -1 : 1, rep);
    else if (a === 'left') S.focus('pl'); else if (a === 'right') S.focus('op');
    else if (a === 'back' || a === 'green') { if (D.playlist) ui.back(); else ui.go('add', {}, 'all'); }
    else if (a === 'ok') { if (x.add) ui.go('add'); else if (x.p) S.menu(x.p); else { x.f(); S.fill(); S.op.setActive(true); } }
  };
})();
