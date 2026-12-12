// Search and rescue: the line between the skiff and the aircraft. A rowing boat cannot lie still against a float
// that weathervanes and drifts: its crew gets a line onto the float's cleat as soon as they are close, and from
// then on the skiff belongs to the aircraft. It is hauled in hand over hand (at a speed against the float, whatever
// the float does over the ground), held alongside as if it were part of the aircraft while they step across, and
// cast off with a shove when the last of them is on the float. The line never lets the bow further from the cleat
// than it is long, and it is only ever taken in. Pure.
import { RESCUE } from '../config.js';
import { pointVelocity } from './craft-motion-model.js';
import { angleBetween, toLocal, toWorld } from './journey-model.js';

/** Alongside: this close to its place (m) and this nearly parallel to the float (radians). */
const SNUG_M = 0.01;
const SNUG_RAD = 0.005;
/** Hauled in, the skiff is slowed over the last of the way: this much speed is left at the float (m/s). */
const HAUL_LEAST_MS = 0.08;
/** Hauled in, the skiff is turned parallel to the float at this share of a rowed boat's turn. */
const HAUL_TURN = 0.8;
const HALF_TURN = Math.PI;

const HERE = { x: 0, z: 0 };
const BOW = { x: 0, z: 0 };
const CLEAT = { x: 0, z: 0 };
const PLACE = { x: 0, z: 0 };
const SPEED = { x: 0, z: 0 };

/** The skiff's place alongside the float, in the aircraft's own axes: writes out.x, out.z (m). */
export function alongsideLocal(side, out, cfg = RESCUE) {
  out.x = side * cfg.SKIFF_DOCK_X_M;
  out.z = cfg.SKIFF_DOCK_Z_M;
  return out;
}

/** The rotation.y of the skiff lying alongside: its bow the way the aircraft's tail points (astern), or its nose. */
export function alongsideYaw(craft, astern) {
  return craft.yaw + (astern ? 0 : HALF_TURN);
}

/** The cleat the line goes to, in the aircraft's own axes: the aft one for a skiff that lies bow aft. Writes out.x, out.z. */
export function cleatLocal(side, astern, out, cfg = RESCUE) {
  out.x = side * cfg.LINE_CLEAT_X_M;
  out.z = astern ? cfg.LINE_CLEAT_AFT_Z_M : cfg.LINE_CLEAT_FORE_Z_M;
  return out;
}

/** Where the skiff's bow is, in the world: writes out.x, out.z. */
export function bowPoint(skiff, out, cfg = RESCUE) {
  out.x = skiff.x + Math.sin(skiff.yaw) * cfg.SKIFF_BOW_M;
  out.z = skiff.z + Math.cos(skiff.yaw) * cfg.SKIFF_BOW_M;
  return out;
}

/** Where the cleat is, in the world: writes out.x, out.z. */
export function cleatPoint(craft, side, astern, out, cfg = RESCUE) {
  cleatLocal(side, astern, HERE, cfg);
  return toWorld(craft, HERE.x, HERE.z, out);
}

/** From the skiff's bow to the cleat (m). */
export function lineGap(skiff, craft, side, astern, cfg = RESCUE) {
  bowPoint(skiff, BOW, cfg);
  cleatPoint(craft, side, astern, CLEAT, cfg);
  return Math.hypot(CLEAT.x - BOW.x, CLEAT.z - BOW.z);
}

/** How long the line is with the skiff in its place alongside (m): it is never taken in shorter. */
export function shortLineM(astern, cfg = RESCUE) {
  const bowZ = cfg.SKIFF_DOCK_Z_M + (astern ? cfg.SKIFF_BOW_M : -cfg.SKIFF_BOW_M);
  const cleatZ = astern ? cfg.LINE_CLEAT_AFT_Z_M : cfg.LINE_CLEAT_FORE_Z_M;
  return Math.hypot(cfg.SKIFF_DOCK_X_M - cfg.LINE_CLEAT_X_M, bowZ - cleatZ);
}

/**
 * Can a line be got across now? The bow within a throw of the cleat, the skiff out abeam of the float (not across
 * the aircraft from it), and the float going by slowly enough to make fast to: the skiff's speed against the
 * cleat's, so a drift they share does not count and an aircraft taxiing past does.
 */
export function canMakeFast(skiff, craft, motion, side, cfg = RESCUE) {
  toLocal(craft, skiff.x, skiff.z, HERE);
  if (side * HERE.x < cfg.FLOAT_X_M + cfg.LINE_CLEAR_M) return false;
  if (lineGap(skiff, craft, side, skiff.astern, cfg) > cfg.LINE_REACH_M) return false;
  cleatLocal(side, skiff.astern, HERE, cfg);
  pointVelocity(craft, motion, HERE.x, HERE.z, SPEED);
  return Math.hypot(skiff.vx - SPEED.x, skiff.vz - SPEED.z) <= cfg.LINE_MAX_SPEED_MS;
}

