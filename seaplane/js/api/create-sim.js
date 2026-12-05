'use strict';
/* Builds window.SeaplaneSim, the single entry point of the public API, from the pure
   parts (events, services, store, env, aircraft, map layers). Loaded before the core:
   the core emits events and reads sim.env / sim.aircraft from its first line on.
   The UI extension points (js/api/ui.js) and the core-backed parts (tasks, world,
   debug) attach themselves to the same object later in the load order. */
(function () {
  const api = window.SeaplaneApi;
  const events = api.createEvents();
  const services = api.createServices(function (name) {
    events.emit('service:added', { name: name });
  });
  const store = api.createStore(function () {
    return window.localStorage;
  });
  const mapLayers = api.createMapLayers();
  // the shown navigation target changes: the core's map and HUD follow it through this event
  const mapTarget = api.createMapTarget(function (shown) {
    events.emit('map:target', shown);
  });
  // a target belongs to the flight it was set in
  events.on('task:end', mapTarget.clearAll);

  window.SeaplaneSim = {
    on: events.on,
    off: events.off,
    emit: events.emit,
    provide: services.provide,
    service: services.service,
    store: store,
    env: api.createEnv(),
    aircraft: api.createAircraft(),
    map: {
      addLayer: mapLayers.addLayer,
      drawLayers: mapLayers.drawLayers,
      setTarget: mapTarget.set,
      clearTarget: mapTarget.clear,
      target: mapTarget.copy,
    },
    // filled in by js/features/index.js once every feature has been installed
    features: { ready: false, loaded: [], failed: [] },
  };
})();
