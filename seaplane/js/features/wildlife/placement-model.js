// Where things may be: open-water tests, boat and ferry routes, bird homes.
// Pure: every function takes the terrain as heightAt(x, z) -> metres (negative = sea bed).
// World axes: +x east, -z north. Bearings are radians clockwise from north.
import {
  BIRD_GROUND_CLEARANCE_M,
  BOAT_CLEAR_M,
  BOAT_MIN_DEPTH_M,
  BOAT_ROUTE_LEG_M,
  BOAT_ROUTE_MAX_LEGS,
  BOAT_ROUTE_TURNS_RAD,
  FERRY_BEARING_TRIES,
  FERRY_MARCH_MAX_M,
  FERRY_MARCH_STEP_M,
  FERRY_MIN_DEPTH_M,
  FERRY_ROUTE_MIN_M,
  FERRY_SIDE_CLEAR_M,
  FERRY_SIDE_STEP_M,
  FERRY_TERMINAL_BACKOFF_M,
  HOME_CLEAR_RADIUS_M,
  INNER_RING_FROM_M,
  SHORE_DEPTH_M,
  SHORE_RAY_STEP_M,
  SHORE_RAY_STEPS,
  TAKEOFF_LANE,
} from './config.js';

const RING_POINTS = 8;
const RING_X = [];
const RING_Z = [];
for (let i = 0; i < RING_POINTS; i++) {
  const angle = (i / RING_POINTS) * Math.PI * 2;
  RING_X.push(Math.cos(angle));
  RING_Z.push(Math.sin(angle));
}

/** East component of a unit vector on a bearing. */
export function bearingX(bearingRad) {
  return Math.sin(bearingRad);
}

/** South (+z) component of a unit vector on a bearing. */
export function bearingZ(bearingRad) {
  return -Math.cos(bearingRad);
}

function ringIsWater(heightAt, x, z, radiusM) {
  for (let i = 0; i < RING_POINTS; i++) {
    if (heightAt(x + RING_X[i] * radiusM, z + RING_Z[i] * radiusM) > -SHORE_DEPTH_M) return false;
  }
  return true;
}

/** Is the water at least minDepthM deep here, with no shore within clearM? */
export function isOpenWater(heightAt, x, z, minDepthM, clearM) {
  if (heightAt(x, z) > -minDepthM) return false;
  if (!ringIsWater(heightAt, x, z, clearM)) return false;
  if (clearM > INNER_RING_FROM_M) return ringIsWater(heightAt, x, z, clearM / 2);
  return true;
}

/** Is the water at least minDepthM deep all round a circle (sampled at `points` places)? */
export function isRingDeep(heightAt, x, z, radiusM, minDepthM, points) {
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2;
    if (heightAt(x + Math.cos(angle) * radiusM, z + Math.sin(angle) * radiusM) > -minDepthM) return false;
  }
  return true;
}

/**
 * The circles kept free of anything that can be hit around home { x, z, heading } (heading in
 * radians, as sim.world.home has it): the home circle and the take-off lane ahead of it.
 */
export function homeKeepOut(home) {
  const circles = [{ x: home.x, z: home.z, radiusM: HOME_CLEAR_RADIUS_M }];
  const aheadX = bearingX(home.heading || 0);
  const aheadZ = bearingZ(home.heading || 0);
  for (let d = TAKEOFF_LANE.stepM; d <= TAKEOFF_LANE.lengthM; d += TAKEOFF_LANE.stepM) {
    circles.push({ x: home.x + aheadX * d, z: home.z + aheadZ * d, radiusM: TAKEOFF_LANE.radiusM });
  }
  return circles;
}

/** Is the point inside one of the circles { x, z, radiusM }, or within marginM of one? */
export function insideKeepOut(x, z, keepOut, marginM = 0) {
  for (let i = 0; i < keepOut.length; i++) {
    const zone = keepOut[i];
    if (Math.hypot(x - zone.x, z - zone.z) < zone.radiusM + marginM) return true;
  }
  return false;
}

