'use strict';
/* Menu tabs and extra menu sections (sim.ui.addMenuSection).
   The menu shows one pane at a time so it stays usable on a phone: the built-in panes
   (lessons, settings, help) are in index.html, features add their own (the game's board, the logbook).
   One section may be the main one (`main: true`, the work game): its tab comes first, it is the tab the menu
   opens on, and its Start button is the menu's on every tab that has none of its own.
   Works on the DOM only; knows nothing about the simulation. */
(function () {
  const FIRST_TAB = 'lessons';

  /**
   * tabBar: element that receives the tab buttons. paneHost: element holding the panes.
   * Existing children of paneHost with data-tab / data-title become the built-in tabs.
   * onShown(id): optional, called after a tab was shown or redrawn (the menu's Start button follows it).
   */
  function createMenuUi(tabBar, paneHost, onShown) {
    const tabs = new Map(); // id -> { id, title, button, pane, render, start }
    let activeId = null;
    let mainId = null;
    /** The player has picked a tab: a main section registered later does not take the menu over. */
    let picked = false;

    function addTab(id, title, pane, render) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tab';
      button.setAttribute('role', 'tab');
      button.dataset.tab = id;
      button.textContent = title;
      button.addEventListener('click', function () {
        picked = true;
        select(id);
      });
      tabBar.appendChild(button);
      pane.setAttribute('role', 'tabpanel');
      pane.hidden = true;
      const tab = { id: id, title: title, button: button, pane: pane, render: render || null };
      tabs.set(id, tab);
      return tab;
    }

    function adoptBuiltInPanes() {
      const panes = paneHost.querySelectorAll('[data-tab]');
      for (let i = 0; i < panes.length; i++) {
        addTab(panes[i].dataset.tab, panes[i].dataset.title || panes[i].dataset.tab, panes[i], null);
      }
    }

    function renderTab(tab) {
      if (tab.render) {
        tab.pane.textContent = '';
        try {
          tab.render(tab.pane);
        } catch (err) {
          console.error('[sim] menu section "' + tab.id + '" failed to render:', err);
        }
      }
      if (onShown) onShown(tab.id);
    }

    /** Shows one pane. Sections with a render function are drawn afresh each time they are shown. */
    function select(id) {
      const next = tabs.get(id) || tabs.get(mainId) || tabs.get(FIRST_TAB);
      if (!next) return;
      activeId = next.id;
      tabs.forEach(function (tab) {
        const on = tab === next;
        tab.pane.hidden = !on;
        tab.button.setAttribute('aria-selected', String(on));
      });
      renderTab(next);
    }

    /** Redraws the pane that is showing (called when the menu opens). */
    function refreshActive() {
      const tab = tabs.get(activeId);
      if (tab) renderTab(tab);
    }

    function removeTab(id) {
      const tab = tabs.get(id);
      if (!tab) return;
      tab.button.remove();
      tab.pane.remove();
      tabs.delete(id);
      if (mainId === id) mainId = null;
      if (activeId === id) select(FIRST_TAB);
    }

    /**
     * Adds a tab with its own pane. render(container) fills the (emptied) pane; it runs
     * whenever the tab is shown, when the menu opens on it, and on handle.refresh().
     * start: optional { label() -> text | null, run() }: while this tab shows, the menu's Start
     * button reads label() and calls run() (hidden while label() is null). main: true makes this the main
     * section (see the top of this file). Registering an id again replaces the earlier section.
     */
    function addSection(spec) {
      if (!spec || !spec.id || typeof spec.render !== 'function') {
        throw new TypeError('sim.ui.addMenuSection needs { id, title, render }');
      }
      removeTab(spec.id);
      const pane = document.createElement('div');
      pane.className = 'tabpane section';
      pane.id = 'pane-' + spec.id;
      paneHost.appendChild(pane);
      const tab = addTab(spec.id, spec.title || spec.id, pane, spec.render);
      tab.start = validStart(spec.start);
      if (spec.main) makeMain(tab);
      return {
        element: pane,
        refresh: function () {
          if (activeId === tab.id) renderTab(tab);
        },
        select: function () {
          select(tab.id);
        },
        setTitle: function (title) {
          tab.title = title;
          tab.button.textContent = title;
        },
        remove: function () {
          removeTab(tab.id);
        },
      };
    }

    /** The main section: its tab first in the bar, and shown now unless the player has picked another. */
    function makeMain(tab) {
      mainId = tab.id;
      tabBar.insertBefore(tab.button, tabBar.firstChild);
      if (!picked) select(tab.id);
    }

    /** A section's own Start button { label() -> text or null, run() }, or null when it has none (or a bad one). */
    function validStart(start) {
      if (!start || typeof start.label !== 'function' || typeof start.run !== 'function') return null;
      return start;
    }

    adoptBuiltInPanes();
    select(FIRST_TAB);

    return {
      addSection: addSection,
      select: select,
      refreshActive: refreshActive,
      activeTab: function () {
        return activeId;
      },
      /** The Start button of the tab showing ({ label, run } from addSection's `start`), or null. */
      activeStart: function () {
        const tab = tabs.get(activeId);
        return tab && tab.start ? tab.start : null;
      },
      /** The main section's Start button, or null when there is no main section. */
      mainStart: function () {
        const tab = tabs.get(mainId);
        return tab && tab.start ? tab.start : null;
      },
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMenuUi = createMenuUi;
})();
