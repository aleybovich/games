'use strict';
/* sim.ui: the UI extension points, wired to the elements in index.html.
   Loaded before the core, which registers its own settings and shows its toasts through it. */
(function () {
  const api = window.SeaplaneApi;
  const sim = window.SeaplaneSim;
  const TEXT_SIZE_STORE_KEY = 'set.textSize';
  const byId = function (id) {
    return document.getElementById(id);
  };

  // every tab shown or redrawn is announced, so the core's Start button can follow a section's own (addMenuSection's start)
  const menu = api.createMenuUi(byId('menu-tabs'), byId('menu-panes'), function (id) {
    sim.emit('menu:tab', { id: id });
  });
  const settings = api.createSettingsUi(byId('settings'), sim.store);
  const savedData = api.createSavedDataUi(byId('sd-actions'));
  const dialog = api.createDialogUi(document.body);
  // the Text size setting's row is added by the core (js/core/menu.js, after Sound); the saved size is put on
  // <html> already here, before anything is drawn
  const textSize = api.createTextSize(document.documentElement);
  textSize.set(sim.store.get(TEXT_SIZE_STORE_KEY, 'small'));
  const hud = api.createHudUi({
    slots: {
      left: byId('slot-left'),
      'top-center': byId('slot-top-center'),
      'bottom-left': byId('slot-bottom-left'),
      throttle: byId('slot-throttle'),
      card: byId('slot-card'),
      bottom: byId('slot-bottom'),
    },
    toast: byId('toast'),
    actionButton: byId('b-act'),
    actionLabel: byId('b-act-l'),
    flash: byId('flash'),
    flashMark: byId('flash-m'),
    // what needs the pilot's attention is announced (Turbo drops back to 1x on these) and a flash sounds
    onActionShown: function (label) {
      sim.emit('ui:action', { label: label });
    },
    onFlash: function (kind, options) {
      sim.emit('ui:flash', { kind: kind, sound: options.sound });
    },
  });

  // a section that is showing is redrawn whenever the menu comes up, so it is never stale
  sim.on('menu:open', menu.refreshActive);

  /**
   * Notes on the result screen, one per owner, under the stats: sim.ui.resultNote(owner, text | element | null).
   * Every time the result screen comes up the notes of the last one are cleared before `result:show` is emitted
   * (this listener is the first), so a feature adds its note from a `result:show` listener.
   */
  const resultNotes = (function (container) {
    const notes = new Map();
    function remove(owner) {
      const old = notes.get(owner);
      if (old) old.remove();
      notes.delete(owner);
    }
    function set(owner, content) {
      const key = String(owner || 'feature');
      remove(key);
      if (content == null) return null;
      const note = document.createElement('div');
      note.className = 'r-note';
      note.dataset.owner = key;
      if (typeof content === 'string') note.textContent = content;
      else note.append(content);
      container.append(note);
      notes.set(key, note);
      return note;
    }
    function clear() {
      notes.forEach(function (note) {
        note.remove();
      });
      notes.clear();
      container.scrollTop = 0; // a long note scrolls (css: .r-notes); the next screen starts at its top
    }
    return { set: set, clear: clear };
  })(byId('r-notes'));
  sim.on('result:show', resultNotes.clear);

  sim.ui = {
    addSetting: settings.addSetting,
    getSetting: settings.getSetting,
    addSavedDataButton: savedData.addButton,
    openDialog: dialog.open,
    addMenuSection: menu.addSection,
    selectMenuTab: menu.select,
    activeMenuTab: menu.activeTab,
    menuStart: menu.activeStart,
    mainMenuStart: menu.mainStart,
    /** The sound of another engine near by (an outboard): level 0..1 (0: silent), pitch 0..1. Follows the Sound setting. */
    motorSound: function (level, pitch) {
      sfx.motorSound(level, pitch);
    },
    addHudWidget: hud.addHudWidget,
    tapToClose: hud.tapToClose,
    hudSlots: hud.slots,
    toast: hud.toast,
    flash: hud.flash,
    action: hud.action,
    pressAction: hud.pressAction,
    resultNote: resultNotes.set,
    // Text size: 'small' | 'medium'. textPx(n) is the size of text that is n CSS px at Small (for canvas text)
    textSize: textSize.get,
    setTextSize: textSize.set,
    textPx: textSize.px,
    textSizeStoreKey: TEXT_SIZE_STORE_KEY,
  };
})();