/** Does the straight line from a to b pass through one of the keep-out circles? */
export function segmentCrossesKeepOut(ax, az, bx, bz, keepOut) {
  for (let i = 0; i < keepOut.length; i++) {
    const zone = keepOut[i];
    if (distanceToSegment(zone.x, zone.z, ax, az, bx, bz) < zone.radiusM) return true;
  }
  return false;
}

/** Shortest distance from point p to the segment a-b. */
export function distanceToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  let t = lengthSq > 0 ? ((px - ax) * dx + (pz - az) * dz) / lengthSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/**
 * A random point of the square area { x0, z0, sizeM } that passes accept(x, z), or null
 * after `tries` attempts.
 */
export function findInArea(rand, area, tries, accept) {
  for (let i = 0; i < tries; i++) {
    const x = area.x0 + rand() * area.sizeM;
    const z = area.z0 + rand() * area.sizeM;
    if (accept(x, z)) return { x, z };
  }
  return null;
}

/**
 * Open water in the area, outside the keep-out circles (and marginM away from them).
 * options: { tries, minDepthM, clearM, keepOut, marginM }. Returns { x, z } or null.
 */
export function findOpenWater(heightAt, rand, area, options) {
  return findInArea(rand, area, options.tries, (x, z) => {
    if (insideKeepOut(x, z, options.keepOut, options.marginM)) return false;
    return isOpenWater(heightAt, x, z, options.minDepthM, options.clearM);
  });
}

function boatCanReach(heightAt, fromX, fromZ, toX, toZ, keepOut) {
  if (segmentCrossesKeepOut(fromX, fromZ, toX, toZ, keepOut)) return false;
  if (heightAt((fromX + toX) / 2, (fromZ + toZ) / 2) > -BOAT_MIN_DEPTH_M) return false;
  return isOpenWater(heightAt, toX, toZ, BOAT_MIN_DEPTH_M, BOAT_CLEAR_M);
}

/**
 * A fishing boat's route from a start point in open water: legs of BOAT_ROUTE_LEG_M that keep
 * going straight where they can and bend away where the shore is in the way, so the boat ends
 * up working along the coast. Returns [x0, z0, x1, z1, ...] with at least two points, or null.
 */
export function planBoatRoute(heightAt, rand, start, keepOut) {
  const points = [start.x, start.z];
  let bearing = rand() * Math.PI * 2;
  let x = start.x;
  let z = start.z;
  for (let leg = 0; leg < BOAT_ROUTE_MAX_LEGS; leg++) {
    let advanced = false;
    for (let i = 0; i < BOAT_ROUTE_TURNS_RAD.length && !advanced; i++) {
      const tryBearing = bearing + BOAT_ROUTE_TURNS_RAD[i];
      const nextX = x + bearingX(tryBearing) * BOAT_ROUTE_LEG_M;
      const nextZ = z + bearingZ(tryBearing) * BOAT_ROUTE_LEG_M;
      if (!boatCanReach(heightAt, x, z, nextX, nextZ, keepOut)) continue;
      points.push(nextX, nextZ);
      x = nextX;
      z = nextZ;
      bearing = tryBearing;
      advanced = true;
    }
    if (!advanced) break;
  }
  return points.length >= 4 ? points : null;
}

/** Distance marched from the anchor along a bearing until the water gets shallow; -1 when no shore was met. */
function marchToShallows(heightAt, anchor, bearingRad) {
  const dx = bearingX(bearingRad);
  const dz = bearingZ(bearingRad);
  for (let d = FERRY_MARCH_STEP_M; d <= FERRY_MARCH_MAX_M; d += FERRY_MARCH_STEP_M) {
    if (heightAt(anchor.x + dx * d, anchor.z + dz * d) > -FERRY_MIN_DEPTH_M) return d;
  }
  return -1;
}

