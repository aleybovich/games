// Search and rescue: the skiff under way. Adrift until the aircraft has stopped for its crew; then rowed over to it
// (it goes the way its bow points and turns as a rowed boat does), eased in alongside a float over the last metres,
// and held there while the crew steps across. Pure.
import { RESCUE } from '../config.js';
import { angleBetween, toLocal, toWorld } from './journey-model.js';

export const SKIFF_MODE = Object.freeze({
  /** where the drift has it: the mission moves it */
  ADRIFT: 'adrift',
  /** the crew is sitting down to the oars */
  READY: 'ready',
  ROWING: 'rowing',
  /** held against the float */
  ALONGSIDE: 'alongside',
  /** let go, empty: it stays where it was left */
  LEFT: 'left',
});

/** Alongside: this close to its place (m) and this nearly parallel to the float (radians). */
const SNUG_M = 0.05;
const SNUG_RAD = 0.03;
const HALF_TURN = Math.PI;
/** Held alongside, the skiff is pulled along with a drifting aircraft at up to this speed (m/s). */
const HELD_MS = 1.2;

/** createSkiff(x, z, yaw) -> the skiff: where it is, its rotation.y (the bow along its own +z), its speed and what it is doing. */
export function createSkiff(x, z, yaw) {
  return { x, z, yaw, speed: 0, mode: SKIFF_MODE.ADRIFT, astern: false };
}

function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

const PLACE = { x: 0, z: 0 };
const HERE = { x: 0, z: 0 };

/** Lying alongside, is the skiff's bow the way the aircraft's tail points (true), or its nose? Whichever is nearer now. */
function liesAstern(skiff, craft) {
  return Math.abs(angleBetween(skiff.yaw, craft.yaw)) < HALF_TURN / 2;
}

/** The rotation.y of the skiff lying alongside. */
function alongsideYaw(skiff, craft) {
  return craft.yaw + (skiff.astern ? 0 : HALF_TURN);
}

/**
 * Where to row for: the place alongside the float, or, coming up from ahead of the aircraft or from astern of it, a
 * point well out abeam of that place first, so the skiff rounds the float's end and the propeller. Writes out.x, out.z.
 */
function rowingGoal(skiff, craft, side, out, cfg) {
  toLocal(craft, skiff.x, skiff.z, HERE);
  const inLine = Math.abs(HERE.x) < cfg.SKIFF_CLEAR_X_M - 1.4 && Math.abs(HERE.z - cfg.SKIFF_DOCK_Z_M) > cfg.SKIFF_EASE_IN_M + 1;
  return toWorld(craft, side * (inLine ? cfg.SKIFF_CLEAR_X_M : cfg.SKIFF_DOCK_X_M), cfg.SKIFF_DOCK_Z_M, out);
}

/** Rowing: the bow swings toward the goal, the boat goes where the bow points. */
function row(skiff, goal, mayGo, dt, cfg) {
  const bearing = Math.atan2(goal.x - skiff.x, goal.z - skiff.z);
  const off = angleBetween(skiff.yaw, bearing);
  const turn = cfg.ROW_TURN_RAD_S * dt * Math.min(1, 0.35 + skiff.speed / cfg.ROW_MS);
  if (mayGo) skiff.yaw += Math.abs(off) <= turn ? off : Math.sign(off) * turn;
  const want = mayGo ? cfg.ROW_MS * Math.max(0.25, Math.cos(off)) : 0;
  skiff.speed = approach(skiff.speed, want, cfg.ROW_ACCEL_MS2 * dt);
  skiff.x += Math.sin(skiff.yaw) * skiff.speed * dt;
  skiff.z += Math.cos(skiff.yaw) * skiff.speed * dt;
}

/** The last metres: the boat is eased sideways into its place and turned parallel to the float, slowly. */
function easeIn(skiff, craft, place, mayGo, dt, cfg) {
  const awayM = Math.hypot(place.x - skiff.x, place.z - skiff.z);
  skiff.speed = approach(skiff.speed, mayGo ? Math.min(cfg.SKIFF_EASE_MS, 0.08 + awayM) : 0, cfg.ROW_ACCEL_MS2 * dt);
  const moved = Math.min(awayM, skiff.speed * dt);
  if (awayM > 1e-6) {
    skiff.x += (place.x - skiff.x) / awayM * moved;
    skiff.z += (place.z - skiff.z) / awayM * moved;
  }
  const off = angleBetween(skiff.yaw, alongsideYaw(skiff, craft));
  const turn = cfg.ROW_TURN_RAD_S * 0.8 * dt;
  if (mayGo) skiff.yaw += Math.abs(off) <= turn ? off : Math.sign(off) * turn;
  return awayM - moved <= SNUG_M && Math.abs(angleBetween(skiff.yaw, alongsideYaw(skiff, craft))) <= SNUG_RAD;
}

/**
 * One step of the skiff's time while its crew wants to get to the aircraft. craft: the frame of the aircraft
 * (journey-model.js: x, z, yaw); side: the float it makes for (+1: at the aircraft's +x); mayGo: the aircraft is
 * still enough to come alongside (else the oars rest).
 */
export function stepSkiff(skiff, craft, side, mayGo, dt, cfg = RESCUE) {
  if (skiff.mode === SKIFF_MODE.ALONGSIDE) return holdAlongside(skiff, craft, side, dt, cfg);
  if (skiff.mode !== SKIFF_MODE.ROWING) return;
  toWorld(craft, side * cfg.SKIFF_DOCK_X_M, cfg.SKIFF_DOCK_Z_M, PLACE);
  if (Math.hypot(PLACE.x - skiff.x, PLACE.z - skiff.z) > cfg.SKIFF_EASE_IN_M) {
    skiff.astern = liesAstern(skiff, craft);
    row(skiff, rowingGoal(skiff, craft, side, HERE, cfg), mayGo, dt, cfg);
    return;
  }
  if (easeIn(skiff, craft, PLACE, mayGo, dt, cfg)) skiff.mode = SKIFF_MODE.ALONGSIDE;
}

/** Held against the float (a hand on it): the skiff goes where the aircraft goes, pulled in, never jerked. */
function holdAlongside(skiff, craft, side, dt, cfg) {
  toWorld(craft, side * cfg.SKIFF_DOCK_X_M, cfg.SKIFF_DOCK_Z_M, PLACE);
  const awayM = Math.hypot(PLACE.x - skiff.x, PLACE.z - skiff.z);
  const pulled = Math.min(awayM, HELD_MS * dt);
  if (awayM > 1e-9) {
    skiff.x += (PLACE.x - skiff.x) / awayM * pulled;
    skiff.z += (PLACE.z - skiff.z) / awayM * pulled;
  }
  const off = angleBetween(skiff.yaw, alongsideYaw(skiff, craft));
  const turn = cfg.ROW_TURN_RAD_S * dt;
  skiff.yaw += Math.abs(off) <= turn ? off : Math.sign(off) * turn;
  skiff.speed = 0;
}

/**
 * Where a place in the skiff (metres along it from amidships) comes to lie along the float once the skiff is
 * alongside: metres aft of plane.pos.
 */
export function alongFloat(skiff, alongM, cfg = RESCUE) {
  return cfg.SKIFF_DOCK_Z_M + (skiff.astern ? alongM : -alongM);
}
