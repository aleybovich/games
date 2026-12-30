// How a person of the ground crew is posed: the designer's moves for them (actors/crew-moves.js) and the plain ones of
// everybody (actors/person-moves.js: they have the same bones), a step made longer or shorter with the feet still
// planted, and one pose melting into the next. Pure.
import { pose as crewPose, MOVES as CREW } from './actors/crew-moves.js';
import { pose as plainPose, MOVES as PLAIN } from './actors/person-moves.js';

const LEG = 0.44;                     // thigh and shin are as long as each other
const HANDS_IN_RAD = 0.27;            // a rocket is held between the hands: the arms come in by this
const SIDES = ['L', 'R'], NAMES = ['hips', 'spine', 'chest', 'neck', 'head', ...SIDES.flatMap(side => ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].map(name => name + side))];

/** A move by its name, the crew's own before the common ones: { seconds, loop, cycleM: metres a cycle covers, passing: where in it the feet pass each other }. */
export const MOVE = {};
for (const [name, { seconds, loop, travel }] of Object.entries(PLAIN)) MOVE[name] = { seconds, loop, cycleM: travel, passing: 0.25 };
// (the crew's travel is metres a second, not a cycle; a foot is under the hip in the middle of its time on the ground)
for (const [name, { seconds, loop, travel }] of Object.entries(CREW)) MOVE[name] = { seconds, loop, cycleM: travel * seconds, passing: name === 'duckRun' ? 0.185 : 0.27 };

const scratch = {};
/** How far ahead of where the move began its hips are at `phase`, metres (crouching down to the ground carries a person forward). */
export const shiftOf = (move, phase) => (CREW[move] && !CREW[move].loop ? crewPose(move, phase, scratch).root[2] : 0);

function restride(out, share) {
  const { joints } = out;
  for (const side of SIDES) {
    const hip = joints['hip' + side], knee = joints['knee' + side], ankle = joints['ankle' + side], shin = hip[0] + knee[0], sole = shin + ankle[0];
    const drop = LEG * (Math.cos(hip[0]) + Math.cos(shin)), z = -LEG * (Math.sin(hip[0]) + Math.sin(shin)) * share;
    const half = Math.acos(Math.min(1, Math.hypot(drop, z) / (2 * LEG)));
    hip[0] = -Math.atan2(z, drop) - half;
    knee[0] = 2 * half;
    ankle[0] = sole - hip[0] - knee[0];
  }
}
/** The rocket lies across the trolley and goes into the pod end on: how far it has been turned (0..1) at this moment of 'loadRocket'. */
export function rocketTurned(phase) {
  const v = Math.max(0, Math.min(1, (phase - 0.4) / 0.26));
  return v * v * (3 - 2 * v);
}
function poseOne({ move, phase, stride }, out) {
  if (CREW[move]) {
    crewPose(move, phase, out);
    if (!CREW[move].loop) out.root[2] = 0;                    // (crew-act.js has it in the person's place)
    if (move === 'loadRocket') {
      const held = rocketTurned(phase) * (1 - Math.max(0, (phase - 0.88) / 0.12));
      SIDES.forEach((side, i) => { out.joints['shoulder' + side][1] += (i ? 1 : -1) * HANDS_IN_RAD * held; });
    }
  } else {
    plainPose(move, phase, out);
    if (move === 'turn') out.yaw = 0;                          // (its heading too)
  }
  if (MOVE[move].cycleM && stride !== 1) restride(out, stride);
  return out;
}
const was = {};
/** The pose of a person as crew-act.js describes one ({ move, phase, stride, mix, was }) into `out`: { root, joints }. */
export function poseCrew(person, out) {
  poseOne(person, out);
  if (person.mix >= 1) return out;
  poseOne(person.was, was);
  const k = person.mix;
  for (let i = 0; i < 3; i++) out.root[i] = was.root[i] + (out.root[i] - was.root[i]) * k;
  for (const name of NAMES) for (let i = 0; i < 3; i++) out.joints[name][i] = was.joints[name][i] + (out.joints[name][i] - was.joints[name][i]) * k;
  return out;
}
