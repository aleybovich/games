// "Stopped there": the aircraft at rest on the water close to a spot. The rule of every mission that ends or
// loads at a spot on the water (the rescue pickup, the short lake's buoy) and of the work mode's skill jobs
// (through the missions service). Pure.
import { COMMON } from '../config.js';
import { distance2d } from './geometry.js';

/**
 * Is the aircraft afloat, slower than a crawl and within radiusM of the spot? plane: { onWater, groundSpeed,
 * pos: { x, z } } (the core's plane will do); spot: { x, z }.
 */
export function isStoppedNear(plane, spot, radiusM, cfg = COMMON) {
  if (!plane.onWater || plane.groundSpeed >= cfg.STOPPED_MS) return false;
  return distance2d(plane.pos, spot) <= radiusM;
}
