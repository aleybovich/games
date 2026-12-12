// Search and rescue: the skiff under way. Adrift until the aircraft has stopped for its crew; then rowed over to it
// (it goes the way its bow points and turns as a rowed boat does), for where the aircraft will be: an aircraft at
// rest weathervanes and drifts, and they pull harder after one that is sailing off. Close enough, they get a line
// onto the float's cleat (line-model.js): the skiff is hauled in, lies alongside as part of the aircraft while they
// step across, and is cast off. Loose, it is shoved by a float that touches it (skiff-contact-model.js) and carried
// a little by the wind. Pure.
import { RESCUE } from '../config.js';
import { pointVelocity } from './craft-motion-model.js';
import { angleBetween, toLocal, toWorld } from './journey-model.js';
import { canMakeFast, haulIn, holdAlongside, holdTether, throwLine } from './line-model.js';
import { rockSkiff, shiftSkiff } from './skiff-contact-model.js';

export const SKIFF_MODE = Object.freeze({
  /** where the drift has it: the mission moves it */
  ADRIFT: 'adrift',
  /** the crew is sitting down to the oars */
  READY: 'ready',
  ROWING: 'rowing',
  /** a line is on the float's cleat: in the air, then hauled in */
  LINE: 'line',
  /** held against the float by the line: it goes where the aircraft goes */
  ALONGSIDE: 'alongside',
  /** cast off, empty: it is left to the wind */
  LEFT: 'left',
});

const HALF_TURN = Math.PI;
const CALM = Object.freeze({ x: 0, z: 0 });

/**
 * createSkiff(x, z, yaw) -> the skiff: where it is, its rotation.y (the bow along its own +z), its speed through
 * the water and what it is doing; rowing: the oars are at work; vx, vz: how it went over the ground in the last
 * step; sx, sz: the way a shove gave it (dying away); pushX, pushZ: how far it has been shoved while adrift; line:
 * the line to the float (line-model.js), or null; rock, rockV: its roll after a shove (radians).
 */
export function createSkiff(x, z, yaw) {
  return {
    x, z, yaw, speed: 0, mode: SKIFF_MODE.ADRIFT, astern: false, rowing: false,
    vx: 0, vz: 0, sx: 0, sz: 0, pushX: 0, pushZ: 0, line: null, rock: 0, rockV: 0,
  };
}

function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

const HERE = { x: 0, z: 0 };
const GOAL = { x: 0, z: 0 };
const SPEED = { x: 0, z: 0 };

/** Lying alongside, is the skiff's bow the way the aircraft's tail points (true), or its nose? Whichever is nearer now. */
export function liesAstern(skiff, craft) {
  return Math.abs(angleBetween(skiff.yaw, craft.yaw)) < HALF_TURN / 2;
}

/**
 * Where to row for, in the aircraft's own axes: the place alongside the float, or, coming up from ahead of the
 * aircraft or from astern of it, a point well out abeam of that place first, so the skiff rounds the float's end
 * and the propeller. Writes out.x, out.z.
 */
export function rowingGoal(skiff, craft, side, out, cfg = RESCUE) {
  toLocal(craft, skiff.x, skiff.z, HERE);
  const inLine = Math.abs(HERE.x) < cfg.SKIFF_CLEAR_X_M - 1.4 && Math.abs(HERE.z - cfg.SKIFF_DOCK_Z_M) > cfg.LINE_REACH_M / 2;
  out.x = side * (inLine ? cfg.SKIFF_CLEAR_X_M : cfg.SKIFF_DOCK_X_M);
  out.z = cfg.SKIFF_DOCK_Z_M;
  return out;
}

/** How hard they row: an easy stroke for an aircraft that lies still, harder the faster it is going. */
export function rowPace(placeMs, cfg = RESCUE) {
  return Math.min(cfg.ROW_HARD_MS, cfg.ROW_MS + placeMs);
}

/**
 * The point to row at: where the goal on the aircraft will have got to by the time the skiff is there (at most
 * ROW_LEAD_MAX_S ahead). Writes out.x, out.z (the world) and returns the pace to row at (m/s).
 */
export function leadGoal(skiff, craft, motion, side, out, cfg = RESCUE) {
  rowingGoal(skiff, craft, side, GOAL, cfg);
  pointVelocity(craft, motion, GOAL.x, GOAL.z, SPEED);
  toWorld(craft, GOAL.x, GOAL.z, out);
  const pace = rowPace(Math.hypot(SPEED.x, SPEED.z), cfg);
  const leadS = Math.min(cfg.ROW_LEAD_MAX_S, Math.hypot(out.x - skiff.x, out.z - skiff.z) / pace);
  out.x += SPEED.x * leadS;
  out.z += SPEED.z * leadS;
  return pace;
}

/** Rowing: the bow swings toward the goal, the boat goes where the bow points. pace 0: the oars rest, it loses its way. */
function row(skiff, goal, pace, dt, cfg) {
  const bearing = Math.atan2(goal.x - skiff.x, goal.z - skiff.z);
  const off = angleBetween(skiff.yaw, bearing);
  const turn = cfg.ROW_TURN_RAD_S * dt * Math.min(1, 0.35 + skiff.speed / cfg.ROW_MS);
  if (pace > 0) skiff.yaw += Math.abs(off) <= turn ? off : Math.sign(off) * turn;
  const want = pace > 0 ? pace * Math.max(0.25, Math.cos(off)) : 0;
  skiff.speed = approach(skiff.speed, want, cfg.ROW_ACCEL_MS2 * dt);
  skiff.x += Math.sin(skiff.yaw) * skiff.speed * dt;
  skiff.z += Math.cos(skiff.yaw) * skiff.speed * dt;
}

