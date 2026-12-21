// Where the work aircraft is, saved and brought back (PLAN 1.2, Persistence). Pure.
// A pose is plain data: { kind: 'water', x, z, headingDeg } at rest on the water, or
// { kind: 'air', x, y, z, headingDeg, airspeedMps, throttle } level in the air; and with either, how the pilot left
// the aircraft: flaps (the notch, 0..2), trim (-1..1) and engineOff (true: stopped). Speeds on the water are not
// kept (resuming puts the aircraft at rest), and nothing of the rewind history is. A pose of an older version has
// no flaps, trim or engineOff: the aircraft then comes back clean, as it always did. A water pose with `berth: true`
// is a dock's berth point, not a place the aircraft was at: the aircraft is put where its type lies at that berth
// (sim.world.berthPose, ARCHITECTURE 4.7), whichever type the pilot then flies.
import { RESUME_MIN_AIRSPEED_MPS, RESUME_MIN_CLEARANCE_M } from './config.js';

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

const FLAP_NOTCHES = 2;

/** The cockpit as it was left, onto a pose: only the fields that are known (an older pose has none of them). */
function withCockpit(pose, facts) {
  if (finite(facts.flaps)) pose.flaps = Math.min(FLAP_NOTCHES, Math.max(0, Math.round(facts.flaps)));
  if (finite(facts.trim)) pose.trim = Math.min(1, Math.max(-1, facts.trim));
  if (typeof facts.engineOff === 'boolean') pose.engineOff = facts.engineOff;
  return pose;
}

/** facts: { x, y, z, onWater, headingDeg, airspeedMps, throttle, flaps, trim, engineOff } of the aircraft now. */
export function capturePose(facts) {
  const headingDeg = wrapDeg(facts.headingDeg);
  if (facts.onWater) return withCockpit({ kind: 'water', x: facts.x, z: facts.z, headingDeg }, facts);
  return withCockpit({
    kind: 'air', x: facts.x, y: facts.y, z: facts.z, headingDeg, airspeedMps: facts.airspeedMps, throttle: clamp01(facts.throttle),
  }, facts);
}

/** At rest at a dock's berth (dock: { x, z, headingDeg }). */
export function dockPose(dock) {
  return { kind: 'water', x: dock.x, z: dock.z, headingDeg: wrapDeg(dock.headingDeg) };
}

/**
 * Where an aircraft brought to a dock (a tow, a repair) goes: the dock's berth, marked `berth`. Whoever puts the
 * aircraft there asks the core where the type flown lies at it (nose out, its float sterns and its tail clear of
 * the dock behind it; at home beside the pontoon): the pose itself knows no aircraft type.
 */
export function parkedPose(dock) {
  return Object.assign(dockPose(dock), { berth: true });
}

/** A saved pose cleaned, or null when it cannot be used (missing or not-a-number fields). */
export function validPose(where) {
  if (!where || typeof where !== 'object') return null;
  if (!finite(where.x) || !finite(where.z) || !finite(where.headingDeg)) return null;
  if (where.kind === 'water') return withCockpit(where.berth === true ? parkedPose(where) : dockPose(where), where);
  if (where.kind !== 'air' || !finite(where.y) || !finite(where.airspeedMps)) return null;
  return capturePose({ x: where.x, y: where.y, z: where.z, onWater: false, headingDeg: where.headingDeg,
    airspeedMps: where.airspeedMps, throttle: finite(where.throttle) ? where.throttle : 0, flaps: where.flaps, trim: where.trim,
    engineOff: where.engineOff });
}

/**
 * How to put the aircraft back: { kind: 'water', x, z, headingRad, headingDeg, berth (true: x, z is a dock's berth
 * point, parkedPose) } or { kind: 'air', x, y, z,
 * headingRad, airspeedMps, throttle } (level), each with flaps, trim and engineOff where the pose has them (else
 * undefined: left as the reset has them), or null. In the air it is never put lower than
 * RESUME_MIN_CLEARANCE_M above `surfaceY` (the ground or sea under it) nor slower than
 * RESUME_MIN_AIRSPEED_MPS (it comes back with the flaps up, clean, and must not be stalled).
 */
export function resumePlan(where, surfaceY) {
  const pose = validPose(where);
  if (!pose) return null;
  const headingRad = pose.headingDeg * DEG_TO_RAD;
  const cockpit = { flaps: pose.flaps, trim: pose.trim, engineOff: pose.engineOff };
  if (pose.kind === 'water') {
    return Object.assign({ kind: 'water', x: pose.x, z: pose.z, headingRad, headingDeg: pose.headingDeg, berth: pose.berth === true }, cockpit);
  }
  const floorY = (finite(surfaceY) ? Math.max(0, surfaceY) : 0) + RESUME_MIN_CLEARANCE_M;
  return Object.assign({
    kind: 'air',
    x: pose.x,
    y: Math.max(pose.y, floorY),
    z: pose.z,
    headingRad,
    airspeedMps: Math.max(pose.airspeedMps, RESUME_MIN_AIRSPEED_MPS),
    throttle: pose.throttle,
  }, cockpit);
}
