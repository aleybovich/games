'use strict';
/* HUD extension points: widget slots, toast, flash and the shared action button
   (sim.ui.addHudWidget / toast / flash / action). Works on the DOM only. */
(function () {
  const TOAST_SECONDS = 2.6;
  const TOAST_KINDS = ['info', 'good', 'warn', 'bad'];
  const TASK_OWNER = 'task'; // the owner ctx.action uses

  /**
   * dom: { slots: { name: element }, toast, actionButton, actionLabel, flash, flashMark }
   * and optional hooks: onActionShown(label) when a new action
   * comes up on the button, onFlash(kind, options) when a flash shows (the core plays its sound).
   */
  function createHudUi(dom) {
    /* ---- widget slots ---- */
    const widgets = new Map(); // id -> element

    /**
     * Puts `element` into one of the fixed HUD slots (see docs/ARCHITECTURE.md, "HUD slots").
     * spec: { id, slot, element }. Registering an id again replaces the earlier widget.
     * Returns { element, remove() }.
     */
    function addHudWidget(spec) {
      if (!spec || !spec.id || !spec.element) throw new TypeError('sim.ui.addHudWidget needs { id, slot, element }');
      const slot = dom.slots[spec.slot];
      if (!slot) {
        throw new RangeError('unknown HUD slot "' + spec.slot + '"; use one of: ' + Object.keys(dom.slots).join(', '));
      }
      removeWidget(spec.id);
      spec.element.dataset.widget = spec.id;
      slot.appendChild(spec.element);
      widgets.set(spec.id, spec.element);
      return {
        element: spec.element,
        remove: function () {
          removeWidget(spec.id);
        },
      };
    }

    function removeWidget(id) {
      const element = widgets.get(id);
      if (!element) return;
      element.remove();
      widgets.delete(id);
    }

    /* ---- toast: a compact message under the instruments, out of the way of the aircraft (css/base.css) ---- */
    // Every message of the game goes here: nothing is put in the middle of the view (PLAN row 39).
    let toastTimer = null;

    /**
     * toast('Low fuel: about 20 min left', 4, 'warn') shows one short line for `seconds` (default 2.6).
     * kind: 'info' (default), 'good', 'warn' or 'bad' colours its edge. A new toast replaces the one shown;
     * toast(null) hides it.
     */
    function toast(message, seconds, kind) {
      clearTimeout(toastTimer);
      if (!message) {
        dom.toast.classList.remove('on');
        return;
      }
      dom.toast.textContent = message;
      dom.toast.dataset.kind = TOAST_KINDS.indexOf(kind) >= 0 ? kind : 'info';
      dom.toast.classList.add('on');
      toastTimer = setTimeout(function () {
        dom.toast.classList.remove('on');
      }, (seconds || TOAST_SECONDS) * 1000);
    }

    /* ---- action button: one big button, shared by the current task and by features ---- */
    // Each owner has at most one action. The running task's action (owner 'task') is always on
    // the button; without one, the most recently set action is.
    let actions = []; // { owner, label, fn }

    function topAction() {
      for (let i = actions.length - 1; i >= 0; i--) {
        if (actions[i].owner === TASK_OWNER) return actions[i];
      }
      return actions[actions.length - 1];
    }

    let shownLabel = null; // the label on the button, to tell when a new action comes up

    function showTopAction() {
      const top = topAction();
      dom.actionButton.hidden = !top;
      if (top) dom.actionLabel.textContent = top.label;
      const label = top ? top.label : null;
      if (label === shownLabel) return;
      shownLabel = label;
      if (label && dom.onActionShown) dom.onActionShown(label);
    }

    /**
     * action('DROP', fn, owner) shows the action button (Space on a keyboard) and calls fn
     * when it is pressed; action(null, null, owner) takes that owner's action away again.
     * owner defaults to 'feature'; the running task uses 'task' through ctx.action, and its
     * action stays on the button whatever features set afterwards.
     */
    function action(label, fn, owner) {
      const who = owner || 'feature';
      actions = actions.filter(function (entry) {
        return entry.owner !== who;
      });
      if (label && typeof fn === 'function') actions.push({ owner: who, label: String(label), fn: fn });
      showTopAction();
    }

    /** Runs the action that is on the button, if any. Returns true when one ran. */
    function pressAction() {
      const top = topAction();
      if (!top) return false;
      try {
        top.fn();
      } catch (err) {
        console.error('[sim] action "' + top.label + '" failed:', err);
      }
      return true;
    }

    /* ---- flash: a quick translucent mark in the view, a tick or a cross ---- */
    const FLASH_SECONDS = 0.8;
    const FLASH_MARKS = { ok: '\u2713', miss: '\u2717' };
    let flashTimer = null;

    /**
     * flash('ok' | 'miss', { sound, seconds }) shows a green tick or a red cross for `seconds` (default
     * FLASH_SECONDS): it scales in and fades out, above the centre of the view, and lets touches through.
     * sound (default true): the core plays a chime or a low buzz with it, through the game's sound (silent
     * while Sound is Off).
     */
    function flash(kind, options) {
      if (!dom.flash) return;
      const which = kind === 'miss' ? 'miss' : 'ok';
      const opts = options || {};
      const seconds = opts.seconds > 0 ? opts.seconds : FLASH_SECONDS;
      clearTimeout(flashTimer);
      dom.flash.className = 'flash';
      dom.flashMark.textContent = FLASH_MARKS[which];
      void dom.flash.offsetWidth; // restart the animation when a flash follows another
      dom.flash.style.animationDuration = seconds + 's';
      dom.flash.className = 'flash on ' + which;
      dom.flash.hidden = false;
      flashTimer = setTimeout(function () {
        dom.flash.hidden = true;
        dom.flash.className = 'flash';
      }, seconds * 1000);
      if (dom.onFlash) dom.onFlash(which, { sound: opts.sound !== false });
    }

    return {
      flash: flash,
      addHudWidget: addHudWidget,
      toast: toast,
      action: action,
      pressAction: pressAction,
      slots: Object.keys(dom.slots),
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createHudUi = createHudUi;
})();
