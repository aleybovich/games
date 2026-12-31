// A towed howitzer behind a low bank, under a net on poles. The gun turns and lifts by its joints. theirs: the enemy's colours and a longer thin
// barrel; ours is short and thick with a big brake. burnt: the net gone, the barrel down. Front +z, foot at y = 0.
import { EARTH, PAINT, bank, isBurnt, tools } from './ground-parts.js';

export const JOINTS = { carriage: { parent: null, at: [0, 0.6, 0.2] }, gun: { parent: 'carriage', at: [0, 1.2, 0.2] } };
export const POINTS = { muzzle: { joint: 'gun', at: [0, 2.35, 4.7] }, crew: { joint: null, at: [-1.2, 0, -1.4] }, smoke: { joint: null, at: [0, 1, 0] } };

export function build(add, options = {}) {
  const { detail = true, theirs = false } = options, burnt = isBurnt(options), t = tools(add, detail), { SIDES } = t;
  const [main, second, dark, , metal, black, trim] = burnt ? PAINT.burnt : theirs ? PAINT.them : PAINT.us;
  const side = burnt ? EARTH.dark : theirs ? 0x5b4a35 : EARTH.side, crown = burnt ? 0x3f382e : theirs ? 0x76634a : EARTH.top;
  add.joint(null);
  bank(add, detail ? [[-3.7, -0.6], [-3.5, 1.3], [-2.2, 2.6], [0, 3.05], [2.2, 2.6], [3.5, 1.3], [3.7, -0.6]] : [[-3.7, -0.6], [-2.6, 2.3], [2.6, 2.3], [3.7, -0.6]], 1.6, 0.4, 0.7, side, crown, 0.8);
  // boxes and shells behind
  const crate = (x, y, z, yaw) => { t.fine(x, y, z, 1.05, 0.32, 0.42, burnt ? black : 0x5c6640, yaw); t.fine(x, y + 0.17, z, 1.08, 0.03, 0.08, burnt ? trim : EARTH.plank, yaw); };
  crate(2.55, 0.17, -0.7, 0.3);
  crate(2.5, 0.51, -0.68, 0.36);
  crate(-2.6, 0.17, -0.4, -0.25);
  if (!burnt) for (let i = 0; i < 4; i++) t.pin([1.5 + i * 0.2, 0.02, -2.2], [1.5 + i * 0.2, 0.68, -2.2], 0.08, i % 2 ? 0x4c5334 : 0x6a7046);
  if (!burnt) {
    // the net: a field of points held up by poles, sagging between them, with holes; seen from both sides
    const n = detail ? 5 : 2, at = (i, j) => { const u = i / n * 2 - 1, v = j / n * 2 - 1, edge = Math.max(Math.abs(u), Math.abs(v)); return [u * 3.9, detail ? 3.1 - 1.15 * edge ** 3 + 0.16 * Math.sin(i * 2.4 + j * 1.7) : 3.1 - 1.15 * edge ** 3, v * 3.4 - 0.7]; };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (detail && (i * 3 + j * 2) % 7 === 3) continue;
      const four = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)], colour = (i + j) % 2 ? EARTH.net : theirs ? 0x4d5637 : EARTH.netLight;
      // (four points that do not lie in one plane: two triangles)
      t.sheet(colour, 0x3f462d, four[0], four[1], four[2]);
      t.sheet(colour, 0x3f462d, four[0], four[2], four[3]);
    }
    for (const x of SIDES) for (const z of [-3.9, 2.5]) t.pin([x * 3.75, 0, z], [x * 3.75, 2.05, z * 0.98], 0.05, EARTH.log);
    t.pin([0, 0, -2.5], [0, 3.1, -2.4], 0.06, EARTH.log);
  }
  add.joint('carriage');
  t.pin([-1.05, 0.55, 0.2], [1.05, 0.55, 0.2], 0.08, dark);
  for (const s of SIDES) {
    t.bar([s * 0.92, 0.55, 0.2], [s * 1.16, 0.55, 0.2], 0.55, black);
    t.pin([s * 1.14, 0.55, 0.2], [s * 1.2, 0.55, 0.2], 0.27, main);
    // the legs spread behind
    t.bar([s * 0.3, 0.6, 0.1], [s * 1.5, 0.16, -3.3], 0.11, main);
    t.fine(s * 1.5, 0.2, -3.35, 0.5, 0.4, 0.12, dark, -s * 0.33);
    // the shield, either side of the barrel
    t.fine(s * 0.62, 1.32, 0.62, 0.86, 1.0, 0.05, second, s * 0.12);
  }
  t.box(0, 0.9, 0.15, 0.62, 0.62, 0.8, dark);
  add.joint('gun');
  if (burnt) { t.bar([0, 1.2, -0.7], [0, 0.95, 3.2], 0.12, trim); t.box(0, 1.22, -0.55, 0.4, 0.4, 0.8, black); return; }
  // lifted 15 degrees
  const long = theirs ? 5.1 : 4.6, up = m => [0, 1.2 + m * 0.2588, 0.2 + m * 0.9659];
  t.bar(up(-0.3), up(long - 0.5), theirs ? 0.085 : 0.115, main);
  t.pin(up(long - 0.55), up(long), theirs ? 0.13 : 0.2, dark);
  t.fine(0, 1.08, -0.35, 0.4, 0.42, 0.85, main);
  t.pin([0, 1.5, -0.1], [0, 1.5 + 2.1 * 0.2588, 2], 0.09, second);
  t.pin([0, 1.0, 0], [0, 1 + 1.7 * 0.2588, 1.64], 0.08, metal);
}
