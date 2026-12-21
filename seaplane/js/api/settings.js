'use strict';
/* Menu settings (sim.ui.addSetting): a labelled segmented control whose value is saved.
   The three original settings (controls, graphics, sound) are registered by the core
   through this same function. Works on the DOM and the store only. */
(function () {
  const STORE_KEY_PREFIX = 'set.';

  function normaliseOption(option) {
    if (option !== null && typeof option === 'object') {
      return { value: option.value, label: String(option.label == null ? option.value : option.label) };
    }
    return { value: option, label: String(option) };
  }

  /** host: element that receives one row per setting. store: sim.store. */
  function createSettingsUi(host, store) {
    const settings = new Map(); // id -> { value, row }

    function buildRow(spec, options) {
      const row = document.createElement('div');
      row.className = 'row setting';
      row.dataset.setting = spec.id;
      const label = document.createElement('span');
      label.className = 'lab';
      label.textContent = spec.label || spec.id;
      const seg = document.createElement('div');
      seg.className = 'seg';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', spec.label || spec.id);
      const buttons = options.map(function (option) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.label;
        seg.appendChild(button);
        return button;
      });
      row.appendChild(label);
      row.appendChild(seg);
      return { row: row, buttons: buttons };
    }

    /**
     * spec: { id, label, options, default, onChange, storeKey }.
     * options: values (string / number / boolean) or { value, label } objects.
     * The value is saved under store key `storeKey` (default 'set.<id>').
     * onChange(value) runs when the player (or handle.set) changes it, not at registration.
     * Returns { get(), set(value), element }. Registering an id again replaces the row.
     */
    function addSetting(spec) {
      if (!spec || !spec.id || !Array.isArray(spec.options) || !spec.options.length) {
        throw new TypeError('sim.ui.addSetting needs { id, label, options }');
      }
      const options = spec.options.map(normaliseOption);
      const storeKey = spec.storeKey || STORE_KEY_PREFIX + spec.id;
      const isOption = function (value) {
        return options.some(function (option) {
          return option.value === value;
        });
      };
      const fallback = isOption(spec.default) ? spec.default : options[0].value;
      const saved = store.get(storeKey, fallback);
      const state = { value: isOption(saved) ? saved : fallback, row: null };
      const built = buildRow(spec, options);
      state.row = built.row;

      function showValue() {
        built.buttons.forEach(function (button, i) {
          button.setAttribute('aria-pressed', String(options[i].value === state.value));
        });
      }

      function set(value) {
        if (!isOption(value) || value === state.value) return;
        state.value = value;
        store.set(storeKey, value);
        showValue();
        if (spec.onChange) {
          try {
            spec.onChange(value);
          } catch (err) {
            console.error('[sim] setting "' + spec.id + '" onChange failed:', err);
          }
        }
      }

      built.buttons.forEach(function (button, i) {
        button.addEventListener('click', function () {
          set(options[i].value);
        });
      });
      showValue();

      const earlier = settings.get(spec.id);
      if (earlier) host.replaceChild(built.row, earlier.row);
      else host.appendChild(built.row);
      settings.set(spec.id, state);

      return {
        element: built.row,
        get: function () {
          return state.value;
        },
        set: set,
      };
    }

    /** Current value of a registered setting, or undefined. */
    function getSetting(id) {
      const state = settings.get(id);
      return state ? state.value : undefined;
    }

    return { addSetting: addSetting, getSetting: getSetting };
  }

  /**
   * The features' buttons of the Saved data row at the foot of the Settings tab (sim.ui.addSavedDataButton).
   * host: the element that holds them (the core puts it into its row, js/core/session.js).
   */
  function createSavedDataUi(host) {
    /**
     * spec: { id, label, onClick }. Returns { element, setLabel(text), setHidden(hidden), remove() }.
     * Buttons stand in the order they were added.
     */
    function addButton(spec) {
      if (!spec || !spec.label || typeof spec.onClick !== 'function') {
        throw new TypeError('sim.ui.addSavedDataButton needs { label, onClick }');
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = spec.label;
      if (spec.id) button.dataset.savedData = spec.id;
      button.addEventListener('click', spec.onClick);
      host.appendChild(button);
      return {
        element: button,
        setLabel: function (text) {
          button.textContent = text;
        },
        setHidden: function (hidden) {
          button.hidden = !!hidden;
        },
        remove: function () {
          button.remove();
        },
      };
    }

    return { addButton: addButton };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createSettingsUi = createSettingsUi;
  window.SeaplaneApi.createSavedDataUi = createSavedDataUi;
})();
