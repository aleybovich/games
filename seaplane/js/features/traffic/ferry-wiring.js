// The traffic's ferries for the work game's company (docs/ARCHITECTURE.md 4.18.4, 4.26), wired to the sim: the
// planner on the page (for tests and tools, and where no worker runs), the planner's worker (ferry-client.js), the
// table of the routes near home shipped with the game (ferry-routes.json, tools/gen-ferry-routes.mjs) and the routes
// beyond it worked out in the background and saved under the table's version; each of these for every aircraft type
// (type-config.js: a type plans with its own numbers and has its own table, ferry-types-model.js); and the whole
// flights of the captains' legs, flown in the worker by an aircraft of the leg's type and kept for the session. Wiring
// only: the rules are ferry-model.js, ferry-routes-model.js, ferry-types-model.js, ferry-jobs-model.js,
// leg-flight-model.js and leg-track-model.js.
import { ferryFrom, homeDockRecord } from './ferry-model.js';
import { createFerryClient } from './ferry-client.js';
import { readRouteTable, routeKey, routeKm, tableRoute } from './ferry-routes-model.js';
import { createTypePlanner, restoreTypeRoutes, saveTypeRoutes, tableFileOf } from './ferry-types-model.js';
import { FLIGHT_CORE_FILES, createFlightCore } from './flight-core.js';
import { flightFrom, trackAt, trackPath } from './leg-track-model.js';
import { DEFAULT_TYPE, typeBody, typeConfig, typeId } from './type-config.js';

const STORE_KEY = 'traffic';
const WORKER_URL = new URL('./ferry-worker.js', import.meta.url);
const GAME_URL = new URL('../../../', import.meta.url);
/** The event told when a route becomes known (a table loaded, or one worked out in the background). */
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
 * sim: the API. -> the ferry parts of the 'traffic' service: { planFerry, ferryRoute, ferryRouteKm, ferryPath,
 * planFerrySoon, ferryFrom, ferryFlight, ferryFlightAt, ferryFlightFrom, ferryFlightMoored, ferryFlightPath,
 * ferryStats }. Each takes the aircraft type ('beaver' when left out or not known).
 */
