// A tank of the T-72 kind, the enemy's: low, a round turret set well forward, a long thin gun with a bulge half way, drums on the stern. With a
// cage of bars over the turret against drones (cage). Front +z, foot at y = 0. Nothing on it stands for a real unit.
import { PAINT, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {
  turret: { parent: null, at: [0, 1.42, 0.25] },
  gun: { parent: 'turret', at: [0, 1.82, 1.45] },
};
export const POINTS = {
  muzzle: { joint: 'gun', at: [0, 1.82, 6.55] },
  hatch: { joint: 'turret', at: [0.42, 2.35, -0.1] },
  smoke: { joint: null, at: [-0.6, 1.5, -2.7] },
};

export function build(add, options = {}) {
  const { detail = true, cage = false } = options, burnt = isBurnt(options);
  const [green, light, dark, dust, metal, black, trim] = burnt ? PAINT.burnt : PAINT.them, t = tools(add, detail), { SIDES } = t;
  add.joint(null);
  for (const s of SIDES) {
    t.track(s * 1.5, 0.56, [-2.35, 2.25], 0.92, 0.95, 6, 0.36, [black, burnt ? trim : green, metal]);
    t.fine(s * 1.5, 1.1, -0.15, 0.62, 0.32, 6.1, light);
    // rubber skirts, one short of whole when it has burnt
    for (let i = 0; i < (burnt ? 3 : 5); i++) t.fine(s * 1.82, 0.98, 2.3 - 1.16 * i, 0.04, 0.46, 1.1, i % 2 ? dust : dark);
    t.fine(s * 1.2, 1.12, 3.12, 0.3, 0.16, 0.14, burnt ? black : 0xffedc9, 0, 'light');
    t.pin([s * 0.72 - 0.55, 1.28, -3.42], [s * 0.72 + 0.55, 1.28, -3.42], 0.27, burnt ? trim : dust);
  }
  // the hull: a sharp bow, the deck behind the turret raised a little
  t.prism(green, 0, 2.36, [[-3.2, 0.5], [-3.35, 1.05], [-3.1, 1.42], [1.95, 1.42], [3.45, 0.98], [2.75, 0.45]]);
  t.box(0, 1.24, -0.55, 3.5, 0.2, 5.3, green);
  t.fine(0, 1.46, -2.05, 1.9, 0.08, 1.7, dark);
  for (let i = 0; i < 6; i++) t.fine(0, 1.51, -2.72 + i * 0.26, 1.7, 0.03, 0.12, metal);
  if (detail) add.face(dust, 'fine', [-0.9, 1.17, 2.9], [0.9, 1.17, 2.9], [0.9, 1.34, 2.32], [-0.9, 1.34, 2.32]);
  t.fine(-1.25, 1.44, 0.95, 0.75, 0.2, 1.3, light);
  add.joint('turret');
  t.body(green, [1.42, 2.45, 2.75, 0.2, 0, 0.72], [1.78, 2.65, 2.95, 0.25, 0, 0.78], [2.22, 1.75, 2.05, 0.05, 0, 0.55]);
  t.fine(0, 1.8, -1.42, 1.9, 0.42, 0.5, burnt ? trim : dust);
  if (!burnt) {
    // blocks of armour in a wedge on either cheek
    for (const s of SIDES) for (let i = 0; i < 4; i++) t.fine(s * (0.55 + 0.24 * i), 1.82, 1.62 - 0.27 * i, 0.3, 0.46, 0.26, i % 2 ? light : dark, s * (0.45 + 0.1 * i));
    t.pin([0.42, 2.2, -0.1], [0.42, 2.42, -0.1], 0.33, light);
    t.fine(0.42, 2.6, 0.12, 0.09, 0.12, 0.9, black);
    t.pin([-0.45, 2.18, 0.05], [-0.45, 2.3, 0.05], 0.27, dark);
    for (const s of SIDES) t.pin([s * 1.1, 1.95, 0.95], [s * 1.28, 2.05, 1.22], 0.08, dark);
    t.pin([-0.8, 2.1, -0.8], [-0.86, 3.4, -0.95], 0.018, black);
  } else t.pin([0.42, 2.2, -0.1], [0.42, 2.24, -0.1], 0.3, black);
  if (cage && !burnt) {
    // posts and a roof of bars, wider than the turret
    for (const s of SIDES) for (const z of [-1.5, 1.3]) t.pin([s * 1.15, 1.75, z * 0.8], [s * 1.3, 2.95, z], 0.03, metal);
    t.box(0, 2.97, -0.1, 2.9, 0.05, 0.1, metal);
    for (let i = -3; i <= 3; i++) { if (i % 3 === 0 || detail) t.box(i * 0.48, 2.98, -0.1, 0.05, 0.05, 3.3, metal); }
    for (const z of [-1.7, -0.9, 0.7, 1.5]) t.box(0, 2.95, z, 2.95, 0.05, 0.05, metal);
    if (detail) t.sheet(0x4c5236, 0x3d4230, [-1.4, 2.93, -1.7], [-1.4, 2.93, 0.4], [1.4, 2.93, 0.4], [1.4, 2.93, -1.7]);
  }
  add.joint('gun');
  // (a burnt one's gun has sunk)
  const drop = burnt ? 0.62 : 0;
  t.bar([0, 1.82, 1.3], [0, 1.82 - drop, 6.5], 0.085, burnt ? black : green);
  t.pin([0, 1.82 - drop * 0.44, 3.55], [0, 1.82 - drop * 0.6, 4.4], 0.14, burnt ? trim : light);
  t.fine(0, 1.82, 1.55, 0.5, 0.42, 0.3, dark);
}
