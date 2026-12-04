// Straight water at a site that has no cabin record (home): the longest run of usable water through a
// point along one heading, both ways, by the cabin rule's own measure (sea bed at least 1.5 m down,
// ARCHITECTURE 4.7). Pure: the terrain is passed in as heightAt(x, z).
import { WATER_DEPTH_M, WATER_MAX_M, WATER_STEP_M } from './config.js';

const DEG_TO_RAD = Math.PI / 180;

/** Metres of usable water from (x, z) along (dirX, dirZ), at most WATER_MAX_M. */
function waterAlong(heightAt, x, z, dirX, dirZ) {
  const steps = Math.round(WATER_MAX_M / WATER_STEP_M);
  for (let i = 1; i <= steps; i++) {
    if (heightAt(x + dirX * i * WATER_STEP_M, z + dirZ * i * WATER_STEP_M) > -WATER_DEPTH_M) return (i - 1) * WATER_STEP_M;
  }
  return WATER_MAX_M;
}

/**
 * The straight water through (x, z) on `headingDeg` (0 north = -z, 90 east = +x), ahead plus behind:
 * { waterM, waterHeadingDeg }, the same shape a cabin's dock carries (from runwayM, runwayHeadingDeg).
 */
export function straightWater(heightAt, x, z, headingDeg) {
  const dirX = Math.sin(headingDeg * DEG_TO_RAD);
  const dirZ = -Math.cos(headingDeg * DEG_TO_RAD);
  const waterM = waterAlong(heightAt, x, z, dirX, dirZ) + waterAlong(heightAt, x, z, -dirX, -dirZ);
  return { waterM, waterHeadingDeg: headingDeg };
}
