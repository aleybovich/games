// The mechanic's motor launch under way. Called out to an aircraft stopped on open water, it appears far off on the
// side with the most clear water, runs straight in on the plane (bow up, a bow wave, a wake) for where the aircraft
// will be, comes off the plane short of it and idles up abeam of a float until a line can be got across (from there
// the rescue's line holds it: skiff-model.js). Its work done, it is cast off, turns away and planes off out of
// sight. It is a skiff (skiff-model.js createSkiff) with a way of its own. Pure.
import { RESCUE } from '../config.js';
import { pointVelocity } from '../rescue/craft-motion-model.js';
import { angleBetween, toWorld } from '../rescue/journey-model.js';
import { canMakeFast } from '../rescue/line-model.js';
import { SKIFF_MODE, createSkiff, liesAstern, makeFast, rowingGoal } from '../rescue/skiff-model.js';

export const LAUNCH = Object.freeze({
  /** it appears this far from the aircraft (m): small on the water, well inside what is drawn */
  START_M: 450,
  /** the clear water toward a bearing is measured in these steps (m), round this many bearings */
  CLEAR_STEP_M: 30,
  BEARINGS: 16,
  /** on the plane: 14 m/s (27 kt), what an open aluminium launch with a 40 hp outboard runs at */
  PLANE_MS: 14,
  /** off the plane, coming alongside: a brisk idle (m/s) */
  IDLE_MS: 3,
  /** it comes off the plane this far from the aircraft (m) */
  SLOW_AT_M: 45,
  /** how fast it gathers way and loses it (m/s2); a planing hull falls off the plane quickly */
  ACCEL_MS2: 3.2,
  DECEL_MS2: 4.5,
  /** how fast it turns (radians/s) at speed and at idle */
  TURN_RAD_S: 0.7,
  TURN_IDLE_RAD_S: 1.1,
  /** it steers for where the aircraft will be, looking at most this far ahead (s) */
  LEAD_MAX_S: 8,
  /** on the plane above this speed (m/s): the bow is up, the wake is long */
  PLANING_MS: 6,
  /** cast off, it drifts clear for this long (s) before the motor takes it away */
  CLEAR_S: 1.6,
  /** out of sight, and gone, this far from the aircraft (m) */
  GONE_M: 520,
});

export const LAUNCH_STATE = Object.freeze({
  /** running in on the plane */
  RUN: 'run',
  /** off the plane, idling up to the float */
  CLOSE: 'close',
  /** on its line: hauled in, then alongside */
  FAST: 'fast',
  /** cast off: drifting clear, then away on the plane */
  DEPART: 'depart',
  GONE: 'gone',
});

const SPOT = { x: 0, z: 0 };
const SPEED = { x: 0, z: 0 };

function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

/** How far the water is clear from (x, z) along a bearing (radians, 0 along +z), up to maxM. */
export function clearWaterM(heightAt, x, z, bearing, maxM, cfg = LAUNCH) {
  for (let outM = cfg.CLEAR_STEP_M; outM <= maxM; outM += cfg.CLEAR_STEP_M) {
    if (heightAt(x + Math.sin(bearing) * outM, z + Math.cos(bearing) * outM) > -1) return outM - cfg.CLEAR_STEP_M;
  }
  return maxM;
}

/**
 * Where the launch appears: START_M from the aircraft along the bearing with the most clear water (the first of
 * them from `firstBearing` round), nearer where no bearing is clear that far. -> { x, z, bearing, awayM }
 */
export function launchStart(heightAt, craft, firstBearing, cfg = LAUNCH) {
  let best = { bearing: firstBearing, awayM: -1 };
  for (let k = 0; k < cfg.BEARINGS; k++) {
    const bearing = firstBearing + (k / cfg.BEARINGS) * Math.PI * 2;
    const awayM = clearWaterM(heightAt, craft.x, craft.z, bearing, cfg.START_M, cfg);
    if (awayM > best.awayM) best = { bearing, awayM };
  }
  const awayM = Math.max(cfg.SLOW_AT_M, best.awayM);
  return { x: craft.x + Math.sin(best.bearing) * awayM, z: craft.z + Math.cos(best.bearing) * awayM, bearing: best.bearing, awayM };
}

/** A launch at (x, z), its bow toward the aircraft, already on the plane; vx, vz: how it goes over the water (m/s). */
export function createLaunch(x, z, craft, cfg = LAUNCH) {
  const skiff = createSkiff(x, z, Math.atan2(craft.x - x, craft.z - z));
  skiff.speed = cfg.PLANE_MS;
  return { skiff, state: LAUNCH_STATE.RUN, awayM: Math.hypot(craft.x - x, craft.z - z), clearS: 0, leaveYaw: 0, vx: 0, vz: 0 };
}

