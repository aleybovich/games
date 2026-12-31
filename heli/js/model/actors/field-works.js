// What else stands along a line: pieces by option, each 6 m along x with the enemy toward +z, foot at y = 0.
//   piece: 'teeth' (a double row of concrete blocks), 'wire' (three coils on pickets), 'nest' (a machine gun behind bags), 'crates' (a stack under a sheet)
// theirs: the enemy's colours.
import { EARTH, PAINT, bagRing, isBurnt, tools } from './ground-parts.js';

export const JOINTS = {};
export const PIECES = ['teeth', 'wire', 'nest', 'crates'];
export const POINTS = { muzzle: { joint: null, at: [0, 0.98, 1.6] } };

export function build(add, options = {}) {
  const { detail = true, piece = 'teeth', theirs = false } = options, burnt = isBurnt(options), t = tools(add, detail), [main, second, dark, , metal, black] = burnt ? PAINT.burnt : theirs ? PAINT.them : PAINT.us;
  add.joint(null);
  if (piece === 'teeth') {
    // pyramids with their tops cut off, the second row in the gaps of the first; a few have moved
    const tooth = (x, z, k) => {
      const yaw = detail ? Math.sin(k * 7.3) * 0.22 : 0, c = Math.cos(yaw), s = Math.sin(yaw), ring = (r, y) => [[-r, -r], [-r, r], [r, r], [r, -r]].map(([i, j]) => [x + i * c + j * s, y, z + j * c - i * s]), a = ring(0.58, 0), b = ring(0.17, 1.0), colour = k % 3 ? EARTH.concrete : 0x8b8a81;
      a.forEach((p, i) => { const j = (i + 1) % 4; add.face(colour, 'body', p, a[j], b[j], b[i]); });
      add.face(0xaaa99f, 'body', ...b);
      t.pin([x, 1, z], [x, 1.1, z], 0.035, 0x6e4a32);
    };
    // (from afar three to a row)
    const n = detail ? 4 : 3, gap = detail ? 1.5 : 2;
    for (let i = 0; i < n * 2; i++) { const back = i >= n; tooth((i % n - (n - 1) / 2) * gap + (back ? -0.7 : 0.05), back ? -0.8 : 0.8, i); }
    return;
  }
  if (piece === 'wire') {
    // a coil: a band of slanting strands about each axis, open between them
    const coil = (y, z, r, turns) => {
      const n = 6, points = Array.from({ length: turns * n + 1 }, (unused, i) => { const a = i / n * Math.PI * 2; return [-2.95 + 5.9 * i / (turns * n), y + Math.sin(a) * r, z + Math.cos(a) * r]; });
      for (let i = 0; i + 1 < points.length; i++) { const [a, b] = [points[i], points[i + 1]], w = 0.035; t.sheet(i % 3 ? 0x6b6d69 : 0x7f5a41, 0x53554f, [a[0] - w, a[1], a[2]], [a[0] + w, a[1], a[2]], [b[0] + w, b[1], b[2]], [b[0] - w, b[1], b[2]]); }
    };
    for (const x of [-2.6, 0, 2.6]) t.box(x, 0.8, 0, 0.06, 1.6, 0.06, 0x4c3a2c);
    if (detail) { coil(0.46, 0.5, 0.44, 6); coil(0.46, -0.5, 0.44, 5); coil(1.12, 0, 0.38, 4); }
    else for (const [y, z] of [[0.8, 0.5], [0.8, -0.5], [1.4, 0]]) t.sheet(0x777a72, 0x5f625c, [-2.95, y - 0.05, z], [2.95, y - 0.05, z], [2.95, y + 0.05, z], [-2.95, y + 0.05, z]);
    return;
  }
  if (piece === 'nest') {
    if (detail) bagRing(t, 1.35, -1.9, 1.9, 3, 7, [0.72, 0.24, 0.42]); else for (const [x, z, yaw] of [[0, 1.3, 0], [1.15, 0.45, 1.2], [-1.15, 0.45, -1.2]]) t.box(x, 0.36, z, 1.5, 0.72, 0.4, EARTH.bag, yaw);
    add.face(EARTH.dark, 'body', [-1, 0.05, 1], [1, 0.05, 1], [1, 0.05, -0.8], [-1, 0.05, -0.8]);
    // the gun on its three legs, its box, a roof of branches held by poles
    if (detail) t.pin([0, 0.92, 0.35], [0, 0.98, 1.75], 0.035, black); else t.box(0, 0.95, 0.9, 0.08, 0.08, 1.7, black);
    t.fine(0, 0.93, 0.3, 0.14, 0.18, 0.62, theirs ? black : dark);
    t.fine(-0.24, 0.88, 0.35, 0.24, 0.2, 0.3, main);
    for (const [x, z] of [[-0.4, 0.75], [0.4, 0.75], [0, -0.35]]) t.fine((x + 0) / 2, 0.45, (z + 0.3) / 2, 0.06, 0.86, 0.06, metal);
    t.fine(0.65, 0.17, -0.45, 0.5, 0.26, 0.3, 0x5c6640, 0.4);
    return;
  }
  // a stack of boxes on planks, half under a sheet
  const box = (x, y, z, yaw, k) => { t.box(x, y, z, 1.1, 0.36, 0.5, k % 2 ? 0x5c6640 : 0x6c7048, yaw); t.fine(x, y, z, 0.07, 0.38, 0.52, EARTH.plank, yaw); };
  t.fine(0, 0.05, 0, 2.7, 0.08, 1.5, EARTH.plank);
  if (!detail) { t.box(0, 0.55, 0, 2.4, 1.0, 1.2, 0x5c6640); t.box(-0.5, 1.12, 0, 1.4, 0.3, 1.25, second); return; }
  for (let row = 0; row < 3; row++) for (let i = 0; i < 2; i++) for (const z of [-0.3, 0.3]) if (row < 2 || i === 0) box(-0.6 + i * 1.2, 0.28 + row * 0.37, z, Math.sin(row * 5 + i * 3 + z) * 0.05, row + i);
  box(1.75, 0.2, 0.75, 0.9, 1);
  t.sheet(second, dark, [-1.3, 1.23, 0.68], [0.06, 1.23, 0.68], [0.06, 1.23, -0.68], [-1.3, 1.23, -0.68]);
  t.sheet(second, dark, [-1.35, 0.55, 0.8], [0.1, 0.55, 0.8], [0.06, 1.23, 0.68], [-1.3, 1.23, 0.68]);
  t.sheet(second, dark, [0.1, 0.55, -0.8], [-1.35, 0.55, -0.8], [-1.3, 1.23, -0.68], [0.06, 1.23, -0.68]);
  t.sheet(second, dark, [-1.35, 0.55, -0.8], [-1.35, 0.55, 0.8], [-1.3, 1.23, 0.68], [-1.3, 1.23, -0.68]);
  for (const x of [1.1, 1.35]) t.pin([x, 0.02, -0.55], [x, 0.72, -0.55], 0.09, 0x4c5334);
}
