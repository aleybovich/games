// Landmarks found and named (docs/ARCHITECTURE.md 4.24). The core puts the rare landmarks into the world
// (js/core/landmark-sites.js, landmark-view.js); this feature is what the pilot gets for flying to one: the first
// time the aircraft comes within range it is found, named with a banner, written into the logbook and put on the
// nav map for good. Wiring only: the saved finds (discovery-model.js), names (names-model.js), the map layer
// (map-view.js), two settings and the 'landmarks' service (other features ask it for names and for sights).
import { BANNER_S, LOG_ENTRY_TYPE, LOOK_EVERY_S, MAP_SETTING, RANGE_SETTING, SIGHTS_MAX_M, STORE_KEY } from './config.js';
import {
  foundCount, foundIds, isFound, landmarksInRange, markFound, parseLandmarkId, restoreFinds, serializeFinds,
} from './discovery-model.js';
import { findReport, kindWord, landmarkName, sightOf } from './names-model.js';
import { createLandmarkLayer } from './map-view.js';

/** The mode in which the aircraft is being flown (sim.mode()). */
const MODE_FLY = 'fly';

/** Called once by js/features/index.js with the public API. */
export function install(sim) {
  const plane = sim.plane;
  const state = restoreFinds(sim.store.get(STORE_KEY, null));
  /** The records of the landmarks found, by id (the world gives them back from their ids). */
  const found = new Map();
  let sinceLookS = 0;

  const range = sim.ui.addSetting({
    id: RANGE_SETTING.id, label: RANGE_SETTING.label, options: RANGE_SETTING.options, default: RANGE_SETTING.default,
  });
  const onMap = sim.ui.addSetting({
    id: MAP_SETTING.id, label: MAP_SETTING.label, options: MAP_SETTING.options, default: MAP_SETTING.default,
  });

  function save() {
    sim.store.set(STORE_KEY, serializeFinds(state));
  }

  /** Brings back the records of the landmarks found in earlier sessions. */
  function loadFound() {
    for (const id of foundIds(state)) {
      const chunk = parseLandmarkId(id);
      const record = sim.world.landmarkInChunk(chunk.cx, chunk.cz);
      // a landmark the placement rule no longer puts there stays saved but is not shown
      if (record && record.id === id) found.set(id, record);
    }
  }

  function describe(record) {
    return Object.assign({}, record, {
      name: landmarkName(record),
      what: kindWord(record.kind),
      found: isFound(state, record.id),
      foundAt: isFound(state, record.id) ? state.found[record.id].at : null,
    });
  }

  function announce(record) {
    const report = findReport(record, foundCount(state));
    sim.ui.banner(report.banner.title, { text: report.banner.text, kind: 'good', seconds: BANNER_S });
    const log = sim.service('flightlog');
    if (log) {
      const data = { id: record.id, kind: record.kind, name: landmarkName(record), x: record.x, z: record.z };
      log.record({ type: LOG_ENTRY_TYPE, title: report.log.title, detail: report.log.detail, data });
    }
  }

  function find(record) {
    if (!markFound(state, record.id, Date.now())) return;
    found.set(record.id, record);
    save();
    announce(record);
    sim.emit('landmark:found', describe(record));
  }

  function look() {
    const radiusM = RANGE_SETTING.radiusM[range.get()] || RANGE_SETTING.radiusM[RANGE_SETTING.default];
    const near = landmarksInRange(state, sim.world.landmarks(), plane.pos, radiusM);
    // one find at a time: a second one in range is found at the next look, after the first banner
    if (near.length) find(near[0]);
  }

  function onFrame(dt) {
    if (sim.mode() !== MODE_FLY || plane.crashed) return;
    sinceLookS += dt;
    if (sinceLookS < LOOK_EVERY_S) return;
    sinceLookS = 0;
    look();
  }

  loadFound();
  sim.on('frame', onFrame);
  sim.map.addLayer(createLandmarkLayer({
    found,
    loaded: () => sim.world.landmarks(),
    nameOf: landmarkName,
    mode: () => onMap.get(),
  }));

  sim.provide('landmarks', {
    /** The name of a landmark record of sim.world: "Skarvnes Head Light". */
    nameOf: landmarkName,
    /** "Waterfall", "Sea stacks": what a landmark kind is called. */
    kindWord,
    /** The landmarks found (records with name, what, found, foundAt), in the order found. */
    found: () => foundIds(state).filter(id => found.has(id)).map(id => describe(found.get(id))),
    isFound: id => isFound(state, id),
    /**
     * The landmarks within radiusM (at most 6 km) of world x, z as sights for a tour, nearest first:
     * [{ kind: 'landmark', what, id, name, x, z, y }]. Chunks need not be loaded.
     */
    sights: (x, z, radiusM) => sim.world.landmarksWithin(x, z, Math.min(radiusM, SIGHTS_MAX_M)).map(sightOf),
  });
}
