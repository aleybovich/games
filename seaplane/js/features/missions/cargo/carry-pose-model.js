// How a dock hand holds a load: carrying it in front with both hands (the palms on its sides, the forearms under
// it), squatting to lift it off a stack or set it down, reaching out to hand it across to a float or up into a
// cabin door, and taking it back. These are written over a pose of pose-model.js (walking, standing), arms first,
// so the legs keep their stride. handsOf() works the figure's joints forward (figure-view.js builds the same
// chain) to say where the hands are: the tests hold the poses to it. Pure: nothing is allocated once loaded.
import { BODY, HIP_HEIGHT_M, legToAnkle } from '../rescue/body-model.js';
import { POSE_KEYS } from '../rescue/pose-model.js';

/**
 * The arms holding a load in front (radians): the upper arms a little forward, the forearms level forward, turned
 * in so the palms press on the load's sides. Close to the waist, the way a heavy box is carried.
 */
export const CARRY = Object.freeze({ fwd: 0.2, out: 0.12, elbow: 1.0, elbowIn: -0.22, lean: -0.05 });

/** Reaching out with the load (handing it across, or into a door): the upper arms well forward, the elbows open. */
export const REACH = Object.freeze({ fwd: 1.05, out: 0.2, elbow: 0.55, elbowIn: -0.35, lean: 0.1 });

/** Reaching down to a load low in front (the arms of a deep lift): nearly straight, the hands in on its sides. */
export const LOW = Object.freeze({ fwd: 0.95, out: 0.18, elbow: 0.08, elbowIn: -0.35, lean: 0 });

/** The lift: at full depth the hips drop this far (m), the back bends this far forward (radians). */
export const LIFT = Object.freeze({ dropM: 0.5, spine: 0.8, ankleFwdM: 0.1, neck: -0.3, kneesApart: 0.4 });

/** The palm's middle is this far down the forearm from the elbow (m; figure-view.js forearmGeometry). */
export const GRIP_M = BODY.forearmM + 0.07;

function mix(from, to, share) {
  return from + (to - from) * share;
}

/** The arms toward an arm shape (CARRY, REACH) by `share` 0..1, both sides alike, and the back with them. */
export function writeArms(pose, shape, share) {
  if (!(share > 0)) return pose;
  pose.fwdL = mix(pose.fwdL, shape.fwd, share);
  pose.fwdR = mix(pose.fwdR, shape.fwd, share);
  pose.outL = mix(pose.outL, shape.out, share);
  pose.outR = mix(pose.outR, shape.out, share);
  pose.elbowL = mix(pose.elbowL, shape.elbow, share);
  pose.elbowR = mix(pose.elbowR, shape.elbow, share);
  pose.elbowInL = mix(pose.elbowInL, shape.elbowIn, share);
  pose.elbowInR = mix(pose.elbowInR, shape.elbowIn, share);
  pose.spine += shape.lean * share;
  pose.spineTwist *= 1 - 0.7 * share;
  return pose;
}

/** Carrying: walking or standing with the load held in front (share 0..1: how far the arms have come up to it). */
export function writeCarry(pose, share) {
  return writeArms(pose, CARRY, share);
}

/** Reaching out with the load, from carrying it (share 0: carrying, 1: arms out). */
export function writeReach(pose, share) {
  writeArms(pose, CARRY, 1);
  return writeArms(pose, REACH, share);
}

const LEG = { hip: 0, knee: 0, ankle: 0 };

/**
 * Squatting to a load low in front (depth 0..1: standing .. the deepest lift): the hips down, the knees forward and
 * apart (the load comes up between them), the feet flat where they stand, the back bent over, the arms going from
 * the carry shape down to the load. Writes the legs, the back and the arms; the rest of the pose is left as it is.
 * Call it over a carrying pose (writeCarry): at depth 0 it is that pose standing straight.
 */
export function writeLift(pose, depth) {
  const d = Math.max(0, Math.min(1, depth));
  pose.pelvisY = HIP_HEIGHT_M - LIFT.dropM * d;
  pose.pitch = 0;
  pose.roll = 0;
  pose.spineSide = 0;
  pose.spineTwist = 0;
  legToAnkle(LIFT.ankleFwdM * d, BODY.ankleM - pose.pelvisY, 0, LEG);
  for (const side of ['L', 'R']) {
    pose['hip' + side] = LEG.hip;
    pose['knee' + side] = LEG.knee;
    pose['ankle' + side] = LEG.ankle;
    pose['hipOut' + side] = LIFT.kneesApart * d;
  }
  pose.spine = LIFT.spine * d;
  pose.neck = LIFT.neck * d;
  return writeArms(pose, LOW, d);
}

