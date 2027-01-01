// Cabins with names and discovery (docs/ARCHITECTURE.md 4.18). Wiring only: the berth
// watch (berth-model.js), the saved discoveries (sites-model.js), names (names-model.js), the words
// and queries (query-model.js) and the nav-map layer (map-view.js). index.js puts its answers into
// the 'career' service; the work loop asks it which cabin the aircraft is berthed at.
import { DISCOVERY_TASK_IDS, DISCOVERY_TOAST_S, LOG_ENTRY_TYPE } from './config.js';
import { berthedCabinId, createBerthWatch, resetBerthWatch, updateBerthWatch } from './berth-model.js';
import { cabinName, parseCabinId } from './names-model.js';
import { describeCabin, discoveryReport, nearestRecord } from './query-model.js';
import { discoveredCount, discoveredIds, isDiscovered, markDiscovered, undiscover } from './sites-model.js';
import { createCabinLayer } from './map-view.js';

/** The mode in which the aircraft is being flown (sim.mode()). */
const MODE_FLY = 'fly';

/**
 * Discovery wired to the sim. state: the career's saved object (its `sites`), save(): writes all of
 * it. Returns the discovery part of the service: { cabins, nearestCabin, isDiscovered, cabinName, berthed, whenLoaded }.
 */
export function createDiscovery(sim, state, save) {
  const plane = sim.plane;
  /** Discovered cabins whose records have come back from sim.world.cabinInChunk, by id. */
  const known = new Map();
  /** Cabins of the terrain chunks loaded now, by id (kept from chunk:add / chunk:remove). */
  const loaded = new Map();
  const watch = createBerthWatch();
  /** The cabin of the chunk the aircraft floats in (a berth lies 45 m or more inside its chunk). */
  const here = { cx: NaN, cz: NaN, cabin: null };
  const aircraft = { x: 0, z: 0, onWater: false, crashed: false, speedMps: 0 };
  const loading = loadKnownCabins();
  /** The cabins found in this session, in the order found: a rewind takes back those found after its moment. */
  const found = [];

  /* ---- records ---- */

  function loadKnownCabin(id) {
    const chunk = parseCabinId(id);
    return sim.world.cabinInChunk(chunk.cx, chunk.cz).then(record => {
      // a cabin the placement rule no longer puts there stays saved but is not shown
      if (record && record.id === id) known.set(id, record);
    });
  }

  /** Brings back the records of the cabins found in earlier sessions; resolves when all are in. */
  function loadKnownCabins() {
    return Promise.all(discoveredIds(state).map(loadKnownCabin)).then(() => known.size);
  }

  function onChunkAdd(chunk) {
    if (chunk.cabin) loaded.set(chunk.cabin.id, chunk.cabin);
  }

  function onChunkRemove(chunk) {
    if (chunk.cabin) loaded.delete(chunk.cabin.id);
  }

  /* ---- where the aircraft is ---- */

  /** Work (or the test flight) is the task (flying or paused on the menu or a board). */
  function discoveryApplies() {
    return DISCOVERY_TASK_IDS.indexOf(sim.activeTaskId()) >= 0;
  }

  /** Keeps `here.cabin` the cabin of the aircraft's chunk; the lookup is cached by the core, so cheap. */
  function followChunk() {
    const size = sim.world.chunkSize;
    const cx = Math.floor(plane.pos.x / size);
    const cz = Math.floor(plane.pos.z / size);
    if (cx === here.cx && cz === here.cz) return;
    here.cx = cx;
    here.cz = cz;
    here.cabin = null;
    sim.world.cabinInChunk(cx, cz).then(record => {
      if (here.cx === cx && here.cz === cz) here.cabin = record;
    });
  }

  function readAircraft() {
    aircraft.x = plane.pos.x;
    aircraft.z = plane.pos.z;
    aircraft.onWater = plane.onWater;
    aircraft.crashed = plane.crashed;
    aircraft.speedMps = plane.groundSpeed;
  }

  /* ---- discovery ---- */

  function announce(record) {
    const report = discoveryReport(record, discoveredCount(state), sim.world.home);
    sim.ui.toast(report.toast, DISCOVERY_TOAST_S, 'good');
    const log = sim.service('flightlog');
    if (log) {
      const data = { id: record.id, name: cabinName(record), x: record.x, z: record.z };
      log.record({ type: LOG_ENTRY_TYPE, title: report.log.title, detail: report.log.detail, data });
    }
  }

  function discover(record) {
    if (!markDiscovered(state, record.id, Date.now())) return;
    known.set(record.id, record);
    found.push(record.id);
    save();
    announce(record);
    sim.emit('cabin:discovered', describeCabin(record, state.sites[record.id]));
  }

  function onFrame(dt) {
    // paused (the menu, a board): a visit holds, so the board of the berth the aircraft sits at stays open
    if (sim.mode() !== MODE_FLY) return;
    // only afloat in a work flight; the chunk is followed only then (no lookups in the air)
    if (!discoveryApplies() || !plane.onWater) {
      resetBerthWatch(watch);
      return;
    }
    followChunk();
    readAircraft();
    const arrived = updateBerthWatch(watch, dt, aircraft, here.cabin);
    if (arrived) discover(arrived);
  }

  /**
   * A cabin found goes back with a rewind (sim.addRewindState): a snapshot keeps how many were found in this session;
   * going back, those found since are not found any more (not on the map, not a destination, no dock for a Coast Air
   * captain), saved at once. The logbook's entry is a record of what happened and stays.
   */
  const rewindState = {
    create: () => ({ found: 0 }),
    capture(slot) {
      slot.found = found.length;
    },
    restore(slot) {
      if (found.length <= slot.found) return;
      while (found.length > slot.found) {
        const id = found.pop();
        if (undiscover(state, id)) known.delete(id);
      }
      save();
    },
  };

  /** The aircraft went back in time or a task started: any visit under way is over. */
  function forgetVisit() {
    resetBerthWatch(watch);
  }

  /**
   * The aircraft was put somewhere else: the visit is over, and the cabin of the new place is looked
   * up at once, so a pilot (or a test) put at a berth does not wait a frame for the answer.
   */
  function onReset() {
    forgetVisit();
    followChunk();
  }

  /* ---- the service ---- */

  /**
   * The name of a cabin record or id. An id alone does not say what the place is; when its record is at hand (found,
   * or on a loaded chunk) the name is the record's, so a village is a harbour whichever way it is asked for.
   */
  function nameOf(cabinOrId) {
    if (typeof cabinOrId !== 'string') return cabinName(cabinOrId);
    return cabinName(known.get(cabinOrId) || loaded.get(cabinOrId) || cabinOrId);
  }

  function describeKnown(record, distanceM) {
    return describeCabin(record, state.sites[record.id], distanceM);
  }

  function listCabins() {
    const list = [];
    for (const id of discoveredIds(state)) {
      if (known.has(id)) list.push(describeKnown(known.get(id)));
    }
    return list;
  }

  function nearestCabin(pos) {
    const from = pos || plane.pos;
    const nearest = nearestRecord(known.values(), from.x, from.z);
    return nearest ? describeKnown(nearest.record, nearest.distanceM) : null;
  }

  /** The record (not a copy: read it, do not keep or change it) of the cabin the aircraft is berthed at, or null. */
  function berthedRecord() {
    const id = discoveryApplies() ? berthedCabinId(watch) : null;
    return id && here.cabin && here.cabin.id === id ? here.cabin : null;
  }

  function berthed() {
    const record = berthedRecord();
    return record ? describeKnown(record) : null;
  }

  /** The cabins the nav map shows, found or not: [record] (read them, do not change them). */
  function onMap() {
    const list = [...known.values()];
    for (const record of loaded.values()) if (!known.has(record.id)) list.push(record);
    return list;
  }

  for (const record of sim.world.cabins()) loaded.set(record.id, record);
  sim.on('chunk:add', onChunkAdd);
  sim.on('chunk:remove', onChunkRemove);
  sim.on('frame', onFrame);
  sim.on('reset', onReset);
  sim.on('rewind', forgetVisit);
  sim.on('task:start', forgetVisit);
  sim.addRewindState(rewindState);
  sim.map.addLayer(createCabinLayer({ known, loaded, nameOf: cabinName }));

  return {
    /** The discovered cabins (records with name, discovered, discoveredAt), in the order found. */
    cabins: listCabins,
    /** The discovered cabin nearest to pos ({ x, z }; default the aircraft), with distanceM, or null. */
    nearestCabin,
    isDiscovered: id => isDiscovered(state, id),
    /** The name of any cabin, discovered or not: a record or an id "cx,cz". */
    cabinName: nameOf,
    /** The cabin whose berth the aircraft has taxied up to and still sits at, or null. */
    berthed,
    /** The same without a copy, for the work loop's per-frame check (not in the service). */
    berthedRecord,
    /** The records of the cabins on the nav map, for the pilot's pick there (not in the service). */
    onMap,
    /** Resolves (to the number of cabins) once the cabins found in earlier sessions are listed. */
    whenLoaded: () => loading,
  };
}
