'use strict';
/* The navigation target (sim.map.setTarget): where the pilot is flying to right now. The nav map draws
   it as a marker with a line from the aircraft, its bearing and distance and an arrow on the edge when
   it is off the map; the HUD shows a marker in the 3D view, with its distance, and an arrow at the screen's edge.
   Pure: no DOM, no BABYLON. Several owners may each hold one target (the running task holds 'task',
   through ctx.target); the one shown is the one whose owner set it most recently from nothing, so a
   target that only moves (a drifting boat, a glide-path point) does not take over from another.
   kind: '' (the yellow target: where the task sends the pilot) or 'picked' (a place the pilot picked on the map
  : the same mark in green). */
(function () {
  const DEFAULT_OWNER = 'feature';

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function checkTarget(target) {
    if (!target || !isFiniteNumber(target.x) || !isFiniteNumber(target.z)) {
      throw new TypeError('sim.map.setTarget needs { x, z } in metres');
    }
  }

  function createSlot(owner) {
    return { owner: owner, active: false, since: 0, x: 0, y: 0, z: 0, label: '', kind: '' };
  }

  /** Copies the fields of a slot into a plain object (what sim.map.target() returns); `kind` only when it has one. */
  function copyOf(slot) {
    if (!slot) return null;
    const copy = { x: slot.x, y: slot.y, z: slot.z, label: slot.label, owner: slot.owner };
    if (slot.kind) copy.kind = slot.kind;
    return copy;
  }

  /**
   * createMapTarget(onChange) -> { set(target, owner), clear(owner), clearAll(), current(), copy() }.
   * onChange(shownSlot | null) runs whenever what is shown changes: another owner, a new position or label,
   * or nothing. It does not run when a target is set again unchanged (tasks set theirs every frame).
   */
  function createMapTarget(onChange) {
    const slots = new Map(); // owner -> slot (kept and reused, so setting every frame allocates nothing)
    const last = { slot: null, x: 0, y: 0, z: 0, label: '', kind: '' };
    let counter = 0;

    function slotFor(owner) {
      let slot = slots.get(owner);
      if (!slot) {
        slot = createSlot(owner);
        slots.set(owner, slot);
      }
      return slot;
    }

    function current() {
      let shown = null;
      for (const slot of slots.values()) {
        if (slot.active && (!shown || slot.since > shown.since)) shown = slot;
      }
      return shown;
    }

    function hasChanged(shown) {
      if (shown !== last.slot) return true;
      if (!shown) return false;
      return shown.x !== last.x || shown.y !== last.y || shown.z !== last.z || shown.label !== last.label
        || shown.kind !== last.kind;
    }

    function remember(shown) {
      last.slot = shown;
      if (!shown) return;
      last.x = shown.x;
      last.y = shown.y;
      last.z = shown.z;
      last.label = shown.label;
      last.kind = shown.kind;
    }

    function update() {
      const shown = current();
      if (!hasChanged(shown)) return;
      remember(shown);
      if (onChange) onChange(shown);
    }

    /** target: { x, z, y?, label?, kind? } in world metres (y 0: on the water), or null to clear. */
    function set(target, owner) {
      const name = owner || DEFAULT_OWNER;
      if (target == null) {
        clear(name);
        return;
      }
      checkTarget(target);
      const slot = slotFor(name);
      if (!slot.active) {
        slot.active = true;
        slot.since = ++counter;
      }
      slot.x = target.x;
      slot.y = isFiniteNumber(target.y) ? target.y : 0;
      slot.z = target.z;
      slot.label = target.label == null ? '' : String(target.label);
      slot.kind = target.kind === 'picked' ? 'picked' : '';
      update();
    }

    function clear(owner) {
      const slot = slots.get(owner || DEFAULT_OWNER);
      if (!slot || !slot.active) return;
      slot.active = false;
      update();
    }

    function clearAll() {
      for (const slot of slots.values()) slot.active = false;
      update();
    }

    return {
      set: set,
      clear: clear,
      clearAll: clearAll,
      current: current,
      copy: function () {
        return copyOf(current());
      },
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMapTarget = createMapTarget;
})();
