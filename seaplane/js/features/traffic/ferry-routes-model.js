// What is known of the routes Coast Air can fly (docs/ARCHITECTURE.md 4.26): the table built once for the docks near
// home (tools/gen-ferry-routes.mjs, ferry-routes.json), and the routes of the docks beyond it, worked out in the
// background (a Web Worker) and saved. Pure: no storage, no fetch, no worker.
//
// A route is known as its km (the ferry's cruise, rounded to the table's decimals), or null (no ferry can fly it), or
// undefined (not known yet).

const KEY_JOIN = '>';
/** The decimals of a route's km, the same however it was worked out (the table's KM_DECIMALS). */
export const KM_DECIMALS = 2;

/** A route's km as kept (the table's rounding). */
export function routeKm(km) {
  const f = 10 ** KM_DECIMALS;
  return Math.round(km * f) / f;
}

/** The key of the route from dock id a to dock id b. */
export function routeKey(aId, bId) {
  return aId + KEY_JOIN + bId;
}

/**
 * The shipped table (ferry-routes.json: { v, version, minM, maxM, docks: [ids], routes: { id: 'index:km ...' } }) made
 * ready to ask: { version, minM, maxM, index (id -> its place), routes (id -> its line, read when first asked), read
 * (id -> Map of to id -> km) }. A table of no use (missing, damaged): null.
 */
export function readRouteTable(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.docks) || !json.routes || typeof json.version !== 'string') return null;
  const index = new Map();
  json.docks.forEach((id, i) => index.set(String(id), i));
  return { version: json.version, minM: json.minM, maxM: json.maxM, ids: json.docks.map(String), index, routes: json.routes, read: new Map() };
}

/** The routes from dock id `from` in the table: Map of to id -> km (its line read once). */
function routesFrom(table, fromId) {
  let out = table.read.get(fromId);
  if (out) return out;
  out = new Map();
  const line = table.routes[fromId];
  if (typeof line === 'string' && line) {
    for (const entry of line.split(' ')) {
      const [j, km] = entry.split(':');
      const toId = table.ids[Number(j)];
      if (toId !== undefined && Number.isFinite(Number(km))) out.set(toId, Number(km));
    }
  }
  table.read.set(fromId, out);
  return out;
}

/**
 * The route from dock id a to dock id b as the table has it: its km, null (both docks are in the table: no ferry flies
 * it), or undefined (a dock not in the table, or no table: the table does not say).
 */
export function tableRoute(table, aId, bId) {
  if (!table || !table.index.has(aId) || !table.index.has(bId)) return undefined;
  const km = routesFrom(table, aId).get(bId);
  return km === undefined ? null : km;
}

/** The routes worked out in the background and saved ({ v, version, routes: { key: km | null } }) for this table
 *  version: a Map of key -> km | null (empty when saved for another version, or damaged). */
export function restoreRoutes(saved, version) {
  const out = new Map();
  if (!saved || typeof saved !== 'object' || saved.v !== 1 || saved.version !== version || !saved.routes) return out;
  for (const [key, km] of Object.entries(saved.routes)) {
    if (km === null || Number.isFinite(km)) out.set(key, km);
  }
  return out;
}

/** The routes worked out in the background, to be saved: { v, version, routes }. */
export function serializeRoutes(known, version) {
  const routes = {};
  for (const [key, km] of known) routes[key] = km;
  return { v: 1, version, routes };
}
