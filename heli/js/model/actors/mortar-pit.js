// A 120 mm mortar in a ring of sandbags, open behind, with its boxes and bombs. The tube turns and lifts by its joint. theirs: the enemy's
// colours. burnt: tube down, bags blackened. Front +z, foot at y = 0.
import { EARTH, PAINT, bagRing, bank, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {
  // (its angles: turn about y; lift about x, 0 as built, which is 60 degrees up)
  tube: { parent: null, at: [0, 0.18, -0.35] },
};
export const POINTS = { muzzle: { joint: 'tube', at: [0, 1.78, 0.57] }, crew: { joint: null, at: [-0.9, 0, -0.9] }, smoke: { joint: null, at: [0.4, 0.4, 0] } };

export function build(add, options = {}) {
  const { detail = true, theirs = false } = options, burnt = isBurnt(options), t = tools(add, detail);
  const [main, , dark, , metal, black, trim] = burnt ? PAINT.burnt : theirs ? PAINT.them : PAINT.us;
  add.joint(null);
  // earth thrown up outside the bags, open to the rear
  const round = (r, from, to, n) => Array.from({ length: n + 1 }, (unused, i) => { const a = from + (to - from) * i / n; return [Math.sin(a) * r, Math.cos(a) * r]; });
  bank(add, round(2.5, -2.55, 2.55, detail ? 12 : 6), 1.3, 0.35, 0.55, burnt ? EARTH.dark : theirs ? 0x5b4a35 : EARTH.side, burnt ? 0x3f382e : theirs ? 0x76634a : EARTH.top, 0.6);
  add.face(burnt ? 0x2b2823 : EARTH.dark, 'body', ...round(1.95, 0, Math.PI * 2 * 11 / 12, 11).map(([x, z]) => [x, 0.05, z]));
  if (detail) bagRing(t, 2.12, -2.5, 2.5, burnt ? 2 : 3, 14, [0.72, 0.24, 0.38]);
  // plate and legs
  t.pin([0, 0.05, -0.42], [0, 0.16, -0.42], 0.42, dark);
  const crate = (x, z, yaw, open) => { t.fine(x, 0.21, z, 0.95, 0.3, 0.36, burnt ? black : 0x5c6640, yaw); if (open) t.fine(x, 0.37, z, 0.85, 0.03, 0.27, black, yaw); };
  crate(-1.25, -0.15, 1.2, true);
  crate(1.25, -0.55, 1.75, false);
  if (!burnt) { t.fine(1.23, 0.5, -0.5, 0.95, 0.28, 0.36, 0x5c6640, 1.75); for (let i = 0; i < 3; i++) t.pin([-0.85 + i * 0.17, 0.05, 1.2 - i * 0.05], [-0.85 + i * 0.17, 0.5, 1.2 - i * 0.05], 0.075, i % 2 ? 0x4c5334 : 0x596139); }
  add.joint('tube');
  if (burnt) { t.bar([0.1, 0.2, -0.3], [0.5, 0.3, 1.3], 0.085, trim); return; }
  t.bar([0, 0.18, -0.35], [0, 1.78, 0.57], 0.085, main);
  t.pin([0, 0.1, -0.4], [0, 0.4, -0.225], 0.12, dark);
  for (const s of [-1, 1]) t.pin([s * 0.42, 0.06, 0.85], [0, 1.25, 0.28], 0.035, metal);
  t.fine(0, 1.22, 0.32, 0.36, 0.1, 0.14, dark);
  t.fine(-0.2, 1.3, 0.24, 0.1, 0.16, 0.1, black);
}
