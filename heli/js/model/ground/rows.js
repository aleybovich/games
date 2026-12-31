// What to draw for one thing of nearby(): most are one model, but a trench is some eighty metres of the pieces of actors/trench-kit.js, and
// concrete teeth and wire come by the row. There are LAYS ways to lay a trench, so that each can be put together once and drawn many
// times. Pure.
import { BEND, HALF } from '../actors/trench-kit.js';

const WAYS = [
  ['firing', 'bend', 'bend in', 'straight', 'T', 'firing', 'bend in', 'bend', 'shelter', 'firing', 'straight'],
  ['straight', 'firing', 'bend in', 'bend', 'dugout', 'straight', 'firing', 'bend', 'bend in', 'T', 'firing'],
  ['shelter', 'bend in', 'firing', 'bend', 'straight', 'T', 'bend', 'firing', 'bend in', 'straight', 'firing'],
  ['firing', 'straight', 'bend', 'firing', 'bend in', 'T', 'bend in', 'straight', 'bend', 'dugout', 'firing'],
];
export const LAYS = WAYS.length;
const step = (at, x, z) => { at.x += x * Math.cos(at.yaw) + z * Math.sin(at.yaw); at.z += z * Math.cos(at.yaw) - x * Math.sin(at.yaw); };

const laid = WAYS.map(way => {
  const at = { x: 0, z: 0, yaw: 0 }, pieces = [];
  for (const piece of way) {
    const k = piece === 'bend' ? 1 : piece === 'bend in' ? -1 : 0;
    step(at, HALF, 0);
    pieces.push({ piece, ...at });
    if (k) { step(at, BEND.x, BEND.z * k); at.yaw += BEND.yaw * k; } else step(at, HALF, 0);
  }
  step(at, HALF, 0);
  pieces.push({ piece: 'end', ...at });
  // (the first end is the same piece turned round)
  pieces.unshift({ piece: 'end', x: -HALF, z: 0, yaw: Math.PI });
  const mid = ['x', 'z'].map(k => (Math.min(...pieces.map(p => p[k])) + Math.max(...pieces.map(p => p[k]))) / 2);
  return pieces.map(({ piece, x, z, yaw }) => Object.freeze({ piece, x: x - mid[0], z: z - mid[1], yaw }));
});
const row = (piece, n) => Object.freeze(Array.from({ length: n }, (unused, i) => Object.freeze({ piece, x: (i - (n - 1) / 2) * 6, z: 0, yaw: 0 })));
const ROWS = { teeth: row('teeth', 16), wire: row('wire', 12) };
/** The pieces of a thing as nearby() gives it: [{ piece, x, z, yaw }], places from where the thing stands (+z where it looks, metres and radians about y). */
export const piecesOf = ({ id, kind, piece }) => (kind === 'trench-kit' && piece !== 'dugout' ? trenchOf(id).pieces : ROWS[piece] || [{ piece, x: 0, z: 0, yaw: 0 }]);
/** What the trench of that id (as nearby() gives it) is made of: { lay: 0 to LAYS - 1, pieces: [{ piece, x, z, yaw }] }: metres and radians about y from where it stands, +z toward the enemy. */
export function trenchOf(id) {
  let h = 7;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const lay = ((h ^ (h >>> 15)) >>> 0) % LAYS;
  return { lay, pieces: laid[lay] };
}
/** A module like those of model/actors that is a whole row, or the whole trench of a way of laying one, as one thing. what: a piece that comes by the row, or a lay. */
export function laidOut(module, what) {
  const pieces = ROWS[what] || laid[what];
  return {
    JOINTS: {}, POINTS: {},
    build(add, options) {
      for (const { piece, x, z, yaw } of pieces) {
        const c = Math.cos(yaw), s = Math.sin(yaw), px = (u, w) => x + u * c + w * s, pz = (u, w) => z + w * c - u * s;
        module.build({
          joint() {},
          face: (colour, tag, ...points) => add.face(colour, tag, ...points.map(([u, v, w]) => [px(u, w), v, pz(u, w)])),
          box: (u, v, w, wide, high, long, colour, tag, turn = 0) => add.box(px(u, w), v, pz(u, w), wide, high, long, colour, tag, turn + yaw),
          cyl: (au, av, aw, bu, bv, bw, radius, colour, tag) => add.cyl(px(au, aw), av, pz(au, aw), px(bu, bw), bv, pz(bu, bw), radius, colour, tag),
        }, { ...options, piece });
      }
    },
  };
}
