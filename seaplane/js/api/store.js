'use strict';
/* Persistent key/value store on top of localStorage (sim.store).
   Values are JSON; every key is stored under the "ff." prefix the game has always used,
   so sim.store.get('q') reads the same entry as the old 'ff.q'.
   Never throws: private browsing, blocked storage and full quota all degrade to
   "nothing saved". Pure apart from the storage object passed in. */
(function () {
  const DEFAULT_PREFIX = 'ff.';

  /**
   * `getStorage()` returns a Storage-like object (getItem / setItem / removeItem) or throws;
   * it is called on every access because merely touching window.localStorage can throw.
   */
  function createStore(getStorage, prefix) {
    const keyPrefix = prefix == null ? DEFAULT_PREFIX : prefix;

    function get(key, fallback) {
      try {
        const raw = getStorage().getItem(keyPrefix + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    }

    let locked = false; // after lock(): nothing is written any more (a reset about to reload the page)

    /** Returns true when the value was saved. */
    function set(key, value) {
      if (locked) return false;
      try {
        getStorage().setItem(keyPrefix + key, JSON.stringify(value));
        return true;
      } catch (err) {
        return false;
      }
    }

    function remove(key) {
      try {
        getStorage().removeItem(keyPrefix + key);
      } catch (err) {
        /* nothing to remove from */
      }
    }

    /** The keys saved under the prefix, without it (e.g. 'set.wind', 'career'). [] when storage is blocked. */
    function keys() {
      const found = [];
      try {
        const storage = getStorage();
        for (let i = 0; i < storage.length; i++) {
          const full = storage.key(i);
          if (full != null && full.indexOf(keyPrefix) === 0) found.push(full.slice(keyPrefix.length));
        }
      } catch (err) {
        return [];
      }
      return found;
    }

    /** From now on set() saves nothing (until the page is loaded again): for a reset that reloads the game, so that
        nothing saved on the way out (a pause, a page hide) brings back what was cleared. */
    function lock() {
      locked = true;
    }

    return { get: get, set: set, remove: remove, keys: keys, lock: lock };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createStore = createStore;
})();
