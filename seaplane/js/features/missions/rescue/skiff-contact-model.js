// Search and rescue: the skiff is solid. A float that touches it shoves it out of the way: the skiff is a few
// hundred kilograms against the aircraft's two tonnes, so it is the skiff that goes, along the way out of the
// contact, turned by a push off its middle and set rocking. The aircraft's side of the touch is the core's (the
// skiff is a solid of sim.world.addSolid: a gentle check, and a crash when a float runs into it at speed), so a
// touch too fast to be a shove is left alone here. Made fast to the float, the line has the skiff (line-model.js).
// The skiff is a rounded bar along its length; the aircraft is its two floats, the two spreader bars between them
// and its nose (a skiff taxied into head on is pushed ahead of the propeller, not left under it). Pure.
import { RESCUE } from '../config.js';
import { pointVelocity } from './craft-motion-model.js';
import { toLocal, toWorld } from './journey-model.js';

export const TOUCH = Object.freeze({ NONE: 0, BUMP: 1, STRIKE: 2 });

/** A shove comes back off the float with this share of the speed they met at. */
const BOUNCE = 0.2;
/** A push off the skiff's middle turns it: radians for each metre pushed a metre from its middle. */
const TURN_PER_M2 = 0.35;
/** The spreader bars between the floats are this thick where a skiff meets them (half, m). */
const SPREADER_HALF_M = 0.15;
/** The nose: the propeller's disc and the cowling, from this far ahead of plane.pos to this far (m), this wide (half, m). */
const NOSE = Object.freeze({ foreZ: -4.4, aftZ: -3.2, halfM: 0.7 });
/** The skiff rocks about this fast (radians/s). */
const ROCK_RAD_S = 3.4;

/** The parts of the aircraft a skiff can meet, in the aircraft's own axes: [x0, z0, x1, z1, half width] (m). */
export function craftParts(cfg = RESCUE) {
  const r = cfg.FLOAT_HALF_WIDTH_M;
  const fore = cfg.FLOAT_FORE_Z_M - 0.3;
  const aft = cfg.FLOAT_AFT_Z_M + 0.3;
  return [
    [cfg.FLOAT_X_M, fore, cfg.FLOAT_X_M, aft, r],
    [-cfg.FLOAT_X_M, fore, -cfg.FLOAT_X_M, aft, r],
    [-cfg.FLOAT_X_M, cfg.SPREADER_FORE_Z_M, cfg.FLOAT_X_M, cfg.SPREADER_FORE_Z_M, SPREADER_HALF_M],
    [-cfg.FLOAT_X_M, cfg.SPREADER_AFT_Z_M, cfg.FLOAT_X_M, cfg.SPREADER_AFT_Z_M, SPREADER_HALF_M],
    [0, NOSE.foreZ, 0, NOSE.aftZ, NOSE.halfM],
  ];
}

let parts = null;
let partsOf = null;

function partsFor(cfg) {
  if (partsOf !== cfg) {
    parts = craftParts(cfg);
    partsOf = cfg;
  }
  return parts;
}

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * The nearest points of two straight parts a0-a1 and b0-b1 (x, z): writes out { ax, az, bx, bz, t (0..1 along b) }
 * and returns how far apart they are (m).
 */
export function nearestPoints(a0x, a0z, a1x, a1z, b0x, b0z, b1x, b1z, out) {
  const ux = a1x - a0x, uz = a1z - a0z;
  const vx = b1x - b0x, vz = b1z - b0z;
  const wx = a0x - b0x, wz = a0z - b0z;
  const uu = ux * ux + uz * uz, uv = ux * vx + uz * vz, vv = vx * vx + vz * vz;
  const uw = ux * wx + uz * wz, vw = vx * wx + vz * wz;
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? clamp01((uv * vw - vv * uw) / den) : 0;
  let t = vv > 1e-9 ? clamp01((uv * s + vw) / vv) : 0;
  s = uu > 1e-9 ? clamp01((uv * t - uw) / uu) : 0;
  t = vv > 1e-9 ? clamp01((uv * s + vw) / vv) : 0;
  out.ax = a0x + ux * s;
  out.az = a0z + uz * s;
  out.bx = b0x + vx * t;
  out.bz = b0z + vz * t;
  out.t = t;
  return Math.hypot(out.bx - out.ax, out.bz - out.az);
}

const A0 = { x: 0, z: 0 };
const A1 = { x: 0, z: 0 };
const NEAR = { ax: 0, az: 0, bx: 0, bz: 0, t: 0 };
const AT = { x: 0, z: 0 };
const SPEED = { x: 0, z: 0 };

/** Is the skiff free to be shoved (not held by the line)? */
function isLoose(skiff) {
  return !skiff.line;
}

