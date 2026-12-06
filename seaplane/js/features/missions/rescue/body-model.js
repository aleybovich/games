// Search and rescue: the measurements of a person (the joints of the figure, figure-view.js) and the one piece of
// anatomy the poses need: where the thigh and the shin go for a foot to be at a given spot (two-bone leg IK). Pure.

/**
 * A person 1.76 m tall, in metres. The head is 1/7.5 of the height. Joints: the hips (the origin of the pelvis), the
 * waist above them, the shoulders and the head's pivot above the waist; knee, ankle, elbow and wrist down the limbs.
 */
export const BODY = Object.freeze({
  heightM: 1.76,
  ankleM: 0.085,
  shinM: 0.43,
  thighM: 0.445,
  hipHalfM: 0.088,
  waistUpM: 0.13,
  shoulderUpM: 0.345,
  shoulderHalfM: 0.176,
  neckUpM: 0.425,
  headM: 0.235,
  upperArmM: 0.285,
  forearmM: 0.25,
  handM: 0.17,
  footM: 0.25,
});

/** The hips of a person standing straight are this high above the soles (m). */
export const HIP_HEIGHT_M = BODY.ankleM + BODY.shinM + BODY.thighM;

/** A leg is never stretched beyond this share of its length: the knee keeps a little bend. */
const REACH_MAX = 0.997;

/**
 * Where a leg goes for its ankle to be `fwdM` in front of the hip joint and `upM` above it (negative: below).
 * footPitch: how far the toes point up from level (radians). Writes out.hip (the thigh swung forward), out.knee (the
 * shin bent back) and out.ankle (the foot's toes up, relative to the shin's rest) and returns it. A spot out of reach
 * is taken as far along its direction as the leg goes.
 */
export function legToAnkle(fwdM, upM, footPitch, out) {
  const thigh = BODY.thighM;
  const shin = BODY.shinM;
  const reach = Math.min(Math.hypot(fwdM, upM), (thigh + shin) * REACH_MAX);
  const inner = Math.acos(clampUnit((thigh * thigh + shin * shin - reach * reach) / (2 * thigh * shin)));
  const lift = Math.acos(clampUnit((thigh * thigh + reach * reach - shin * shin) / (2 * thigh * Math.max(reach, 1e-6))));
  out.hip = Math.atan2(fwdM, -upM) + lift;
  out.knee = Math.PI - inner;
  out.ankle = out.knee - out.hip + footPitch;
  return out;
}

function clampUnit(value) {
  return Math.max(-1, Math.min(1, value));
}

/**
 * Where the ankle is for a leg's angles, in front of and above the hip joint: writes out.fwd, out.up. The inverse of
 * legToAnkle (tests, and the feet's planting).
 */
export function ankleOfLeg(hip, knee, out) {
  const shinAngle = hip - knee;
  out.fwd = BODY.thighM * Math.sin(hip) + BODY.shinM * Math.sin(shinAngle);
  out.up = -BODY.thighM * Math.cos(hip) - BODY.shinM * Math.cos(shinAngle);
  return out;
}
