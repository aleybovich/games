// Pieces of a trench at the edge of a field. The ground cannot be cut, so a trench is shown by its banks: a high one toward the enemy (+z), a
// lower one behind, bare trodden earth between them with planks on it. Pieces run along x, each 6 m from joint to joint, and fit end to end.
//   piece: 'straight', 'bend' (turns 45 degrees at its middle: comes in along x, goes on to +x and back, -z),
//          'bend in' (the same toward the enemy, +z), 'T' (a way off to the rear), 'end' (closed at +x),
//          'firing' (a step, a parapet of bags with gaps), 'dugout' (an earth mound with a door), 'shelter' (a roof of logs over the way)
// theirs: the enemy's look: darker earth, no planks but logs. Foot at y = 0.
import { EARTH, bank, tools } from './ground-parts.js';

export const JOINTS = {};
export const PIECES = ['straight', 'bend', 'bend in', 'T', 'end', 'firing', 'dugout', 'shelter'];
/** Metres from the middle of a piece to either joint, and where the bend's far one lies and how it is turned (radians about y; 'bend in': z and yaw the other way). */
export const HALF = 3;
export const BEND = { x: HALF * Math.SQRT1_2, z: -HALF * Math.SQRT1_2, yaw: Math.PI / 4 };
export const POINTS = { step: { joint: null, at: [0, 0.35, 0.75] } };

const FRONT = 1.55, REAR = -1.45, H = 1.05, LOW = 0.7;

