// The traffic's ferries for the work game's company (docs/ARCHITECTURE.md 4.18.4, 4.26), wired to the sim: the
// planner on the page (for tests and tools, and where no worker runs), the planner's worker (ferry-client.js), the
// table of the routes near home shipped with the game (ferry-routes.json, tools/gen-ferry-routes.mjs) and the routes
// beyond it worked out in the background and saved under the table's version. Wiring only: the rules are
// ferry-model.js, ferry-routes-model.js and ferry-jobs-model.js.
import { createFerryPlanner, ferryFrom, homeDockRecord } from './ferry-model.js';
import { createFerryClient } from './ferry-client.js';
import { readRouteTable, restoreRoutes, routeKey, routeKm, serializeRoutes, tableRoute } from './ferry-routes-model.js';

const STORE_KEY = 'traffic';
const TABLE_URL = new URL('./ferry-routes.json', import.meta.url);
const WORKER_URL = new URL('./ferry-worker.js', import.meta.url);
/** The event told when a route becomes known (the table loaded, or one worked out in the background). */
const ROUTE_EVENT = 'traffic:route';

/** A worker for the planner, where this browser runs module workers; else null. */
function startWorker() {
  if (typeof Worker !== 'function') return null;
  return new Worker(WORKER_URL, { type: 'module' });
}

/**
 * sim: the API; cfg: the traffic's config. -> the ferry parts of the 'traffic' service: { planFerry, ferryRoute,
 * ferryRouteKm, ferryPath, planFerrySoon, ferryFrom, ferryStats }.
 */
export function createFerries(sim, cfg) {
  const windNow = { x: 0, y: 0, z: 0 };
  let planner = null;
  const plannerHere = () => {
    if (!planner) planner = createFerryPlanner(sim.world.heightAt, cfg);
    return planner;
  };
  const client = createFerryClient({
    startWorker, terrainSource: () => sim.world.terrainSource(), planHere: plannerHere, roundKm: routeKm,
  });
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

  loadTable();

  return {
    planFerry,
    ferryRoute: (from, to) => plannerHere().route(dockRecord(from), dockRecord(to)),
    ferryRouteKm,
    ferryPath,
    planFerrySoon,
    ferryFrom: (plan, start) => ferryFrom(plan, start, cfg),
    ferryStats: () => ({ worker: client.usingWorker(), pending: client.pending(), table: table ? table.version : null }),
  };
}
