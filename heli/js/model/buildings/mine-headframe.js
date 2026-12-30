// Coal mine: a steel headframe over the shaft with its buildings | 96 x 74 m | top 58 m. +Z front, Y up.
// A mine of the Donbas kind, no real one: a lattice tower with two pairs of wheels, a slanting leg toward the winding house, the
// brick house over the shaft, a covered belt up to the coal bunker over a railway track, a boiler chimney. All sizes are guesses.
export function build(add) {
  const steel = 0x4f5d63, rust = 0x8a5a43, brick = 0xa8644a, plaster = 0xcbbfa5, slate = 0x586771, dark = 0x323d43, glass = 0x41586a, coal = 0x2b2b2d, concrete = 0xa7a294;
  const B = (x, y, z, w, h, d, c, t = 'body', yaw = 0) => add.box(x, y, z, w, h, d, c, t, yaw);
  /** A square steel tube from a to b, h its half width. */
  function tube(a, b, h, colour, tag = 'open') {
    const d = b.map((v, i) => v - a[i]), n = Math.hypot(...d), [x, y, z] = d.map(v => v / n);
    const flat = Math.abs(y) < 0.9, r = flat ? Math.hypot(x, z) : Math.hypot(y, z), u = flat ? [z / r, 0, -x / r] : [0, z / r, -y / r];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    const ring = p => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => p.map((q, i) => q + h * (s * u[i] + t * v[i]))), p = ring(a), q = ring(b);
    for (let i = 0; i < 4; i++) { const m = (i + 1) % 4; add.face(colour, tag, p[i], p[m], q[m], q[i]); }
  }

  // the tower over the shaft: four legs, a little narrower at the top, crossed on every side
  const LEVELS = [0, 11, 21, 30, 38, 45], half = y => 4.6 - y * 0.03, corner = (k, y) => { const s = half(y); return [[-s, y, s], [s, y, s], [s, y, -s], [-s, y, -s]][k % 4]; };
  for (let k = 0; k < 4; k++) tube(corner(k, 0), corner(k, 45), 0.45, steel, 'body');
  for (let j = 1; j < LEVELS.length; j++) for (let k = 0; k < 4; k++) {
    tube(corner(k, LEVELS[j]), corner(k + 1, LEVELS[j]), 0.24, steel);
    if (j > 1) tube(corner(k + j % 2, LEVELS[j - 1]), corner(k + (j + 1) % 2, LEVELS[j]), 0.18, steel, 'fine');
  }
  // the slanting legs that take the pull of the ropes, toward the winding house behind
  for (const s of [-1, 1]) { tube([s * 6.5, 0.8, -30.5], [s * 3.4, 45, -3], 0.75, steel, 'body'); B(s * 6.5, 0.7, -30.7, 2.4, 1.4, 3, concrete, 'open'); }
  for (const f of [0.25, 0.48, 0.7, 0.88]) { const w = 6.5 - 3.1 * f; tube([-w, 45 * f, -31 + 28 * f], [w, 45 * f, -31 + 28 * f], 0.3, steel); }
  tube([-6.1, 6, -27.3], [4.9, 22, -17.3], 0.2, steel, 'fine'); tube([6.1, 6, -27.3], [-4.9, 22, -17.3], 0.2, steel, 'fine');
  // the platforms and the wheels under a small roof
  for (const y of [45.2, 51]) { B(0, y, 0, 11, 0.5, 11.5, dark, 'open'); for (const s of [-1, 1]) { B(s * 5.4, y + 1.2, 0, 0.12, 0.15, 11.5, rust, 'fine'); B(0, y + 1.2, s * 5.7, 11, 0.15, 0.12, rust, 'fine'); } }
  const wheel = (x, y) => {
    const R = 3, N = 12, p = i => [Math.cos(i / N * Math.PI * 2), Math.sin(i / N * Math.PI * 2)];
    for (let i = 0; i < N; i++) {
      const [a, b] = p(i), [c, d] = p(i + 1), at = (dx, r, u, v) => [x + dx, y + v * r, r * u];
      add.face(rust, 'open', at(0.25, R, a, b), at(0.25, R, c, d), at(-0.25, R, c, d), at(-0.25, R, a, b));
      add.face(rust, 'open', at(-0.25, R - 0.6, a, b), at(-0.25, R - 0.6, c, d), at(0.25, R - 0.6, c, d), at(0.25, R - 0.6, a, b));
      add.face(rust, 'open', at(0.25, R, c, d), at(0.25, R, a, b), at(0.25, R - 0.6, a, b), at(0.25, R - 0.6, c, d)); add.face(rust, 'open', at(-0.25, R, a, b), at(-0.25, R, c, d), at(-0.25, R - 0.6, c, d), at(-0.25, R - 0.6, a, b));
    }
    for (let i = 0; i < 3; i++) { const [a, b] = p(i * 2 + 0.5); tube([x, y - b * 2.6, -a * 2.6], [x, y + b * 2.6, a * 2.6], 0.12, rust, 'fine'); }
    tube([x, y + 2.9, -0.8], [x, 9.5, -46], 0.06, dark, 'fine');       // the rope down to the winding house
  };
  wheel(-1.6, 48.3); wheel(1.6, 48.3); wheel(0, 54.2);
  for (const [x, z] of [[-4.6, 4.6], [4.6, 4.6], [-4.6, -4.6], [4.6, -4.6]]) tube([x, 45.2, z], [x * 0.7, 57.4, z * 0.8], 0.25, steel);
  B(0, 57.7, 0, 8, 0.4, 9, slate, 'open');

  /** A hall with a ridge along x: walls, a low roof, a row of windows to the front and the back. */
  function hall(x, z, w, d, h, rise, wall, windows, y0 = h * 0.35, high = h * 0.4) {
    B(x, h / 2, z, w, h, d, wall); const a = w / 2 + 0.4, b = d / 2 + 0.5;
    add.face(slate, 'body', [x - a, h, z + b], [x + a, h, z + b], [x + a, h + rise, z], [x - a, h + rise, z]); add.face(slate, 'body', [x + a, h, z - b], [x - a, h, z - b], [x - a, h + rise, z], [x + a, h + rise, z]);
    for (const s of [-1, 1]) { const y = h - 0.05, v = z + Math.min(s * d / 2, s * b), q = z + Math.max(s * d / 2, s * b); add.face(dark, 'fine', [x - a, y, v], [x + a, y, v], [x + a, y, q], [x - a, y, q]); }      // under the eaves
    for (const s of [-1, 1]) { const p = [[x + s * w / 2, h, z + s * d / 2], [x + s * w / 2, h, z - s * d / 2], [x + s * w / 2, h + rise, z]]; add.face(wall, 'body', ...p); }
    for (let k = 0; k < windows; k++) for (const s of [-1, 1]) {
      const u = x + (k + 0.5 - windows / 2) * w / windows, e = w / windows * 0.25 * s, v = z + s * (d / 2 + 0.06);
      add.face(glass, 'glass', [u - e, y0, v], [u + e, y0, v], [u + e, y0 + high, v], [u - e, y0 + high, v]);
    }
  }
  hall(0, -48, 26, 14, 9, 2.6, brick, 6);                              // the winding house
  hall(-1, 13, 24, 15, 10, 2.4, brick, 5); B(-1, 2, 20.6, 4.5, 4, 0.3, dark, 'open');      // the house over the shaft
  hall(-30, 4, 18, 26, 7, 2, plaster, 4, 2, 2);                        // lamps, baths and offices
  // the belt in its covered gallery up to the bunker, on two trestles
  const from = [11, 8, 10], to = [35, 23, 10], w = 1.7, g = (p, y, z) => [p[0], p[1] + y, p[2] + z];
  add.face(plaster, 'body', g(from, 0, w), g(to, 0, w), g(to, 3, w), g(from, 3, w)); add.face(plaster, 'body', g(to, 0, -w), g(from, 0, -w), g(from, 3, -w), g(to, 3, -w));
  add.face(slate, 'body', g(from, 3, w), g(to, 3, w), g(to, 3, -w), g(from, 3, -w)); add.face(dark, 'body', g(from, 0, -w), g(to, 0, -w), g(to, 0, w), g(from, 0, w));
  add.face(glass, 'glass', g(from, 1.3, w + 0.05), g(to, 1.3, w + 0.05), g(to, 2.2, w + 0.05), g(from, 2.2, w + 0.05));
  for (const [x, y] of [[19, 12.9], [28, 18.5]]) for (const s of [-1, 1]) tube([x, 0, 10 + s * 3], [x, y, 10 + s * 1.4], 0.3, steel);
  // the bunker over the track, its funnels, coal in two wagons and a heap beside it
  B(39.5, 18.5, 10, 11, 13, 16, concrete); B(39.5, 27, 10, 9, 4, 12, plaster); B(39.5, 29.2, 10, 10, 0.4, 13, slate, 'open');
  for (const z of [3.5, 16.5]) for (const s of [-1, 1]) B(39.5 + s * 4.7, 6, z, 1.2, 12, 1.2, concrete, 'body');
  for (const z of [6.5, 13.5]) { const p = [[36.5, 12, z + 2.8], [42.5, 12, z + 2.8], [42.5, 12, z - 2.8], [36.5, 12, z - 2.8]], q = p.map(([x, , c]) => [39.5 + (x - 39.5) * 0.3, 8, z + (c - z) * 0.3]); for (let i = 0; i < 4; i++) { const m = (i + 1) % 4; add.face(dark, 'open', q[i], q[m], p[m], p[i]); } }
  for (const s of [-1, 1]) B(39.5 + s * 0.76, 0.2, 4, 0.12, 0.25, 62, rust, 'fine');
  for (const z of [4, 17, -10]) { B(39.5, 2.3, z, 2.9, 2.2, 12, rust, 'open'); B(39.5, 3.45, z, 2.5, 0.3, 11.4, coal, 'fine'); B(39.5, 0.7, z, 2.2, 0.8, 9.5, dark, 'fine'); }
  for (let i = 0, N = 9; i < N; i++) { const p = k => [23 + 9.5 * Math.sin(k / N * Math.PI * 2), 0, -9 + 7.5 * Math.cos(k / N * Math.PI * 2)]; add.face(coal, 'body', p(i), p(i + 1), [22, 6, -8.5]); }
  // the boiler house and its chimney
  B(-31, 4, -26, 13, 8, 11, brick); B(-31, 8.2, -26, 14, 0.4, 12, slate, 'open'); add.cyl(-39.8, 0, -26, -39.8, 36, -26, 1.3, brick); add.cyl(-39.8, 36, -26, -39.8, 37, -26, 1.5, dark, 'open');
}