function ferrySidesAreDeep(heightAt, route) {
  const sideX = -route.uz * FERRY_SIDE_CLEAR_M;
  const sideZ = route.ux * FERRY_SIDE_CLEAR_M;
  const steps = Math.ceil(route.lengthM / FERRY_SIDE_STEP_M);
  for (let i = 0; i <= steps; i++) {
    const s = (i / steps) * route.lengthM;
    const x = route.ax + route.ux * s;
    const z = route.az + route.uz * s;
    if (heightAt(x + sideX, z + sideZ) > -FERRY_MIN_DEPTH_M) return false;
    if (heightAt(x - sideX, z - sideZ) > -FERRY_MIN_DEPTH_M) return false;
  }
  return true;
}

function ferryRouteOnBearing(heightAt, anchor, bearingRad, keepOut) {
  const ahead = marchToShallows(heightAt, anchor, bearingRad);
  if (ahead < 0) return null;
  const behind = marchToShallows(heightAt, anchor, bearingRad + Math.PI);
  if (behind < 0) return null;
  const lengthM = ahead + behind - 2 * FERRY_TERMINAL_BACKOFF_M;
  if (lengthM < FERRY_ROUTE_MIN_M) return null;
  const ux = bearingX(bearingRad);
  const uz = bearingZ(bearingRad);
  const startD = -(behind - FERRY_TERMINAL_BACKOFF_M);
  const route = {
    ax: anchor.x + ux * startD,
    az: anchor.z + uz * startD,
    bx: anchor.x + ux * (startD + lengthM),
    bz: anchor.z + uz * (startD + lengthM),
    ux,
    uz,
    lengthM,
    bearingRad,
  };
  if (segmentCrossesKeepOut(route.ax, route.az, route.bx, route.bz, keepOut)) return null;
  return ferrySidesAreDeep(heightAt, route) ? route : null;
}

/**
 * A ferry crossing through the anchor (a point in open water): a straight line that meets
 * shallow water in both directions, stops FERRY_TERMINAL_BACKOFF_M short of it at each end
 * and has deep water on both sides all the way. Returns
 * { ax, az, bx, bz, ux, uz, lengthM, bearingRad } (u = unit vector from a to b) or null.
 */
export function planFerryRoute(heightAt, rand, anchor, keepOut) {
  for (let i = 0; i < FERRY_BEARING_TRIES; i++) {
    const route = ferryRouteOnBearing(heightAt, anchor, rand() * Math.PI, keepOut);
    if (route) return route;
  }
  return null;
}

/**
 * Lowest safe flying height for birds that circle within radiusM of a point: the highest
 * ground (or the sea) under the centre and four points of the circle, plus a clearance.
 */
export function birdFloorHeight(heightAt, x, z, radiusM) {
  let highest = Math.max(0, heightAt(x, z));
  for (let i = 0; i < RING_POINTS; i += 2) {
    highest = Math.max(highest, heightAt(x + RING_X[i] * radiusM, z + RING_Z[i] * radiusM));
  }
  return highest + BIRD_GROUND_CLEARANCE_M;
}

/**
 * A point on the water just off a shoreline: rays from random points of the area are walked
 * until they cross between land and water. Returns { x, z } (the water side) or null.
 */
export function findShoreline(heightAt, rand, area, tries) {
  for (let i = 0; i < tries; i++) {
    const bearing = rand() * Math.PI * 2;
    const dx = bearingX(bearing) * SHORE_RAY_STEP_M;
    const dz = bearingZ(bearing) * SHORE_RAY_STEP_M;
    let x = area.x0 + rand() * area.sizeM;
    let z = area.z0 + rand() * area.sizeM;
    let wasWater = heightAt(x, z) < -SHORE_DEPTH_M;
    for (let step = 0; step < SHORE_RAY_STEPS; step++) {
      const nextX = x + dx;
      const nextZ = z + dz;
      const isWater = heightAt(nextX, nextZ) < -SHORE_DEPTH_M;
      if (isWater !== wasWater) return isWater ? { x: nextX, z: nextZ } : { x, z };
      x = nextX;
      z = nextZ;
      wasWater = isWater;
    }
  }
  return null;
}
