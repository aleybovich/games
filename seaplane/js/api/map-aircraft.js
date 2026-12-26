'use strict';
/* The other aircraft the nav map knows of (sim.map.addAircraft), and the one the pilot chases (sim.map.chase).
   Pure: no DOM, no BABYLON. Features that put aircraft on the map (the traffic, the work game's company) each give a
   list of plain entries, read whenever the map or the HUD needs them; the core does the rest: a tap on one on the
   map picks it, a marker follows it in the 3D view, a line in the map panel tells how far and how fast
   (js/core/map-chase.js). The chase belongs to the flight (cleared at task end) and is not saved. After a rewind it
   agrees with the world gone back to (`rewound`, below).

   An entry (a live object the feature keeps and changes; the core never changes it):
     id            its name among the entries (a string)
     x, z, y       where it is (world m; y: its height, 0 on the water)
     headingDeg, speedKt, onWater, crashed
     type          what it is, as told to the pilot ('Beaver'); registration ('LN-ABC'); name (a captain's, optional)
     color         the colour of its mark on the map (a CSS colour; optional)
     shown         false: it has no place now (not on the map; a chase of it waits: see follow)
     live          false: known only by its track, no aircraft in the world now (a far captain); true when left out
     shortcut      true: the map's title bar has a button for it (the pilot's own aircraft with others at their
                   controls: a Coast Air captain; never the traffic). A tap on the button centres the map on it and
                   the map follows it (js/core/map-shortcuts.js). With it:
     tag           a letter or two that tell it from the others in a small space ('J'): on its button, and on its
                   mark on the map's rim when it is off the map; the first letter of `name` when left out
     model         the outline its button shows (sim.map.aircraftOutline: 'beaver', 'seaeagle')

   What the core reads (`read()`): for each entry that is there a record { id, name, type, registration, color, x, y,
   z, headingDeg, speedKt, onWater, crashed, live, shortcut, tag }. Records are reused: read them, do not keep them.
   `shortcuts()`: for each entry with `shortcut`, with a place now or not, a record { id, name, tag, model, type,
   registration, color, placed, x, z } (reused too). */
