// Where the work aircraft is, saved and brought back (PLAN 1.2, Persistence). Pure.
// A pose is plain data: { kind: 'water', x, z, headingDeg } at rest on the water, or
// { kind: 'air', x, y, z, headingDeg, airspeedMps, throttle } level in the air. Speeds on the water
// are not kept (resuming puts the aircraft at rest), and nothing of the rewind history is.
import { PARK_AHEAD_M, RESUME_MIN_AIRSPEED_MPS, RESUME_MIN_CLEARANCE_M } from './config.js';

const DEG_TO_RAD = Math.PI / 180;

function finite(value) {
  return Number.isFinite(value);
}

function wrapDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/** facts: { x, y, z, onWater, headingDeg, airspeedMps, throttle } of the aircraft now. */
export function capturePose(facts) {
  const headingDeg = wrapDeg(facts.headingDeg);
  if (facts.onWater) return { kind: 'water', x: facts.x, z: facts.z, headingDeg };
  return {
    kind: 'air', x: facts.x, y: facts.y, z: facts.z, headingDeg, airspeedMps: facts.airspeedMps, throttle: clamp01(facts.throttle),
  };
}

/** At rest at a dock's berth (dock: { x, z, headingDeg }). */
export function dockPose(dock) {
  return { kind: 'water', x: dock.x, z: dock.z, headingDeg: wrapDeg(dock.headingDeg) };
}

/**
 * Where an aircraft brought to a dock (a tow, a repair) is put: at rest, nose out, PARK_AHEAD_M ahead of the
 * berth, so that its float sterns and its tail are clear of the dock behind it.
 */
export function parkedPose(dock) {
  const heading = dock.headingDeg * DEG_TO_RAD;
  return dockPose({
    x: dock.x + Math.sin(heading) * PARK_AHEAD_M,
    z: dock.z - Math.cos(heading) * PARK_AHEAD_M,
    headingDeg: dock.headingDeg,
  });
}

/** A saved pose cleaned, or null when it cannot be used (missing or not-a-number fields). */
export function validPose(where) {
  if (!where || typeof where !== 'object') return null;
  if (!finite(where.x) || !finite(where.z) || !finite(where.headingDeg)) return null;
  if (where.kind === 'water') return dockPose(where);
  if (where.kind !== 'air' || !finite(where.y) || !finite(where.airspeedMps)) return null;
  return capturePose({ x: where.x, y: where.y, z: where.z, onWater: false, headingDeg: where.headingDeg,
    airspeedMps: where.airspeedMps, throttle: finite(where.throttle) ? where.throttle : 0 });
}

/**
 * How to put the aircraft back: { kind: 'water', x, z, headingRad } or { kind: 'air', x, y, z,
 * headingRad, airspeedMps, throttle } (level), or null. In the air it is never put lower than
 * RESUME_MIN_CLEARANCE_M above `surfaceY` (the ground or sea under it) nor slower than
 * RESUME_MIN_AIRSPEED_MPS (it comes back with the flaps up, clean, and must not be stalled).
 */
export function resumePlan(where, surfaceY) {
  const pose = validPose(where);
  if (!pose) return null;
  const headingRad = pose.headingDeg * DEG_TO_RAD;
  if (pose.kind === 'water') return { kind: 'water', x: pose.x, z: pose.z, headingRad };
  const floorY = (finite(surfaceY) ? Math.max(0, surfaceY) : 0) + RESUME_MIN_CLEARANCE_M;
  return {
    kind: 'air',
    x: pose.x,
    y: Math.max(pose.y, floorY),
    z: pose.z,
    headingRad,
    airspeedMps: Math.max(pose.airspeedMps, RESUME_MIN_AIRSPEED_MPS),
    throttle: pose.throttle,
  };
}
