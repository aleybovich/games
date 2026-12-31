// A tracked carrier of the BMP-2 kind, the enemy's: flat and pointed like a flat-iron, a small round turret in the middle with a thin long gun,
// a rocket tube on its roof, two fat doors behind. Front +z, foot at y = 0.
import { PAINT, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {
  turret: { parent: null, at: [0, 1.62, -0.25] },
  gun: { parent: 'turret', at: [0, 1.88, 0.45] },
};
export const POINTS = {
  muzzle: { joint: 'gun', at: [0, 1.88, 3.0] },
  doors: { joint: null, at: [0, 0.9, -3.6] },
  smoke: { joint: null, at: [0.5, 1.6, 1.2] },
};

export function build(add, options = {}) {
  const { detail = true } = options, burnt = isBurnt(options);
  const [green, light, dark, dust, metal, black, trim] = burnt ? PAINT.burnt : PAINT.them, t = tools(add, detail), { SIDES } = t;
  add.joint(null);
  for (const s of SIDES) {
    t.track(s * 1.33, 0.4, [-2.15, 2.1], 0.9, 0.8, 6, 0.31, [black, burnt ? trim : green, metal]);
    t.fine(s * 1.56, 0.93, -0.15, 0.05, 0.28, 5.6, burnt ? trim : dark);
    t.fine(s * 1.22, 1.24, 2.62, 0.22, 0.17, 0.14, burnt ? black : 0xffedc9, 0, 'light');
    // the doors at the back, that are tanks too
    t.fine(s * 0.58, 1.08, -3.28, 0.98, 0.95, 0.22, s < 0 ? light : green);
    t.fine(s * 0.14, 1.12, -3.42, 0.05, 0.3, 0.05, black);
    for (let i = 0; i < 3; i++) t.fine(s * 1.4, 1.38, -2.55 + i * 0.72, 0.1, 0.12, 0.14, black);
    if (!burnt) t.fine(s * 0.52, 1.68, -2.15, 0.78, 0.07, 1.35, light);
  }
  t.prism(green, 0, 2.26, [[-3.1, 0.42], [-3.2, 1.58], [0.75, 1.64], [3.35, 1.02], [3.15, 0.8], [2.6, 0.42]]);
  t.body(green, [0.98, 3.1, 5.9, -0.22], [1.2, 3.1, 5.6, -0.4], [1.6, 2.5, 4.3, -1.02]);
  // ribs on the bow, the engine under a grid on the right
  if (detail) for (let i = 0; i < 4; i++) { const z = 1.25 + i * 0.45, y = 1.645 - (z - 0.75) * 0.2385; add.face(i % 2 ? dark : dust, 'fine', [-0.95, y - 0.045, z + 0.22], [0.95, y - 0.045, z + 0.22], [0.95, y + 0.01, z], [-0.95, y + 0.01, z]); }
  t.fine(0.55, 1.65, 0.5, 0.85, 0.08, 0.95, dark);
  for (let i = 0; i < 4; i++) t.fine(0.55, 1.7, 0.2 + i * 0.2, 0.72, 0.03, 0.09, metal);
  t.fine(-0.68, 1.68, 0.7, 0.55, 0.1, 0.55, light);
  add.joint('turret');
  t.body(green, [1.6, 2.1, 2.1, -0.25, 0, 0.6], [1.76, 2.1, 2.1, -0.25, 0, 0.6], [2.08, 1.4, 1.35, -0.32, 0, 0.4]);
  if (!burnt) {
    for (const x of [-0.42, 0.42]) t.pin([x, 2.05, -0.35], [x, 2.15, -0.35], 0.26, x < 0 ? light : dark);
    t.pin([0, 2.32, -0.75], [0, 2.32, 0.5], 0.1, dust);
    t.fine(0, 2.16, -0.2, 0.12, 0.2, 0.3, metal);
    for (const s of SIDES) for (let i = 0; i < 3; i++) t.pin([s * 0.92, 1.8, 0.05 - i * 0.2], [s * 1.12, 1.92, 0.15 - i * 0.2], 0.05, black);
    t.pin([-0.6, 2, -0.85], [-0.66, 3.2, -1], 0.016, black);
    t.fine(-0.5, 2.22, 0.12, 0.2, 0.16, 0.2, black);
  } else t.pin([0.42, 2.06, -0.35], [0.42, 2.1, -0.35], 0.26, black);
  add.joint('gun');
  const drop = burnt ? 0.34 : 0;
  t.box(0, 1.88, 0.55, 0.36, 0.28, 0.4, dark);
  t.bar([0, 1.88, 0.7], [0, 1.88 - drop, 2.92], 0.05, burnt ? black : metal);
  t.pin([0, 1.88 - drop * 0.9, 2.7], [0, 1.88 - drop, 3], 0.07, black);
}
