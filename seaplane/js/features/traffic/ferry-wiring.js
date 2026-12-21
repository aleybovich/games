// The traffic's ferries for the work game's company (docs/ARCHITECTURE.md 4.18.4, 4.26), wired to the sim: the
// planner on the page (for tests and tools, and where no worker runs), the planner's worker (ferry-client.js), the
// table of the routes near home shipped with the game (ferry-routes.json, tools/gen-ferry-routes.mjs) and the routes
// beyond it worked out in the background and saved under the table's version, and the whole flights of the captains'
// legs, flown in the worker and kept for the session. Wiring only: the rules are ferry-model.js, ferry-routes-model.js,
// ferry-jobs-model.js, leg-flight-model.js and leg-track-model.js.
import { createFerryPlanner, ferryFrom, homeDockRecord } from './ferry-model.js';
import { createFerryClient } from './ferry-client.js';
import { readRouteTable, restoreRoutes, routeKey, routeKm, serializeRoutes, tableRoute } from './ferry-routes-model.js';
import { FLIGHT_CORE_FILES, createFlightCore } from './flight-core.js';
import { LEG_FLIGHT } from './leg-flight-config.js';
import { flightFrom, trackAt, trackPath } from './leg-track-model.js';

const STORE_KEY = 'traffic';
const TABLE_URL = new URL('./ferry-routes.json', import.meta.url);
const WORKER_URL = new URL('./ferry-worker.js', import.meta.url);
const GAME_URL = new URL('../../../', import.meta.url);
/** The event told when a route becomes known (the table loaded, or one worked out in the background). */
const ROUTE_EVENT = 'traffic:route';
/** The event told when a whole flight becomes known (flown in the background, or found not to fly). */
const FLIGHT_EVENT = 'traffic:flight';
/** Whole flights kept for the session at most; the one asked longest ago goes first (it is flown again when asked). */
const FLIGHTS_KEPT = 120;

/** A worker for the planner, where this browser runs module workers; else null. */
function startWorker() {
  if (typeof Worker !== 'function') return null;
  return new Worker(WORKER_URL, { type: 'module' });
}

/** The flight model built on the page as the worker builds it (flight-core.js), for where no worker runs: a promise. */
function buildCoreHere(terrainSource) {
  const sourceOf = file => fetch(new URL(file, GAME_URL)).then(response => {
    if (!response.ok) throw new Error('flight core: ' + file + ' ' + response.status);
    return response.text().then(text => [file, text]);
  });
  return Promise.all(FLIGHT_CORE_FILES.map(sourceOf)).then(entries => createFlightCore(terrainSource, Object.fromEntries(entries)));
}

/**
 * sim: the API; cfg: the traffic's config. -> the ferry parts of the 'traffic' service: { planFerry, ferryRoute,
 * ferryRouteKm, ferryPath, planFerrySoon, ferryFrom, ferryFlight, ferryFlightAt, ferryFlightFrom, ferryStats }.
 */
