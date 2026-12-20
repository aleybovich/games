// Can the aircraft hit this, and is the aircraft in this vessel's way?
// Pure. The aircraft is a set of probe points turned by its attitude (a probe set: config AIRCRAFT for the
// standard airframe, probe-set-model.js for the one flown); a vessel
// is one or more solid boxes lying along its heading (vessel-model.js `solids`), a surfaced whale
// the middle of its body. A probe touches a box when it comes within the probe radius of it
// across the water and is no higher than the box's top plus that radius. Headings are radians
// clockwise from north; forward is (sin h, -cos h).
import { AIRCRAFT, GIVE_WAY, WHALE_HIT_HALF_LENGTH_SHARE, WHALE_SOLID_M } from './config.js';

/**
 * Does a circle at (px, pz) touch a box centred at (boxX, boxZ) that lies along headingRad
 * with the given half length and half beam?
 */
export function circleHitsBox(px, pz, radiusM, boxX, boxZ, headingRad, halfLengthM, halfBeamM) {
  const dx = px - boxX;
  const dz = pz - boxZ;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  const along = dx * sin - dz * cos;
  const across = dx * cos + dz * sin;
  const overAlong = Math.max(0, Math.abs(along) - halfLengthM);
  const overAcross = Math.max(0, Math.abs(across) - halfBeamM);
  return overAlong * overAlong + overAcross * overAcross < radiusM * radiusM;
}

/** Height of the aircraft's floats above the mean water level. aircraft: { x, y, z }. */
export function floatHeight(aircraft) {
  return aircraft.y - AIRCRAFT.floatDepthM;
}

/**
 * Room for the aircraft's probe points in world space: { set, count, x, y, z, lowestY }. set: the probe set
 * ({ probes, probeRadiusM, reachM, ... }; config AIRCRAFT unless given).
 */
export function createProbes(set = AIRCRAFT) {
  const count = set.probes.length;
  return { set, count, x: new Float64Array(count), y: new Float64Array(count), z: new Float64Array(count), lowestY: 0 };
}

/** Makes probes hold another probe set (the aircraft changed type); room is made anew only when the count differs. */
export function useProbeSet(probes, set) {
  if (probes.set === set) return probes;
  const count = set.probes.length;
  if (count !== probes.count) {
    probes.count = count;
    probes.x = new Float64Array(count);
    probes.y = new Float64Array(count);
    probes.z = new Float64Array(count);
  }
  probes.set = set;
  return probes;
}

/**
 * Writes where the aircraft's probe points are now into probes. aircraft: { x, y, z, q } with q
 * its attitude quaternion { x, y, z, w } (level, nose north, when q is missing).
 */
export function placeProbes(aircraft, probes) {
  const q = aircraft.q;
  const qx = q ? q.x : 0;
  const qy = q ? q.y : 0;
  const qz = q ? q.z : 0;
  const qw = q ? q.w : 1;
  probes.lowestY = Infinity;
  for (let i = 0; i < probes.count; i++) {
    const p = probes.set.probes[i];
    // v' = v + w t + q x t, with t = 2 (q x v)
    const tx = 2 * (qy * p[2] - qz * p[1]);
    const ty = 2 * (qz * p[0] - qx * p[2]);
    const tz = 2 * (qx * p[1] - qy * p[0]);
    probes.x[i] = aircraft.x + p[0] + qw * tx + (qy * tz - qz * ty);
    probes.y[i] = aircraft.y + p[1] + qw * ty + (qz * tx - qx * tz);
    probes.z[i] = aircraft.z + p[2] + qw * tz + (qx * ty - qy * tx);
    if (probes.y[i] < probes.lowestY) probes.lowestY = probes.y[i];
  }
  return probes;
}

/**
 * Does any probe touch a solid box? The box lies along headingRad round (x, z), its middle
 * aheadM toward the bow; it reaches from below the water to topM.
 * solid: { aheadM, halfLengthM, halfBeamM, topM }.
 */