/** The line goes across: { astern (which cleat, and how the skiff will lie), lengthM, sinceS }. */
export function throwLine(skiff, craft, side, cfg = RESCUE) {
  return { astern: skiff.astern, lengthM: lineGap(skiff, craft, side, skiff.astern, cfg) + cfg.LINE_SLACK_M, sinceS: 0 };
}

/** Is the line still in the air (0..1: how far across it has got)? */
export function lineReach(line, cfg = RESCUE) {
  return Math.min(1, line.sinceS / cfg.LINE_THROW_S);
}

function limited(value, limit) {
  return Math.max(-limit, Math.min(limit, value));
}

/**
 * One step of hauling in: the skiff makes for its place alongside at HAUL_MS against the float, on top of whatever
 * the float does over the ground (the taut line gets it going, HAUL_PULL_MS2), and is turned parallel to it.
 * -> true once it lies in its place.
 */
export function haulIn(skiff, craft, motion, side, dt, cfg = RESCUE) {
  alongsideLocal(side, HERE, cfg);
  toWorld(craft, HERE.x, HERE.z, PLACE);
  pointVelocity(craft, motion, HERE.x, HERE.z, SPEED);
  // what is left to haul: from where the skiff would be had it only gone with the float in this step
  const leftX = PLACE.x - skiff.x - SPEED.x * dt;
  const leftZ = PLACE.z - skiff.z - SPEED.z * dt;
  const awayM = Math.hypot(leftX, leftZ);
  const pace = Math.min(cfg.HAUL_MS, HAUL_LEAST_MS + awayM, awayM / dt);
  const wantX = SPEED.x + (awayM > 1e-9 ? leftX / awayM * pace : 0);
  const wantZ = SPEED.z + (awayM > 1e-9 ? leftZ / awayM * pace : 0);
  const pull = cfg.HAUL_PULL_MS2 * dt;
  const more = Math.hypot(wantX - skiff.vx, wantZ - skiff.vz);
  const share = more > pull ? pull / more : 1;
  const vx = skiff.vx + (wantX - skiff.vx) * share;
  const vz = skiff.vz + (wantZ - skiff.vz) * share;
  skiff.x += vx * dt;
  skiff.z += vz * dt;
  const goal = alongsideYaw(craft, skiff.line.astern);
  skiff.yaw += limited(angleBetween(skiff.yaw, goal), cfg.ROW_TURN_RAD_S * HAUL_TURN * dt);
  const left = Math.hypot(PLACE.x - skiff.x, PLACE.z - skiff.z);
  return left <= SNUG_M && Math.abs(angleBetween(skiff.yaw, goal)) <= SNUG_RAD;
}

/**
 * The line holds: taken in as the skiff comes closer (never paid out, never shorter than it is alongside), and a
 * bow further from the cleat than the line is long is pulled back to it. -> how far the bow was pulled (m).
 */
export function holdTether(skiff, craft, side, cfg = RESCUE) {
  const line = skiff.line;
  const gap = lineGap(skiff, craft, side, line.astern, cfg);
  line.lengthM = Math.max(shortLineM(line.astern, cfg), Math.min(line.lengthM, gap + cfg.LINE_SLACK_M));
  const over = gap - line.lengthM;
  if (over <= 0) return 0;
  skiff.x += (CLEAT.x - BOW.x) / gap * over;
  skiff.z += (CLEAT.z - BOW.z) / gap * over;
  return over;
}

/** Held alongside: the skiff is where the aircraft has it, turning and drifting with it. */
export function holdAlongside(skiff, craft, side, cfg = RESCUE) {
  alongsideLocal(side, HERE, cfg);
  toWorld(craft, HERE.x, HERE.z, PLACE);
  skiff.x = PLACE.x;
  skiff.z = PLACE.z;
  skiff.yaw = alongsideYaw(craft, skiff.line.astern);
  skiff.line.lengthM = shortLineM(skiff.line.astern, cfg);
}

/** How much the line hangs between its ends now (m): its slack, as a dip in the middle. */
export function lineSag(line, gapM) {
  const slack = Math.max(0, line.lengthM - gapM);
  return Math.sqrt(slack * (gapM + slack)) * 0.45;
}

/**
 * The line as it is drawn: `count` points from `from` to `to` ({ x, y, z }), hanging by sagM in the middle and, while
 * it is in the air (reach < 1), ending short of `to` on an arc. Never under `waterY`. Writes out[0 .. count*3).
 */
export function linePoints(from, to, sagM, reach, waterY, count, out) {
  const arc = reach < 1 ? Math.sin(reach * Math.PI) * 1.2 : 0;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const along = t * reach;
    const dip = 4 * t * (1 - t) * (reach < 1 ? -arc : sagM);
    out[i * 3] = from.x + (to.x - from.x) * along;
    out[i * 3 + 1] = Math.max(waterY, from.y + (to.y - from.y) * along - dip);
    out[i * 3 + 2] = from.z + (to.z - from.z) * along;
  }
  return out;
}
