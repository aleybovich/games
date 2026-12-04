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

    /** Returns true when the value was saved. */
    function set(key, value) {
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

    return { get: get, set: set, remove: remove };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createStore = createStore;
})();
