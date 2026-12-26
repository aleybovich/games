'use strict';
/* Event bus used by the core and by features (sim.on / sim.off / sim.emit).
   Pure: no DOM, no BABYLON. Listener errors are reported and never reach the emitter,
   so one broken listener cannot stop the frame loop. */
(function () {
  function logListenerError(name, err) {
    console.error('[sim] listener for "' + name + '" failed:', err);
  }

  /** Creates an independent event bus. `reportError(name, err)` is called when a listener throws. */
  function createEvents(reportError) {
    const report = reportError || logListenerError;
    // name -> array of listeners. Arrays are replaced, never mutated, so an emit that is
    // under way keeps iterating the list it started with (and emit itself allocates nothing).
    const listeners = new Map();

    function on(name, fn) {
      if (typeof fn !== 'function') throw new TypeError('sim.on("' + name + '") needs a function');
      const list = listeners.get(name) || [];
      if (list.indexOf(fn) < 0) listeners.set(name, list.concat(fn));
      return function unsubscribe() {
        off(name, fn);
      };
    }

    function off(name, fn) {
      const list = listeners.get(name);
      if (!list) return;
      const rest = list.filter(function (other) {
        return other !== fn;
      });
      if (rest.length) listeners.set(name, rest);
      else listeners.delete(name);
    }

    function emit(name, payload) {
      const list = listeners.get(name);
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        try {
          list[i](payload);
        } catch (err) {
          report(name, err);
        }
      }
    }

    function listenerCount(name) {
      const list = listeners.get(name);
      return list ? list.length : 0;
    }

    return { on: on, off: off, emit: emit, listenerCount: listenerCount };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createEvents = createEvents;
})();