export function createFerries(sim, cfg) {
  const windNow = { x: 0, y: 0, z: 0 };
  let planner = null;
  const plannerHere = () => {
    if (!planner) planner = createFerryPlanner(sim.world.heightAt, cfg);
    return planner;
  };
  let core = null;
  const coreHere = () => {
    if (!core) core = buildCoreHere(sim.world.terrainSource());
    return core;
  };
  const client = createFerryClient({
    startWorker, terrainSource: () => sim.world.terrainSource(), planHere: plannerHere, roundKm: routeKm,
    coreHere, cfg, now: () => performance.now(),
  });
  /** Whole flights by 'from>to|type': the flight, or null (it does not fly); not there while being worked out. */
  const flights = new Map();
  const flightsAsked = new Set();
  const flightStats = { flown: 0, failed: 0, ms: 0, maxMs: 0, fails: [] };
  /** The table: undefined until loaded (it is fetched when the feature starts), null when there is none. */
  let table;
  let loading = false;
  let known = new Map();
  const paths = new Map();
  const asked = new Set();

  /** A dock to plan a ferry with: 'home', or a cabin record (sim.world.cabins). */
  function dockRecord(dock) {
    return dock === 'home' || (dock && dock.id === 'home') ? homeDockRecord(sim.world.home, cfg) : dock;
  }

  function loaded(json) {
    table = readRouteTable(json);
    known = restoreRoutes(sim.store.get(STORE_KEY, null), table ? table.version : '');
    sim.emit(ROUTE_EVENT, { table: !!table });
  }

  function loadTable() {
    if (loading) return;
    loading = true;
    if (typeof fetch !== 'function') {
      loaded(null);
      return;
    }
    fetch(TABLE_URL)
      .then(response => (response.ok ? response.json() : null))
      .then(loaded, () => loaded(null));
  }

  function save() {
    sim.store.set(STORE_KEY, serializeRoutes(known, table ? table.version : ''));
  }

  /** Works out the route from a to b (records) in the background; its km is saved, its way kept for the session. */
  function askRoute(a, b) {
    const key = routeKey(a.id, b.id);
    if (asked.has(key)) return;
    asked.add(key);
    client.ask('route:' + key, 'route', { from: a, to: b }).then(route => {
      if (tableRoute(table, a.id, b.id) === undefined) {
        known.set(key, route ? route.km : null);
        save();
      }
      if (route) paths.set(key, route.path);
      sim.emit(ROUTE_EVENT, { from: a.id, to: b.id, km: route ? route.km : null });
    }, () => asked.delete(key));
  }

  /**
   * The route from dock `from` to dock `to` ('home' or a cabin record) as known now: its km (the ferry's cruise), null
   * (no ferry can fly it), or undefined: not known yet, being worked out in the background (the event 'traffic:route'
   * tells when). Never plans on the page's thread.
   */
  function ferryRouteKm(from, to) {
    const a = dockRecord(from);
    const b = dockRecord(to);
    if (table === undefined) loadTable();
    if (!a || !b || table === undefined) return undefined;
    const fromTable = tableRoute(table, a.id, b.id);
    if (fromTable !== undefined) return fromTable;
    const key = routeKey(a.id, b.id);
    if (known.has(key)) return known.get(key);
    askRoute(a, b);
    return undefined;
  }

  /** The way of that route ([{ x, z }]), null (none), or undefined (being worked out in the background). */
  function ferryPath(from, to) {
    const a = dockRecord(from);
    const b = dockRecord(to);
    if (!a || !b) return undefined;
    const key = routeKey(a.id, b.id);
    if (paths.has(key)) return paths.get(key);
    if (ferryRouteKm(a, b) === null) return null;
    askRoute(a, b);
    return undefined;
  }

  /** The wind where a ferry from that dock takes off, now ({ x, z } m/s). */
  function windAt(from) {
    sim.env.wind(from.berthX, 0, from.berthZ, sim.plane.time, windNow);
    return { x: windNow.x || 0, z: windNow.z || 0 };
  }

  /** A ferry where the world is now, planned on the page's own thread: spec { from, to, start, seed }. */
  function planFerry(spec) {
    const from = dockRecord(spec.from);
    return plannerHere().plan(from, dockRecord(spec.to), spec.start, windAt(from));
  }

  /** The same ferry, worked out in the background (the wind as it is now): a promise of the plan or null. */
  function planFerrySoon(spec) {
    const from = dockRecord(spec.from);
    const to = dockRecord(spec.to);
    const args = { from, to, start: spec.start, wind: windAt(from) };
    return client.ask('plan:' + JSON.stringify([from.id, to.id, args.start, args.wind]), 'plan', args);
  }

  /** A whole flight is known: kept (the one asked longest ago dropped past FLIGHTS_KEPT), counted and told. */
  function flightKnown(key, a, b, type, result) {
    const flight = result && result.ok ? Object.assign(result, { massKg: (LEG_FLIGHT.TYPES[type] || LEG_FLIGHT.TYPES.beaver).massKg }) : null;
    flights.set(key, flight);
    if (flights.size > FLIGHTS_KEPT) flights.delete(flights.keys().next().value);
    flightsAsked.delete(key);
    flightStats.flown += 1;
    if (result && result.ms) {
      flightStats.ms += result.ms;
      flightStats.maxMs = Math.max(flightStats.maxMs, result.ms);
    }
    if (!flight) {
      flightStats.failed += 1;
      flightStats.fails.push({ from: a.id, to: b.id, type, reason: result ? result.reason : 'noplan' });
    }
    sim.emit(FLIGHT_EVENT, { from: a.id, to: b.id, type, s: flight ? flight.s : null });
  }

  /**
   * The whole flight of a ferry from dock `from` to dock `to` by an aircraft of `type` ('beaver' | 'seaeagle'), flown
   * ahead of time in the background (leg-flight-model.js): { s, rollS, airS, finalS, waterS, track, plan, massKg }, null (no
   * ferry can be planned, or its flight does not end moored at `to`: no captain flies it), or undefined: being worked
   * out (the event 'traffic:flight' tells when). The same for the same docks and type, whenever it is asked.
   */
  function ferryFlight(from, to, type) {
    const a = dockRecord(from);
    const b = dockRecord(to);
    if (!a || !b) return null;
    const key = routeKey(a.id, b.id) + '|' + type;
    if (flights.has(key)) return flights.get(key);
    if (flightsAsked.has(key)) return undefined;
    flightsAsked.add(key);
    client.ask('flight:' + key, 'flight', { from: a, to: b, type }).then(
      result => flightKnown(key, a, b, type, result), () => flightsAsked.delete(key));
    return undefined;
  }

  /** A whole flight's way over the map ([{ x, z }]), made once for each flight. */
  const flightPaths = new WeakMap();
  function ferryFlightPath(flight) {
    if (!flightPaths.has(flight)) flightPaths.set(flight, trackPath(flight.track));
    return flightPaths.get(flight);
  }

  loadTable();

  return {
    ferryFlight,
    ferryFlightPath,
    /** The whole flight's plan from its mooring, the engine started after waitS (below zero: it left that long ago). */
    ferryFlightMoored: (flight, waitS) => Object.assign({}, flight.plan, { waitS: waitS || 0 }),
    /** Where a whole flight is tS seconds after it began at the mooring (leg-track-model.js trackAt), written to out. */
    ferryFlightAt: (flight, tS, out) => trackAt(flight.track, tS, out),
    /** The flight of an aircraft put into the world where the whole flight is at tS: a plan, or null (no place then). */
    ferryFlightFrom: (flight, tS) => flightFrom(flight.plan, trackAt(flight.track, tS), cfg),
    planFerry,
    ferryRoute: (from, to) => plannerHere().route(dockRecord(from), dockRecord(to)),
    ferryRouteKm,
    ferryPath,
    planFerrySoon,
    ferryFrom: (plan, start) => ferryFrom(plan, start, cfg),
    ferryStats: () => ({
      worker: client.usingWorker(), pending: client.pending(), table: table ? table.version : null,
      flights: {
        known: flights.size, flown: flightStats.flown, failed: flightStats.failed, ms: flightStats.ms, maxMs: flightStats.maxMs,
        fails: flightStats.fails.slice(),
      },
    }),
  };
}