/** The bow swings toward a bearing, the launch goes where the bow points at `want` m/s. */
function steer(skiff, bearing, want, turnRadS, dt, cfg) {
  const off = angleBetween(skiff.yaw, bearing);
  const turn = turnRadS * dt;
  skiff.yaw += Math.abs(off) <= turn ? off : Math.sign(off) * turn;
  skiff.speed = approach(skiff.speed, want, (want > skiff.speed ? cfg.ACCEL_MS2 : cfg.DECEL_MS2) * dt);
  skiff.x += Math.sin(skiff.yaw) * skiff.speed * dt;
  skiff.z += Math.cos(skiff.yaw) * skiff.speed * dt;
}

/** The place alongside the float the launch makes for, led by how the aircraft is moving: writes out (the world). */
function leadSpot(launch, craft, motion, side, out, cfg, rescue) {
  rowingGoal(launch.skiff, craft, side, SPOT, rescue);
  pointVelocity(craft, motion, SPOT.x, SPOT.z, SPEED);
  toWorld(craft, SPOT.x, SPOT.z, out);
  const leadS = Math.min(cfg.LEAD_MAX_S, Math.hypot(out.x - launch.skiff.x, out.z - launch.skiff.z) / Math.max(cfg.IDLE_MS, launch.skiff.speed));
  out.x += SPEED.x * leadS;
  out.z += SPEED.z * leadS;
  return out;
}

function runIn(launch, craft, motion, side, dt, cfg, rescue) {
  const skiff = launch.skiff;
  leadSpot(launch, craft, motion, side, SPOT, cfg, rescue);
  const close = launch.awayM <= cfg.SLOW_AT_M;
  if (close) launch.state = LAUNCH_STATE.CLOSE;
  // the nearer the float, the slower: it arrives with next to no way on
  const want = close ? Math.min(cfg.IDLE_MS, 0.5 + Math.hypot(SPOT.x - skiff.x, SPOT.z - skiff.z) * 0.35) : cfg.PLANE_MS;
  steer(skiff, Math.atan2(SPOT.x - skiff.x, SPOT.z - skiff.z), want, close ? cfg.TURN_IDLE_RAD_S : cfg.TURN_RAD_S, dt, cfg);
  if (!close || !canMakeFast(skiff, craft, motion, side, rescue)) return;
  skiff.astern = liesAstern(skiff, craft);
  makeFast(skiff, craft, side, rescue);
  launch.state = LAUNCH_STATE.FAST;
}

function leave(launch, craft, dt, cfg) {
  const skiff = launch.skiff;
  launch.clearS += dt;
  if (launch.clearS < cfg.CLEAR_S) return;
  if (skiff.mode !== SKIFF_MODE.ADRIFT) {
    // the motor takes over from the drift: straight away from the aircraft
    skiff.mode = SKIFF_MODE.ADRIFT;
    skiff.sx = 0;
    skiff.sz = 0;
    launch.leaveYaw = Math.atan2(skiff.x - craft.x, skiff.z - craft.z);
  }
  steer(skiff, launch.leaveYaw, cfg.PLANE_MS, cfg.TURN_IDLE_RAD_S, dt, cfg);
  if (launch.awayM > cfg.GONE_M) launch.state = LAUNCH_STATE.GONE;
}

/**
 * One step of the launch's own way (running in, closing, leaving). On its line the rescue's skiff step moves it
 * (skiff-model.js stepSkiff, which the party's step calls): this does nothing then. craft: the aircraft's frame;
 * motion: how it moves (craft-motion-model.js); side: the float it makes for (+1: at the aircraft's +x).
 */
export function stepLaunch(launch, craft, motion, side, dt, cfg = LAUNCH, rescue = RESCUE) {
  if (dt <= 0) return;
  launch.awayM = Math.hypot(craft.x - launch.skiff.x, craft.z - launch.skiff.z);
  if (launch.state === LAUNCH_STATE.RUN || launch.state === LAUNCH_STATE.CLOSE) runIn(launch, craft, motion, side, dt, cfg, rescue);
  else if (launch.state === LAUNCH_STATE.DEPART) leave(launch, craft, dt, cfg);
  const underWay = launch.state !== LAUNCH_STATE.FAST && launch.skiff.mode === SKIFF_MODE.ADRIFT;
  launch.vx = underWay ? Math.sin(launch.skiff.yaw) * launch.skiff.speed : launch.skiff.vx;
  launch.vz = underWay ? Math.cos(launch.skiff.yaw) * launch.skiff.speed : launch.skiff.vz;
}

/** The line has been let go (skiff-model.js castOff): the launch is on its way home. */
export function departLaunch(launch) {
  launch.state = LAUNCH_STATE.DEPART;
  launch.clearS = 0;
}

/** How much the launch is on the plane, 0 (displacement speed) to 1: its bow rises and its wake grows with it. */
export function planing(launch, cfg = LAUNCH) {
  return Math.max(0, Math.min(1, (launch.skiff.speed - cfg.IDLE_MS) / (cfg.PLANING_MS - cfg.IDLE_MS)));
}
