// Kharkiv television tower | 36 x 36 m | top 240.7 m, the lattice's roof at 139.9 m. +Z front, Y up.
// A steel lattice on four legs with closed box-like edges, equipment decks under the antenna. In April 2024 a missile broke off the
// upper half: { broken: true } builds what stands now, the lattice up to about 120 m. The bracing and the decks are simplified.
export function build(add, { broken = false } = {}) {
  const steel = 0xb9bcc0, brace = 0x9aa0a6, red = 0xb5432f, white = 0xece8df, dark = 0x3a444c, glass = 0x41586a, stone = 0xa29b8c;
  const sides = [-1, 1], TOP = 139.9, SPIRE = 240.7;
  const LEVELS = [[0, 16], [16, 12.6], [32, 9.9], [48, 7.9], [64, 6.4], [80, 5.3], [96, 4.5], [110, 4], [TOP, 3.4]];
  const last = broken ? 7 : LEVELS.length - 1, corner = ([y, r], k) => [[-1, 1, 1, -1][k] * r, y, [-1, -1, 1, 1][k] * r];

  for (let j = 1; j <= last; j++) {
    const a = LEVELS[j - 1], b = LEVELS[j], colour = j % 2 ? red : white, u = 1.05 - j * 0.07, v = 1.05 - (j + 1) * 0.07;
    for (let k = 0; k < 4; k++) {
      // a leg: a closed square tube, leaning in
      const p = corner(a, k), q = corner(b, k), ring = (m, h, i) => [m[0] + [-1, 1, 1, -1][i] * h, m[1], m[2] + [-1, -1, 1, 1][i] * h];
      for (let i = 0; i < 4; i++) { const n = (i + 1) % 4; add.face(colour, 'body', ring(p, u, i), ring(q, v, i), ring(q, v, n), ring(p, u, n)); }
      // the bracing of a side: two crossed bars and a level one
      const n = (k + 1) % 4, p2 = corner(a, n), q2 = corner(b, n);
      if (j > 1) { add.cyl(...p, ...q2, 0.26, brace, 'open'); add.cyl(...p2, ...q, 0.26, brace, 'open'); }
      else { const m = [(p[0] + p2[0]) / 2, 13, (p[2] + p2[2]) / 2]; for (const e of [p, p2]) add.cyl(e[0], 0.3, e[2], ...m, 0.26, brace, 'open'); }
      add.cyl(...q, ...q2, 0.24, brace, 'open');
    }
  }
  // the lift and the cables up the middle, and the house at the foot
  const height = LEVELS[last][0];
  add.box(0, height / 2, 0, 2.6, height, 2.6, stone, 'body');
  add.box(0, 2.6, 0, 19, 5.2, 18, 0xcfc8ba, 'body'); add.box(0, 5.4, 0, 20, 0.5, 19, dark, 'open');
  for (const s of sides) { add.box(0, 2.9, s * 9.05, 14, 1.8, 0.2, glass, 'glass'); add.box(s * 9.55, 2.9, 0, 0.2, 1.8, 12, glass, 'glass'); }
  add.box(0, 1.4, 9.2, 2.2, 2.8, 0.3, dark, 'open');
  for (const x of sides) for (const z of sides) add.box(x * 16, 0.6, z * 16, 4, 1.2, 4, stone, 'open');
  if (broken) {
    // torn ends, each of its own length
    [[4, 7, -1], [-1, 4, 2], [3, 9, 1], [-2, 3, -3]].forEach(([dx, dy, dz], k) => { const p = corner(LEVELS[last], k); add.cyl(...p, p[0] * 0.8 + dx * 0.4, height + dy, p[2] * 0.8 + dz * 0.4, 0.4, brace, 'open'); });
    return;
  }
  // the decks: two closed equipment floors and three open rings with dishes
  for (const [y, h, w] of [[113, 5, 13], [122, 5, 12]]) {
    add.box(0, y, 0, w, h, w, white, 'body'); add.box(0, y - h / 2 - 0.2, 0, w + 1.4, 0.4, w + 1.4, dark, 'open'); add.box(0, y + h / 2 + 0.2, 0, w + 1, 0.4, w + 1, dark, 'open');
    for (const s of sides) { add.box(0, y + 0.4, s * (w / 2 + 0.05), w - 1.6, 1.8, 0.2, glass, 'glass'); add.box(s * (w / 2 + 0.05), y + 0.4, 0, 0.2, 1.8, w - 1.6, glass, 'glass'); }
  }
  for (const y of [88, 101, 131]) {
    add.box(0, y, 0, y > 120 ? 9.6 : 13.4, 0.35, y > 120 ? 9.6 : 13.4, dark, 'open');
    for (const [x, z] of [[1, 0.4], [-1, -0.3], [0.3, -1], [-0.4, 1]]) { const r = y > 120 ? 5 : 6.8; add.cyl(x * r, y + 1.7, z * r, x * (r + 0.9), y + 1.7, z * (r + 0.9), 1.3, white, 'fine'); }
  }
  add.box(0, TOP + 0.3, 0, 8.4, 0.6, 8.4, dark, 'open');
  // the antenna: tubes that get thinner, in red and white
  const tube = [[TOP, 1.5], [157, 1.5], [174, 1.15], [190, 1.15], [204, 0.75], [217, 0.75], [229, 0.4], [SPIRE, 0.2]];
  for (let j = 1; j < tube.length; j++) {
    const [a, r] = tube[j - 1], [b] = tube[j];
    add.cyl(0, a, 0, 0, b, 0, r, j % 2 ? red : white, 'body');
    if (j < 6) for (let y = a + 3; y < b - 1; y += 4) for (const s of sides) { add.box(s * (r + 0.35), y, 0, 0.5, 2.6, 0.9, stone, 'fine'); add.box(0, y, s * (r + 0.35), 0.9, 2.6, 0.5, stone, 'fine'); }
  }
}
