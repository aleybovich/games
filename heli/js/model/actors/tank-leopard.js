// A tank of the Leopard 2 kind, ours: long and high, with a square turret like a wedge in front and a big basket behind, seven wheels a side,
// painted in the sand and olive of our other vehicles. Front +z, foot at y = 0. The marks on it are the ones all of ours have.
import { PAINT, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {
  turret: { parent: null, at: [0, 1.72, 0.1] },
  gun: { parent: 'turret', at: [0, 2.12, 1.3] },
};
export const POINTS = {
  muzzle: { joint: 'gun', at: [0, 2.12, 6.95] },
  hatch: { joint: 'turret', at: [-0.55, 2.62, -0.5] },
  smoke: { joint: null, at: [0, 1.8, -3] },
};

export function build(add, options = {}) {
  const { detail = true } = options, burnt = isBurnt(options);
  const [olive, sand, deep, dust, metal, black, trim] = burnt ? PAINT.burnt : PAINT.us, t = tools(add, detail), { SIDES } = t;
  add.joint(null);
  for (const s of SIDES) {
    t.track(s * 1.5, 0.62, [-2.75, 2.65], 1.0, 0.95, 7, 0.36, [black, burnt ? trim : olive, metal]);
    // the heavy skirts of the front half, thin ones behind
    for (let i = 0; i < (burnt ? 4 : 6); i++) t.fine(s * 1.86, i < 3 ? 1.02 : 1.08, 3.05 - 1.14 * i, i < 3 ? 0.12 : 0.04, i < 3 ? 0.68 : 0.5, 1.1, i % 3 === 1 ? sand : i % 3 ? olive : deep);
    t.fine(s * 1.35, 1.32, 3.62, 0.3, 0.18, 0.12, burnt ? black : 0xffedc9, 0, 'light');
    t.fine(s * 1.35, 1.3, -3.78, 0.24, 0.16, 0.08, burnt ? black : 0xa03a30, 0, 'light');
  }
  t.prism(olive, 0, 2.36, [[-3.75, 0.55], [-3.8, 1.72], [1.6, 1.72], [3.75, 1.32], [3.55, 0.95], [3, 0.5]]);
  t.box(0, 1.44, -0.75, 3.7, 0.5, 5.9, olive);
  t.fine(0, 1.75, -2.6, 2.9, 0.07, 1.8, deep);
  for (const s of SIDES) { t.pin([s * 0.8, 1.76, -2.65], [s * 0.8, 1.83, -2.65], 0.6, metal); t.pin([s * 0.8, 1.8, -2.65], [s * 0.8, 1.85, -2.65], 0.42, black); }
  t.fine(0, 1.2, -3.83, 2.1, 0.55, 0.06, metal);
  if (detail) add.face(sand, 'fine', [-1.1, 1.42, 3.3], [1.1, 1.42, 3.3], [1.1, 1.63, 2.2], [-1.1, 1.63, 2.2]);
  add.joint('turret');
  // from above: a wedge in front, straight sides, a box behind
  const low = [[1.05, 2.25], [1.42, 1.0], [1.42, -2.35], [-1.42, -2.35], [-1.42, 1.0], [-1.05, 2.25]], ring = (y, k, dz) => low.map(([x, z]) => [x * k, y, z > 2 ? z - dz : z]);
  const rings = [ring(1.76, 0.98, 0.75), ring(2.1, 1, 0), ring(2.55, 0.94, 0.95)];
  t.face(deep, ...rings[0].slice().reverse());
  for (const i of [0, 1]) low.forEach((p, k) => { const j = (k + 1) % low.length; t.face((k === 1 || k === 3) && i ? sand : olive, rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]); });
  t.face(olive, ...rings[2]);
  t.fine(0, 2.18, -2.62, 2.5, 0.42, 0.5, burnt ? trim : dust);
  t.fine(-0.62, 2.62, 1.0, 0.5, 0.3, 0.62, deep);
  t.fine(-0.62, 2.65, 1.33, 0.32, 0.16, 0.05, burnt ? black : 0x24333c, 0, 'glass');
  if (!burnt) {
    for (const x of [-0.55, 0.6]) t.pin([x, 2.5, -0.5], [x, 2.64, -0.5], 0.36, x < 0 ? deep : sand);
    t.pin([-0.05, 2.5, 0.1], [-0.05, 2.95, 0.1], 0.17, olive);
    t.fine(0.6, 2.85, -0.2, 0.08, 0.12, 1.1, black);
    for (const s of SIDES) {
      for (let i = 0; i < 4; i++) t.pin([s * 1.42, 2.3, -0.9 - i * 0.22], [s * 1.62, 2.4, -0.82 - i * 0.22], 0.05, black);
      t.pin([s * 1.15, 2.5, -2.1], [s * 1.2, 4, -2.25], 0.018, black);
      t.fine(s * 1.4, 2.2, -1.95, 0.08, 0.15, 0.42, 0x267ac0);
      t.fine(s * 1.4, 2.05, -1.95, 0.08, 0.15, 0.42, 0xffcd38);
    }
  } else for (const x of [-0.55, 0.6]) t.pin([x, 2.52, -0.5], [x, 2.57, -0.5], 0.34, black);
  add.joint('gun');
  const drop = burnt ? 0.7 : 0;
  t.box(0, 2.12, 1.95, 0.6, 0.5, 0.55, deep);
  t.bar([0, 2.12, 2], [0, 2.12 - drop, 6.9], 0.095, burnt ? black : deep);
  t.pin([0, 2.12 - drop * 0.45, 4.2], [0, 2.12 - drop * 0.62, 5.1], 0.155, burnt ? trim : sand);
}