export function probesHitSolid(probes, x, z, headingRad, solid) {
  const r = probes.set.probeRadiusM;
  if (probes.lowestY > solid.topM + r) return false;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  const midX = x + sin * solid.aheadM;
  const midZ = z - cos * solid.aheadM;
  for (let i = 0; i < probes.count; i++) {
    if (probes.y[i] > solid.topM + r) continue;
    const dx = probes.x[i] - midX;
    const dz = probes.z[i] - midZ;
    const overAlong = Math.max(0, Math.abs(dx * sin - dz * cos) - solid.halfLengthM);
    const overAcross = Math.max(0, Math.abs(dx * cos + dz * sin) - solid.halfBeamM);
    if (overAlong * overAlong + overAcross * overAcross < r * r) return true;
  }
  return false;
}

/**
 * Does the aircraft touch the vessel? probes: placed by placeProbes for this aircraft.
 * vessel: { x, z, heading, halfLengthM, halfBeamM, solids }.
 */
export function aircraftHitsVessel(aircraft, probes, vessel) {
  const near = circleHitsBox(aircraft.x, aircraft.z, probes.set.reachM, vessel.x, vessel.z, vessel.heading, vessel.halfLengthM, vessel.halfBeamM);
  if (!near) return false;
  for (let i = 0; i < vessel.solids.length; i++) {
    if (probesHitSolid(probes, vessel.x, vessel.z, vessel.heading, vessel.solids[i])) return true;
  }
  return false;
}

// the part of a whale that can be hit, rewritten for each test so nothing is allocated
const whaleSolid = { aheadM: 0, halfLengthM: 0, halfBeamM: 0, topM: 0 };

/**
 * pose: from whale-model.js (bodyX, bodyZ, heading, backY); config: HUMPBACK or ORCA. The part
 * of the body around its middle can be hit while the back is out of the water.
 */
export function aircraftHitsWhale(aircraft, probes, pose, config) {
  if (pose.backY < WHALE_SOLID_M) return false;
  whaleSolid.halfLengthM = config.lengthM * WHALE_HIT_HALF_LENGTH_SHARE;
  whaleSolid.halfBeamM = config.bodyRadiusM;
  whaleSolid.topM = pose.backY;
  const near = circleHitsBox(aircraft.x, aircraft.z, probes.set.reachM, pose.bodyX, pose.bodyZ, pose.heading, whaleSolid.halfLengthM, whaleSolid.halfBeamM);
  return near && probesHitSolid(probes, pose.bodyX, pose.bodyZ, pose.heading, whaleSolid);
}

/**
 * Is the point (px, pz) in the way of a vessel moving along travelHeadingRad? The box
 * starts at the vessel's middle and reaches its stopping distance plus a margin beyond the
 * bow; extraM widens it for something bigger than a point.
 * vessel: { x, z, speed, halfLengthM, halfBeamM, brakeMps2 }.
 */
export function isInTheWay(vessel, travelHeadingRad, px, pz, extraM) {
  const dx = px - vessel.x;
  const dz = pz - vessel.z;
  const sin = Math.sin(travelHeadingRad);
  const cos = Math.cos(travelHeadingRad);
  const ahead = dx * sin - dz * cos;
  if (ahead < 0) return false;
  const across = Math.abs(dx * cos + dz * sin);
  if (across > vessel.halfBeamM + GIVE_WAY.sideMarginM + extraM) return false;
  const stoppingM = (vessel.speed * vessel.speed) / (2 * vessel.brakeMps2);
  return ahead < vessel.halfLengthM + stoppingM + GIVE_WAY.aheadMarginM + extraM;
}

/** Is the aircraft low enough over the water for vessels to give way to it? */
export function aircraftIsOnTheWater(aircraft) {
  return floatHeight(aircraft) < GIVE_WAY.maxFloatHeightM;
}
