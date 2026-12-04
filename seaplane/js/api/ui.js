'use strict';
/* sim.ui: the UI extension points, wired to the elements in index.html.
   Loaded before the core, which registers its own settings and shows its toasts through it. */
(function () {
  const api = window.SeaplaneApi;
  const sim = window.SeaplaneSim;
  const byId = function (id) {
    return document.getElementById(id);
  };

  const menu = api.createMenuUi(byId('menu-tabs'), byId('menu-panes'));
  const settings = api.createSettingsUi(byId('settings'), sim.store);
  const hud = api.createHudUi({
    slots: {
      left: byId('slot-left'),
      'top-center': byId('slot-top-center'),
      'bottom-left': byId('slot-bottom-left'),
    },
    toast: byId('toast'),
    banner: byId('banner'),
    bannerTitle: byId('banner-t'),
    bannerText: byId('banner-s'),
    actionButton: byId('b-act'),
    actionLabel: byId('b-act-l'),
  });

  // a section that is showing is redrawn whenever the menu comes up, so it is never stale
  sim.on('menu:open', menu.refreshActive);

  sim.ui = {
    addSetting: settings.addSetting,
    getSetting: settings.getSetting,
    addMenuSection: menu.addSection,
    selectMenuTab: menu.select,
    addHudWidget: hud.addHudWidget,
    hudSlots: hud.slots,
    toast: hud.toast,
    banner: hud.banner,
    action: hud.action,
    pressAction: hud.pressAction,
  };
})();
