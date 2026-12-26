/* Channels of the open playlist by group, number and id. Shared by the TV and the touch interface. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui, t = function (k, p) { return HB.i18n.t(k, p); };

  var D = ui.data = { channels: [], byId: Object.create(null), groups: [], map: Object.create(null), sort: 'num', playlist: null };
  var sorted = Object.create(null);
  D.load = function (r) {
    D.playlist = r.playlist; D.channels = r.channels || []; D.byId = Object.create(null); D.map = Object.create(null); D.nums = Object.create(null); sorted = Object.create(null);
    D.channels.forEach(function (c) { D.byId[c.id] = c; D.nums[c.num] = c; var g = 'g:' + (c.group || ''); (D.map[g] || (D.map[g] = [])).push(c); });
    D.groups = (r.groups || []).map(function (g) { var k = 'g:' + (g.name || ''); return { key: k, name: g.name || '', count: (D.map[k] || []).length }; }).filter(function (g) { return g.count; });
  };
  D.byNum = function (n) { return D.nums && D.nums[n]; };
  D.pick = function (ids) { return ids.map(function (i) { return D.byId[i]; }).filter(Boolean); };
  D.sections = function () {
    return [{ key: '*fav', name: t('fav'), icon: 'heartline', count: D.pick(HB.store.favorites()).length }, { key: '*recent', name: t('recent'), icon: 'clock', count: D.pick(HB.store.recent()).length },
      { key: '*all', name: t('all'), icon: 'grid', count: D.channels.length, last: true }].concat(D.groups.map(function (g) { return g.name ? g : { key: g.key, name: t('nogroup'), count: g.count }; }));
  };
  D.list = function (key) {
    if (key === '*fav') return D.pick(HB.store.favorites());
    if (key === '*recent') return D.pick(HB.store.recent());
    var l = key === '*all' ? D.channels : D.map[key] || [];
    if (D.sort !== 'name') return l;
    if (!sorted[key]) { var c = window.Intl && Intl.Collator ? new Intl.Collator(HB.i18n.lang, { numeric: true, sensitivity: 'base' }) : null; sorted[key] = l.slice().sort(function (a, b) { return c ? c.compare(a.name, b.name) : a.name < b.name ? -1 : 1; }); }
    return sorted[key];
  };
  ui.now = function (ch, at) { try { return ch ? HB.epg.now(ch, at) || null : null; } catch (e) { return null; } };
  ui.nextOf = function (ch, n) { try { return ch ? HB.epg.next(ch, n) || [] : []; } catch (e) { return []; } };
})();
