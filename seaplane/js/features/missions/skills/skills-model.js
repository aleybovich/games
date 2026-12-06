// What the missions know, asked for another feature's jobs (the work mode's skill jobs, PLAN 1.2 row WF): sights
// along a route (the scenic flight's sight finder), a pickup on open water (the rescue's boat finder), the short
// lakes around a place (the short lake's survey and departure check), and "stopped there". Offered through the
// 'missions' service (skills-service.js), never imported by another feature. Pure: works on any height function.
import { RESCUE, SCENIC, SHORTLAKE, SKILLS } from '../config.js';
import { distance2d, headingBetween, offsetPoint, randomPointInRing } from '../shared/geometry.js';
import { uniquePlaceName } from '../shared/names.js';
import { isStoppedNear } from '../shared/stop-model.js';
import { planTour } from '../scenic/sights-model.js';
import { probeBoat } from '../rescue/search-model.js';
import { createAir } from '../shortlake/departure-model.js';
import { buoyPoint, planLakes, surveyLakes } from '../shortlake/lake-model.js';

const HALF = 0.5;

/* ---- scenic: sights along a route ---- */

function midpoint(from, to) {
  return { x: (from.x + to.x) * HALF, z: (from.z + to.z) * HALF };
}

/** How far along the route from -> to a point lies: 0 at `from`, 1 at `to` (beyond either end outside 0..1). */
export function shareAlong(from, to, point) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length2 = dx * dx + dz * dz;
  if (!length2) return 0;
  return ((point.x - from.x) * dx + (point.z - from.z) * dz) / length2;
}

/** The points in the order a flight from `from` to `to` passes them (a new array). */
export function orderAlongRoute(from, to, points) {
  return points
    .map(point => ({ point, share: shareAlong(from, to, point) }))
    .sort((a, b) => a.share - b.share)
    .map(entry => entry.point);
}

/** A sight right by either end of the route would be seen at the dock: not a sight for this route. */
export function isClearOfEnds(from, to, point, cfg = SKILLS) {
  return distance2d(from, point) >= cfg.SIGHT_END_CLEAR_M && distance2d(to, point) >= cfg.SIGHT_END_CLEAR_M;
}

/** The scenic flight's search settings for a ring of radiusM round the middle of a route. */
function sightSearch(radiusM, cfg) {
  return Object.assign({}, SCENIC, {
    SEARCH_MIN_M: 0,
    SEARCH_MAX_M: radiusM,
    SIGHT_COUNT: cfg.SIGHT_COUNT,
    SIGHT_COUNT_MIN: cfg.SIGHT_COUNT_MIN,
    PROBES_PER_KIND: cfg.SIGHT_PROBES_PER_KIND,
  });
}

/** For terrain with nothing to name near the route: plain viewpoints beside it, alternately left and right. */
export function routeViewpoints(heightAt, from, to, rand, cfg = SKILLS) {
  const heading = headingBetween(from, to);
  const names = [];
  return cfg.VIEWPOINT_SHARES.map((share, index) => {
    const onRoute = { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share };
    const side = heading + (index % 2 ? -1 : 1) * Math.PI * HALF;
    const point = offsetPoint(onRoute, side, cfg.VIEWPOINT_SIDE_M);
    const name = uniquePlaceName('cove', rand, names);
    names.push(name);
    return { kind: 'view', name, x: point.x, y: Math.max(0, heightAt(point.x, point.z)), z: point.z };
  });
}

/**
 * Two or three named sights (a peak, a narrow fjord, an island, a sea cliff: the scenic flight's finder) near
 * the route from `from` to `to`, in the order a flight along it passes them: [{ kind, name, x, y, z }]. Never
 * empty: plain viewpoints beside the route where the terrain offers nothing.
 */
