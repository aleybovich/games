// Docks for the work loop: home and every cabin are docks with a board. Wiring only. Knows which
// dock's berth the aircraft sits at (a cabin through discovery's berth watch, home through one of
// its own on the same rule, berth-model.js) and where each dock's jobs may go: the cabins around it,
// found or not, and home (looked up once per dock and session with sim.world.cabinsWithin), and the
// cabins the pilot has found further away (long hauls, no search needed).
import {
  DESTINATION_MIN_M,
  DESTINATION_RADIUS_M,
  HOME_SITE_ID,
  HOME_SITE_NAME,
  LONG_HAUL_RADIUS_M,
} from './config.js';
import { berthedCabinId, createBerthWatch, resetBerthWatch, updateBerthWatch } from './berth-model.js';
import { cabinName, parseCabinId } from './names-model.js';
import { nearestRecord } from './query-model.js';

const RAD_TO_DEG = 180 / Math.PI;

/** The deck of a cabin's dock as the missions service takes it (people walk it); null for a moored boat, which has none. */
function cabinDeck(cabin) {
  if (cabin.kind === 'boat') return null;
  return {
    shape: 'cabin', dockX: cabin.dockX, dockZ: cabin.dockZ, waterAngle: cabin.waterAngle, deckY: cabin.deckY, dockLengthM: cabin.dockLengthM,
    dockWalk: cabin.dockWalk, deckFloats: cabin.deckFloats,
  };
}

/**
 * A dock as the work loop uses it: { id, name, x, z (the berth), headingDeg (nose out to open water), deck (what
 * people walk there, for the missions service; null: none) }, and `kind` when the place is more than a cabin (a
 * village, a lighthouse station, a camp, a station, a boat).
 */
export function dockOfCabin(cabin) {
  const dock = {
    id: cabin.id,
    name: cabinName(cabin),
    x: cabin.berthX,
    z: cabin.berthZ,
    headingDeg: (cabin.approachHeadingDeg + 180) % 360,
    deck: cabinDeck(cabin),
  };
  if (cabin.kind && cabin.kind !== 'cabin') dock.kind = cabin.kind;
  return dock;
}

/** Home as a dock. */
function homeDock(home) {
  const headingDeg = ((home.heading * RAD_TO_DEG) % 360 + 360) % 360;
  const deck = { shape: 'home', x: home.x, z: home.z, heading: home.heading };
  return { id: HOME_SITE_ID, name: HOME_SITE_NAME, x: home.x, z: home.z, headingDeg, deck };
}

/**
 * discovery: discovery-wiring.js (berthedRecord(), cabins()). Returns
 * { home, current(), update(dt), forget(), destinations(dock), destinationsNow(dock), nearest(x, z), dockById(id),
 * around(x, z, radiusM) -> a promise of every dock within radiusM (cabins found or not, and home) }.
 */
export function createDocks(sim, discovery) {
  const plane = sim.plane;
  const home = homeDock(sim.world.home);
  /** Home as a record for the berth watch (which reads id, berthX, berthZ). */
  const homeBerth = { id: home.id, berthX: home.x, berthZ: home.z };
  const homeWatch = createBerthWatch();
  const aircraft = { x: 0, z: 0, onWater: false, crashed: false, speedMps: 0 };
  /** Nearby destinations by dock id: the list once known, a promise while it is looked up. */
  const lists = new Map();
  const pending = new Map();

  function readAircraft() {
    aircraft.x = plane.pos.x;
    aircraft.z = plane.pos.z;
    aircraft.onWater = plane.onWater;
    aircraft.crashed = plane.crashed;
    aircraft.speedMps = plane.groundSpeed;
  }

  /** Follows the home berth (the cabins' berths are discovery's). dt: seconds of flight. */
  function update(dt) {
    readAircraft();
    updateBerthWatch(homeWatch, dt, aircraft, homeBerth);
  }

  /** The aircraft was put somewhere else or went back in time: no longer at the home berth. */
  function forget() {
    resetBerthWatch(homeWatch);
  }

  /** The dock last made from a cabin record, kept so the per-frame check allocates nothing. */
  let lastCabinDock = null;

  function cabinDock(record) {
    if (!lastCabinDock || lastCabinDock.id !== record.id) lastCabinDock = dockOfCabin(record);
    return lastCabinDock;
  }

  /** The dock whose berth the aircraft has arrived at and sits at, or null. Read it; do not change it. */
  function current() {
    const cabin = discovery.berthedRecord();
    if (cabin) return cabinDock(cabin);
    return berthedCabinId(homeWatch) === home.id ? home : null;
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  /** The docks in reach of `dock`, in the core's order (nearest cabin first, home last): always the same list. */
  function toDestinations(dock, records) {
    const list = [];
    for (const record of records) {
      const other = dockOfCabin(record);
      const away = distance(dock, other);
      if (other.id !== dock.id && away >= DESTINATION_MIN_M && away <= DESTINATION_RADIUS_M) list.push(other);
    }
    const homeAway = distance(dock, home);
    if (dock.id !== home.id && homeAway >= DESTINATION_MIN_M && homeAway <= DESTINATION_RADIUS_M) list.push(home);
    return list;
  }

  /** Promise of the docks near `dock`; looked up once per dock (the world never changes). */
  function destinations(dock) {
    if (lists.has(dock.id)) return Promise.resolve(lists.get(dock.id));
    if (pending.has(dock.id)) return pending.get(dock.id);
    const asked = sim.world.cabinsWithin(dock.x, dock.z, DESTINATION_RADIUS_M).then(records => {
      const list = toDestinations(dock, records);
      lists.set(dock.id, list);
      pending.delete(dock.id);
      return list;
    });
    pending.set(dock.id, asked);
    return asked;
  }

  /** The cabins found beyond the nearby ones, up to LONG_HAUL_RADIUS_M: every cabin found opens new routes. */
  function longHauls(dock) {
    const list = [];
    for (const cabin of discovery.cabins()) {
      const other = dockOfCabin(cabin);
      const away = distance(dock, other);
      if (other.id !== dock.id && away > DESTINATION_RADIUS_M && away <= LONG_HAUL_RADIUS_M) list.push(other);
    }
    return list;
  }

  /** Where `dock`'s jobs may go now (nearby docks, then long hauls), or null while the nearby ones are looked up. */
  function destinationsNow(dock) {
    if (lists.has(dock.id)) return lists.get(dock.id).concat(longHauls(dock));
    destinations(dock);
    return null;
  }

  /** The nearest dock the pilot knows of (home and the cabins found) to (x, z), or null. */
  function nearest(x, z) {
    const known = discovery.cabins().map(dockOfCabin);
    known.push(home);
    const found = nearestRecord(known, x, z);
    return found ? found.record : null;
  }

  /** Promise of the dock with this id ('home' or a cabin id), or null. */
  function dockById(id) {
    if (id === home.id) return Promise.resolve(home);
    const chunk = parseCabinId(id);
    if (!chunk) return Promise.resolve(null);
    return sim.world.cabinInChunk(chunk.cx, chunk.cz).then(record => (record ? dockOfCabin(record) : null));
  }

  /** Promise of every dock within radiusM of (x, z): the cabins there, found or not, and home. */
  function around(x, z, radiusM) {
    return sim.world.cabinsWithin(x, z, radiusM).then(records => {
      const list = records.map(dockOfCabin);
      if (Math.hypot(home.x - x, home.z - z) <= radiusM) list.push(home);
      return list;
    });
  }

  return { home, current, update, forget, destinations, destinationsNow, nearest, dockById, around };
}
