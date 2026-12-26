/* Start-up. */
(function () {
  'use strict';
  var HB = window.HB, ui = HB.ui;
  function boot() {
    HB.i18n.set(window.HB_DEMO ? 'ru' : HB.i18n.detect());
    try { HB.keys.register(); } catch (e) {}
    ui.build(document.getElementById('app')); ui.bindKeys();
    ui.setBusy(HB.i18n.t('loadingList'));
    HB.store.init().then(function () {
      var l = HB.store.get('lang', null); if (l) HB.i18n.set(l);
      HB.i18n.setClock(HB.store.get('clock', 'h24')); ui.data.sort = HB.store.get('sort', 'num'); ui.tickClock();
      ui.win.attach();
      try { HB.player.setAspect(HB.store.get('aspect', 'fit')); } catch (e) {}
      return window.HB_DEMO && HB.demo ? HB.demo.prepare() : null;
    }).then(function () {
      var pl = HB.store.playlists(), id = HB.store.activeId;
      /* The phone link starts after the first paint so that it never delays the list. */
      setTimeout(function () { if (!ui.screens.add.starting && !ui.screens.add.info) ui.screens.add.start(); }, pl.length ? 1200 : 0);
      if (!pl.length) { ui.setBusy(null); ui.go('add', {}, 'all'); return null; }
      if (!pl.some(function (p) { return p.id === id; })) id = pl[0].id;
      return ui.openPlaylist(id).catch(function () { if (!ui.current()) ui.go('settings', {}, 'all'); });
    }).catch(function (e) {
      ui.setBusy(null); if (window.console) console.error(e);
      ui.go('add', {}, 'all');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
