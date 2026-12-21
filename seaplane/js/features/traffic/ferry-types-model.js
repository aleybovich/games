// The routes Coast Air can fly, by aircraft type (docs/ARCHITECTURE.md 4.26, "Routes per type"): each type has a table
// of its own shipped with the game (the Beaver's ferry-routes.json, another type's ferry-routes-<type>.json, built by
// tools/gen-ferry-routes.mjs --type) and its own routes worked out in the background and saved. Pure: no storage, no
// fetch.
//
// A type's planner (createTypePlanner) is the ferry planner with the type's numbers (type-config.js). The Beaver's is
// that planner itself. Another type flies neither to nor from a dock that has no mooring spot off its berth (ferry-
// docks-model.js mooringSpot: at a dock with no such spot a ferry lies at the berth point itself, and a longer type
// put there lies in the dock): no way, the same every time it is asked.
import { mooringSpot } from './ferry-docks-model.js';
import { createFerryPlanner } from './ferry-model.js';
import { restoreRoutes, serializeRoutes } from './ferry-routes-model.js';
import { DEFAULT_TYPE, typeConfig, typeId } from './type-config.js';

/** Does a dock (a ferry's record) take an aircraft of `type`? Every dock takes the Beaver. */
export function dockTakesType(heightAt, dock, type) {
  const id = typeId(type);
  return id === DEFAULT_TYPE || !mooringSpot(heightAt, dock, typeConfig(id)).atBerth;
}

/**
 * The ferry planner of an aircraft type over one terrain (ferry-model.js createFerryPlanner's { plan, route }, with
 * the type's numbers): no flight and no route where one of the two docks does not take the type.
 */
export function createTypePlanner(heightAt, type) {
  const id = typeId(type);
  const planner = createFerryPlanner(heightAt, typeConfig(id));
  if (id === DEFAULT_TYPE) return planner;
  const takes = new Map();
  const taken = dock => {
    if (!takes.has(dock.id)) takes.set(dock.id, dockTakesType(heightAt, dock, id));
    return takes.get(dock.id);
  };
  return {
    plan: (from, to, start, wind) => (taken(from) && taken(to) ? planner.plan(from, to, start, wind) : null),
    route: (from, to) => (taken(from) && taken(to) ? planner.route(from, to) : null),
  };
}

/** The file of a type's route table, beside this file. */
export function tableFileOf(type) {
  return type === DEFAULT_TYPE ? 'ferry-routes.json' : 'ferry-routes-' + type + '.json';
}

function typesOf(saved) {
  return saved && typeof saved === 'object' && saved.types && typeof saved.types === 'object' ? saved.types : {};
}

/**
 * A type's routes worked out in the background, out of what is saved ({ v, version, routes } for the Beaver, as before
 * types, and `types: { <type>: { v, version, routes } }` for the others) for its table's version: a Map of key -> km |
 * null (ferry-routes-model.js restoreRoutes: empty when saved for another version, or damaged).
 */
export function restoreTypeRoutes(saved, type, version) {
  return restoreRoutes(type === DEFAULT_TYPE ? saved : typesOf(saved)[type], version);
}

/**
 * What to save after a type's routes changed: `saved` (what is saved now; the other types' routes are kept as they
 * are) with this type's `known` routes for its table's `version`.
 */
export function saveTypeRoutes(saved, type, known, version) {
  const own = serializeRoutes(known, version);
  const others = Object.assign({}, typesOf(saved));
  if (type === DEFAULT_TYPE) return Object.keys(others).length ? Object.assign(own, { types: others }) : own;
  const base = saved && typeof saved === 'object' && saved.v === 1 && saved.routes ? saved : serializeRoutes(new Map(), '');
  others[type] = own;
  return { v: base.v, version: base.version, routes: base.routes, types: others };
}