export function build(add, { detail = true, piece = 'straight', theirs = false } = {}) {
  const t = tools(add, detail), side = theirs ? 0x5b4a35 : EARTH.side, crown = theirs ? 0x76634a : EARTH.top, floor = theirs ? 0x41372a : EARTH.dark, wood = theirs ? EARTH.log : EARTH.plank;
  add.joint(null);
  // (toward a joint a bank ends in an upright cut that the next piece covers: hardly any slope)
  const wall = (way, front, slope = 0.05) => bank(add, way, front ? 1.9 : 1.5, front ? 0.7 : 0.5, front ? H : LOW, side, crown, slope);
  /** Trodden earth: a flat face just over the ground, corners [x, z] counter-clockwise from above. */
  const ground = (...corners) => add.face(floor, 'body', ...corners.map(([x, z]) => [x, 0.05, z]));
  const boards = (x0, x1, z = 0) => { for (let i = 0; i < 3; i++) t.fine((x0 + x1) / 2, 0.08, z - 0.36 + i * 0.36, x1 - x0, 0.05, 0.28, i % 2 ? wood : EARTH.plank); for (let x = x0 + 0.4; x < x1; x += 1.5) t.fine(x, 0.115, z, 0.12, 0.03, 1.15, EARTH.log); };
  /** Posts and planks that hold the front bank. */
  const lining = (x0, x1) => { for (let i = 0; i < 2; i++) t.fine((x0 + x1) / 2, 0.36 + i * 0.36, 0.74, x1 - x0, 0.26, 0.06, i ? wood : EARTH.plank); for (let x = x0 + 0.3; x < x1; x += 1.75) t.fine(x, 0.5, 0.68, 0.11, 1, 0.09, EARTH.log); };
  const bags = (x0, x1, n, y, z, gap = -1) => { for (let i = 0; i < n; i++) if (i !== gap) t.fine(x0 + (x1 - x0) * (i + 0.5) / n, y, z, (x1 - x0) / n - 0.05, 0.2, 0.42, i % 3 ? EARTH.bag : EARTH.bagDark, i % 2 ? 0.06 : -0.05); };
  const clods = (list) => { if (detail) for (const [x, z, r] of list) t.body(crown, [0, r, r * 0.9, z, x], [r * 0.45, r * 0.4, r * 0.4, z, x]); };

  if (piece === 'bend' || piece === 'bend in') {
    // both arms: the way along x, then turned to the rear
    const c = Math.SQRT1_2, k = piece === 'bend' ? 1 : -1, turn = z => [[-HALF, z], [k * z * Math.tan(Math.PI / 8), z], [HALF * c + k * z * c, -k * HALF * c + z * c]];
    wall(turn(FRONT), true);
    wall(turn(REAR), false);
    const a = turn(0.75), b = turn(-0.8);
    ground(a[0], a[1], b[1], b[0]);
    ground(a[1], a[2], b[2], b[1]);
    boards(-2.95, -0.2);
    if (detail) for (let i = 0; i < 3; i++) { const z = -0.36 + i * 0.36, m = 1.5; t.fine(m * c + k * z * c, 0.08, -k * m * c + z * c, 2.6, 0.05, 0.28, i % 2 ? wood : EARTH.plank, k * Math.PI / 4); }
    lining(-2.95, k > 0 ? 0.1 : -0.35);
    bags(-2.6, k > 0 ? 0.4 : -0.8, k > 0 ? 5 : 3, H + 0.08, FRONT);
    clods([[-1.9, 2.7, 0.4], [-1, -2.4, 0.45]]);
    return;
  }
  if (piece === 'T') {
    wall([[-HALF, FRONT], [HALF, FRONT]], true);
    for (const s of [-1, 1]) wall(s < 0 ? [[-HALF, REAR], [-1.55, REAR], [-1.55, -HALF]] : [[1.55, -HALF], [1.55, REAR], [HALF, REAR]], false);
    ground([-HALF, 0.75], [HALF, 0.75], [HALF, -0.8], [-HALF, -0.8]);
    ground([-0.85, -0.8], [0.85, -0.8], [0.85, -HALF], [-0.85, -HALF]);
    boards(-2.95, 2.95);
    for (let i = 0; i < 3; i++) t.fine(-0.36 + i * 0.36, 0.08, -1.8, 0.28, 0.05, 2.1, i % 2 ? wood : EARTH.plank);
    lining(-2.95, 2.95);
    bags(-1.8, 1.8, 6, H + 0.08, FRONT);
    clods([[2.2, 2.75, 0.5], [-2.3, 2.6, 0.4]]);
    return;
  }
  const end = piece === 'end', x1 = end ? 1.4 : HALF;
  if (end) bank(add, [[-HALF, FRONT], [1.55, FRONT], [2.1, 0.9], [2.1, -0.9], [1.55, REAR], [-HALF, REAR]], 1.6, 0.6, 0.95, side, crown, 0.05);
  else if (piece !== 'dugout') { wall([[-HALF, FRONT], [HALF, FRONT]], true); wall([[-HALF, REAR], [HALF, REAR]], false); }
  ground([-HALF, 0.75], [x1, 0.75], [x1, -0.8], [-HALF, -0.8]);
  boards(-2.95, x1 - 0.05);
  if (piece === 'straight') { lining(-2.95, 2.95); bags(-2.4, 1.2, 6, H + 0.08, FRONT); clods([[2.1, 2.8, 0.5], [-2.2, 2.7, 0.4], [1.3, -2.5, 0.42]]); }
  if (end) { lining(-2.95, 1.2); bags(-1.8, 1.2, 5, 1.03, FRONT); clods([[2.9, 1.6, 0.5], [-2.2, 2.6, 0.4]]); t.fine(0.95, 0.3, -0.45, 0.5, 0.42, 0.4, 0x4f5a3c); }
  if (piece === 'firing') {
    lining(-2.95, 2.95);
    t.box(0, 0.2, 0.56, 5.4, 0.36, 0.42, wood);
    // two rows of bags with two places to fire from
    bags(-2.7, 2.7, 9, H + 0.08, 1.4, 4);
    bags(-2.7, -0.3, 4, H + 0.28, 1.4, 1);
    bags(0.3, 2.7, 4, H + 0.28, 1.4, 2);
    t.fine(-2.1, 0.42, -0.42, 0.55, 0.32, 0.36, 0x4f5a3c);
    clods([[2.2, 2.8, 0.45], [-2.4, 2.75, 0.4]]);
  }
  if (piece === 'shelter') {
    // logs across the way on two beams, earth thrown over them
    for (const z of [0.95, -0.95]) t.box(0, 1.36, z, 4.2, 0.16, 0.18, EARTH.log);
    for (const x of [-1.95, 0, 1.95]) for (const z of [0.9, -0.95]) t.fine(x, 0.68, z, 0.16, 1.36, 0.16, EARTH.log);
    t.box(0, 1.5, 0, 4.1, 0.14, 2.7, wood);
    if (detail) for (let i = 0; i < 7; i++) t.pin([-1.83 + i * 0.61, 1.56, -1.5], [-1.83 + i * 0.61, 1.56, 1.55], 0.13, i % 2 ? EARTH.log : wood);
    if (detail) t.body(crown, [1.62, 3.9, 2.5, 0.05, 0], [1.98, 2.7, 1.4, 0.05, 0]);
  }
  if (piece === 'dugout') {
    wall([[-HALF, FRONT], [HALF, FRONT]], true);
    // the mound behind the way: sides sloped, its face to the way upright and boarded, with a dark door
    bank(add, [[-HALF, REAR], [-2.2, REAR]], 1.5, 0.5, LOW, side, crown, 0.05);
    bank(add, [[2.2, REAR], [HALF, REAR]], 1.5, 0.5, LOW, side, crown, 0.05);
    const low = [[-2.5, -0.85], [2.5, -0.85], [2.9, -4.6], [-2.9, -4.6]], high = [[-1.7, -1.05], [1.7, -1.05], [1.5, -3.4], [-1.5, -3.4]], up = (list, y) => list.map(([x, z]) => [x, y, z]);
    const a = up(low, 0), b = up(high, 1.5);
    a.forEach((p, i) => { const j = (i + 1) % 4; add.face(side, 'body', p, a[j], b[j], b[i]); });
    add.face(crown, 'body', ...b);
    t.box(0, 0.66, -0.88, 1.0, 1.24, 0.1, 0x1d1a16);
    for (const s of [-1, 1]) t.fine(s * 0.58, 0.68, -0.8, 0.16, 1.36, 0.16, EARTH.log);
    t.fine(0, 1.4, -0.8, 1.5, 0.17, 0.2, EARTH.log);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) t.fine(s * 0.98, 0.12 + i * 0.22, -0.72, 0.62, 0.2, 0.36, i % 2 ? EARTH.bagDark : EARTH.bag);
    t.pin([0.9, 1.4, -2.6], [0.9, 2.05, -2.6], 0.09, EARTH.steel);
    lining(-2.95, 2.95);
    clods([[2.1, 2.75, 0.45]]);
  }
}