(function () {
  const REASON = Object.freeze({ PICKED: 'picked', DROPPED: 'dropped', CLEARED: 'cleared', WRECKED: 'wrecked', MOORED: 'moored', LEFT: 'left', GONE: 'gone' });

  function createRecord() {
    return {
      id: '', name: '', type: '', registration: '', color: '', x: 0, y: 0, z: 0, headingDeg: 0, speedKt: 0, onWater: false,
      crashed: false, live: false, shortcut: false, tag: '',
    };
  }

  function createShortcut() {
    return { id: '', name: '', tag: '', model: '', type: '', registration: '', color: '', placed: false, x: 0, z: 0 };
  }

  /** What tells the entry apart in a small space: its tag, else the first letter of its name. */
  function tagOf(entry) {
    if (!entry.shortcut) return '';
    return String(entry.tag || (entry.name || '').slice(0, 1) || '?');
  }

  function copyRecord(from, to) {
    const out = to || createRecord();
    for (const key in from) out[key] = from[key];
    return out;
  }

  function numberOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  function fillRecord(record, entry) {
    record.id = String(entry.id);
    record.name = entry.name || '';
    record.type = entry.type || '';
    record.registration = entry.registration || '';
    record.color = entry.color || '';
    record.x = entry.x;
    record.z = entry.z;
    record.y = numberOr(entry.y, 0);
    record.headingDeg = numberOr(entry.headingDeg, 0);
    record.speedKt = numberOr(entry.speedKt, 0);
    record.onWater = !!entry.onWater;
    record.crashed = !!entry.crashed;
    record.live = entry.live !== false;
    record.shortcut = !!entry.shortcut;
    record.tag = tagOf(entry);
    return record;
  }

  function fillShortcut(record, entry) {
    record.id = String(entry.id);
    record.name = entry.name || '';
    record.tag = tagOf(entry);
    record.model = entry.model || '';
    record.type = entry.type || '';
    record.registration = entry.registration || '';
    record.color = entry.color || '';
    record.placed = hasPlace(entry);
    record.x = record.placed ? entry.x : 0;
    record.z = record.placed ? entry.z : 0;
    return record;
  }

  function hasPlace(entry) {
    return !!entry && entry.id != null && entry.shown !== false && Number.isFinite(entry.x) && Number.isFinite(entry.z);
  }

  /**
   * Why a chase is over when its aircraft is no longer among the entries, from how it was last seen: an aircraft in
   * the world on the water moored and went, one in the air flew out of range; one known only by its track is gone.
   */
  function goneReason(last) {
    if (!last.live) return REASON.GONE;
    return last.onWater ? REASON.MOORED : REASON.LEFT;
  }

  /**
   * createMapAircraft(onChase) -> { add(list), read(), shortcuts(), lost(id, reason), chase(id), drop(), clear(), chasedId(),
   * chased(), follow(), rewindState, rewound() }.
   * onChase({ id, aircraft, reason }) runs when a chase begins (id, a copy of its record, 'picked') and when it ends
   * (id null, the aircraft as last seen, 'dropped' | 'cleared' | 'wrecked' | 'moored' | 'left' | 'gone').
   */
  function createMapAircraft(onChase) {
    let sources = [];
    const records = [];
    const shown = [];
    const chase = { id: null, last: createRecord() };
    /** How the last chase ended: whose it was and why; count: how many chases have ended so far. */
    const ended = { id: null, reason: '', count: 0 };
    /** The moment a rewind went back to, from its restore until `rewound` has settled the chase: the count then. */
    const then = { set: false, count: 0 };

    /** list() -> the feature's entries now (above); read on every look. Returns a function that takes the list away. */
    function add(list) {
      if (typeof list !== 'function') throw new TypeError('sim.map.addAircraft needs a function that returns the entries');
      sources = sources.concat(list);
      return function remove() {
        sources = sources.filter(function (other) {
          return other !== list;
        });
      };
    }

    function entriesOf(source) {
      try {
        return source() || [];
      } catch (err) {
        return [];
      }
    }

    function recordAt(i) {
      if (!records[i]) records[i] = createRecord();
      return records[i];
    }

    /** The aircraft that are there now: [record] (the array and its records are reused by the next read). */
    function read() {
      shown.length = 0;
      for (let i = 0; i < sources.length; i++) {
        const list = entriesOf(sources[i]);
        for (let k = 0; k < list.length; k++) if (hasPlace(list[k])) shown.push(fillRecord(recordAt(shown.length), list[k]));
      }
      return shown;
    }

    const buttons = [];
    const buttonRecords = [];

    /**
     * The entries that have a button in the map's title bar (`shortcut`), with a place now or not: [record] (the array
     * and its records are reused by the next call).
     */
    function shortcuts() {
      buttons.length = 0;
      for (let i = 0; i < sources.length; i++) {
        const list = entriesOf(sources[i]);
        for (let k = 0; k < list.length; k++) {
          const entry = list[k];
          if (!entry || entry.id == null || !entry.shortcut) continue;
          if (!buttonRecords[buttons.length]) buttonRecords[buttons.length] = createShortcut();
          buttons.push(fillShortcut(buttonRecords[buttons.length], entry));
        }
      }
      return buttons;
    }

    function find(id) {
      const list = read();
      for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    }

    /** Is there an entry `id` at all, with a place or (for now) without one? */
    function listed(id) {
      for (let i = 0; i < sources.length; i++) {
        const list = entriesOf(sources[i]);
        for (let k = 0; k < list.length; k++) if (list[k] && list[k].id != null && String(list[k].id) === id) return true;
      }
      return false;
    }

    function tell(id, reason) {
      if (onChase) onChase({ id: id, aircraft: copyRecord(chase.last), reason: reason });
    }

    function end(reason) {
      if (chase.id == null) return;
      ended.id = chase.id;
      ended.reason = reason;
      ended.count += 1;
      chase.id = null;
      tell(null, reason);
    }

    /** Chases aircraft `id` (null: none). -> true when it is chased now; false when no such aircraft is there. */
    function pick(id) {
      if (id == null) {
        end(REASON.DROPPED);
        return false;
      }
      const key = String(id);
      if (chase.id === key) return true;
      const record = find(key);
      if (!record || record.crashed) return false;
      end(REASON.DROPPED);
      chase.id = key;
      copyRecord(record, chase.last);
      tell(key, REASON.PICKED);
      return true;
    }

    /**
     * The aircraft chased as it is now (a record of read(), read now), or null. A chase whose aircraft is a wreck, or
     * no longer among the entries, ends here: 'wrecked', or goneReason. One whose entry is still listed but has no
     * place for now (shown false: a captain between two flights' tracks) waits: null, and the chase goes on.
     */
    function follow() {
      if (chase.id == null) return null;
      const record = find(chase.id);
      if (!record) {
        if (!listed(chase.id)) end(goneReason(chase.last));
        return null;
      }
      copyRecord(record, chase.last);
      if (record.crashed) {
        end(REASON.WRECKED);
        return null;
      }
      return record;
    }

    /**
     * The feature that lists aircraft `id` tells that it is gone for good, and why ('wrecked', 'moored', 'left' or
     * 'gone'), where its entry alone cannot (an aircraft taken off the list the moment it is a wreck): a chase of it
     * ends with that reason. -> true when a chase ended.
     */
    function lost(id, reason) {
      if (chase.id == null || chase.id !== String(id)) return false;
      const known = reason === REASON.WRECKED || reason === REASON.MOORED || reason === REASON.LEFT;
      end(known ? reason : REASON.GONE);
      return true;
    }

    /* ---- a rewind: the chase agrees with the world gone back to ---- */

    /** What a rewind keeps of each moment (sim.addRewindState): how many chases had ended by then. */
    const rewindState = {
      create: function () {
        return { ended: 0 };
      },
      capture: function (slot) {
        slot.ended = ended.count;
      },
      restore: function (slot) {
        then.set = true;
        then.count = slot.ended;
      },
    };

    function endedByItself() {
      return ended.reason === REASON.WRECKED || ended.reason === REASON.MOORED || ended.reason === REASON.LEFT || ended.reason === REASON.GONE;
    }

    /**
     * The flight went back in time and every feature's aircraft are those of that moment (run on the `rewind` event).
     * The pilot's own choice stays: an aircraft picked since is still chased, a chase dropped since stays dropped.
     * What the world did is taken back: when the last chase ended by itself after that moment (its aircraft wrecked,
     * moored and gone, out of range), it is on again if that aircraft is among the entries again, and a chase of an
     * aircraft that is not in that world (it came later) ends with no note ('cleared'). -> 'restored', 'ended' or
     * null (nothing changed).
     */
    function rewound() {
      if (!then.set) return null;
      then.set = false;
      if (chase.id != null) {
        if (listed(chase.id)) return null;
        end(REASON.CLEARED);
        return 'ended';
      }
      if (ended.count <= then.count || !endedByItself()) return null;
      const record = find(ended.id);
      if (record ? record.crashed : !listed(ended.id)) return null;
      chase.id = ended.id;
      if (record) copyRecord(record, chase.last);
      tell(chase.id, REASON.PICKED);
      return 'restored';
    }

    return {
      rewindState: rewindState,
      rewound: rewound,
      add: add,
      read: read,
      shortcuts: shortcuts,
      lost: lost,
      chase: pick,
      drop: function () {
        end(REASON.DROPPED);
      },
      clear: function () {
        end(REASON.CLEARED);
      },
      chasedId: function () {
        return chase.id;
      },
      chased: function () {
        return chase.id == null ? null : copyRecord(chase.last);
      },
      follow: follow,
    };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createMapAircraft = createMapAircraft;
  window.SeaplaneApi.MAP_CHASE_REASON = REASON;
})();