export function planSightsAlong(heightAt, from, to, rand, cfg = SKILLS) {
  const radiusM = Math.max(cfg.SIGHT_SEARCH_MIN_RADIUS_M, distance2d(from, to) * HALF + cfg.SIGHT_ROUTE_MARGIN_M);
  const found = planTour(heightAt, midpoint(from, to), rand, sightSearch(radiusM, cfg)).filter(sight => isClearOfEnds(from, to, sight, cfg));
  const sights = found.length >= cfg.SIGHT_COUNT_MIN ? found : routeViewpoints(heightAt, from, to, rand, cfg);
  return orderAlongRoute(from, to, sights);
}

/* ---- rescue: a pickup on open water ---- */

/**
 * Somebody adrift on open water near `centre`, with room to land beside them and a straight taxi to them (the
 * rescue's boat finder): { x, z, landing: { x, z, heading } }, or null when the water around offers nothing.
 */
export function planPickupNear(heightAt, centre, rand, cfg = SKILLS) {
  for (const radiusM of [cfg.PICKUP_SEARCH_M, cfg.PICKUP_WIDE_SEARCH_M]) {
    for (let probe = 0; probe < cfg.PICKUP_PROBES; probe++) {
      const boat = probeBoat(heightAt, randomPointInRing(centre, 0, radiusM, rand), RESCUE);
      if (boat) return { x: boat.x, z: boat.z, landing: boat.landing };
    }
  }
  return null;
}

/** Stopped alongside a pickup (the rescue's rule). plane: { onWater, groundSpeed, pos }. */
export function isAtPickupSpot(plane, spot) {
  return isStoppedNear(plane, spot, RESCUE.PICKUP_RADIUS_M);
}

/* ---- short lakes ---- */

const SEED_MULTIPLIER = 0x9e3779b1;
const SEED_MIX = 0x85ebca6b;
const UINT = 4294967296;

/** A repeatable random series for a place: the same lake always gets the same name. */
export function placeRandom(x, z) {
  let state = (Math.imul(Math.round(x), SEED_MULTIPLIER) ^ Math.imul(Math.round(z), SEED_MIX)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT;
  };
}

/** The short lake's settings for a ring around another place. */
function lakeSearch(cfg) {
  return Object.assign({}, SHORTLAKE, { SEARCH_MIN_M: cfg.LAKE_SEARCH_MIN_M, SEARCH_MAX_M: cfg.LAKE_SEARCH_MAX_M });
}

/** A planned pond as a place to fly to: its buoy at the start of the best take-off run, a lake's name and an id. */
function shortLakeOf(pond, taken) {
  const buoy = buoyPoint(pond);
  const name = uniquePlaceName('lake', placeRandom(pond.x, pond.z), taken);
  taken.push(name);
  return {
    id: 'lake:' + Math.round(pond.x) + ',' + Math.round(pond.z),
    name,
    x: buoy.x,
    z: buoy.z,
    lake: { x: pond.x, z: pond.z },
    lengthM: pond.lengthM,
    runHeading: pond.run.heading,
  };
}

/**
 * The short lakes around `centre` (the short lake's survey; each one is sure to let an aircraft of
 * LAKE_PLAN_MASS_KG with a load out over its rim): [{ id, name, x, z (the buoy, where a take-off run starts),
 * lake: { x, z }, lengthM, runHeading }]. Deterministic: the same terrain and centre, the same list.
 */
export function findShortLakes(heightAt, centre, cfg = SKILLS) {
  const search = lakeSearch(cfg);
  const groups = surveyLakes(heightAt, centre, search);
  const ponds = planLakes(heightAt, groups, cfg.LAKE_PLAN_MASS_KG, createAir(() => SHORTLAKE.FALLBACK_RUN_M), search);
  const taken = [];
  return ponds.map(pond => shortLakeOf(pond, taken));
}

/** Stopped at a short lake's buoy (the short lake's rule). plane: { onWater, groundSpeed, pos }. */
export function isAtLakeStop(plane, spot) {
  return isStoppedNear(plane, spot, SHORTLAKE.PICKUP_RADIUS_M);
}
