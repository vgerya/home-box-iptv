/* Home: groups, channel list, live preview with description. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, el = ui.el, D = ui.data, t = function (k, p) { return HB.i18n.t(k, p); };

  /* Right column, shared by Home and Search. */
  var side = ui.side = { ch: null, list: null, timer: 0, on: false };
  side.build = function () {
    side.el = el('div', 'side', ui.shell);
    side.info = el('div', 'side-info', side.el);
    side.details = new ui.Details(side.info);
    side.head = el('div', 'side-next', side.el);
    side.list = new ui.VList(el('div', 'side-list', side.el), {
      rowH: 52, height: 156, margin: 0, cls: 'prow', bar: false,
      create: function (r) { return { time: el('span', 'p-time', r), title: el('span', 'p-title', r) }; },
      bind: function (o, p) { ui.text(o.time, HB.i18n.time(p.start)); ui.text(o.title, p.title); },
      onFocus: function (i) { side.details.set(side.ch, side.list.items[i]); },
      onPoint: function () { if (side.onPoint) side.onPoint(); },
      onOk: function () { ui.programmeDialog(side.ch, side.list.item()); }
    });
    side.list.selected = false;
    side.info.addEventListener('click', function () { ui.programmeDialog(side.ch, side.active ? side.list.item() : null); });
  };
  side.show = function (ch, lazy) {
    side.ch = ch; clearTimeout(side.timer); ui.win.label();
    if (lazy) { ui.text(side.details.name, ch ? ch.name : ''); side.timer = setTimeout(side.fill, 90); } else side.fill();
  };
  side.fill = function () {
    var next = ui.nextOf(side.ch, 40);
    side.details.set(side.ch); side.list.setItems(next, 0); ui.cls(side.head, 'hide', !next.length);
  };
  side.tick = function () {
    if (!side.ch) return;
    if (!side.active) side.fill();
  };
  side.activate = function (on) {
    side.active = on; side.list.setActive(on);
    side.details.set(side.ch, on ? side.list.item() : null);
  };

  var S = { id: 'home', col: 'list', group: '*all', memo: Object.create(null), items: [], nav: 0, reorder: false };
  ui.screens.home = S;

  S.build = function () {
    S.el = el('div', 'screen home', ui.shell);
    if (!side.el) side.build();
    var ops = [{ icon: 'search', k: 'search', go: 'search' }, { icon: 'gear', k: 'settingsTitle', go: 'settings' }, { icon: 'heartline', k: 'reorderFav', f: function () { S.startReorder(); } }];
    S.navs = ops.map(function (o, i) {
      var b = el('div', 'navbtn', ui.nav); ui.icon(o.icon, b); var s = el('span', '', b);
      b.addEventListener('click', function () { if (S.col !== 'nav') S.toNav(); S.nav = i; S.drawNav(); S.openNav(); });
      return { el: b, s: s, k: o.k, go: o.go, f: o.f };
    });
    S.groups = new ui.VList(el('div', 'col-groups', S.el), {
      rowH: 72, height: 864, cls: 'grow',
      create: function (r) { return { r: r, ico: el('span', 'g-ico', r), name: el('span', 'g-name', r), n: el('span', 'g-n', r) }; },
      bind: function (o, g) {
        if (o.i !== (g.icon || '')) { o.i = g.icon || ''; ui.empty(o.ico); if (g.icon) ui.icon(g.icon, o.ico); ui.cls(o.r, 'plain', !g.icon); }
        ui.text(o.name, g.name); ui.text(o.n, HB.i18n.num(g.count)); ui.cls(o.r, 'last', g.last);
      },
      onFocus: function (i, rep) { S.setGroup(S.groups.items[i].key, rep); ui.hints(S.hints()); },
      onPoint: function () { S.focus('groups'); },
      onOk: function () { S.focus('list'); }
    });
    var panel = S.panel = el('div', 'col-list', S.el);
    S.list = new ui.VList(el('div', 'chlist', panel), {
      rowH: 104, height: 832, cls: 'crow', create: ui.channelRow.create, bind: ui.channelRow.bind,
      onFocus: function (i, rep) { S.changed(rep); },
      onPoint: function () { S.focus('list'); },
      onOk: function () { S.openFull(); }
    });
    var e = S.emptyEl = el('div', 'empty', panel); S.eIco = el('div', 'empty-ico', e); S.eTitle = el('div', 'empty-title', e); S.eText = el('div', 'empty-text', e);
    HB.store.on('favorites', function () { if (S.el) S.favChanged(); });
    try { HB.epg.on('update', S.epgChanged); } catch (x) {}
  };

  S.enter = function (p, back, from) {
    ui.win.open(true); ui.win.setFull(false); ui.win.onState = null;
    S.navs.forEach(function (n) { ui.text(n.s, t(n.k)); });
    ui.text(side.head, t('next'));
    side.onPoint = function () { S.focus('side'); };
    if (p.fresh) {
      S.memo = Object.create(null); S.reorder = false; S.list.items = [];
      var g = HB.store.get('lastGroup:' + D.playlist.id, '*all'), c = HB.store.get('lastChannel:' + D.playlist.id, null);
      S.groups.setItems(D.sections(), 0);
      if (!S.groups.items.some(function (x) { return x.key === g && x.count; })) g = '*all';
      if (c) S.memo[g] = c;
      S.select(g); S.focus('list');
    } else {
      S.reloadGroups();
      if (from && from.id === 'full') S.sync(ui.ctx && ui.ctx.list[ui.ctx.index]);
      else if (S.group === '*recent' || S.group === '*fav' || S.sortWas !== D.sort) S.setGroup(S.group, false, true);
      else S.list.refresh();
      if (S.col === 'nav' && from && from.id === 'full') S.col = 'list';
      S.focus(S.items.length || S.col !== 'list' ? S.col : 'groups');
      /* Settings and text entry switch the player off: start the marked channel again. */
      if (!ui.win.ch) ui.win.focus(S.list.item() || null);
      ui.offerPending();
    }
    clearInterval(S.tick); S.tick = setInterval(function () { S.list.refresh(); side.tick(); }, 20000);
  };
  S.leave = function () { clearInterval(S.tick); S.save(); S.endReorder(); };
  S.save = function () {
    if (!D.playlist) return;
    S.flush();
    var c = S.list.item(); HB.store.set('lastGroup:' + D.playlist.id, S.group); if (c) HB.store.set('lastChannel:' + D.playlist.id, c.id);
  };

  S.reloadGroups = function () {
    var a = D.sections(), i = 0; a.forEach(function (g, k) { if (g.key === S.group) i = k; });
    S.groups.setItems(a, i);
  };
  S.select = function (key) {
    S.groups.items.forEach(function (g, k) { if (g.key === key) S.groups.index = k; });
    S.groups.setItems(S.groups.items, S.groups.index);
    S.setGroup(key, false, true);
  };
  S.setGroup = function (key, rep, force) {
    if (key === S.group && !force) return;
    if (S.reorder) S.endReorder();
    /* while a key is held the list still shows an earlier group: remember under that one */
    var cur = S.list.item(); if (cur && !force && S.shown) S.memo[S.shown] = cur.id;
    S.group = key; clearTimeout(S.gt);
    if (rep) S.gt = setTimeout(S.fillList, 90); else S.fillList();
  };
  S.flush = function () { if (S.shown !== S.group) S.fillList(); };
  S.fillList = function () {
    clearTimeout(S.gt); S.shown = S.group;
    var l = D.list(S.group), id = S.memo[S.group], i = 0;
    if (id) { i = l.indexOf(D.byId[id]); if (i < 0) i = 0; }
    S.items = l; S.sortWas = D.sort; S.list.setItems(l, i);
    var none = !l.length; ui.cls(S.emptyEl, 'show', none); ui.cls(S.list.host, 'hide', none);
    if (none) {
      var k = S.group === '*fav' ? 'Fav' : S.group === '*recent' ? 'Recent' : 'Group';
      ui.empty(S.eIco); ui.icon(k === 'Fav' ? 'heartline' : k === 'Recent' ? 'clock' : 'grid', S.eIco);
      ui.text(S.eTitle, t('empty' + k)); ui.text(S.eText, t('empty' + k + 'Text'));
    }
    if (S.col === 'groups') S.right();
  };
  /* Right column while moving through groups: the marked channel of the group; the picture stays as it is. */
  S.right = function () {
    var c = S.list.item() || null; side.show(c || ui.win.ch);
    ui.win.focus(ui.win.ch || c);
  };
  /* Coming back from full screen: stand on the channel that is playing now. */
  S.sync = function (ch) {
    if (!ch) return S.list.refresh();
    if (S.group === '*recent') { S.memo['*recent'] = ch.id; return S.fillList(); }
    var l = D.list(S.group), i = l.indexOf(ch);
    if (i >= 0) { S.memo[S.group] = ch.id; S.items = l; S.list.setItems(l, i); } else { S.memo['*all'] = ch.id; S.select('*all'); }
  };

  S.focus = function (col) {
    if (col !== 'groups') S.flush();
    if (col === 'list' && !S.items.length) col = 'groups';
    if (col === 'side' && !side.list.items.length) return;
    if (col !== 'list') S.endReorder();
    if (S.col !== col) clearTimeout(S.pt);
    S.col = col;
    S.groups.setActive(col === 'groups'); S.list.setActive(col === 'list'); side.activate(col === 'side'); S.drawNav();
    if (col === 'list') S.changed(false);
    else if (col === 'groups') S.right();
    ui.hints(S.hints());
  };
  /* Menu above: remembers the column it was opened from. */
  S.toNav = function () { S.from = S.col; S.focus('nav'); };
  S.fromNav = function () { var c = S.from || 'list'; S.focus(c === 'side' && !side.list.items.length ? 'list' : c); };
  S.openNav = function () { var n = S.navs[S.nav]; if (n.f) n.f(); else ui.go(n.go); };
  S.navCount = function () { return S.group === '*fav' && S.shown === '*fav' && S.items.length > 1 ? 3 : 2; };
  S.drawNav = function () {
    var k = S.navCount(); S.nav = Math.min(S.nav, k - 1);
    S.navs.forEach(function (n, i) { ui.cls(n.el, 'off', i >= k); ui.cls(n.el, 'on', S.col === 'nav' && i === S.nav); });
  };
  S.startReorder = function () {
    if (S.group !== '*fav' || S.items.length < 2) return;
    S.focus('list'); ui.digitCancel(); S.reorder = true; ui.cls(S.panel, 'moving', true); ui.hints(S.hints());
  };
  S.changed = function (rep) {
    var c = S.list.item(); if (!c) return;
    S.memo[S.group] = c.id; side.show(c, rep); ui.win.focus(c); ui.saveSoon();
  };
  S.epgChanged = function () { S.list.refresh(); if (!side.active) side.fill(); if (ui.screens.search.results) ui.screens.search.results.refresh(); };
  S.favChanged = function () {
    S.list.refresh();
    if (ui.current() !== S) return;
    var a = D.sections(); S.groups.items = a; S.groups.refresh();
    if (S.group === '*fav' && !S.reorder) {
      var i = S.list.index; S.memo['*fav'] = null; S.fillList();
      if (S.items.length) { S.list.setItems(S.items, i); if (S.col === 'list') S.changed(false); } else if (S.col === 'list') S.focus('groups');
    }
  };

  S.hints = function () {
    if (S.navs) S.drawNav();
    if (S.reorder) return [{ k: 'OK', t: t('done'), a: 'ok' }, { k: '↑ ↓', t: t('reorderOn') }];
    var c = S.list && S.list.item(), l = S.col === 'list';
    return [S.group === '*fav' && S.items.length < 2 ? null : { k: 'red', t: S.group === '*fav' ? t('reorder') : t('sort'), a: 'red' }, { k: 'green', t: t('playlists'), a: 'green' },
      l && c ? { k: 'yellow', t: t(HB.store.isFavorite(c.id) ? 'favDel' : 'favAdd'), a: 'yellow' } : null, { k: 'blue', t: t('search'), a: 'blue' },
      l ? { k: 'OK', t: t('fullscreen'), a: 'ok', side: true } : null];
  };

  S.canLong = function () { return S.col === 'list' && !S.reorder; };
  S.long = function () { S.fav(); };
  S.fav = function () { if (S.col === 'list') { ui.toggleFav(S.list.item()); ui.hints(S.hints()); } };
  S.endReorder = function () { if (S.reorder) { S.reorder = false; ui.cls(S.panel, 'moving', false); ui.hints(S.hints()); } };

  S.openFull = function (ch) {
    S.flush();
    var list = S.items, i = S.list.index;
    if (ch) { i = list.indexOf(ch); if (i < 0) { list = D.channels; i = list.indexOf(ch); } }
    if (!list[i]) return;
    ui.ctx = { list: list, index: i }; ui.go('full');
  };

  S.key = function (a, rep) {
    var c = S.col, d;
    if (a.indexOf('digit:') === 0) return S.reorder ? undefined : ui.digit(a.slice(6), function (ch) {
      if (ui.current() !== S) return;
      S.endReorder(); S.flush();
      var i = S.items.indexOf(ch);
      if (i < 0) { S.memo['*all'] = ch.id; S.select('*all'); } else S.list.setItems(S.items, i);
      S.focus('list');
    });
    if (a === 'ok' && ui.digitDone()) return;
    if (a === 'back' && ui.digitCancel()) return;
    if (S.reorder) {
      if (a === 'up' || a === 'down') {
        d = a === 'up' ? -1 : 1; var ch = S.list.item(), to;
        /* favourites of other playlists are in the store too, but not in this list */
        if (HB.store.moveFavorite(ch.id, d, S.items.map(function (x) { return x.id; })) === false) return;
        S.items = D.list('*fav'); to = S.items.indexOf(ch); S.list.items = S.items; S.list.rows.forEach(function (r) { r.i = -1; });
        if (!S.list.to(to, rep)) S.list.layout(false);
      } else if (a === 'ok' || a === 'back' || a === 'red') S.endReorder();
      return;
    }
    switch (a) {
      case 'up': case 'down':
        d = a === 'up' ? -1 : 1;
        if (c === 'nav') { if (d > 0) S.fromNav(); return; }
        var L = c === 'groups' ? S.groups : c === 'list' ? S.list : side.list;
        if (!L.move(d, rep) && d < 0 && !rep) S.toNav();
        return;
      case 'left':
        if (rep) return;
        if (c === 'nav') { if (S.nav > 0) { S.nav--; S.drawNav(); } else S.focus('groups'); }
        else if (c === 'side') S.focus('list'); else if (c === 'list') S.focus('groups');
        return;
      case 'right':
        if (rep) return;
        if (c === 'nav') { if (S.nav < S.navCount() - 1) { S.nav++; S.drawNav(); } }
        else if (c === 'groups') S.focus('list');
        else if (c === 'list') { S.focus('side'); if (S.col !== 'side') S.toNav(); }
        return;
      case 'chup': case 'chdown': (c === 'groups' ? S.groups : S.list).page(a === 'chup' ? -1 : 1); return;
      case 'ok':
        if (c === 'nav') S.openNav(); else if (c === 'groups') S.key('right'); else if (c === 'list') S.openFull(); else ui.programmeDialog(side.ch, side.list.item());
        return;
      case 'play': case 'playpause': S.openFull(); return;
      case 'back':
        if (c === 'side') S.focus('list'); else if (c === 'list') S.focus('groups');
        else if (c === 'groups') S.toNav(); else if (S.from === 'groups') ui.confirmExit(); else S.fromNav();
        return;
      case 'info': case 'guide': ui.programmeDialog(side.ch, side.active ? side.list.item() : null); return;
      case 'yellow': S.fav(); return;
      case 'blue': case 'search': ui.go('search'); return;
      case 'green': ui.go('settings'); return;
      case 'list': S.focus('groups'); return;
      case 'red':
        if (S.group === '*fav') return S.startReorder();
        ui.setSort(D.sort === 'name' ? 'num' : 'name'); ui.toast(t(D.sort === 'name' ? 'sortToast' : 'sortToastNum'));
        var k = S.list.item(); if (k) S.memo[S.group] = k.id; S.fillList(); S.focus(c === 'nav' ? 'list' : c);
    }
  };
  ui.setSort = function (v) { D.sort = v; HB.store.set('sort', v); };
})();
