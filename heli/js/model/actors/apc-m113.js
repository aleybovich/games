// A tracked carrier of the M113 kind, ours: a plain high box with a sloped front, five wheels a side, the hatch open and a heavy gun behind a
// shield on its ring. Front +z, foot at y = 0. The marks on it are the ones all of ours have.
import { PAINT, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {
  gun: { parent: null, at: [0, 2.05, 0.1] },
};
export const POINTS = {
  muzzle: { joint: 'gun', at: [0, 2.34, 1.75] },
  hatch: { joint: null, at: [0, 1.95, 0.1] },
  ramp: { joint: null, at: [0, 0.8, -2.7] },
  smoke: { joint: null, at: [0.7, 1.9, 1.2] },
};

export function build(add, options = {}) {
  const { detail = true } = options, burnt = isBurnt(options);
  const [olive, sand, deep, dust, metal, black, trim] = burnt ? PAINT.burnt : PAINT.us, t = tools(add, detail), { SIDES } = t;
  add.joint(null);
  for (const s of SIDES) {
    t.track(s * 1.15, 0.38, [-1.6, 1.55], 0.88, 0.72, 5, 0.31, [black, burnt ? trim : olive, metal]);
    t.fine(s * 1.36, 0.84, -0.05, 0.03, 0.3, 4.1, deep);
    t.fine(s * 0.98, 1.42, 1.98, 0.28, 0.2, 0.16, burnt ? black : 0xffedc9, 0, 'light');
    t.fine(s * 0.98, 1.5, -2.44, 0.2, 0.3, 0.06, burnt ? black : 0xa03a30, 0, 'light');
    // a broad stripe of the other colour over the side
    t.fine(s * 1.345, 1.42, -0.7, 0.02, 0.8, 1.1, sand);
    if (!burnt) { t.fine(s * 1.35, 1.62, -1.75, 0.02, 0.16, 0.44, 0x267ac0); t.fine(s * 1.35, 1.46, -1.75, 0.02, 0.16, 0.44, 0xffcd38); }
  }
  t.prism(olive, 0, 1.94, [[-2.38, 0.42], [-2.42, 1.86], [1.2, 1.86], [2.4, 0.98], [2.1, 0.42]]);
  for (const s of SIDES) t.prism(olive, s * 1.15, 0.38, [[-2.42, 1.0], [-2.42, 1.86], [1.2, 1.86], [2.37, 1.0]]);
  // the board against waves on the bow, the ramp behind
  if (detail) add.face(sand, 'fine', [-0.95, 1.17, 2.17], [0.95, 1.17, 2.17], [0.95, 1.64, 1.53], [-0.95, 1.64, 1.53]);
  t.fine(0, 1.12, -2.45, 1.7, 1.25, 0.08, burnt ? trim : deep);
  t.fine(0.62, 1.9, 0.98, 0.75, 0.08, 0.8, deep);
  for (let i = 0; i < 3; i++) t.fine(0.62, 1.95, 0.74 + i * 0.22, 0.62, 0.03, 0.1, metal);
  t.pin([-0.6, 1.84, 0.95], [-0.6, 1.98, 0.95], 0.28, sand);
  t.fine(0, 1.9, -1.45, 1.25, 0.07, 1.2, burnt ? black : sand);
  // the hatch: a dark opening, its lid thrown back
  t.pin([0, 1.84, 0.1], [0, 1.97, 0.1], 0.52, deep);
  t.pin([0, 1.9, 0.1], [0, 1.985, 0.1], 0.4, black);
  if (!burnt) {
    t.fine(0, 2.28, -0.52, 0.8, 0.62, 0.07, deep);
    for (const s of SIDES) t.fine(s * 0.7, 2.02, -1.5, 0.5, 0.3, 0.9, s < 0 ? dust : trim);
    t.pin([-1.15, 1.85, -2.2], [-1.2, 3.3, -2.35], 0.016, black);
  }
  add.joint('gun');
  if (!burnt || detail) t.bar([0, 1.95, 0.42], [0, burnt ? 2.1 : 2.3, 0.42], 0.06, metal);
  if (burnt) { t.pin([0, 2.1, 0.3], [0.25, 1.95, 1.45], 0.04, black); return; }
  // the shield, in two halves with the gun between them
  if (detail) for (const s of SIDES) t.box(s * 0.36, 2.32, 0.62, 0.52, 0.62, 0.05, olive, s * 0.35); else t.box(0, 2.32, 0.62, 1.1, 0.62, 0.05, olive);
  t.fine(0, 2.34, 0.4, 0.16, 0.2, 0.75, black);
  t.bar([0, 2.34, 0.7], [0, 2.34, 1.7], 0.04, black);
  t.fine(-0.24, 2.3, 0.42, 0.26, 0.22, 0.32, deep);
}
