/* DOM helpers, icons, logo tiles, virtual list. */
(function () {
  'use strict';
  var HB = window.HB = window.HB || {};
  var ui = HB.ui = HB.ui || {};
  var NS = 'http://www.w3.org/2000/svg';

  ui.el = function (tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  ui.empty = function (e) { while (e.firstChild) e.removeChild(e.firstChild); };
  /* Writes only when changed: avoids needless layout while a key is held. */
  ui.text = function (e, s) { s = s === undefined || s === null ? '' : String(s); if (e._t !== s) { e._t = s; e.textContent = s; } };
  ui.cls = function (e, c, on) { on = !!on; var k = '_c' + c; if (e[k] !== on) { e[k] = on; e.classList.toggle(c, on); } };
  ui.scaleX = function (e, v) { v = Math.max(0, Math.min(1, v || 0)); var s = 'scaleX(' + v.toFixed(3) + ')'; if (e._s !== s) { e._s = s; e.style.transform = s; } };

  var ICONS = {
    heart: ['f', 'M12 20.6 3.9 12.4a5.2 5.2 0 0 1 0-7.3 5.1 5.1 0 0 1 7.2 0l.9.9.9-.9a5.1 5.1 0 0 1 7.2 0 5.2 5.2 0 0 1 0 7.3z'],
    heartline: ['s', 'M12 20 4.4 12.2a4.7 4.7 0 0 1 0-6.6 4.6 4.6 0 0 1 6.5 0L12 6.7l1.1-1.1a4.6 4.6 0 0 1 6.5 0 4.7 4.7 0 0 1 0 6.6z'],
    search: ['s', 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20.5 20.5'],
    clock: ['s', 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3.2 2'],
    grid: ['s', 'M4 6h16M4 12h16M4 18h16'],
    gear: ['s', 'M4 7h9M17.5 7H20M4 17h2.5M11 17h9M15.2 4.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM8.8 14.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z'],
    back: ['s', 'M9 5.5 4.500 10 9 14.500M4.500 10H15a4.500 4.500 0 0 1 0 9h-3'],
    right: ['s', 'M4 12h16M14 6l6 6-6 6'],
    plus: ['s', 'M12 5v14M5 12h14'],
    check: ['s', 'M5 12.5l4.6 4.6L19.5 7'],
    erase: ['s', 'M8.5 6H20v12H8.5L3.5 12zM11.5 9.5l5 5M16.5 9.5l-5 5'],
    space: ['s', 'M5 10v5h14v-5'],
    play: ['f', 'M8 5.2v13.6a.6.6 0 0 0 .9.5l11-6.8a.6.6 0 0 0 0-1L8.900 4.700A.6.6 0 0 0 8 5.200z'],
    pause: ['f', 'M7 5h3.600v14H7zM13.400 5H17v14h-3.600z'],
    offline: ['s', 'M4 9.500a12 12 0 0 1 16 0M7 13a7.500 7.500 0 0 1 10 0M12 17.500v.1M4.500 4l15 16'],
    phone: ['s', 'M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2']
  };
  ui.icons = ICONS;
  ui.icon = function (name, parent, cls) {
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'), d = ICONS[name];
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'ico ' + (d[0] === 'f' ? 'ico-f' : 'ico-s') + (cls ? ' ' + cls : ''));
    p.setAttribute('d', d[1]);
    s.appendChild(p);
    if (parent) parent.appendChild(s);
    return s;
  };
  /* The mark: a TV box whose aerial is a roof, with the lamp on inside. */
  ui.mark = function (parent) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('class', 'mark');
    [['M10 17 24 4l14 13', 'mk-roof'], ['M9 17h30a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4z', 'mk-box'], ['M13 23h22a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2V25a2 2 0 0 1 2-2z', 'mk-lamp']].forEach(function (a) {
      var p = document.createElementNS(NS, 'path'); p.setAttribute('d', a[0]); p.setAttribute('class', a[1]); s.appendChild(p);
    });
    parent.appendChild(s);
    return s;
  };
  ui.brand = function (parent) {
    var b = ui.el('div', 'brand', parent);
    ui.mark(b); ui.el('span', 'brand-name', b, 'Home Box IPTV');
    return b;
  };

  /* Logo tile: letters at once, picture later. Broken addresses are remembered. */
  var bad = Object.create(null), badCount = 0;
  function letters(name) {
    var w = String(name || '').replace(/[^0-9A-Za-zА-Яа-яЁёЇїІіЄєҐґЎўӘәҒғҚқҢңӨөҰұҮүҺһ ]+/g, ' ').trim().split(/\s+/);
    if (!w[0]) return '?';
    if (/^\d+$/.test(w[0])) return w[0].slice(0, 3);
    /* "Канал 12" and "Канал 19" must differ; picture quality is not a channel number */
    var n = /\d+/.exec(w.join(' ').replace(/(^| )(4k|8k|1080[pi]?|720p?|\d+ ?fps)(?= |$)/gi, ' '));
    if (n) return w[0].charAt(0).toUpperCase() + n[0].slice(-3);
    return (w[0].charAt(0) + (w[1] ? w[1].charAt(0) : w[0].charAt(1))).toUpperCase();
  }
  function tone(name) { var h = 0, i; name = String(name); for (i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0; return Math.abs(h) % 6; }
  ui.Tile = function (parent, cls) {
    var t = this;
    t.el = ui.el('span', 'tile' + (cls ? ' ' + cls : ''), parent);
    t.let = ui.el('span', 'tile-let', t.el);
    t.img = null; t.timer = 0; t.url = null;
  };
  ui.Tile.prototype.set = function (ch, delay) {
    var t = this, url = ch && ch.logo ? ch.logo : '';
    if (t.id === (ch && ch.id) && t.url === url) return;
    t.id = ch && ch.id; t.url = url;
    ui.text(t.let, ch ? letters(ch.name) : '');
    t.el.setAttribute('data-tone', ch ? tone(ch.name) : 0);
    t.drop();
    if (!url || bad[url] || !/^(https?:|data:image\/|\/|\.)/i.test(url)) return;
    t.timer = setTimeout(function () { t.load(url); }, delay === undefined ? 140 : delay);
  };
  ui.Tile.prototype.drop = function () {
    clearTimeout(this.timer);
    if (this.img) { this.img.onload = this.img.onerror = null; this.img.removeAttribute('src'); this.el.removeChild(this.img); this.img = null; }
    ui.cls(this.el, 'has', false);
  };
  ui.Tile.prototype.load = function (url) {
    var t = this, im = t.img = document.createElement('img');
    im.alt = ''; im.decoding = 'async'; im.referrerPolicy = 'no-referrer';
    im.onload = function () { if (t.img === im && im.naturalWidth > 1) ui.cls(t.el, 'has', true); };
    im.onerror = function () { if (++badCount > 4000) { bad = Object.create(null); badCount = 0; } bad[url] = 1; if (t.img === im) t.drop(); };
    t.el.appendChild(im);
    im.src = url;
  };

  /* Virtual list. A fixed ring of row nodes; index % ring picks the node.
     opts: {rowH, height, create(rowEl)->refs, bind(refs,item,index,rowEl), onFocus(i,rep), onOk(i), margin, bar} */
  function VList(host, o) {
    var v = this;
    v.host = host; v.o = o; v.items = []; v.index = 0; v.first = 0; v.origin = 0; v.active = false; v.selected = true;
    v.visible = Math.max(1, Math.floor(o.height / o.rowH));
    v.margin = o.margin === undefined ? 2 : o.margin;
    v.ring = v.visible + 3;
    host.classList.add('vl'); host.style.height = o.height + 'px';
    v.inner = ui.el('div', 'vl-in', host);
    v.rows = [];
    for (var i = 0; i < v.ring; i++) {
      var r = ui.el('div', 'row ' + (o.cls || ''), v.inner);
      r.style.height = o.rowH + 'px';
      v.rows.push({ el: r, refs: o.create(r), i: -1, y: -1 });
      r.style.visibility = 'hidden'; r._h = true;
    }
    if (o.bar !== false) { v.bar = ui.el('div', 'vl-bar', host); v.thumb = ui.el('div', 'vl-thumb', v.bar); }
    v.pointer();
  }
  ui.VList = VList;
  var VP = VList.prototype;
  VP.setItems = function (items, index) {
    var v = this; v.items = items || [];
    v.index = Math.max(0, Math.min(index || 0, v.items.length - 1));
    v.first = Math.max(0, Math.min(v.index - Math.floor(v.visible / 2) + (v.visible % 2 ? 0 : 1), v.items.length - v.visible));
    v.rows.forEach(function (r) { r.i = -1; });
    v.layout(false);
  };
  VP.item = function () { return this.items[this.index]; };
  VP.to = function (i, rep) {
    var v = this, n = v.items.length;
    if (!n) return false;
    i = Math.max(0, Math.min(i, n - 1));
    if (i === v.index) return false;
    var step = Math.abs(i - v.index);
    v.index = i;
    v.clampFirst();
    v.layout(!rep && step === 1);
    if (v.o.onFocus) v.o.onFocus(i, rep);
    return true;
  };
  VP.clampFirst = function () {
    var v = this, m = Math.min(v.margin, Math.floor((v.visible - 1) / 2)), f = v.first;
    if (v.index < f + m) f = v.index - m;
    if (v.index > f + v.visible - 1 - m) f = v.index - v.visible + 1 + m;
    v.first = Math.max(0, Math.min(f, v.items.length - v.visible));
  };
  VP.move = function (d, rep) { return this.to(this.index + d, rep); };
  VP.page = function (d) { return this.to(this.index + d * (this.visible - 1), true); };
  VP.layout = function (anim) {
    var v = this, h = v.o.rowH, n = v.items.length, from = Math.max(0, v.first - 1), to = Math.min(n, v.first + v.visible + 2), i;
    /* Keep offsets small: huge transforms are costly and imprecise on old engines. */
    if (Math.abs(v.first - v.origin) > 400) { v.origin = v.first; anim = false; v.rows.forEach(function (r) { r.y = -1; }); }
    for (i = from; i < to; i++) {
      var r = v.rows[i % v.ring], y = (i - v.origin) * h;
      if (r.i !== i) { r.i = i; v.o.bind(r.refs, v.items[i], i, r.el); }
      if (r.y !== y) { r.y = y; r.el.style.transform = 'translate3d(0,' + y + 'px,0)'; }
      if (r._h || r.el._h) { r._h = r.el._h = false; r.el.style.visibility = ''; }
      ui.cls(r.el, 'on', i === v.index && v.active);
      ui.cls(r.el, 'sel', i === v.index && !v.active && v.selected);
    }
    v.rows.forEach(function (r) { if ((r.i < from || r.i >= to) && !r.el._h) { r.el._h = true; r.i = -1; r.el.style.visibility = 'hidden'; } });
    var tr = anim ? 'transform 130ms cubic-bezier(.2,.7,.3,1)' : 'none';
    if (v._tr !== tr) { v._tr = tr; v.inner.style.transition = tr; }
    var ty = 'translate3d(0,' + (-(v.first - v.origin) * h) + 'px,0)';
    if (v._ty !== ty) { v._ty = ty; v.inner.style.transform = ty; }
    if (v.bar) {
      var show = n > v.visible; ui.cls(v.bar, 'show', show);
      if (show) {
        var H = v.o.height - 24, th = Math.max(48, H * v.visible / n);
        if (v._th !== th) { v._th = th; v.thumb.style.height = th + 'px'; }
        v.thumb.style.transform = 'translate3d(0,' + ((H - th) * v.first / (n - v.visible)).toFixed(1) + 'px,0)';
      }
    }
  };
  VP.setActive = function (on) { if (this.active !== on) { this.active = on; ui.cls(this.host, 'live', on); this.layout(false); } };
  VP.refresh = function () { var v = this; v.rows.forEach(function (r) { if (r.i >= 0 && r.i < v.items.length) v.o.bind(r.refs, v.items[r.i], r.i, r.el); }); };
  VP.refreshRow = function (i) { var v = this, r = v.rows[i % v.ring]; if (r && r.i === i) v.o.bind(r.refs, v.items[i], i, r.el); };
  /* Pointer remotes, mouse and touch. */
  VP.pointer = function () {
    var v = this, acc = 0, sy = null, moved = false, drag = 0;
    v.host.addEventListener('click', function (e) {
      if (moved) { moved = false; return; }
      var el = e.target.closest ? e.target.closest('.row') : null;
      if (!el) return;
      for (var k = 0; k < v.rows.length; k++) if (v.rows[k].el === el && v.rows[k].i >= 0) {
        var i = v.rows[k].i, same = i === v.index && v.active;
        if (v.o.onPoint) v.o.onPoint(i);
        v.to(i, false);
        if ((same || v.o.oneClick) && v.o.onOk) v.o.onOk(i);
        return;
      }
    });
    v.host.addEventListener('wheel', function (e) {
      e.preventDefault(); acc += e.deltaY;
      if (Math.abs(acc) < 40) return;
      var d = acc > 0 ? 1 : -1; acc = 0;
      if (v.o.onPoint) v.o.onPoint(-1);
      v.move(d, false);
    }, { passive: false });
    v.host.addEventListener('touchstart', function (e) { sy = e.touches[0].clientY; moved = false; drag = 0; }, { passive: true });
    v.host.addEventListener('touchmove', function (e) {
      if (sy === null) return;
      var k = v.host.getBoundingClientRect().height / v.o.height || 1, y = e.touches[0].clientY, d = (sy - y) / (v.o.rowH * k);
      if (Math.abs(d - drag) >= 1) { var s = d > drag ? 1 : -1; drag += s; if (!moved && v.o.onPoint) v.o.onPoint(-1); moved = true; v.move(s, true); }
      e.preventDefault();
    }, { passive: false });
    v.host.addEventListener('touchend', function () { sy = null; if (moved) setTimeout(function () { moved = false; }, 60); });
  };
})();
