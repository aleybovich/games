// Search and rescue: how a person holds themselves. A pose is a set of joint angles for the figure (figure-view.js):
// standing about, waving, walking and wading (the feet planted: the stride follows the ground covered), swimming,
// treading water, sitting, rowing, and the moves that take a moment (climbing out of the water onto a float, up into
// a cabin door, a long step across a gap, sitting down). Every pose is a function of time or of the way covered, and
// two poses blend into each other (mixPose). Pure: no THREE, nothing allocated once the module has loaded.
import { BODY, HIP_HEIGHT_M, legToAnkle } from './body-model.js';

const TWO_PI = Math.PI * 2;

/**
 * A pose: angles in radians, pelvisY in metres. pelvisY: the hips above what the figure stands on (or the water it
 * swims in). pitch, roll: the whole body tipped forward, and to its left, about the hips. spine, spineTwist,
 * spineSide: the chest bent forward, turned to the left and tipped to the left on the pelvis. neck: the head tipped
 * back; headYaw: turned left. Arms (L and R): fwd swings the upper arm forward and up (PI: straight up), out lifts
 * it sideways, elbow bends the forearm forward, elbowIn inward. Legs: hip swings the thigh forward, hipOut sideways,
 * knee bends the shin back, ankle lifts the toes.
 */
export const POSE_KEYS = Object.freeze([
  'pelvisY', 'pitch', 'roll', 'spine', 'spineTwist', 'spineSide', 'neck', 'headYaw',
  'fwdL', 'fwdR', 'outL', 'outR', 'elbowL', 'elbowR', 'elbowInL', 'elbowInR',
  'hipL', 'hipR', 'hipOutL', 'hipOutR', 'kneeL', 'kneeR', 'ankleL', 'ankleR',
]);

export function createPose() {
  const pose = {};
  for (const key of POSE_KEYS) pose[key] = 0;
  return standStraight(pose);
}

export function copyPose(from, to) {
  for (const key of POSE_KEYS) to[key] = from[key];
  return to;
}

/** out = a + (b - a) * t, joint by joint; out may be a or b. */
export function mixPose(a, b, t, out) {
  for (const key of POSE_KEYS) out[key] = a[key] + (b[key] - a[key]) * t;
  return out;
}

const REST = Object.freeze({ out: 0.07, elbow: 0.14 });

function standStraight(pose) {
  for (const key of POSE_KEYS) pose[key] = 0;
  pose.pelvisY = HIP_HEIGHT_M;
  pose.outL = REST.out;
  pose.outR = REST.out;
  pose.elbowL = REST.elbow;
  pose.elbowR = REST.elbow;
  return pose;
}

