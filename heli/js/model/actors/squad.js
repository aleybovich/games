// Four soldiers as one thing, in a pose that does not move: the person of the game, posed, with a helmet, a rifle and a pack.
//   piece: 'kneeling' (in a loose row, rifles up), 'lying' (behind the rifle), 'walking' (one behind the other; step: 0 or 1, the two poses of the
//          stride: swap them about twice a second while the squad moves at 1.35 m/s). theirs: the enemy's, darker, without the band on the sleeve.
// Front +z, foot at y = 0. They stand in for nobody: no names, no badges.
import { soldier, tools } from './ground-parts.js';
import { pose as moving } from './person-moves.js';

export const JOINTS = {};
export const PIECES = ['kneeling', 'lying', 'walking'];
export const POINTS = { middle: { joint: null, at: [0, 0.6, 0] } };

// what the person in camouflage is made of, and what it becomes: jacket, trousers, helmet, gloves, boots
const OURS = { 0x938a62: 0x989162, 0x797553: 0x837c55, 0x686b49: 0x77794c, 0x373b35: 0x4a4636, 0x292b2b: 0x5a4a35 };
const THEIRS = { 0x938a62: 0x4d5a3e, 0x797553: 0x424d36, 0x686b49: 0x333e2b, 0x373b35: 0x26282a, 0x292b2b: 0x1f2020 };

/** Two links from a joint to a point `down` below it and `ahead` of it, the second bent by `way` (+1 a knee, -1 an elbow): [angle, bend]. */
function links(down, ahead, upper, lower, way) {
  const d = Math.min(upper + lower - 1e-3, Math.hypot(down, ahead)), bend = way * Math.acos(Math.max(-1, (d * d - upper * upper - lower * lower) / (2 * upper * lower)));
  return [-Math.atan2(ahead, down) - Math.atan2(lower * Math.sin(bend), upper + lower * Math.cos(bend)), bend];
}
/** Both hands to where the rifle is, in the place of the standing chest: [x, y, z] of the left and of the right one. */
function hands(joints, left, right) {
  for (const [name, s, [x, y, z]] of [['L', 1, left], ['R', -1, right]]) {
    const dx = x - s * 0.23, yaw = Math.atan2(dx, Math.max(0.02, z)), [arm, bend] = links(1.45 - y, Math.hypot(dx, z), 0.3, 0.33, -1);
    joints['shoulder' + name] = [arm, yaw, 0];
    joints['elbow' + name] = [bend, 0, 0];
  }
}
function legs(joints, name, drop, ahead, foot, lean) {
  const [thigh, knee] = links(drop, ahead, 0.44, 0.44, 1);
  joints['hip' + name] = [thigh - lean, 0, 0];
  joints['knee' + name] = [knee, 0, 0];
  joints['ankle' + name] = [foot - thigh - knee, 0, 0];
}

const POSES = {
  kneeling(i) {
    const joints = { hips: [0.1, 0, 0], spine: [0.08, 0, 0], chest: [i % 2 ? 0 : 0.06, 0, 0], head: [-0.12, 0, 0] };
    legs(joints, 'L', 0.44, 0.34, 0, 0.1);
    legs(joints, 'R', 0.33, -0.4, 1.3, 0.1);
    hands(joints, [0.02, 1.4, 0.47], [-0.09, 1.36, 0.2]);
    return { root: [0, -0.44, 0], joints };
  },
  lying(i) {
    // flat on the ground, the chest lifted on the elbows, the legs a little apart
    const joints = { hips: [1.52, 0, 0], spine: [-0.04, 0, 0], chest: [-0.08, 0, 0], neck: [-0.65, 0, 0], head: [-0.62, 0, 0], hipL: [0.03, 0, 0.16], hipR: [0.03, 0, i % 2 ? -0.3 : -0.14], ankleL: [1.2, 0, 0], ankleR: [1.2, 0, 0], kneeR: [0.05, 0, 0] };
    hands(joints, [0.05, 1.86, 0.2], [-0.08, 1.64, 0.2]);
    return { root: [0, 0, 0], joints };
  },
  walking(i, step) {
    const { root, joints } = moving('walk', ((i + step) % 2) * 0.5 + 0.04), own = Object.fromEntries(Object.entries(joints).map(([name, angles]) => [name, angles.slice()]));
    own.spine[0] += 0.09;
    own.head[0] -= 0.05;
    own.head[1] = [0.2, -0.5, 0.45, -0.1][i];
    hands(own, [0.12, 1.24, 0.33], [-0.16, 1.1, 0.2]);
    return { root: root.slice(), joints: own };
  },
};
const PLACES = {
  kneeling: [[-4.2, 0.2, 0.12], [-1.5, -0.5, -0.06], [1.3, 0.1, 0.05], [4.1, -0.7, -0.16]],
  lying: [[-4.4, 0.1, 0.1], [-1.4, -0.4, -0.05], [1.6, 0.3, 0.04], [4.5, -0.2, -0.12]],
  walking: [[-0.9, 5.2, 0.06], [0.8, 1.9, -0.05], [-0.7, -1.7, 0.04], [0.9, -5.1, -0.03]],
};

