// Landmarks found and named (docs/ARCHITECTURE.md 4.24). The core puts the rare landmarks into the world
// (js/core/landmark-sites.js, landmark-view.js); this feature is what the pilot gets for flying to one: the first
// time the aircraft comes within range it is found, named with a toast, written into the logbook and put on the
// nav map for good. Wiring only: the saved finds (discovery-model.js), names (names-model.js), the map layer
// (map-view.js), two settings and the 'landmarks' service (other features ask it for names and for sights).
import { LOG_ENTRY_TYPE, LOOK_EVERY_S, MAP_SETTING, RANGE_SETTING, SIGHTS_MAX_M, STORE_KEY, TOAST_S } from './config.js';
import {
  foundCount, foundIds, isFound, isSite, landmarksInRange, markFound, parseLandmarkId, restoreFinds, savedFindsSummary, serializeFinds,
  unfind,
} from './discovery-model.js';
import { findReport, kindWord, landmarkName, sightOf, sightingReport, siteWord } from './names-model.js';
import { createLandmarkLayer } from './map-view.js';

/** The mode in which the aircraft is being flown (sim.mode()). */
const MODE_FLY = 'fly';

/** Called once by js/features/index.js with the public API. */
export function install(sim) {
  const plane = sim.plane;
  const state = restoreFinds(sim.store.get(STORE_KEY, null));
  /** The records of the landmarks found, by id (the world gives them back from their ids). */
  const found = new Map();
  /** The cabin records of the settlements sighted from the air, by id. */
  const sighted = new Map();
  let sinceLookS = 0;
  /** What was found in this session, in the order found: a rewind takes back what was found after its moment. */
  const session = [];

  const range = sim.ui.addSetting({
    id: RANGE_SETTING.id, label: RANGE_SETTING.label, options: RANGE_SETTING.options, default: RANGE_SETTING.default,
  });
  const onMap = sim.ui.addSetting({
    id: MAP_SETTING.id, label: MAP_SETTING.label, options: MAP_SETTING.options, default: MAP_SETTING.default,
  });

  function save() {
    sim.store.set(STORE_KEY, serializeFinds(state));
  }

  /** Brings back the records of the landmarks found, and of the settlements sighted, in earlier sessions. */
  function loadFound() {
    for (const id of foundIds(state)) {
      const chunk = parseLandmarkId(id);
      if (isSite(state, id)) {
        sim.world.cabinInChunk(chunk.cx, chunk.cz).then(site => {
          if (site && site.id === id && siteWord(site.kind)) sighted.set(id, site);
        });
        continue;
      }
      const record = sim.world.landmarkInChunk(chunk.cx, chunk.cz);
      // a landmark the placement rule no longer puts there stays saved but is not shown
      if (record && record.id === id) found.set(id, record);
    }
  }

  /** What a settlement is called: the career feature's name for it, or '' when that feature is not there. */
  function siteName(site) {
    const career = sim.service('career');
    return career && career.cabinName ? career.cabinName(site) : '';
  }

  /** True when the pilot has docked at the settlement: it is on the map as a place of the career, not as a sighting. */
  function docked(site) {
    const career = sim.service('career');
    return !!(career && career.isDiscovered && career.isDiscovered(site.id));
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
    sim.ui.toast(report.toast, TOAST_S, 'good');
    const log = sim.service('flightlog');
    if (log) {
      const data = { id: record.id, kind: record.kind, name: landmarkName(record), x: record.x, z: record.z };
      log.record({ type: LOG_ENTRY_TYPE, title: report.log.title, detail: report.log.detail, data });
    }
  }

  function find(record) {
    if (!markFound(state, record.id, Date.now())) return;
    found.set(record.id, record);
    session.push(record.id);
    save();
    announce(record);
    sim.emit('landmark:found', describe(record));
  }

  /** A settlement seen from the air for the first time: found, on the map from now on, with a toast like a landmark's. */
  function sight(site) {
    if (!markFound(state, site.id, Date.now(), true)) return;
    sighted.set(site.id, site);
    session.push(site.id);
    save();
    const name = siteName(site);
    const report = sightingReport(site, name);
    // one the pilot has docked at already is no news: it is only noted
    if (docked(site)) return;
    sim.ui.toast(report.toast, TOAST_S, 'good');
    const log = sim.service('flightlog');
    if (log) log.record({ type: LOG_ENTRY_TYPE, title: report.log.title, detail: report.log.detail, data: { id: site.id, kind: site.kind, name, x: site.x, z: site.z } });
    sim.emit('settlement:found', { id: site.id, kind: site.kind, name, what: siteWord(site.kind), x: site.x, z: site.z });
  }

  function look() {
    const radiusM = RANGE_SETTING.radiusM[range.get()] || RANGE_SETTING.radiusM[RANGE_SETTING.default];
    const near = landmarksInRange(state, sim.world.landmarks(), plane.pos, radiusM);
    // one find at a time: a second one in range is found at the next look, after the first toast
    if (near.length) {
      find(near[0]);
      return;
    }
    const sites = landmarksInRange(state, sim.world.cabins().filter(site => siteWord(site.kind)), plane.pos, radiusM);
    if (sites.length) sight(sites[0]);
  }

  function onFrame(dt) {
    if (sim.mode() !== MODE_FLY || plane.crashed) return;
    sinceLookS += dt;
    if (sinceLookS < LOOK_EVERY_S) return;
    sinceLookS = 0;
    look();
  }

  /**
   * A find goes back with a rewind (ARCHITECTURE 4.6 *Rewind*, the whole world): a snapshot keeps how many finds this
   * session had; going back, the later ones are not found (off the map, saved at once) and are found again when the
   * aircraft comes by. The logbook's entry is a record of the flying and stays.
   */
  sim.addRewindState({
    create: () => ({ finds: 0 }),
    capture(slot) {
      slot.finds = session.length;
    },
    restore(slot) {
      if (session.length <= slot.finds) return;
      while (session.length > slot.finds) {
        const id = session.pop();
        if (!unfind(state, id)) continue;
        found.delete(id);
        sighted.delete(id);
      }
      sinceLookS = 0;
      save();
      sim.ui.toast(null); // the note of a find that did not happen
    },
  });

  loadFound();
  sim.on('frame', onFrame);
  sim.map.addLayer(createLandmarkLayer({
    found,
    sighted,
    hidden: docked,
    loaded: () => sim.world.landmarks(),
    // a settlement is a cabin record (it has a berth): its name is the career's, or just what it is
    nameOf: record => (record.berthX == null ? landmarkName(record) : siteName(record) || siteWord(record.kind)),
    mode: () => onMap.get(),
  }));

  sim.provide('landmarks', {
    /** The name of a landmark record of sim.world: "Skarvnes Head Light". */
    nameOf: landmarkName,
    /** "Waterfall", "Sea stacks": what a landmark kind is called. */
    kindWord,
    /** The landmarks found (records with name, what, found, foundAt), in the order found. */
    found: () => foundIds(state).filter(id => found.has(id)).map(id => describe(found.get(id))),
    /** The settlements sighted from the air (cabin records), in the order sighted. */
    sighted: () => foundIds(state).filter(id => sighted.has(id)).map(id => Object.assign({}, sighted.get(id))),
    isFound: id => isFound(state, id),
    /**
     * The landmarks within radiusM (at most 6 km) of world x, z as sights for a tour, nearest first:
     * [{ kind: 'landmark', what, id, name, x, z, y }]. Chunks need not be loaded.
     */
    sights: (x, z, radiusM) => sim.world.landmarksWithin(x, z, Math.min(radiusM, SIGHTS_MAX_M)).map(sightOf),
    /** A saved record of finds at a glance (the value of store key `landmarks`): { found, sighted, lastAt, newer }. */
    saveSummary: savedFindsSummary,
  });
}