export function createFerries(sim) {
  const windNow = { x: 0, y: 0, z: 0 };
  /** What is known for each type: its planner on the page, its table (undefined until loaded, null when there is
   *  none), the routes worked out beyond it, their ways and what was asked. */
  const types = new Map();
  const stateOf = type => {
    const id = typeId(type);
    if (!types.has(id)) {
      types.set(id, { type: id, cfg: typeConfig(id), planner: null, table: undefined, loading: false, known: new Map(), paths: new Map(), asked: new Set() });
    }
    return types.get(id);
  };
  const plannerHere = type => {
    const t = stateOf(type);
    if (!t.planner) t.planner = createTypePlanner(sim.world.heightAt, t.type);
    return t.planner;
  };
  let core = null;
  const coreHere = () => {
    if (!core) core = buildCoreHere(sim.world.terrainSource());
    return core;
  };
  const client = createFerryClient({
    startWorker, terrainSource: () => sim.world.terrainSource(), planHere: plannerHere, roundKm: routeKm,
    coreHere, cfgOf: type => stateOf(type).cfg, now: () => performance.now(),
  });
  /** Whole flights by 'from>to|type': the flight, or null (it does not fly); not there while being worked out. */
  const flights = new Map();
  const flightsAsked = new Set();
  const flightStats = { flown: 0, failed: 0, ms: 0, maxMs: 0, fails: [] };

  /** A dock to plan a ferry with: 'home', or a cabin record (sim.world.cabins). */
  function dockRecord(dock, cfg) {
    return dock === 'home' || (dock && dock.id === 'home') ? homeDockRecord(sim.world.home, cfg) : dock;
  }

  function loaded(t, json) {
    t.table = readRouteTable(json);
    t.known = restoreTypeRoutes(sim.store.get(STORE_KEY, null), t.type, t.table ? t.table.version : '');
    sim.emit(ROUTE_EVENT, { table: !!t.table, type: t.type });
  }

  function loadTable(t) {
    if (t.loading) return;
    t.loading = true;
    if (typeof fetch !== 'function') {
      loaded(t, null);
      return;
    }
    fetch(new URL('./' + tableFileOf(t.type), import.meta.url))
      .then(response => (response.ok ? response.json() : null))
      .then(json => loaded(t, json), () => loaded(t, null));
  }

  function save(t) {
    sim.store.set(STORE_KEY, saveTypeRoutes(sim.store.get(STORE_KEY, null), t.type, t.known, t.table ? t.table.version : ''));
  }

  /** The key of a job for a type: the Beaver's as before types, another type's with its name. */
  function jobKey(t, key) {
    return t.type === DEFAULT_TYPE ? key : t.type + ':' + key;
  }

  /** Works out the route from a to b (records) in the background; its km is saved, its way kept for the session. */
  function askRoute(t, a, b) {
    const key = routeKey(a.id, b.id);
    if (t.asked.has(key)) return;
    t.asked.add(key);
    client.ask('route:' + jobKey(t, key), 'route', { from: a, to: b, type: t.type }).then(route => {
      if (tableRoute(t.table, a.id, b.id) === undefined) {
        t.known.set(key, route ? route.km : null);
        save(t);
      }
      if (route) t.paths.set(key, route.path);
      sim.emit(ROUTE_EVENT, { from: a.id, to: b.id, km: route ? route.km : null, type: t.type });
    }, () => t.asked.delete(key));
  }

  /**
   * The route from dock `from` to dock `to` ('home' or a cabin record) as known now for an aircraft type: its km (the
   * ferry's cruise), null (no ferry of that type can fly it), or undefined: not known yet, being worked out in the
   * background (the event 'traffic:route' tells when). Never plans on the page's thread.
   */
  function ferryRouteKm(from, to, type) {
    const t = stateOf(type);
    const a = dockRecord(from, t.cfg);
    const b = dockRecord(to, t.cfg);
    if (t.table === undefined) loadTable(t);
    if (!a || !b || t.table === undefined) return undefined;
    const fromTable = tableRoute(t.table, a.id, b.id);
    if (fromTable !== undefined) return fromTable;
    const key = routeKey(a.id, b.id);
    if (t.known.has(key)) return t.known.get(key);
    askRoute(t, a, b);
    return undefined;
  }

  /** The way of that route ([{ x, z }]), null (none), or undefined (being worked out in the background). */
  function ferryPath(from, to, type) {
    const t = stateOf(type);
    const a = dockRecord(from, t.cfg);
    const b = dockRecord(to, t.cfg);
    if (!a || !b) return undefined;
    const key = routeKey(a.id, b.id);
    if (t.paths.has(key)) return t.paths.get(key);
    if (ferryRouteKm(a, b, t.type) === null) return null;
    askRoute(t, a, b);
    return undefined;
  }

  /** The wind where a ferry from that dock takes off, now ({ x, z } m/s). */
  function windAt(from) {
    sim.env.wind(from.berthX, 0, from.berthZ, sim.plane.time, windNow);
    return { x: windNow.x || 0, z: windNow.z || 0 };
  }

  /** A plan names the type it was planned for (ferryFrom cuts it with that type's numbers; the Beaver's when none). */
  function typed(plan, t) {
    if (plan) plan.type = t.type;
    return plan;
  }

  /** A ferry where the world is now, planned on the page's own thread: spec { from, to, start, seed, type }. */
  function planFerry(spec) {
    const t = stateOf(spec.type);
    const from = dockRecord(spec.from, t.cfg);
    return typed(plannerHere(t.type).plan(from, dockRecord(spec.to, t.cfg), spec.start, windAt(from)), t);
  }

  /** The same ferry, worked out in the background (the wind as it is now): a promise of the plan or null. */
  function planFerrySoon(spec) {
    const t = stateOf(spec.type);
    const from = dockRecord(spec.from, t.cfg);
    const to = dockRecord(spec.to, t.cfg);
    const args = { from, to, start: spec.start, wind: windAt(from), type: t.type };
    const key = JSON.stringify([from.id, to.id, args.start, args.wind]);
    return client.ask('plan:' + jobKey(t, key), 'plan', args).then(plan => typed(plan, t));
  }

  /** A whole flight is known: kept (the one asked longest ago dropped past FLIGHTS_KEPT), counted and told. */
  function flightKnown(key, a, b, type, result) {
    const flight = result && result.ok ? Object.assign(result, { massKg: typeBody(type).massKg }) : null;
    if (flight) typed(flight.plan, stateOf(type));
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
   * The whole flight of a ferry from dock `from` to dock `to` by an aircraft of `type` ('beaver' | 'seaeagle'; the
   * Beaver when not known), planned with that type's planner and flown ahead of time in the background with its body
   * and its pilot's numbers (leg-flight-model.js): { s, rollS, airS, finalS, waterS, track, plan, massKg }, null (no
   * ferry can be planned, or its flight does not end moored at `to`: no captain flies it), or undefined: being worked
   * out (the event 'traffic:flight' tells when). The same for the same docks and type, whenever it is asked.
   */
  function ferryFlight(from, to, aircraftType) {
    const t = stateOf(aircraftType);
    const type = t.type;
    const a = dockRecord(from, t.cfg);
    const b = dockRecord(to, t.cfg);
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

  loadTable(stateOf(DEFAULT_TYPE));

  return {
    ferryFlight,
    ferryFlightPath,
    /** The whole flight's plan from its mooring, the engine started after waitS (below zero: it left that long ago). */
    ferryFlightMoored: (flight, waitS) => Object.assign({}, flight.plan, { waitS: waitS || 0 }),
    /** Where a whole flight is tS seconds after it began at the mooring (leg-track-model.js trackAt), written to out. */
    ferryFlightAt: (flight, tS, out) => trackAt(flight.track, tS, out),
    /** The flight of an aircraft put into the world where the whole flight is at tS: a plan, or null (no place then). */
    ferryFlightFrom: (flight, tS) => {
      const t = stateOf(flight.plan.type);
      return typed(flightFrom(flight.plan, trackAt(flight.track, tS), t.cfg), t);
    },
    planFerry,
    ferryRoute: (from, to, type) => {
      const t = stateOf(type);
      return plannerHere(t.type).route(dockRecord(from, t.cfg), dockRecord(to, t.cfg));
    },
    ferryRouteKm,
    ferryPath,
    planFerrySoon,
    ferryFrom: (plan, start) => typed(ferryFrom(plan, start, stateOf(plan.type).cfg), stateOf(plan.type)),
    ferryStats: () => {
      const tables = {};
      for (const t of types.values()) tables[t.type] = t.table ? t.table.version : null;
      const first = stateOf(DEFAULT_TYPE).table;
      return {
        worker: client.usingWorker(), pending: client.pending(), table: first ? first.version : null, tables,
        flights: {
          known: flights.size, flown: flightStats.flown, failed: flightStats.failed, ms: flightStats.ms, maxMs: flightStats.maxMs,
          fails: flightStats.fails.slice(),
        },
      };
    },
  };
}
