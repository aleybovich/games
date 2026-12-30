// Kharkiv television tower | 21 x 21 m | top 240.7 m, the lattice's roof at 139.9 m. +Z front, Y up.
// A slim steel lattice on a six-sided foot (OpenStreetMap, ODbL), whose flat panels turn by half a side from each section to the
// next. In April 2024 a missile broke off the upper half: { broken: true } builds a stump of 112 m with torn ends. How many
// sections there are, the decks, the colours and just how much is left standing are guesses.
export function build(add, { broken = false } = {}) {
  const brace = 0x9aa0a6, red = 0xb5432f, white = 0xece8df, dark = 0x3a444c, glass = 0x41586a, stone = 0xa29b8c;
  const sides = [-1, 1], TOP = 139.9, SPIRE = 240.7, SECTIONS = 10, last = broken ? 8 : SECTIONS;
  const level = j => (j ? TOP * j / SECTIONS : 0.6), radius = j => 3 + 6.7 * (1 - j / SECTIONS) ** 1.5;
  /** Corner k of the six of ring j: every other ring is turned by half a side. */
  const corner = (j, k) => { const a = Math.PI / 3 * (k + (j % 2) / 2); return [radius(j) * Math.sin(a), level(j), radius(j) * Math.cos(a)]; };
  /** A square steel tube from a to b, h its half width. */
  function tube(a, b, h, colour, tag) {
    const d = b.map((v, i) => v - a[i]), n = Math.hypot(...d), [x, y, z] = d.map(v => v / n);
    const level = Math.abs(y) < 0.9, r = level ? Math.hypot(x, z) : Math.hypot(y, z), u = level ? [z / r, 0, -x / r] : [0, z / r, -y / r];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    const ring = p => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => p.map((q, i) => q + h * (s * u[i] + t * v[i]))), p = ring(a), q = ring(b);
    for (let i = 0; i < 4; i++) { const m = (i + 1) % 4; add.face(colour, tag, p[i], p[m], q[m], q[i]); }
  }

  for (let j = 0; j < last; j++) {
    const colour = j % 2 ? white : red, h = 0.6 - j * 0.03;
    for (let k = 0; k < 6; k++) {
      // each corner leans to the two nearest of the ring above
      const at = corner(j, k), up = j % 2 ? [k, k + 1] : [k - 1, k];
      for (const m of up) tube(at, corner(j + 1, m), h, colour, 'body');
      tube(corner(j + 1, k), corner(j + 1, k + 1), h * 0.7, brace, 'open');
    }
    if (j % 2) for (let k = 0; k < 6; k += 2) { const [x, y, z] = corner(j + 1, k); add.cyl(0, y, 0, x, y, z, 0.16, brace, 'fine'); }
  }
  // the lift and the cables up the middle, and the low house at the foot
  const height = level(last);
  add.box(0, height / 2, 0, 2.4, height, 2.4, stone, 'body');
  add.box(0, 2.1, 0, 9, 4.2, 9, 0xcfc8ba, 'body'); add.box(0, 4.35, 0, 9.8, 0.4, 9.8, dark, 'open');
  for (const s of sides) { add.box(0, 2.6, s * 4.55, 7, 1.5, 0.2, glass, 'glass'); add.box(s * 4.55, 2.6, 0, 0.2, 1.5, 7, glass, 'glass'); }
  for (let k = 0; k < 6; k++) { const [x, , z] = corner(0, k); add.box(x, 0.5, z, 2.2, 1, 2.2, stone, 'open'); }
  if (broken) {
    // torn ends, each of its own length
    [[1.5, 7, -1], [-1, 4, 1], [1, 9, 1], [-1.5, 3, -1], [0.5, 6, 2], [2, 2.5, 0]].forEach(([dx, dy, dz], k) => { const [x, y, z] = corner(last, k); tube([x, y, z], [x * 0.8 + dx, y + dy, z * 0.8 + dz], 0.3, brace, 'open'); });
    return;
  }
  // the decks: two closed equipment floors near the top of the lattice, open rings with dishes under them
  const deck = (y, h, r, colour, tag) => {
    const p = Array.from({ length: 12 }, (_, i) => [r * Math.sin(Math.PI * i / 6), r * Math.cos(Math.PI * i / 6)]);
    for (let i = 0; i < 12; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % 12]; add.face(colour, tag, [a, y, b], [c, y, d], [c, y + h, d], [a, y + h, b]); }
    add.face(colour, tag, ...p.map(([a, b]) => [a, y + h, b])); add.face(colour, tag, ...p.map(([a, b]) => [a, y, b]).reverse());
  };
  for (const y of [118, 126]) { deck(y, 0.4, 7.2, dark, 'open'); deck(y + 0.4, 3.8, 6.4, white, 'body'); deck(y + 1.6, 1.5, 6.5, glass, 'glass'); deck(y + 4.2, 0.4, 7, dark, 'open'); }
  for (const y of [86, 101]) {
    deck(y, 0.35, 6.6, dark, 'open');
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4, u = Math.sin(a), v = Math.cos(a); add.cyl(u * 6, y + 1.7, v * 6, u * 6.9, y + 1.7, v * 6.9, 1.3, white, 'fine'); }
  }
  deck(TOP, 0.6, 4.4, dark, 'open');
  // the antenna: tubes that get thinner, in red and white
  const mast = [[TOP, 1.5], [157, 1.5], [174, 1.15], [190, 1.15], [204, 0.75], [217, 0.75], [229, 0.4], [SPIRE, 0.2]];
  for (let j = 1; j < mast.length; j++) {
    const [a, r] = mast[j - 1], [b] = mast[j];
    add.cyl(0, a, 0, 0, b, 0, r, j % 2 ? red : white, 'body');
    if (j < 6) for (let y = a + 3; y < b - 1; y += 4) for (const s of sides) { add.box(s * (r + 0.35), y, 0, 0.5, 2.6, 0.9, stone, 'fine'); add.box(0, y, s * (r + 0.35), 0.9, 2.6, 0.5, stone, 'fine'); }
  }
}
