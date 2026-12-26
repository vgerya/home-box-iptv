/* On-screen keyboard, search, text entry. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, el = ui.el, D = ui.data, t = function (k, p) { return HB.i18n.t(k, p); };

  /* rows: arrays of keys; key = 'а' or {a:'space', w:2, t:'label', i:'icon'} */
  function Keyboard(host, onKey, unit) {
    this.host = host; this.onKey = onKey; this.u = unit || 72; this.r = 0; this.c = 0; this.active = false; host.classList.add('kb');
  }
  ui.Keyboard = Keyboard;
  Keyboard.prototype.set = function (rows, keep) {
    var k = this; ui.empty(k.host); k.rows = rows; k.els = [];
    rows.forEach(function (row, r) {
      var line = el('div', 'kb-row', k.host), x = 0;
      k.els.push(row.map(function (key, c) {
        var o = typeof key === 'string' ? { t: key, ch: key } : key, w = o.w || 1, e = el('div', 'kb-key' + (o.a ? ' kb-act' : ''), line);
        e.style.width = (w * k.u - 8) + 'px';
        if (o.i) ui.icon(o.i, e); if (o.t) el('span', '', e, o.t);
        var rec = { el: e, o: o, x: x, w: w }; x += w;
        e.addEventListener('click', function () { if (k.onPoint) k.onPoint(); k.r = r; k.c = c; k.draw(); k.onKey(o); });
        return rec;
      }));
    });
    if (!keep) { k.r = 0; k.c = 0; }
    k.r = Math.min(k.r, rows.length - 1); k.c = Math.min(k.c, rows[k.r].length - 1); k.draw();
  };
  Keyboard.prototype.draw = function () { var k = this; k.els.forEach(function (l, r) { l.forEach(function (e, c) { ui.cls(e.el, 'on', k.active && r === k.r && c === k.c); }); }); };
  Keyboard.prototype.setActive = function (on) { this.active = on; this.draw(); };
  Keyboard.prototype.find = function (a) { var k = this; k.els.forEach(function (l, r) { l.forEach(function (e, c) { if (e.o.a === a) { k.r = r; k.c = c; } }); }); k.draw(); };
  Keyboard.prototype.cur = function () { return this.els[this.r][this.c].o; };
  /* returns false when the edge is reached */
  Keyboard.prototype.move = function (a) {
    var k = this, l = k.els[k.r];
    if (a === 'left') { if (!k.c) return false; k.c--; } else if (a === 'right') { if (k.c >= l.length - 1) return false; k.c++; } else {
      var r = k.r + (a === 'up' ? -1 : 1); if (r < 0 || r >= k.els.length) return false;
      var mid = l[k.c].x + l[k.c].w / 2, best = 0, bd = 99;
      k.els[r].forEach(function (e, i) { var d = Math.abs(e.x + e.w / 2 - mid); if (mid >= e.x && mid <= e.x + e.w) d = -1; if (d < bd) { bd = d; best = i; } });
      k.r = r; k.c = best;
    }
    k.draw(); return true;
  };
  function chunk(s, n) { var a = [], i; s = s.split(''); for (i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a; }

  /* ---------- search ---------- */
  var S = { id: 'search', q: '', lay: null, col: 'kb' };
  ui.screens.search = S;
  function searchRows() {
    var rows = chunk(S.lay === 'ru' ? 'абвгдежзийклмнопрстуфхцчшщъыьэюяё-+' : 'abcdefghijklmnopqrstuvwxyz-+.&', 6);
    return rows.concat(chunk('1234567890', 6).map(function (r, i) { return i ? r.concat([{ a: 'erase', w: 2, i: 'erase' }]) : r; }),
      [[{ a: 'lang', w: 2, t: S.lay === 'ru' ? 'ABC' : 'АБВ' }, { a: 'space', w: 2, i: 'space' }, { a: 'clear', w: 2, t: t('clear') }]]);
  }
  S.build = function () {
    S.el = el('div', 'screen search', ui.shell);
    if (!ui.side.el) ui.side.build();
    var f = el('div', 'field', S.el); ui.icon('search', f); S.text = el('span', 'field-t', f); el('i', 'caret', f); S.ph = el('span', 'field-ph', f);
    S.kb = new Keyboard(el('div', '', S.el), S.press, 73); S.kb.onPoint = function () { S.focus('kb'); };
    var p = el('div', 'res', S.el); S.head = el('div', 'res-head', p);
    S.results = new ui.VList(el('div', 'chlist', p), {
      rowH: 104, height: 832 - 104 + 0, cls: 'crow', create: ui.channelRow.create, bind: ui.channelRow.bind,
      onFocus: function (i, rep) { S.changed(rep); }, onPoint: function () { S.focus('res'); }, onOk: function () { S.openFull(); }
    });
    S.results.selected = false;
    var e = S.emptyEl = el('div', 'empty', p); ui.icon('search', el('div', 'empty-ico', e)); S.eTitle = el('div', 'empty-title', e); S.eText = el('div', 'empty-text', e);
  };
  S.enter = function (p, back, from) {
    ui.win.open(true); ui.win.setFull(false); ui.win.onState = null;
    if (!S.lay || S.lng !== HB.i18n.lang) { S.lay = HB.i18n.lang; S.lng = HB.i18n.lang; }
    ui.side.onPoint = null; ui.side.activate(false); ui.text(ui.side.head, t('next')); ui.text(S.ph, t('typeToFind'));
    if (!back) { S.q = ''; S.kb.set(searchRows()); S.run(); S.focus('kb'); } else {
      var ch = from && from.id === 'full' && ui.ctx.list[ui.ctx.index], i = ch ? S.items.indexOf(ch) : -1;
      if (i >= 0) S.results.setItems(S.items, i); S.results.refresh(); S.focus(S.col);
    }
    clearInterval(S.tick); S.tick = setInterval(function () { S.results.refresh(); ui.side.tick(); }, 20000);
  };
  S.leave = function () { clearInterval(S.tick); };
  S.press = function (o) {
    if (o.a === 'lang') { S.lay = S.lay === 'ru' ? 'en' : 'ru'; S.kb.set(searchRows(), true); S.kb.find('lang'); return; }
    if (o.a === 'erase') S.q = S.q.slice(0, -1); else if (o.a === 'clear') S.q = ''; else if (o.a === 'space') { if (S.q && !/ $/.test(S.q)) S.q += ' '; } else if (S.q.length < 40) S.q += o.ch;
    S.run();
  };
  S.run = function () {
    var q = S.q.trim(), rec = !q, l = rec ? D.list('*recent') : HB.search.query(q, 300);
    ui.text(S.text, S.q.replace(/ /g, '\u00a0')); ui.cls(S.ph, 'hide', !!S.q);
    var had = !!(S.items && S.items.length); S.items = l; S.results.setItems(l, 0); if (!l.length && S.col === 'res') { S.col = 'kb'; S.kb.setActive(true); S.results.setActive(false); ui.hints(S.hints()); }
    ui.text(S.head, !l.length ? '' : rec ? t('recentHere') : t('found', { n: l.length >= 300 ? '300+' : l.length }));
    if (had !== !!l.length && S.col === 'kb' && ui.current() === S) ui.hints(S.hints());
    ui.cls(S.emptyEl, 'show', !l.length); ui.cls(S.results.host, 'hide', !l.length);
    ui.text(S.eTitle, t(rec ? 'startSearch' : 'nothing')); ui.text(S.eText, t(rec ? 'startSearchText' : 'nothingText'));
    /* While typing, the best match is shown and starts only after a real pause. */
    if (S.col === 'kb') { var top = l[0] && !rec ? l[0] : ui.win.ch; ui.side.show(top || null, true); ui.win.focus(top || null, 1200); }
  };
  S.changed = function (rep) { var c = S.results.item(); if (c) { ui.side.show(c, rep); ui.win.focus(c); } };
  S.focus = function (col) {
    if (col === 'res' && !S.items.length) col = 'kb';
    S.col = col; S.kb.setActive(col === 'kb'); S.results.setActive(col === 'res');
    if (col === 'res') S.changed(false); else { ui.win.focus(ui.win.ch); ui.side.show(ui.win.ch || null); }
    ui.hints(S.hints());
  };
  S.hints = function () {
    var c = S.results && S.results.item();
    return S.col === 'res' ? [c ? { k: 'yellow', t: t(HB.store.isFavorite(c.id) ? 'favDel' : 'favAdd'), a: 'yellow' } : null, { k: 'OK', t: t('fullscreen'), a: 'ok', side: true }]
      : [{ k: 'red', t: t('clear'), a: 'red' }, { k: 'blue', t: t('layout') + ' ' + (S.lay === 'ru' ? 'ABC' : 'АБВ'), a: 'blue' },
        S.items && S.items.length ? { k: '→', t: t('toResults'), f: function () { S.focus('res'); }, side: true } : null];
  };
  S.canLong = function () { return S.col === 'res'; };
  S.long = function () { S.fav(); };
  S.fav = function () { if (S.col === 'res') { ui.toggleFav(S.results.item()); S.results.refresh(); ui.hints(S.hints()); } };
  S.okRepeat = function () { return S.col === 'kb' && S.kb.cur().a === 'erase'; };
  S.openFull = function () {
    if (S.col === 'res' && S.items.length) ui.ctx = { list: S.items, index: S.results.index };
    else if (ui.win.ch) { var i = D.channels.indexOf(ui.win.ch); ui.ctx = { list: D.channels, index: Math.max(0, i) }; } else return;
    ui.go('full');
  };
  S.key = function (a, rep) {
    if (a.indexOf('digit:') === 0) { if (S.col === 'res') S.focus('kb'); return S.press({ ch: a.slice(6) }); }
    if (a === 'back') { if (S.col === 'res') S.focus('kb'); else ui.back(); return; }
    if (a === 'red') { S.press({ a: 'clear' }); return S.focus('kb'); }
    if (a === 'blue') { S.focus('kb'); S.press({ a: 'lang' }); ui.hints(S.hints()); return; }
    if (a === 'green') return ui.go('settings');
    if (a === 'yellow') return S.fav();
    if (a === 'play' || a === 'playpause') return S.openFull();
    if (a === 'info' || a === 'guide') return ui.programmeDialog(ui.side.ch);
    if (S.col === 'kb') {
      if (a === 'ok') return S.press(S.kb.cur());
      if (/^(up|down|left|right)$/.test(a) && !S.kb.move(a) && a === 'right' && !rep) S.focus('res');
      return;
    }
    if (a === 'up' || a === 'down') S.results.move(a === 'up' ? -1 : 1, rep);
    else if (a === 'chup' || a === 'chdown') S.results.page(a === 'chup' ? -1 : 1);
    else if (a === 'left') { if (!rep) S.focus('kb'); } else if (a === 'ok') S.openFull();
  };

  /* ---------- text entry: address and names ---------- */
  var I = { id: 'input' };
  ui.screens.input = I;
  I.build = function () {
    I.el = el('div', 'screen input', ui.shell);
    I.title = el('div', 'page-title', I.el); I.hint = el('div', 'page-sub', I.el);
    var f = el('div', 'field field-wide', I.el), w = el('div', 'field-w', f); I.text = el('span', 'field-t', w); el('i', 'caret', w);
    I.err = el('div', 'field-err', I.el);
    I.kb = new Keyboard(el('div', 'kb-wide', I.el), I.press, 124);
  };
  function inputRows() {
    var m = I.o.mode, up = I.shift, ru = I.lay === 'ru';
    var L = (ru ? ['йцукенгшщзхъ', 'фывапролджэё', 'ячсмитьбю-'] : ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']).map(function (s) { return (up ? s.toUpperCase() : s).split(''); });
    if (!ru) { L[0].push('-', '_'); L[1].push('/', ':', '.'); L[2].push('?', '&', '=', '@'); }
    var rows = ['1234567890'.split('').concat([{ a: 'erase', w: 2, i: 'erase' }])].concat(L);
    rows[3].push({ a: 'shift', w: 12 - rows[3].length, t: up ? 'abc' : 'ABC' }); if (ru) rows[3][rows[3].length - 1].t = up ? 'абв' : 'АБВ';
    rows.push(m === 'url' ? [{ ch: 'http://', t: 'http://', w: 2 }, { ch: 'https://', t: 'https://', w: 2 }, { ch: '.m3u8', t: '.m3u8', w: 2 }, { ch: '.com', t: '.com', w: 1.5 }, { ch: '%', t: '%', w: 1 }, { ch: '+', t: '+', w: 1 }, { a: 'done', t: t('done'), w: 2.5 }]
      : [{ a: 'lang', t: ru ? 'English' : 'Русский', w: 2.5 }, { a: 'space', i: 'space', w: 5 }, { a: 'clear', t: t('clear'), w: 2 }, { a: 'done', t: t('done'), w: 2.5 }]);
    return rows;
  }
  /* o: {title, hint, value, mode:'url'|'text', done(value), check(value)->error text} */
  I.enter = function (o) {
    if (o.done) { I.o = o; I.v = o.value || ''; I.shift = false; I.lay = o.mode === 'url' ? 'en' : HB.i18n.lang; }
    ui.win.stop(); ui.win.open(false);
    ui.text(I.title, I.o.title); ui.text(I.hint, I.o.hint || ''); I.kb.set(inputRows()); if (I.o.mode === 'url' && !I.v) { I.v = 'http://'; } I.kb.r = 1; I.kb.setActive(true); I.draw(); ui.text(I.err, '');
  };
  I.leave = function () { if (I.o.keep) I.o.keep(I.v); };
  I.draw = function () { ui.text(I.text, I.v.replace(/ /g, '\u00a0')); ui.cls(I.text.parentNode.parentNode, 'long', I.text.offsetWidth > 1400); };
  I.press = function (o) {
    ui.text(I.err, '');
    if (o.a === 'shift') { I.shift = !I.shift; I.kb.set(inputRows(), true); I.kb.find('shift'); return; }
    if (o.a === 'lang') { I.lay = I.lay === 'ru' ? 'en' : 'ru'; I.kb.set(inputRows(), true); I.kb.find('lang'); return; }
    if (o.a === 'done') { var v = I.v.trim(), e = I.o.check ? I.o.check(v) : !v ? ' ' : ''; if (e) return ui.text(I.err, e); I.o.done(v); return; }
    if (o.a === 'erase') I.v = I.v.slice(0, -1); else if (o.a === 'clear') I.v = ''; else if (/^https?:\/\/$/.test(o.ch || '')) I.v = o.ch + I.v.replace(/^https?:\/\//, ''); else if (I.v.length < 600) I.v += o.a === 'space' ? ' ' : o.ch;
    I.draw();
  };
  I.hints = function () { return [{ k: 'red', t: t('erase'), a: 'red' }, { k: 'green', t: t('done'), a: 'green' }, { k: '↩', t: t('back'), a: 'back', side: true }]; };
  I.okRepeat = function () { return I.kb.cur().a === 'erase'; };
  I.key = function (a) {
    if (a.indexOf('digit:') === 0) return I.press({ ch: a.slice(6) });
    if (a === 'ok') return I.press(I.kb.cur());
    if (a === 'back') return ui.back();
    if (a === 'red') return I.press({ a: 'erase' });
    if (a === 'green') return I.press({ a: 'done' });
    if (/^(up|down|left|right)$/.test(a)) I.kb.move(a);
  };
})();
