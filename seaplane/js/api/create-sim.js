'use strict';
/* Builds window.SeaplaneSim, the single entry point of the public API, from the pure
   parts (events, services, store, env, aircraft, map layers, the map's aircraft and places). Loaded before the core:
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

  /* The second mark (sim.map.setMark): one more place beside the navigation target, drawn by the HUD in its own
     colour (kind 'alert': red, people who need help; 'help': pale blue, help on its way). It never replaces the
     target. setMark({ x, z, y?, label?, kind? }) or setMark(null); 'map:mark' tells when it changes. */
  let mark = null;
  function sameMark(point) {
    if (!mark || !point) return mark === point;
    return mark.x === point.x && mark.z === point.z && mark.y === (point.y || 0) && mark.kind === (point.kind || 'alert')
      && mark.label === (point.label || '');
  }
  function setMark(point) {
    if (sameMark(point || null)) return;
    mark = point ? { x: point.x, y: point.y || 0, z: point.z, label: point.label || '', kind: point.kind || 'alert' } : null;
    events.emit('map:mark', mark);
  }
  events.on('task:end', function () {
    setMark(null);
  });

  /* The other aircraft on the map and the one the pilot chases (js/api/map-aircraft.js); 'map:chase' tells when a
     chase begins or ends. A chase belongs to the flight it began in. */
  const mapAircraft = api.createMapAircraft(function (change) {
    events.emit('map:chase', change);
  });
  events.on('task:end', mapAircraft.clear);
  /* After a rewind the chase agrees with the world gone back to (js/api/tasks.js registers mapAircraft.rewindState):
     a chase that a wreck ended since is on again, and the note that told of its end goes. */
  events.on('rewind', function () {
    if (mapAircraft.rewound() === 'restored') window.SeaplaneSim.ui.toast(null);
  });

  /* The places on the map the pilot can tap (js/api/map-places.js): the work game's docks; 'map:place' tells when one
     is picked or let go. */
  const mapPlaces = api.createMapPlaces(function (change) {
    events.emit('map:place', change);
  });
  events.on('task:end', mapPlaces.clear);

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
      aircraftOutline: mapLayers.aircraftOutline,
      setTarget: mapTarget.set,
      clearTarget: mapTarget.clear,
      target: mapTarget.copy,
      setMark: setMark,
      mark: function () {
        return mark ? Object.assign({}, mark) : null;
      },
      addAircraft: mapAircraft.add,
      readAircraft: mapAircraft.read,
      aircraftShortcuts: mapAircraft.shortcuts,
      aircraftLost: mapAircraft.lost,
      chase: mapAircraft.chase,
      chased: mapAircraft.chased,
      chasedId: mapAircraft.chasedId,
      followAircraft: mapAircraft.follow,
      chaseRewindState: mapAircraft.rewindState,
      addPlaces: mapPlaces.add,
      readPlaces: mapPlaces.read,
      pickPlace: mapPlaces.pick,
      pickedPlace: mapPlaces.picked,
      placeOffer: mapPlaces.offer,
    },
    // filled in by js/features/index.js once every feature has been installed
    features: { ready: false, loaded: [], failed: [] },
  };
})();