/** Moves the skiff over the water; adrift, the mission's drift goes on from where it was shoved to. */
export function shiftSkiff(skiff, dx, dz) {
  skiff.x += dx;
  skiff.z += dz;
  skiff.pushX += dx;
  skiff.pushZ += dz;
}

/** The shove itself: out of the float by depthM along (nx, nz), away at least as fast as the float comes, turned, rocked. */
function shove(skiff, nx, nz, depthM, closingMs, cfg) {
  shiftSkiff(skiff, nx * depthM, nz * depthM);
  if (closingMs > 0) {
    skiff.sx += nx * closingMs * (1 + BOUNCE);
    skiff.sz += nz * closingMs * (1 + BOUNCE);
  }
  const leverX = NEAR.bx - skiff.x, leverZ = NEAR.bz - skiff.z;
  skiff.yaw += (leverZ * nx - leverX * nz) * depthM * TURN_PER_M2;
  const beam = nx * Math.cos(skiff.yaw) - nz * Math.sin(skiff.yaw);
  const most = cfg.SKIFF_ROCK_MAX_RAD * ROCK_RAD_S;
  skiff.rockV = Math.max(-most, Math.min(most, skiff.rockV + beam * Math.max(0, closingMs) * cfg.SKIFF_ROCK_RAD_PER_MS * ROCK_RAD_S));
}

/** One part of the aircraft against the skiff: -> TOUCH. */
function touchPart(skiff, craft, motion, part, cfg) {
  toWorld(craft, part[0], part[1], A0);
  toWorld(craft, part[2], part[3], A1);
  const half = (cfg.SKIFF_HULL_M - cfg.SKIFF_HULL_BEAM_M) / 2;
  const fx = Math.sin(skiff.yaw) * half, fz = Math.cos(skiff.yaw) * half;
  const apart = nearestPoints(A0.x, A0.z, A1.x, A1.z, skiff.x - fx, skiff.z - fz, skiff.x + fx, skiff.z + fz, NEAR);
  const depth = part[4] + cfg.SKIFF_HULL_BEAM_M / 2 - apart;
  if (depth <= 0) return TOUCH.NONE;
  // the way out: from the float to the skiff; one right through the other goes out abeam of the float
  let nx = NEAR.bx - NEAR.ax, nz = NEAR.bz - NEAR.az;
  if (apart > 1e-6) {
    nx /= apart;
    nz /= apart;
  } else {
    const len = Math.hypot(A1.x - A0.x, A1.z - A0.z) || 1;
    nx = (A1.z - A0.z) / len;
    nz = -(A1.x - A0.x) / len;
  }
  toLocal(craft, NEAR.ax, NEAR.az, AT);
  pointVelocity(craft, motion, AT.x, AT.z, SPEED);
  const closing = (SPEED.x - skiff.vx) * nx + (SPEED.z - skiff.vz) * nz;
  if (closing > cfg.SKIFF_STRIKE_MS) return TOUCH.STRIKE;
  shove(skiff, nx, nz, depth, closing, cfg);
  return TOUCH.BUMP;
}

/**
 * The aircraft against the skiff, once a step: every float and bar that is in the skiff shoves it out. afloat: the
 * floats are in the water (an aircraft flying over meets nothing). -> TOUCH.NONE, BUMP (shoved) or STRIKE (run into
 * faster than SKIFF_STRIKE_MS: not moved; the core makes that a crash).
 */
export function bumpSkiff(skiff, craft, motion, afloat, cfg = RESCUE) {
  if (!afloat || !isLoose(skiff)) return TOUCH.NONE;
  let touch = TOUCH.NONE;
  for (const part of partsFor(cfg)) touch = Math.max(touch, touchPart(skiff, craft, motion, part, cfg));
  return touch;
}

/** The skiff's roll after a shove: it swings back and dies away over SKIFF_ROCK_S. One step of it. */
export function rockSkiff(skiff, dt, cfg = RESCUE) {
  const damping = 2 / cfg.SKIFF_ROCK_S;
  skiff.rockV += (-ROCK_RAD_S * ROCK_RAD_S * skiff.rock - 2 * damping * skiff.rockV) * dt;
  skiff.rock += skiff.rockV * dt;
}

/** The skiff's hull as the core's solid (sim.world.addSolid), in the skiff's own space: boxes { x0, x1, y0, y1, z0, z1 }. */
export function skiffSolids(cfg = RESCUE) {
  const half = cfg.SKIFF_HULL_M / 2;
  const beam = cfg.SKIFF_HULL_BEAM_M / 2;
  const y0 = cfg.SKIFF_HULL_Y0_M, y1 = cfg.SKIFF_HULL_Y1_M;
  // the hull narrows to the stem: a full-width box, and a narrower one for the bow
  return [
    { x0: -beam, x1: beam, y0, y1, z0: -half, z1: half * 0.45 },
    { x0: -beam * 0.55, x1: beam * 0.55, y0, y1, z0: half * 0.45, z1: half },
  ];
}