function smooth(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function ramp(from, to, value) {
  return smooth((value - from) / (to - from));
}

function fraction(value) {
  return value - Math.floor(value);
}

/* ---------- standing: idle, waving ---------- */

const IDLE = Object.freeze({ breathRate: 1.5, breath: 0.012, shiftRate: 0.42, roll: 0.035, knee: 0.2, lookRate: 0.27, look: 0.3 });

/** Standing about: breathing, the weight going from one leg to the other, the head looking round. */
export function writeIdle(pose, timeS, member) {
  standStraight(pose);
  const breath = Math.sin(timeS * IDLE.breathRate + member.offset);
  const shift = Math.sin(timeS * IDLE.shiftRate * member.tempo + member.offset * 2);
  pose.spine = IDLE.breath * breath;
  pose.outL += IDLE.breath * breath;
  pose.outR += IDLE.breath * breath;
  pose.roll = IDLE.roll * shift;
  pose.spineSide = -IDLE.roll * shift;
  pose.hipOutL = -pose.roll;
  pose.hipOutR = pose.roll;
  restLeg(pose, 'L', Math.max(0, -shift));
  restLeg(pose, 'R', Math.max(0, shift));
  pose.headYaw = IDLE.look * Math.sin(timeS * IDLE.lookRate + member.offset * 3);
  return pose;
}

/** The leg that carries no weight gives at the knee, its foot staying flat where it is. */
function restLeg(pose, side, amount) {
  const knee = IDLE.knee * amount;
  pose['knee' + side] = knee;
  pose['hip' + side] = knee / 2;
  pose['ankle' + side] = knee / 2;
}

const WAVE = Object.freeze({
  rate: 4.4, rateBig: 1.4, raise: 2.5, sweep: 0.3, elbow: 0.35, elbowSweep: 0.4, rest: 0.1, sway: 0.03, look: 0.16,
});

/**
 * Waving. big 0..1: 0 is one arm up, 1 both arms overhead sweeping together (the signal for help). The feet stay
 * where they are.
 */
export function writeWave(pose, timeS, member, big) {
  writeIdle(pose, timeS, member);
  const beat = timeS * (WAVE.rate + WAVE.rateBig * big) * member.tempo + member.offset;
  const sweep = Math.sin(beat);
  const late = Math.sin(beat - 0.7);
  pose.outR = WAVE.raise + WAVE.sweep * sweep;
  pose.elbowInR = WAVE.elbow + WAVE.elbowSweep * late;
  pose.elbowR = 0;
  pose.outL = WAVE.rest + (WAVE.raise - WAVE.sweep * sweep - WAVE.rest) * big;
  pose.elbowInL = (WAVE.elbow - WAVE.elbowSweep * late) * big;
  pose.elbowL = REST.elbow * (1 - big);
  pose.spineSide += WAVE.sway * sweep * (0.5 + 0.5 * big);
  pose.neck = WAVE.look;
  pose.headYaw = 0;
  return pose;
}

/* ---------- at work on an engine ---------- */

const WORK = Object.freeze({ lean: 0.2, spine: 0.3, reach: 1.45, elbow: 0.55, wrenchRate: 5.2, wrench: 0.22, shiftRate: 0.6, shift: 0.12, peerRate: 0.23 });

/**
 * Working on an engine at shoulder height in front of them: leaning in, both hands up in it, the right one
 * turning a spanner in short strokes, the weight shifting, a look down at the tool now and then.
 */
export function writeWork(pose, timeS, member) {
  standStraight(pose);
  const stroke = Math.sin(timeS * WORK.wrenchRate * member.tempo + member.offset);
  const shift = Math.sin(timeS * WORK.shiftRate + member.offset);
  const busy = 0.5 + 0.5 * Math.sin(timeS * 0.9 + member.offset * 2);
  pose.pitch = WORK.lean;
  pose.spine = WORK.spine + 0.04 * shift;
  pose.spineTwist = WORK.shift * shift;
  pose.neck = 0.22 - 0.3 * Math.max(0, Math.sin(timeS * WORK.peerRate * Math.PI * 2 + member.offset));
  pose.fwdL = WORK.reach + 0.1 * shift;
  pose.elbowL = WORK.elbow;
  pose.outL = 0.2;
  pose.fwdR = WORK.reach - 0.12 + WORK.wrench * 0.4 * stroke * busy;
  pose.elbowR = WORK.elbow + 0.25 + WORK.wrench * stroke * busy;
  pose.elbowInR = 0.2 * stroke * busy;
  pose.outR = 0.16;
  pose.kneeL = 0.16;
  pose.hipL = 0.08;
  pose.ankleL = 0.08;
  pose.hipR = -0.12;
  return pose;
}

const POUR = Object.freeze({ reach: 1.2, elbow: 0.95, tipRate: 0.35, tip: 0.1 });

/** Pouring from a can held in both hands at chest height into a filler in front of them, tipping it further as it empties. */
export function writePour(pose, timeS, member) {
  standStraight(pose);
  const sway = Math.sin(timeS * 1.1 + member.offset);
  const tip = POUR.tip * Math.sin(timeS * POUR.tipRate + member.offset);
  pose.pitch = 0.1;
  pose.spine = 0.18 + 0.02 * sway;
  pose.neck = -0.18;
  pose.fwdR = POUR.reach + 0.25 + tip;
  pose.elbowR = POUR.elbow - 0.2;
  pose.outR = 0.3;
  pose.fwdL = POUR.reach - 0.2;
  pose.elbowL = POUR.elbow + 0.2;
  pose.elbowInL = 0.35;
  pose.kneeL = 0.1;
  pose.kneeR = 0.1;
  return pose;
}

/* ---------- walking and wading ---------- */

/**
 * The walk: a stride (two steps) is strideM long, a foot is on the ground for `duty` of it, landing frontShare of
 * that way in front of the hip. Wading shortens the stride and lifts the knees.
 */
const WALK = Object.freeze({
  strideM: 1.24, wadeStrideM: 0.82, narrowStrideM: 0.9, duty: 0.6, frontShare: 0.43,
  dropM: 0.05, bobM: 0.016, liftM: 0.07, heelM: 0.07, heelPitch: 0.25, toePitch: 0.5,
  arm: 0.38, elbow: 0.22, elbowSwing: 0.2, twist: 0.1, roll: 0.035, lean: 0.045,
  wadeDeepM: 0.9, wadeLiftM: 0.2, wadeArmOut: 0.55, wadeElbow: 0.5, wadeLean: 0.09, wadeRoll: 0.03,
  narrowArmOut: 0.3,
});

const LEG = { hip: 0, knee: 0, ankle: 0 };
const FOOT = { fwd: 0, up: 0, pitch: 0 };

/** How deep in the wading a figure is, 0 (dry) to 1 (to the chest), for water `depthM` deep where it stands. */
function wadeShare(depthM) {
  return Math.max(0, Math.min(1, depthM / WALK.wadeDeepM));
}

/** The length of a stride (m): shorter in water and on something narrow. */
export function strideLength(depthM, narrow) {
  const dry = narrow ? WALK.narrowStrideM : WALK.strideM;
  return dry + (WALK.wadeStrideM - dry) * wadeShare(depthM);
}

/** How high the foot is lifted in the swing (m): high out of shallow water, less once the water is past the knee. */
function swingLift(depthM) {
  const shallow = Math.max(0, Math.min(1, depthM / 0.35));
  const deep = Math.max(0, Math.min(1, (depthM - 0.45) / 0.4));
  return WALK.liftM + WALK.wadeLiftM * shallow * (1 - 0.6 * deep);
}

/**
 * Where one foot's ankle is at `cycle` 0..1 of its stride, in front of and above the ground under the hip: on the
 * ground it goes back exactly as fast as the body goes forward (it stays where it was put), then swings ahead.
 */
function footAt(cycle, strideM, liftM, out) {
  const span = WALK.duty * strideM;
  const front = WALK.frontShare * span;
  if (cycle < WALK.duty) {
    const along = cycle / WALK.duty;
    const heelOff = ramp(0.68, 1, along);
    out.fwd = front - span * along;
    out.up = BODY.ankleM + WALK.heelM * heelOff;
    out.pitch = WALK.heelPitch * (1 - ramp(0, 0.16, along)) - WALK.toePitch * heelOff;
    return out;
  }
  const swing = (cycle - WALK.duty) / (1 - WALK.duty);
  out.fwd = front - span + span * smooth(swing);
  out.up = BODY.ankleM + WALK.heelM * (1 - swing) + liftM * Math.sin(Math.PI * swing);
  out.pitch = -WALK.toePitch + (WALK.toePitch + WALK.heelPitch) * smooth(swing);
  return out;
}

function placeLeg(pose, side, cycle, strideM, liftM) {
  footAt(cycle, strideM, liftM, FOOT);
  legToAnkle(FOOT.fwd, FOOT.up - pose.pelvisY, FOOT.pitch, LEG);
  pose['hip' + side] = LEG.hip;
  pose['knee' + side] = LEG.knee;
  pose['ankle' + side] = LEG.ankle;
}

/**
 * Walking. strides: the way covered so far in strides (the left heel lands at every whole number), so the feet
 * never slide. depthM: the water the figure wades through (0: dry); narrow: on a float or a gunwale, arms out a
 * little for balance.
 */
export function writeWalk(pose, strides, depthM, narrow) {
  standStraight(pose);
  const wade = wadeShare(depthM);
  const cycle = fraction(strides);
  const turn = TWO_PI * cycle;
  const strideM = strideLength(depthM, narrow);
  pose.pelvisY = HIP_HEIGHT_M - WALK.dropM - WALK.bobM * Math.cos(2 * turn);
  placeLeg(pose, 'L', cycle, strideM, swingLift(depthM));
  placeLeg(pose, 'R', fraction(cycle + 0.5), strideM, swingLift(depthM));
  pose.roll = (WALK.roll + WALK.wadeRoll * wade) * Math.sin(turn);
  pose.hipOutL = -pose.roll;
  pose.hipOutR = pose.roll;
  pose.spineSide = -0.8 * pose.roll;
  pose.spineTwist = WALK.twist * Math.cos(turn);
  pose.spine = WALK.lean + WALK.wadeLean * wade;
  swingArms(pose, Math.cos(turn), wade, narrow);
  return pose;
}

/** The arms swing against the legs; in the water (and on a float) they are held out. */
function swingArms(pose, leftLegForward, wade, narrow) {
  const swing = WALK.arm * (1 - 0.6 * wade) * (narrow ? 0.6 : 1);
  const out = REST.out + WALK.wadeArmOut * wade + (narrow ? WALK.narrowArmOut : 0);
  const elbow = WALK.elbow + WALK.wadeElbow * wade;
  pose.fwdL = -swing * leftLegForward;
  pose.fwdR = swing * leftLegForward;
  pose.elbowL = elbow + WALK.elbowSwing * Math.max(0, -leftLegForward);
  pose.elbowR = elbow + WALK.elbowSwing * Math.max(0, leftLegForward);
  pose.outL = out;
  pose.outR = out;
}

/* ---------- key frames ---------- */

/** A whole pose from the joints that differ from standing straight. */
function frame(joints) {
  return Object.freeze(Object.assign(standStraight({}), joints));
}

/** The same joints on both sides: { fwd: 1 } -> { fwdL: 1, fwdR: 1 }. */
function both(joints) {
  const out = {};
  for (const key in joints) {
    out[key + 'L'] = joints[key];
    out[key + 'R'] = joints[key];
  }
  return out;
}

/** A track: [[at 0..1, joints], ...] in order -> [{ at, pose }]. */
function track(frames) {
  return Object.freeze(frames.map(([at, joints]) => Object.freeze({ at, pose: frame(joints) })));
}

/** The pose of a track at `at` 0..1, eased from key frame to key frame. A cycle runs on from its last into its first. */
function sampleTrack(frames, at, cycle, out) {
  const last = frames.length - 1;
  let index = 0;
  while (index < last && frames[index + 1].at <= at) index++;
  const from = frames[index];
  const to = index < last ? frames[index + 1] : frames[cycle ? 0 : last];
  const until = index < last ? to.at : 1;
  const span = until - from.at;
  return mixPose(from.pose, to.pose, span > 0 ? smooth((at - from.at) / span) : 1, out);
}

/* ---------- in the water ---------- */

const SWIM = Object.freeze({ rate: 0.85, pelvisM: -0.25, bobM: 0.035, pitch: 1.22 });

/** Breast stroke, the head held up: reach, pull wide, hands back under the chin; the legs draw up and kick. */
const STROKE = track([
  [0, { pitch: SWIM.pitch, spine: -0.14, neck: 1.0, ...both({ fwd: 2.95, out: 0.12, elbow: 0.08, hip: -0.12, hipOut: 0.05, knee: 0.08, ankle: -0.6 }) }],
  [0.3, { pitch: SWIM.pitch, spine: -0.2, neck: 1.05, ...both({ fwd: 2.15, out: 1.15, elbow: 0.45, hip: 0.1, hipOut: 0.15, knee: 0.5, ankle: -0.4 }) }],
  [0.52, { pitch: SWIM.pitch, spine: -0.1, neck: 0.95, ...both({ fwd: 1.25, out: 0.45, elbow: 2.0, hip: 0.85, hipOut: 0.5, knee: 1.7, ankle: 0.3 }) }],
  [0.72, { pitch: SWIM.pitch, spine: -0.12, neck: 1.0, ...both({ fwd: 2.6, out: 0.2, elbow: 0.5, hip: 0.25, hipOut: 0.6, knee: 0.35, ankle: -0.2 }) }],
  [0.86, { pitch: SWIM.pitch, spine: -0.14, neck: 1.0, ...both({ fwd: 2.95, out: 0.12, elbow: 0.08, hip: -0.12, hipOut: 0.05, knee: 0.08, ankle: -0.6 }) }],
]);

/** Where a swimmer is in the stroke, 0..1 (the kick lands at about 0.7). */
export function strokeCycle(timeS, member) {
  return fraction(timeS * SWIM.rate * member.tempo + member.offset / TWO_PI);
}

/** Swimming: the body flat at the surface, the head above it, bobbing with the stroke. */
export function writeSwim(pose, timeS, member) {
  const cycle = strokeCycle(timeS, member);
  sampleTrack(STROKE, cycle, true, pose);
  pose.pelvisY = SWIM.pelvisM + SWIM.bobM * Math.sin(TWO_PI * (cycle - 0.3));
  return pose;
}

const TREAD = Object.freeze({ pelvisM: -0.42, bobM: 0.025, rate: 3.1, pitch: 0.14 });

/** Treading water: upright, the water at the chest, the arms sculling, the legs pedalling. */
export function writeTread(pose, timeS, member) {
  standStraight(pose);
  const beat = timeS * TREAD.rate * member.tempo + member.offset;
  const scull = Math.sin(beat);
  pose.pelvisY = TREAD.pelvisM + TREAD.bobM * Math.sin(beat * 0.6);
  pose.pitch = TREAD.pitch;
  pose.neck = 0.12;
  pose.fwdL = pose.fwdR = 0.55;
  pose.outL = 0.95 + 0.25 * scull;
  pose.outR = 0.95 - 0.25 * scull;
  pose.elbowL = 0.6 + 0.2 * scull;
  pose.elbowR = 0.6 - 0.2 * scull;
  pose.hipL = 0.5 + 0.35 * scull;
  pose.hipR = 0.5 - 0.35 * scull;
  pose.kneeL = 0.95 + 0.4 * Math.sin(beat + 1);
  pose.kneeR = 0.95 - 0.4 * Math.sin(beat + 1);
  pose.hipOutL = pose.hipOutR = 0.22;
  return pose;
}

/* ---------- in the skiff ---------- */

/** The hips of somebody sitting on a thwart are this high above the floor boards (m). */
export const SEAT_HIP_M = 0.3;

const SIT = frame({ pelvisY: SEAT_HIP_M, spine: 0.2, ...both({ hip: 1.9, knee: 1.35, ankle: -0.55, hipOut: 0.12, fwd: 0.85, elbow: 0.75, out: 0.12 }) });

/** Sitting on a thwart, hands on the knees. */
export function writeSit(pose, timeS, member) {
  copyPose(SIT, pose);
  pose.spine += IDLE.breath * Math.sin(timeS * IDLE.breathRate + member.offset);
  pose.headYaw = 0.2 * Math.sin(timeS * IDLE.lookRate + member.offset);
  return pose;
}

const ROW = Object.freeze({ rate: 0.55 });

/** A rowing stroke: reach forward to the catch, pull through leaning back, hands away. */
const ROWING = track([
  [0, { pelvisY: SEAT_HIP_M, spine: 0.5, neck: 0.25, ...both({ hip: 2.05, knee: 1.75, ankle: -0.3, fwd: 1.3, elbow: 0.1, out: 0.16 }) }],
  [0.42, { pelvisY: SEAT_HIP_M, spine: -0.22, neck: -0.05, ...both({ hip: 1.62, knee: 0.6, ankle: -0.7, fwd: 0.35, elbow: 1.75, out: 0.3 }) }],
  [0.55, { pelvisY: SEAT_HIP_M, spine: -0.2, neck: -0.05, ...both({ hip: 1.62, knee: 0.6, ankle: -0.7, fwd: 0.5, elbow: 1.4, out: 0.26 }) }],
]);

/** Where a rower is in the stroke, 0..1: the oars are in the water from 0 to ROW_DRIVE. */
export function rowCycle(timeS) {
  return fraction(timeS * ROW.rate);
}

export const ROW_DRIVE = 0.42;

/** Rowing, in time with the oars (rowCycle). */
export function writeRow(pose, timeS) {
  return sampleTrack(ROWING, rowCycle(timeS), true, pose);
}

/* ---------- moves ---------- */

/**
 * A move: a pose track and where the figure is on its way meanwhile ([at, across 0..1, up 0..1]: across from where
 * it set off to where it ends up, up from the level it left to the level it reaches).
 */
function move(seconds, way, frames) {
  return Object.freeze({ seconds, way: Object.freeze(way), frames: track(frames) });
}

export const MOVES = Object.freeze({
  /** Out of the water onto a float: hands on the deck, a pull, the chest over it, a knee up, standing. */
  climbOut: move(3.6, [[0, 0, 0], [0.2, 0.18, 0], [0.5, 0.55, 0.5], [0.72, 0.92, 1], [1, 1, 1]], [
    [0, { pelvisY: TREAD.pelvisM, pitch: 0.12, neck: 0.3, ...both({ fwd: 1.3, out: 0.3, elbow: 0.5, hip: 0.45, knee: 0.9 }) }],
    [0.2, { pelvisY: TREAD.pelvisM + 0.04, pitch: 0.1, neck: 0.35, ...both({ fwd: 2.2, out: 0.2, elbow: 0.35, hip: 0.3, knee: 0.7 }) }],
    [0.5, { pelvisY: 0.32, pitch: 0.95, neck: 0.5, ...both({ fwd: 1.0, out: 0.35, elbow: 1.45, hip: -0.15, knee: 0.35 }) }],
    [0.72, { pelvisY: 0.42, pitch: 0.6, neck: 0.3, ...both({ fwd: 0.7, out: 0.3, elbow: 0.7 }), hipL: 1.95, kneeL: 2.2, hipR: 0.45, kneeR: 1.75 }],
    [0.84, { pelvisY: 0.62, pitch: 0.32, ...both({ fwd: 0.4, out: 0.45, elbow: 0.5, hip: 1.25, knee: 1.9, ankle: 0.65 }) }],
    [1, {}],
  ]),
  /** From a float up into the cabin door: hands on the frame, a foot on the step, up, ducking in. */
  climbIn: move(2.8, [[0, 0, 0], [0.22, 0.12, 0], [0.58, 0.5, 0.6], [0.82, 0.8, 1], [1, 1, 1]], [
    [0, {}],
    [0.22, { ...both({ fwd: 2.35, out: 0.25, elbow: 0.35 }), hipL: 1.35, kneeL: 1.5, ankleL: 0.15 }],
    [0.58, { pelvisY: 0.8, pitch: 0.25, ...both({ fwd: 1.6, out: 0.3, elbow: 1.0 }), hipL: 1.0, kneeL: 1.2, hipR: 0.1, kneeR: 0.7 }],
    [0.82, { pelvisY: 0.62, pitch: 0.62, neck: 0.3, ...both({ fwd: 0.9, out: 0.2, elbow: 0.8, hip: 1.3, knee: 1.6, ankle: 0.3 }) }],
    [1, { pelvisY: 0.5, pitch: 0.45, ...both({ fwd: 0.6, elbow: 0.8, hip: 1.45, knee: 1.6 }) }],
  ]),
  /** A long step across a gap and up (or down): the leading leg reaches, the weight follows, the other leg comes after. */
  stepAcross: move(2.0, [[0, 0, 0], [0.2, 0.06, 0], [0.52, 0.5, 0.5], [0.84, 0.94, 1], [1, 1, 1]], [
    [0, {}],
    [0.24, { pelvisY: 0.93, spine: 0.1, ...both({ out: 0.45, elbow: 0.4 }), hipL: 1.15, kneeL: 1.25, ankleL: 0.1 }],
    [0.52, { pelvisY: 0.8, pitch: 0.16, spine: 0.12, ...both({ out: 0.55, elbow: 0.5 }), hipL: 0.95, kneeL: 1.0, hipR: -0.4, kneeR: 0.2, ankleR: -0.4 }],
    [0.8, { pelvisY: 0.88, spine: 0.08, ...both({ out: 0.35, elbow: 0.4 }), hipL: 0.25, kneeL: 0.45, ankleL: 0.2, hipR: 0.35, kneeR: 1.15 }],
    [1, {}],
  ]),
  /** Sitting down on a thwart. */
  sitDown: move(1.3, [[0, 0, 0], [1, 1, 1]], [
    [0, {}],
    [0.5, { pelvisY: 0.6, spine: 0.55, ...both({ hip: 1.45, knee: 1.55, ankle: 0.1, fwd: 0.7, elbow: 0.5, out: 0.3 }) }],
    [1, SIT],
  ]),
  /** Getting up from a thwart. */
  standUp: move(1.2, [[0, 0, 0], [1, 1, 1]], [
    [0, SIT],
    [0.5, { pelvisY: 0.6, spine: 0.6, ...both({ hip: 1.45, knee: 1.55, ankle: 0.1, fwd: 0.7, elbow: 0.5, out: 0.35 }) }],
    [1, {}],
  ]),
});

/**
 * A move at `at` 0..1 of it (backward: played from its end to its start, as climbing down is climbing up reversed):
 * writes the pose and out.across, out.up (0..1, the share of the way and of the height covered).
 */
export function writeMove(pose, moveOf, at, backward, out) {
  const through = backward ? 1 - at : at;
  sampleTrack(moveOf.frames, through, false, pose);
  sampleWay(moveOf.way, through, out);
  if (!backward) return pose;
  out.across = 1 - out.across;
  out.up = 1 - out.up;
  return pose;
}

function sampleWay(way, at, out) {
  let index = 0;
  while (index < way.length - 2 && way[index + 1][0] <= at) index++;
  const from = way[index];
  const to = way[index + 1];
  const share = smooth((at - from[0]) / (to[0] - from[0]));
  out.across = from[1] + (to[1] - from[1]) * share;
  out.up = from[2] + (to[2] - from[2]) * share;
  return out;
}
