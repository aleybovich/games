// What the game asks of the designer's moves beyond playing them (actors/person-moves.js, which stays as it came): a
// shorter stride with the feet still planted, a turn on the spot with something in the arms, a hand led to a
// handle. Works on the angles a move gave, for the person of actors/person.js. Pure.
import { pose, MOVES } from './actors/person-moves.js';

const LEG = 0.44;                     // thigh and shin are as long as each other
const CARRY_DIP_M = 0.092;            // how much lower the hips are held with the nozzle on the shoulder, at rest
const UPPER = ['spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR'];
const SIDES = ['L', 'R'];

/** Bends a leg so that its ankle is `drop` under the hip and `z` ahead of it, the sole level, the toe turned out by `toe`. */
function bendLeg(joints, side, drop, z, toe) {
  const half = Math.acos(Math.min(1, Math.hypot(drop, z) / (2 * LEG)));
  const hip = -Math.atan2(z, drop) - half, pitch = -hip - 2 * half, ankle = joints['ankle' + side];
  joints['hip' + side][0] = hip;
  joints['knee' + side][0] = 2 * half;
  ankle[0] = toe ? Math.atan2(Math.sin(pitch), Math.cos(pitch) * Math.cos(toe)) : pitch;
  ankle[1] = toe ? Math.asin(Math.cos(pitch) * Math.sin(toe)) : 0;
  ankle[2] = toe ? Math.atan2(Math.sin(pitch) * Math.sin(toe), Math.cos(toe)) : 0;
}
const arms = pose('walkCarry', 0), hanging = pose('stand', 0);
/** Lets the legs take `share` of the move's own step (0: they stand together), the hips then `dip` lower than standing. */
function restride(out, share, dip) {
  const { joints } = out;
  for (const side of SIDES) {
    const hip = joints['hip' + side][0], shin = hip + joints['knee' + side][0];
    const drop = LEG * (Math.cos(hip) + Math.cos(shin)), z = -LEG * (Math.sin(hip) + Math.sin(shin));
    bendLeg(joints, side, 2 * LEG - dip + (drop - 2 * LEG + dip) * share, z * share, 0);
  }
  out.root[1] = -dip + (out.root[1] + dip) * share;
}
/** Lays the arms and back of somebody carrying the nozzle over what the legs do. */
function load(out, phase) {
  const { joints } = out, eased = v => v * v * (3 - 2 * v);
  for (const name of UPPER) for (let k = 0; k < 3; k++) joints[name][k] = arms.joints[name][k];
  SIDES.forEach((side, i) => {
    const v = Math.max(0, Math.min(1, phase * 2 - i)), lift = Math.sin(v * Math.PI) ** 2;
    bendLeg(joints, side, 2 * LEG - CARRY_DIP_M - 0.081 * lift, (i ? 1 : -1) * 0.044 * lift, 0.38 * (eased(v) - phase));
  });
  out.root[1] = -CARRY_DIP_M;
}
const UPPER_M = 0.3, FORE_M = 0.34, SHOULDER = [0.23, 1.45, 0];
/** Leads the left hand to a point of the person's own frame, sitting or standing upright; share: how much of it. */
export function leadHand(joints, x, y, z, share) {
  const dx = x - SHOULDER[0], dy = y - SHOULDER[1], dz = z - SHOULDER[2];
  const far = Math.min(UPPER_M + FORE_M, Math.hypot(dx, dy, dz)), flat = Math.hypot(dx, dz);
  const bend = -Math.acos(Math.max(-1, Math.min(1, (far * far - UPPER_M * UPPER_M - FORE_M * FORE_M) / (2 * UPPER_M * FORE_M))));
  const raise = -Math.atan2(flat, -dy) - Math.atan2(FORE_M * Math.sin(bend), UPPER_M + FORE_M * Math.cos(bend));
  const shoulder = joints.shoulderL, elbow = joints.elbowL;
  shoulder[0] += (raise - shoulder[0]) * share;
  shoulder[1] += (Math.atan2(dx, dz) - shoulder[1]) * share;
  shoulder[2] -= shoulder[2] * share;
  elbow[0] += (bend - elbow[0]) * share;
}
/**
 * The pose of a person as tanker-act.js describes one ({ move, phase, stride, load, together }), into `out` as pose()
 * fills it. The heading is the caller's, except in the climbs, which turn by themselves.
 */
export function posePerson(person, out) {
  pose(person.move, person.phase, out);
  if (MOVES[person.move].travel) {
    const carrying = person.move === 'walkCarry', rest = carrying ? arms : hanging;
    restride(out, person.stride, carrying ? CARRY_DIP_M : 0);
    for (const name of UPPER) for (let k = 0; k < 3; k++) out.joints[name][k] = rest.joints[name][k] + (out.joints[name][k] - rest.joints[name][k]) * person.stride;
  }
  else if (person.together) restride(out, 0, -out.root[1]);
  if (person.move === 'turn') {
    out.yaw = 0;
    if (person.load) load(out, person.phase);
  }
  return out;
}
