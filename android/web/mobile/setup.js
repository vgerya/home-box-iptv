/* Playlists, settings, adding a playlist. */
(function () {
  'use strict';
  var HB = window.HB, M = HB.m, ui = HB.ui, el = ui.el, D = ui.data, V = M.video, X = M.parse, t = M.t, MAX = 60 * 1024 * 1024;
  var S = M.setup = {}, A = M.add = { open: false, tab: 'link', file: null };
  M.addOpen = function () { return A.open; };

  S.build = function () { S.el = el('div', 'view pls', M.main); S.sc = el('div', 'scroll', S.el); HB.store.on('playlists', function () { S.fill(); }); };
  S.fill = function () {
    if (!S.sc) return; var st = S.sc.scrollTop, g = function (k, d) { return HB.store.get(k, d); }; ui.empty(S.sc);
    var h = el('div', 'brand-row', S.sc); ui.mark(h); el('span', 'brand-n', h, 'Home Box IPTV');
    el('h2', 'h2', S.sc, t('playlists'));
    HB.store.playlists().forEach(function (p) {
      var on = p.id === HB.store.activeId, r = el('div', 'pl' + (on ? ' on' : ''), S.sc), sub = HB.i18n.channels(p.count) + ', ' + t('updatedAt', { t: HB.i18n.when(p.updatedAt || p.addedAt) });
      var b = M.btn(r, 'pl-b', null, p.name + ', ' + sub + (on ? ', ' + t('active') : ''), function () { if (on) M.go('channels'); else M.openPlaylist(p.id); }); el('span', 'pl-n', b, p.name); el('span', 'pl-s', b, sub);
      if (on) ui.icon('check', r, 'pl-c'); M.btn(r, 'ib', 'more', t('more') + ': ' + p.name, function () { S.menu(p); });
    });
    M.btn(S.sc, 'cta', 'plus', t('add'), function () { A.show(); }, t('add'));
    el('h2', 'h2', S.sc, t('settings')); var box = el('div', 'sets', S.sc);
    function row(name, val, f) { var b = M.btn(box, 'set', null, name + (val ? ', ' + val : ''), f, name); if (val) el('span', 'val', b, val); ui.icon('chev', b, 'go'); }
    function pick(title, a, cur, f) { return function () { M.sheet({ title: title, items: a.map(function (x) { return { t: x[1], on: x[0] === cur, f: function () { f(x[0]); S.fill(); } }; }) }); }; }
    row(t('order'), t(D.sort === 'name' ? 'sortName' : 'sortNum'), pick(t('order'), [['num', t('sortNum')], ['name', t('sortName')]], D.sort, function (v) { D.sort = v; HB.store.set('sort', v); M.lists.pos = Object.create(null); M.lists.shown = null; M.lists.fill(); }));
    row(t('aspect'), t(g('aspect', 'fit')), M.pickAspect);
    row(t('language'), HB.i18n.lang === 'ru' ? 'Русский' : 'English', pick(t('language'), [['ru', 'Русский'], ['en', 'English']], HB.i18n.lang, function (v) { HB.i18n.set(v); HB.store.set('lang', v); M.relabel(); }));
    row(t('clock'), t(g('clock', 'h24')), pick(t('clock'), [['h24', t('h24')], ['h12', t('h12')]], g('clock', 'h24'), function (v) { HB.store.set('clock', v); HB.i18n.setClock(v); M.lists.tick(); }));
    if (M.has('setMode')) row(t('viewAs'), t('viewTouch'), pick(t('viewAs'), [['touch', t('viewTouch')], ['tv', t('viewTv')]], 'touch', function (v) { if (v === 'tv') M.call('setMode', v); }));
    row(t('aboutTitle'), '', function () { var i = M.info(); M.sheet({ title: 'Home Box IPTV', sub: i.version ? t('version', { v: i.version }) : '', text: t('aboutText') + (window.HB_DEMO ? ' ' + t('demoNote') : ''), items: [{ t: t('close') }] }); });
    S.sc.scrollTop = st;
  };
  S.menu = function (p) {
    M.sheet({ title: p.name, sub: HB.i18n.channels(p.count), items: [
      { icon: 'play', t: t('open'), f: function () { if (p.id === HB.store.activeId) M.go('channels'); else M.openPlaylist(p.id); } },
      p.source.type === 'url' ? { icon: 'clock', t: t('refresh'), f: function () { S.refresh(p); } } : null,
      { icon: 'gear', t: t('rename'), f: function () { S.rename(p); } },
      { icon: 'erase', t: t('remove'), danger: true, f: function () { M.ask({ title: t('removeQ', { name: p.name }), text: t('removeText').replace('телевизора', 'телефона').replace('the TV', 'the phone'), ok: t('remove'), danger: true, f: function () { S.remove(p); } }); } }
    ] });
  };
  S.rename = function (p) {
    var s = M.sheet({ title: t('nameTitle') }), i = field(s.body, '', { value: p.name, max: 80 }); M.aria(i, t('nameTitle'));
    function ok() { var v = i.value.trim(); if (v) HB.store.rename(p.id, v); s.close(); } i.addEventListener('keydown', function (e) { if (e.keyCode === 13) ok(); });
    M.btn(s.body, 'cta', null, t('save'), ok, t('save')); setTimeout(function () { i.focus(); i.select(); }, 260);
  };
  S.remove = function (p) {
    var act = HB.store.activeId === p.id;
    HB.store.remove(p.id).then(function () { M.toast(t('removed')); var l = HB.store.playlists(); if (!act) return S.fill(); V.halt(); V.ch = null; V.ctx = { list: [], index: 0 }; if (l.length) M.openPlaylist(l[0].id); else { D.load({ channels: [], groups: [], playlist: null }); M.lists.fresh(); V.paint(); V.paintInfo(); A.show(true); } });
  };
  S.refresh = function (p) { M.job(t('loadingPl'), function (sig) { return HB.store.refresh(p.id, null, { signal: sig }); }).then(function (n) { var m = t('refreshed', { n: HB.i18n.channels(n.count) }); if (p.id === HB.store.activeId) return M.openPlaylist(p.id, m, true); S.fill(); M.toast(m, 'check'); }, function (e) { M.fail(e, function () { S.refresh(p); }); }); };

  /* ---------- a long job with a cancel button ---------- */
  M.job = function (text, run) {
    var sig = { cancelled: false }, done = false, w = el('div', 'busy', M.layer), b = el('div', 'busy-b', w); ui.mark(b); el('div', 'busy-t', b, text); var bar = el('div', 'load show', b); el('i', '', bar); el('div', 'busy-p', b, t('loadLong'));
    return new Promise(function (res, rej) {
      var me = { back: function () { if (done) return; sig.cancelled = true; end(); var e = new Error('CANCELLED'); e.code = 'CANCELLED'; rej(e); } };
      function end() { done = true; var k = M.layers.indexOf(me); if (k >= 0) M.layers.splice(k, 1); if (w.parentNode) w.parentNode.removeChild(w); }
      M.btn(b, 'tbtn', null, t('cancel'), me.back, t('cancel')); M.layers.push(me);
      run(sig).then(function (r) { if (!done) { end(); res(r); } }, function (e) { if (!done) { end(); rej(e); } });
    });
  };
  M.fail = function (e, retry, file) { if (e && e.code === 'CANCELLED') return M.toast(HB.i18n.t('E_CANCELLED')); M.sheet({ title: t('failed'), text: M.error(e && e.code, file), items: [retry ? { t: t('tryAgain'), f: retry } : null, { t: t('close') }] }); };
  M.openPlaylist = function (id, toast) {
    M.full.set(false);
    return HB.store.setActive(id).then(function (r) {
      V.halt(); D.load(r); HB.search.build(D.channels); var e = HB.epg.load(r.playlist, D.channels); if (e && e.catch) e.catch(function () {});
      var g = HB.store.get('lastGroup:' + id, '*all'), ch = D.byId[HB.store.get('lastChannel:' + id, '')]; if (g === '*fav' || !D.list(g).length) g = '*all';
      M.lists.group = g; var l = D.list(g), i = ch ? l.indexOf(ch) : -1; if (i < 0 && ch) { l = D.channels; i = l.indexOf(ch); }
      V.ch = null; V.set(l, Math.max(0, i), false); M.lists.fresh(); A.hide(); S.fill(); M.go('channels'); if (toast) M.toast(toast, 'check', 3000);
    }, function (e) { M.fail(e, e && e.code === 'NO_CACHE' ? null : function () { M.openPlaylist(id, toast); }); throw e; }).catch(function (e) { if (!e || !e.code) { if (window.console) console.error(e); } });
  };

  /* ---------- add a playlist ---------- */
  function field(parent, label, o) {
    var w = el('label', 'fld', parent); if (label) el('span', 'fld-l', w, label); var i = el(o.area ? 'textarea' : 'input', '', w); if (!o.area) i.type = o.type || 'text'; if (o.mode) i.setAttribute('inputmode', o.mode); if (o.place) i.placeholder = o.place; if (o.value) i.value = o.value; if (o.max) i.maxLength = o.max;
    i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('autocapitalize', 'off'); return i;
  }
  A.show = function (root) {
    if (A.el) A.el.parentNode.removeChild(A.el); A.open = true; A.root = !!root; A.file = null; A.tab = 'link'; ui.cls(M.app, 'adding', true);
    var p = A.el = el('div', 'add', M.layer0), hd = el('div', 'add-h', p), sc = el('div', 'add-sc', p), b = el('div', 'add-b', sc);
    if (root) { ui.mark(hd); el('span', 'brand-n', hd, 'Home Box IPTV'); el('h1', 'add-t', b, t('welcome')); el('p', 'add-p', b, t('welcomeText')); } else { M.btn(hd, 'ib', 'back', t('back'), A.hide); el('h1', 'add-ht', hd, t('add')); }
    var tabs = el('div', 'tabs', b); tabs.setAttribute('role', 'tablist'); A.tabs = {}; A.pan = {};
    [['link', 'tabLink'], ['login', 'tabLogin'], ['file', 'tabFile']].forEach(function (x) { var q = A.tabs[x[0]] = M.btn(tabs, 'tab', null, t(x[1]), function () { A.choose(x[0]); }, t(x[1])); q.setAttribute('role', 'tab'); A.pan[x[0]] = el('div', 'pan', b); });
    var l = A.pan.link; M.btn(l, 'paste', 'paste', t('paste'), A.paste, t('paste')); A.url = field(l, t('linkLabel'), { area: true, place: t('linkPlace'), mode: 'url' }); A.url.rows = 3; A.uh = hint(l);
    var g = A.pan.login; A.srv = field(g, t('server'), { place: 'http://tv.example.com:8080', mode: 'url' }); A.usr = field(g, t('user'), {}); A.pas = field(g, t('pass'), { type: 'password' });
    var ey = M.btn(A.pas.parentNode, 'ib eye', 'eye', t('showPass'), function (e) { e.preventDefault(); var sh = A.pas.type === 'password'; A.pas.type = sh ? 'text' : 'password'; ui.cls(ey, 'on', sh); M.aria(ey, t(sh ? 'hidePass' : 'showPass')); }); A.gh = hint(g);
    var f = A.pan.file; A.fb = M.btn(f, 'drop', 'file', t('pick'), A.pick); A.fn = el('span', 'drop-t', A.fb, t('pick')); A.fs = el('span', 'drop-s', A.fb, t('pickSub')); A.fh = hint(f);
    var m = A.moreB = M.btn(b, 'xtra', null, t('extra'), function () { var on = !A.moreB._con; ui.cls(A.moreB, 'on', on); m.setAttribute('aria-expanded', on); ui.cls(A.ex, 'gone', !on); }, t('extra')); ui.icon('chevd', m); m.setAttribute('aria-expanded', false);
    A.ex = el('div', 'gone', b); A.name = field(A.ex, t('plName'), { place: t('plNamePlace'), max: 80 }); A.epg = field(A.ex, t('epg'), { place: t('epgPlace'), mode: 'url' });
    M.btn(el('div', 'add-f', p), 'cta', null, t('addShort'), A.submit, t('addShort'));
    A.url.addEventListener('input', A.read); [A.srv, A.usr, A.pas].forEach(function (i) { i.addEventListener('input', function () { say(A.gh); var x = this.value.length > 20 && X.parseXtream(this.value, X.extractUrl); if (x) A.login(x); }); });
    A.choose(A.tab); V.place();
  };
  function hint(p) { var h = el('p', 'hint', p); h.setAttribute('role', 'status'); return h; }
  function say(h, s, c) { ui.text(h, s || ''); h.className = 'hint ' + (c || ''); }
  A.hide = function () { if (!A.open) return; A.open = false; ui.cls(M.app, 'adding', false); if (document.activeElement) document.activeElement.blur(); var e = A.el; A.el = null; if (e) e.parentNode.removeChild(e); V.place(0); };
  A.choose = function (k) { A.tab = k; Object.keys(A.tabs).forEach(function (n) { ui.cls(A.tabs[n], 'on', n === k); A.tabs[n].setAttribute('aria-selected', n === k); ui.cls(A.pan[n], 'gone', n !== k); }); };
  A.login = function (x) { A.srv.value = x.server; A.usr.value = x.user; A.pas.value = x.pass; A.choose('login'); say(A.gh, t('filled'), 'good'); };
  A.read = function () {
    var raw = A.url.value; if (!raw.trim()) return say(A.uh); if (X.isPlaylist(raw)) return say(A.uh, t('gotText'), 'good');
    var l = X.parseXtream(raw, X.extractUrl); if (l && !l.link) { A.url.value = ''; say(A.uh); return A.login(l); }
    var u = X.extractUrl(raw); say(A.uh, u ? t(l ? 'gotLogin' : 'gotLink', { h: X.host(u) }) : t('noLink'), u ? 'good' : '');
  };
  A.take = function (s) { if (!s || !String(s).trim()) return say(A.uh, t('pasteEmpty'), 'bad'); A.choose('link'); A.url.value = String(s).trim(); A.read(); };
  A.paste = function () {
    var r = M.call('paste'); if (typeof r === 'string') return A.take(r);
    if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(A.take, function () { say(A.uh, t('pasteEmpty'), 'bad'); }); else say(A.uh, t('pasteEmpty'), 'bad');
  };
  A.pick = function () {
    if (M.has('pickFile')) return M.call('pickFile');
    var i = el('input'); i.type = 'file'; i.addEventListener('change', function () { var f = i.files[0]; if (!f) return; if (f.size > MAX) return say(A.fh, t('tooBig'), 'bad'); var r = new FileReader(); r.onload = function () { A.gotBytes(f.name, r.result); }; r.readAsArrayBuffer(f); }); i.click();
  };
  A.gotBytes = function (name, buf) { return Promise.resolve(HB.store._decode(buf)).then(function (s) { A.gotFile(name, s); }); };
  A.gotFile = function (name, text) {
    if (!A.open) A.show(!D.playlist); A.choose('file');
    if (!X.isPlaylist(text)) { A.file = null; ui.text(A.fn, t('pick')); return say(A.fh, HB.i18n.t('E_FILE'), 'bad'); }
    A.file = { name: name || '', text: text }; ui.text(A.fn, A.file.name || t('tabFile')); ui.text(A.fs, t('pickOther')); say(A.fh);
  };
  A.submit = function () {
    var name = A.name.value.trim(), epg = A.epg.value.trim(), o, u;
    if (A.tab === 'link') { var raw = A.url.value; if (X.isPlaylist(raw)) o = { source: { type: 'text' }, text: raw }; else { u = X.extractUrl(raw); if (!u) { say(A.uh, t(raw.trim() ? 'noLink' : 'needLink'), 'bad'); return A.url.focus(); } var l = X.parseXtream(raw, X.extractUrl), z = l && l.link && !/get\.php/i.test(u) && X.xtreamUrls(l.server, l.user, l.pass); o = { source: { type: 'url', url: z ? z.url : u }, epgUrl: z ? z.epgUrl : '' }; } }
    else if (A.tab === 'login') { var s = A.srv.value.trim(), n = A.usr.value.trim(), p = A.pas.value.trim(); if (!s || !n || !p) { say(A.gh, t('needLogin'), 'bad'); return (!s ? A.srv : !n ? A.usr : A.pas).focus(); } u = X.xtreamUrls(s, n, p); if (!u) { say(A.gh, t('badServer'), 'bad'); return A.srv.focus(); } o = { source: { type: 'url', url: u.url }, epgUrl: u.epgUrl }; }
    else { if (!A.file) return say(A.fh, t('needFile'), 'bad'); o = { source: { type: 'text' }, text: A.file.text }; name = name || A.file.name.replace(/\.(m3u8?|txt)$/i, ''); }
    o.name = name; if (epg) o.epgUrl = X.extractUrl(epg) || epg; if (document.activeElement) document.activeElement.blur(); M.addPlaylist(o);
  };
  M.addPlaylist = function (o) {
    return M.job(t('loadingPl'), function (sig) { return HB.store.addPlaylist(Object.assign({}, o, { signal: sig })); }).then(function (p) { return M.openPlaylist(p.id, t('readyPl', { n: HB.i18n.channels(p.count) })); }, function (e) { M.fail(e, null, o.source.type === 'text'); });
  };
  /* A link or a file from another app. */
  A.shared = function (e) {
    if (!e) return; M.closeAll(); M.full.set(false); if (!A.open) A.show(!D.playlist);
    if (e.text) { A.take(e.text); M.toast(t('shared')); } else if (e.token) A.token(e);
  };
  A.token = function (e) {
    A.choose('file'); return HB.native.readFile(e.token).then(function (b) { if (b.byteLength > MAX) return say(A.fh, t('tooBig'), 'bad'); return A.gotBytes(e.name, b); }).catch(function (x) { say(A.fh, x && x.code === 'TOO_BIG' ? t('tooBig') : HB.i18n.t('E_FILE'), 'bad'); });
  };
})();
