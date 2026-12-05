// Questions about the terrain, asked of a height function `heightAt(x, z)` in metres
// (negative = sea bed, sea level = 0). Pure: tests pass in a made-up height function.
import { TWO_PI, headingVector } from './geometry.js';

/** Deep enough to land, taxi and float without touching the bottom. */
export const DEEP_WATER_M = -3;
/** Ground at or above this is dry land for a floatplane (the beach starts here). */
export const LAND_M = -0.5;

export function isDeepWater(heightAt, x, z) {
  return heightAt(x, z) < DEEP_WATER_M;
}

export function isLand(heightAt, x, z) {
  return heightAt(x, z) > LAND_M;
}

/**
 * Walks from (x, z) along `heading` in steps of stepM and returns the distance at which
 * land starts, or Infinity when there is none within maxM.
 */
export function distanceToLand(heightAt, x, z, heading, stepM, maxM) {
  const dir = headingVector(heading);
  for (let d = stepM; d <= maxM; d += stepM) {
    if (isLand(heightAt, x + dir.x * d, z + dir.z * d)) return d;
  }
  return Infinity;
}

/** Same walk, the other way round: distance from a land point to deep water. */
export function distanceToWater(heightAt, x, z, heading, stepM, maxM) {
  const dir = headingVector(heading);
  for (let d = stepM; d <= maxM; d += stepM) {
    if (isDeepWater(heightAt, x + dir.x * d, z + dir.z * d)) return d;
  }
  return Infinity;
}

/** Is every point on a circle of `radiusM` around (x, z), and the centre, deep water? */
export function isClearWater(heightAt, x, z, radiusM, spokes) {
  if (!isDeepWater(heightAt, x, z)) return false;
  for (let k = 0; k < spokes; k++) {
    const dir = headingVector((k / spokes) * TWO_PI);
    if (!isDeepWater(heightAt, x + dir.x * radiusM, z + dir.z * radiusM)) return false;
  }
  return true;
}

/**
 * Is there deep water all along a straight lane? The lane starts at (x, z), runs lengthM
 * along `heading` and is 2 * halfWidthM wide; it is sampled every stepM.
 */
export function isWaterLane(heightAt, x, z, heading, lengthM, halfWidthM, stepM) {
  const dir = headingVector(heading);
  for (let d = 0; d <= lengthM; d += stepM) {
    const cx = x + dir.x * d;
    const cz = z + dir.z * d;
    if (!isDeepWater(heightAt, cx, cz)) return false;
    if (!isDeepWater(heightAt, cx - dir.z * halfWidthM, cz + dir.x * halfWidthM)) return false;
    if (!isDeepWater(heightAt, cx + dir.z * halfWidthM, cz - dir.x * halfWidthM)) return false;
  }
  return true;
}

/** The first heading (of `count` evenly spaced ones, starting at firstHeading) with a water lane, or null. */
export function findWaterLane(heightAt, x, z, firstHeading, count, lengthM, halfWidthM, stepM) {
  for (let k = 0; k < count; k++) {
    const heading = firstHeading + (k / count) * TWO_PI;
    if (isWaterLane(heightAt, x, z, heading, lengthM, halfWidthM, stepM)) return heading;
  }
  return null;
}

const SUMMIT_SPOKES = 8;

function highestNeighbour(heightAt, point, stepM) {
  let best = point;
  for (let k = 0; k < SUMMIT_SPOKES; k++) {
    const dir = headingVector((k / SUMMIT_SPOKES) * TWO_PI);
    const x = point.x + dir.x * stepM;
    const z = point.z + dir.z * stepM;
    const y = heightAt(x, z);
    if (y > best.y) best = { x, z, y };
  }
  return best;
}

/** Walks uphill from (x, z), stepM at a time, until no neighbour is higher; returns the top { x, z, y }. */
export function climbToSummit(heightAt, x, z, stepM, maxSteps) {
  let top = { x, z, y: heightAt(x, z) };
  for (let step = 0; step < maxSteps; step++) {
    const higher = highestNeighbour(heightAt, top, stepM);
    if (higher.y <= top.y) break;
    top = higher;
  }
  return top;
}

/** Highest ground (never below sea level) on the straight line between two points, sampled every stepM. */
export function maxGroundBetween(heightAt, from, to, stepM) {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.max(1, Math.ceil(length / stepM));
  let highest = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ground = heightAt(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
    if (ground > highest) highest = ground;
  }
  return highest;
}

/**
 * Can an eye at `from` { x, y, z } see the point `to` { x, y, z }? The terrain between
 * them is sampled every stepM; the sea surface never blocks the view.
 */
export function hasLineOfSight(heightAt, from, to, stepM) {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.max(1, Math.ceil(length / stepM));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const rayY = from.y + (to.y - from.y) * t;
    const ground = heightAt(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
    if (ground > rayY) return false;
  }
  return true;
}

const LANDING_RINGS = 3;
const LANDING_BEARINGS = 8;

function landingSpotAt(heightAt, x, z, spec, firstHeading) {
  if (!isClearWater(heightAt, x, z, spec.clearRadiusM, LANDING_BEARINGS)) return null;
  const heading = findWaterLane(heightAt, x, z, firstHeading, spec.headings, spec.laneM, spec.laneHalfWidthM, spec.laneStepM);
  return heading === null ? null : { x, z, heading };
}

/**
 * A place to land at or near `centre`: a clear circle of deep water with a straight lane
 * of deep water leading out of it. Looks at the centre first, then on rings out to
 * spec.searchM. Returns { x, z, heading } (heading of the lane, radians) or null.
 * spec: { searchM, clearRadiusM, laneM, laneHalfWidthM, laneStepM, headings }
 */
export function findLandingWater(heightAt, centre, spec, firstHeading = 0) {
  const atCentre = landingSpotAt(heightAt, centre.x, centre.z, spec, firstHeading);
  if (atCentre) return atCentre;
  for (let ring = 1; ring <= LANDING_RINGS; ring++) {
    const radius = (spec.searchM * ring) / LANDING_RINGS;
    for (let k = 0; k < LANDING_BEARINGS; k++) {
      const dir = headingVector(firstHeading + (k / LANDING_BEARINGS) * TWO_PI);
      const spot = landingSpotAt(heightAt, centre.x + dir.x * radius, centre.z + dir.z * radius, spec, firstHeading);
      if (spot) return spot;
    }
  }
  return null;
}