export function build(add, { detail = true, piece = 'kneeling', theirs = false, step = 0 } = {}) {
  const colours = theirs ? THEIRS : OURS, [jacket, trousers, helmet] = [colours[0x938a62], colours[0x797553], colours[0x686b49]], kit = theirs ? 0x2f3828 : 0x5d5a3c, steel = 0x232526;
  add.joint(null);
  if (!detail) {
    // from afar: a body, a head and legs
    const { box } = tools(add, false);
    for (const [i, [x, z, yaw]] of PLACES[piece].entries()) {
      if (piece === 'lying') { box(x, 0.17, z - 0.25, 0.42, 0.3, 0.75, jacket, yaw); box(x, 0.32, z + 0.3, 0.27, 0.26, 0.27, helmet); box(x, 0.12, z - 1.05, 0.42, 0.2, 0.9, trousers, yaw); } else if (piece === 'kneeling') { box(x, 0.8, z, 0.55, 0.62, 0.32, jacket, yaw); box(x, 1.22, z + 0.05, 0.28, 0.28, 0.28, helmet); box(x, 0.26, z, 0.4, 0.5, 0.8, trousers, yaw); box(x, 0.95, z + 0.5, 0.08, 0.1, 0.8, steel, yaw); } else {
        box(x, 1.22, z, 0.55, 0.62, 0.36, jacket, yaw);
        box(x, 1.68, z + 0.04, 0.28, 0.28, 0.28, helmet);
        for (const s of [-1, 1]) box(x + s * 0.1, 0.46, z + ((i + step) % 2 ? s : -s) * 0.16, 0.17, 0.92, 0.2, trousers);
      }
    }
    return;
  }
  PLACES[piece].forEach(([x, z, yaw], i) => soldier(add, POSES[piece](i, step), { x, z, yaw }, colours, put => {
    put('chest', 0, 1.31, 0.135, 0.34, 0.3, 0.07, kit);
    if (i % 2 || piece === 'walking') put('chest', 0, 1.3, -0.2, 0.32, 0.42, 0.18, i % 2 ? kit : trousers); else put('hips', 0, 0.98, -0.15, 0.3, 0.16, 0.1, kit);
    put('head', 0, 1.7, -0.01, 0.262, 0.1, 0.29, helmet);
    if (!theirs) for (const [s, name] of [[1, 'shoulderL'], [-1, 'shoulderR']]) put(name, s * 0.23, 1.33, 0, 0.135, 0.07, 0.16, 0x267ac0);
    // the rifle lies along the chest's z when he is up, along its y when he is down
    if (piece === 'lying') { put('chest', -0.04, 1.73, 0.13, 0.05, 0.62, 0.09, steel); put('chest', -0.04, 2.2, 0.12, 0.028, 0.4, 0.028, steel); put('chest', -0.04, 1.75, 0.22, 0.04, 0.07, 0.16, steel); } else if (piece === 'kneeling') { put('chest', -0.07, 1.45, 0.34, 0.05, 0.1, 0.62, steel); put('chest', -0.07, 1.46, 0.82, 0.028, 0.028, 0.4, steel); put('chest', -0.07, 1.34, 0.4, 0.04, 0.17, 0.08, steel); } else { put('chest', -0.03, 1.19, 0.32, 0.6, 0.09, 0.05, steel); put('chest', 0.42, 1.2, 0.32, 0.36, 0.028, 0.028, steel); put('chest', 0.02, 1.08, 0.33, 0.07, 0.16, 0.04, steel); }
  }));
}
