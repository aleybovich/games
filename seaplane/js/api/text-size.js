'use strict';
/* Text size (the Text size setting, PLAN rule 11): one root-level step that every UI font size adds.
   CSS: every font size is written calc(Npx + var(--tx)); this sets --tx on <html> and marks it
   data-text-size="small" | "medium" for the few layout rules that need to know.
   Canvas text (the nav map labels) asks px(n) for the size of an n px label. Pure apart from the root element. */
(function () {
  /** How many CSS pixels each size adds to every font size. Small is the game's original look. */
  const EXTRA_PX = Object.freeze({ small: 0, medium: 2 });
  const DEFAULT_SIZE = 'small';

  /** root: the element that carries the step (document.documentElement); null in Node tests. */
  function createTextSize(root) {
    let size = DEFAULT_SIZE;

    function apply() {
      if (!root) return;
      root.style.setProperty('--tx', EXTRA_PX[size] + 'px');
      root.dataset.textSize = size;
    }

    /** Sets the size ('small' | 'medium'); anything else falls back to Small. Returns the size now in use. */
    function set(value) {
      size = Object.prototype.hasOwnProperty.call(EXTRA_PX, value) ? value : DEFAULT_SIZE;
      apply();
      return size;
    }

    return {
      sizes: Object.keys(EXTRA_PX),
      set: set,
      get: function () {
        return size;
      },
      /** CSS pixels added to every font size at the current size. */
      extraPx: function () {
        return EXTRA_PX[size];
      },
      /** The size in CSS pixels of text that is `basePx` at Small (canvas fonts: multiply by the canvas unit). */
      px: function (basePx) {
        return basePx + EXTRA_PX[size];
      },
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createTextSize = createTextSize;
})();
