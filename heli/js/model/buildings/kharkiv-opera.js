// Kharkiv opera and ballet theatre (1991) | 85 x 129 m | top 40 m. +Z front (toward the main street, west), Y up.
// The outline's size and the height are OpenStreetMap's (ODbL); how the great ribbed slabs are stacked is simplified.
export function build(add) {
  const tufa = 0xcbb491, rib = 0xb89f7c, light = 0xe2d3b6, shade = 0x6d6152, glass = 0x33434f, stone = 0x9d968a, roof = 0x77766f;
  const B = (x, y, z, w, h, d, c, t = 'body') => add.box(x, y, z, w, h, d, c, t);
  const sides = [-1, 1];
  /** Upright ribs along a wall: from a to b, `out` how far they stand proud. along 'x' (a wall that looks along z) or 'z'. */
  function ribs(along, a, b, step, y0, y1, at, out, colour = rib) {
    const n = Math.round((b - a) / step);
    for (let i = 0; i <= n; i++) { const u = a + (b - a) * i / n, y = (y0 + y1) / 2, h = y1 - y0; if (along === 'x') B(u, y, at + out / 2, 0.7, h, Math.abs(out), colour, 'open'); else B(at + out / 2, y, u, Math.abs(out), h, 0.7, colour, 'open'); }
  }

  // the ground: a broad terrace with steps up to it on the front
  B(0, 1.5, -2, 84, 3, 122, stone);
  for (let k = 0; k < 7; k++) B(0, 0.21 * (k + 1), 62.6 - k * 0.45, 66 - k * 0.5, 0.42 * (k + 1), 5 - k * 0.9 + 0.5, light, 'open');
  // the glass foyers, set back under the slabs
  B(0, 7, 0, 72, 8, 110, glass, 'glass');
  B(0, 7, -2, 66, 8, 104, shade);
  for (let i = 0; i <= 12; i++) { const x = -36 + i * 6; B(x, 7, 55.4, 1.1, 8, 1.6, light, 'open'); }
  for (const s of sides) for (let i = 0; i <= 16; i++) B(s * 36.4, 7, -52 + i * 6.4, 1.6, 8, 1.1, light, 'open');
  // the first great slab, hanging out over the terrace all round
  B(0, 15.5, -1, 84, 9, 124, tufa);
  B(0, 11.3, -1, 80, 0.7, 120, shade, 'open'); B(0, 20.3, -1, 85, 0.8, 125, light, 'open');
  ribs('x', -40, 40, 3.2, 11.6, 19.6, 61, 0.9); ribs('x', -40, 40, 5, 11.6, 19.6, -63, -0.9);
  for (const s of sides) ribs('z', -60, 58, 4.2, 11.6, 19.6, s * 42, s * 0.9);
  // the second, drawn in, with a band of windows under it
  B(0, 22, -4, 70, 2.6, 104, glass, 'glass');
  B(0, 26.8, -4, 74, 7.6, 108, tufa); B(0, 30.9, -4, 75, 0.7, 109, light, 'open');
  ribs('x', -35, 35, 3.5, 23.2, 30.4, 50, 0.8); ribs('x', -35, 35, 5, 23.2, 30.4, -58, -0.8);
  for (const s of sides) ribs('z', -56, 48, 5.2, 23.2, 30.4, s * 37, s * 0.8);
  // the stage tower, and the hall's roof before it, its front leaning forward
  B(0, 34.8, -20, 46, 9.6, 40, tufa); B(0, 39.7, -20, 47, 0.6, 41, light, 'open');
  ribs('x', -21, 21, 4.2, 31.2, 39.2, 0, 0.8); ribs('x', -21, 21, 5.2, 31.2, 39.2, -40, -0.8);
  for (const s of sides) ribs('z', -38, -2, 4.5, 31.2, 39.2, s * 23, s * 0.8);
  B(0, 32.6, 18, 52, 3.4, 34, tufa);
  add.face(roof, 'body', [-26, 34.3, 35], [26, 34.3, 35], [23, 37.6, 0], [-23, 37.6, 0]);
  for (const s of sides) { const q = [[s * 26, 34.3, 35], [s * 23, 37.6, 0], [s * 26, 34.3, 0]]; add.face(tufa, 'body', ...(s > 0 ? [q[0], q[2], q[1]] : q)); }
  // the corner stairs, blind towers of the same stone
  for (const [x, z] of [[-36, 50], [36, 50], [-36, -54], [36, -54]]) { B(x, 12, z, 11, 24, 13, tufa); B(x, 24.3, z, 12, 0.7, 14, light, 'open'); }
  // the doors
  for (let i = -3; i < 3; i++) B(i * 6 + 3, 5, 55.2, 3.6, 4, 0.5, 0x5c4936, 'open');
}