const PROBE = {};
const SPARE = {};

function standingCarry(pose) {
  for (const key of POSE_KEYS) pose[key] = 0;
  pose.pelvisY = HIP_HEIGHT_M;
  return writeCarry(pose, 1);
}

/** How deep a lift brings the hands of a figure drawn `scale` times life size to `heightM` above its soles (0..1). */
export function liftDepthFor(heightM, scale) {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    writeLift(standingCarry(SPARE), mid);
    if (handsOf(SPARE, PROBE).y * scale > heightM) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/**
 * How far the arms reach up (REACH share, 0..1) for the hands of a figure drawn `scale` times life size to come to
 * `heightM` above its soles: 0 at the carry's height and below.
 */
export function reachShareFor(heightM, scale) {
  const carry = handsOf(standingCarry(SPARE), PROBE).y * scale;
  writeReach(standingCarry(SPARE), 1);
  const reach = handsOf(SPARE, PROBE).y * scale;
  return Math.max(0, Math.min(1, (heightM - carry) / (reach - carry)));
}

/** How far in front of a figure drawn `scale` times life size its hands are at a lift of `depth` (m). */
export function liftReach(depth, scale) {
  writeLift(standingCarry(SPARE), depth);
  return handsOf(SPARE, PROBE).z * scale;
}

/* ---------- where the hands are ---------- */

/** A 3-vector turned by an XYZ Euler rotation (THREE's default order: Z first, then Y, then X), in place. */
function rotateXYZ(v, rx, ry, rz) {
  let c = Math.cos(rz);
  let s = Math.sin(rz);
  let x = v.x * c - v.y * s;
  let y = v.x * s + v.y * c;
  v.x = x;
  v.y = y;
  c = Math.cos(ry);
  s = Math.sin(ry);
  x = v.x * c + v.z * s;
  let z = -v.x * s + v.z * c;
  v.x = x;
  v.z = z;
  c = Math.cos(rx);
  s = Math.sin(rx);
  y = v.y * c - v.z * s;
  z = v.y * s + v.z * c;
  v.y = y;
  v.z = z;
  return v;
}

const P = { x: 0, y: 0, z: 0 };

/** One hand's palm in the figure's own axes (m, unscaled; +z its front, y up from its soles): writes out. */
function palm(pose, side, out) {
  const key = side > 0 ? 'L' : 'R';
  // down the forearm, through the elbow, the upper arm and the shoulder, the waist, the hips
  P.x = 0;
  P.y = -GRIP_M;
  P.z = 0;
  rotateXYZ(P, -pose['elbow' + key], 0, side * pose['elbowIn' + key]);
  P.y -= BODY.upperArmM;
  rotateXYZ(P, -pose['fwd' + key], 0, side * pose['out' + key]);
  P.x += side * BODY.shoulderHalfM;
  P.y += BODY.shoulderUpM;
  rotateXYZ(P, pose.spine, pose.spineTwist, pose.spineSide);
  P.y += BODY.waistUpM;
  rotateXYZ(P, pose.pitch, 0, pose.roll);
  P.y += pose.pelvisY;
  out.x = P.x;
  out.y = P.y;
  out.z = P.z;
  return out;
}

const LEFT = { x: 0, y: 0, z: 0 };
const RIGHT = { x: 0, y: 0, z: 0 };

/**
 * Where a load held in both hands is, in the figure's own axes (m, unscaled): out.x, out.y, out.z the middle
 * between the palms, out.apartM how far apart they are (the load's width they grip).
 */
export function handsOf(pose, out) {
  palm(pose, 1, LEFT);
  palm(pose, -1, RIGHT);
  out.x = (LEFT.x + RIGHT.x) / 2;
  out.y = (LEFT.y + RIGHT.y) / 2;
  out.z = (LEFT.z + RIGHT.z) / 2;
  out.apartM = Math.hypot(LEFT.x - RIGHT.x, LEFT.y - RIGHT.y, LEFT.z - RIGHT.z);
  return out;
}