/** The wind carries a boat that nobody holds. */
function leeway(skiff, wind, dt, cfg) {
  skiff.x += wind.x * cfg.SKIFF_LEEWAY * dt;
  skiff.z += wind.z * cfg.SKIFF_LEEWAY * dt;
}

/** The way a shove gave the skiff carries it on and dies away. */
function coast(skiff, dt, cfg) {
  shiftSkiff(skiff, skiff.sx * dt, skiff.sz * dt);
  const keep = Math.exp(-dt / cfg.SKIFF_COAST_S);
  skiff.sx *= keep;
  skiff.sz *= keep;
}

/** Rowed over: for where the aircraft will be, until a line can be got across. */
function rowOver(skiff, craft, motion, side, mayGo, dt, cfg, wind) {
  skiff.astern = liesAstern(skiff, craft);
  skiff.rowing = mayGo;
  if (mayGo && canMakeFast(skiff, craft, motion, side, cfg)) {
    makeFast(skiff, craft, side, cfg);
    return;
  }
  const pace = leadGoal(skiff, craft, motion, side, GOAL, cfg);
  row(skiff, GOAL, mayGo ? pace : 0, dt, cfg);
  leeway(skiff, wind, dt, cfg);
}

/** The line goes across to the cleat: from now on it holds the skiff. */
export function makeFast(skiff, craft, side, cfg = RESCUE) {
  skiff.mode = SKIFF_MODE.LINE;
  skiff.rowing = false;
  skiff.line = throwLine(skiff, craft, side, cfg);
}

/** On the line: it runs on while the line is in the air, then is hauled in; in its place, it is held alongside. */
function onLine(skiff, craft, motion, side, mayGo, dt, cfg, wind) {
  const line = skiff.line;
  line.sinceS += dt;
  skiff.sx = 0;
  skiff.sz = 0;
  if (line.sinceS < cfg.LINE_THROW_S) {
    row(skiff, GOAL, 0, dt, cfg);
    leeway(skiff, wind, dt, cfg);
  } else if (haulIn(skiff, craft, motion, side, dt, cfg)) {
    skiff.mode = SKIFF_MODE.ALONGSIDE;
    skiff.speed = 0;
    holdAlongside(skiff, craft, side, cfg);
    return;
  }
  holdTether(skiff, craft, side, cfg);
}

function alongside(skiff, craft, motion, side, mayGo, dt, cfg) {
  holdAlongside(skiff, craft, side, cfg);
}

/** Left to itself: the wind has it. */
function adrift(skiff, craft, motion, side, mayGo, dt, cfg, wind) {
  leeway(skiff, wind, dt, cfg);
}

const STEPS = Object.freeze({
  [SKIFF_MODE.ROWING]: rowOver,
  [SKIFF_MODE.LINE]: onLine,
  [SKIFF_MODE.ALONGSIDE]: alongside,
  [SKIFF_MODE.LEFT]: adrift,
});

/**
 * One step of the skiff's time. craft: the frame of the aircraft (journey-model.js: x, z, yaw); motion: how it is
 * moving (craft-motion-model.js); side: the float the skiff makes for (+1: at the aircraft's +x); mayGo: the
 * aircraft is slow enough to row after (else the oars rest); wind: the air at the skiff, { x, z } m/s.
 */
export function stepSkiff(skiff, craft, motion, side, mayGo, dt, cfg = RESCUE, wind = CALM) {
  if (dt <= 0) return;
  const fromX = skiff.x;
  const fromZ = skiff.z;
  const step = STEPS[skiff.mode];
  if (step) step(skiff, craft, motion, side, mayGo, dt, cfg, wind);
  if (!skiff.line) coast(skiff, dt, cfg);
  skiff.vx = (skiff.x - fromX) / dt;
  skiff.vz = (skiff.z - fromZ) / dt;
  rockSkiff(skiff, dt, cfg);
}

/**
 * Cast off: the line is let go and the skiff shoved clear of the float, going on from how it went with the
 * aircraft. It is left to the wind. Does nothing to a skiff already cast off.
 */
export function castOff(skiff, craft, side, cfg = RESCUE) {
  if (skiff.mode === SKIFF_MODE.LEFT) return;
  const held = Boolean(skiff.line);
  skiff.mode = SKIFF_MODE.LEFT;
  skiff.line = null;
  skiff.rowing = false;
  skiff.speed = 0;
  if (!held) return;
  skiff.sx = skiff.vx + side * craft.cos * cfg.CAST_OFF_SHOVE_MS;
  skiff.sz = skiff.vz - side * craft.sin * cfg.CAST_OFF_SHOVE_MS;
}

/** Is the skiff held to the float by its line? */
export function isMadeFast(skiff) {
  return Boolean(skiff.line);
}

/**
 * Where a place in the skiff (metres along it from amidships) comes to lie along the float once the skiff is
 * alongside: metres aft of plane.pos.
 */
export function alongFloat(skiff, alongM, cfg = RESCUE) {
  return cfg.SKIFF_DOCK_Z_M + (skiff.astern ? alongM : -alongM);
}
