// A thermal power station: a cooling tower, a tall stack, the boiler and turbine houses | 322 x 150 m | top 250 m. +Z front, Y up.
// The coal-fired kind of the Donbas and the Dnipro, no real one; nothing nuclear. All sizes and colours are guesses.
export function build(add, { ruined = false, solid, burntHall } = {}) {
  const concrete = 0xb9b5a8, pale = 0xcfcbbd, inside = 0x7f7d75, dark = 0x343a3d, steel = 0x66747b, slate = 0x59636a, plaster = 0xc4b69c, glass = 0x46606e, white = 0xdcd8cd, red = 0xa84a35, coke = 0x2b2b2d, water = 0x5f7a80;
  const B = (x, y, z, w, h, d, c, t = 'body') => add.box(x, y, z, w, h, d, c, t);
  const TAU = Math.PI * 2;
  /** A round thing of rings [height, radius], n sides; into: seen from within; hollow: open inside; lining: on a hollow one's wall; lid: its colour, or nothing. */
  function loft(x, z, rings, colour, n, { tag = 'body', lid = 0, into = false, hollow = false, lining = false } = {}) {
    if (solid && lining) return;
    if (solid) return hollow ? solid.shell(x, z, rings) : solid.rings(x, z, rings);
    const p = ([y, r], i) => { const a = (i % n) / n * TAU; return [x + r * Math.sin(a), y, z + r * Math.cos(a)]; };
    for (let j = 1; j < rings.length; j++) for (let i = 0; i < n; i++) { const q = [p(rings[j - 1], i), p(rings[j - 1], i + 1), p(rings[j], i + 1), p(rings[j], i)]; add.face(Array.isArray(colour) ? colour[(j - 1) % colour.length] : colour, tag, ...(into ? q.reverse() : q)); }
    if (lid) add.face(lid, tag, ...Array.from({ length: n }, (_, i) => p(rings[rings.length - 1], i)));
  }
  /** A square bar from a to b, h its half width. */
  function tube(a, b, h, colour, tag = 'open') {
    if (solid) return solid.bar(a, b, h);
    const d = b.map((v, i) => v - a[i]), n = Math.hypot(...d), [x, y, z] = d.map(v => v / n);
    const flat = Math.abs(y) < 0.9, r = flat ? Math.hypot(x, z) : Math.hypot(y, z), u = flat ? [z / r, 0, -x / r] : [0, z / r, -y / r];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    const ring = p => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => p.map((q, i) => q + h * (s * u[i] + t * v[i]))), p = ring(a), q = ring(b);
    for (let i = 0; i < 4; i++) { const m = (i + 1) % 4; add.face(colour, tag, p[i], p[m], q[m], q[i]); }
  }

  // ---- the cooling tower: a waisted shell of thin concrete, open at the top, on slanting legs over its basin
  const X = 112, Z = 18, N = 36, FOOT = 7, TOP = ruined ? 41 : 92, WAIST = 68, NARROW = 21.5;
  const radius = y => NARROW * Math.sqrt(1 + ((y - WAIST) / (y > WAIST ? 52 : 46)) ** 2), rings = Array.from({ length: 11 }, (_, j) => FOOT + (TOP - FOOT) * j / 10);
  loft(X, Z, rings.map(y => [y, radius(y)]), concrete, N, { hollow: true });
  loft(X, Z, rings.map(y => [y, radius(y) - 0.7]), inside, N, { into: true, lining: true });
  loft(X, Z, [[TOP, radius(TOP)], [TOP, radius(TOP) - 0.7]], pale, N, { tag: 'open', lining: true });
  loft(X, Z, [[FOOT, radius(FOOT) - 0.7], [FOOT, radius(FOOT)]], dark, N, { tag: 'open', lining: true });
  for (const y of [TOP - 2.6, 30]) loft(X, Z, [[y - 0.9, radius(y - 0.9) + 0.05], [y, radius(y) + 0.9], [y + 0.9, radius(y + 0.9) + 0.05]], pale, N, { tag: 'fine', lining: true });
  for (let i = 0; i < N; i++) { const at = (k, y, r) => [X + r * Math.sin(k / N * TAU), y, Z + r * Math.cos(k / N * TAU)]; tube(at(i, 0.8, radius(0) + 0.4), at(i + (i % 2 ? 1 : -1) * 0.5, FOOT + 0.3, radius(FOOT) - 0.35), 0.4, pale); tube(at(i, 0.8, radius(0) + 0.4), at(i + (i % 2 ? -1 : 1) * 0.5, FOOT + 0.3, radius(FOOT) - 0.35), 0.4, pale); }
  loft(X, Z, [[0, radius(0) + 2.4], [1.3, radius(0) + 2.4], [1.3, radius(0) + 1.7]], pale, N, { tag: 'open' }); loft(X, Z, [[1.3, radius(0) + 1.7], [0.9, radius(0) + 1.7]], pale, N, { tag: 'open', lid: water });
  // the ladder up its side in its cage
  for (let j = 1; j < rings.length; j++) { const r = y => radius(y) + 0.5; tube([X, rings[j - 1], Z + r(rings[j - 1])], [X, rings[j], Z + r(rings[j])], 0.45, dark, 'fine'); }

  // ---- the stack: concrete, its upper half in red and white rings, platforms round it
  const SX = -30, SZ = -52, H = 250, wide = y => 10.5 - 6.3 * (y / H) ** 0.8, cuts = ruined ? [0, 40, 80] : [0, 40, 80, 125, 143, 161, 179, 197, 215, 233, H];
  loft(SX, SZ, cuts.map(y => [y, wide(y)]), [pale, pale, pale, red, white, red, white, red, white, red], 20, { lid: dark });
  if (!ruined) solid?.stack(SX, SZ, H, 9);
  if (!ruined) for (const y of [125, 179, 233]) { loft(SX, SZ, [[y, wide(y)], [y, wide(y) + 1.6], [y + 0.4, wide(y) + 1.6], [y + 0.4, wide(y)]], dark, 20, { tag: 'open' }); loft(SX, SZ, [[y + 1.4, wide(y) + 1.6], [y + 1.6, wide(y) + 1.6]], steel, 20, { tag: 'fine' }); }
  // the flues that run to it from behind the boiler house
  for (const s of [-1, 1]) { B(SX + s * 34, 13, -46, 52, 8, 7, steel); for (const u of [18, 34, 50]) B(SX + s * u, 4.5, -46, 1.4, 9, 6, dark, 'open'); }

  // ---- the boiler house, tall, and the turbine house in front of it, long and lower; coal comes up between them
  const W = 190, C = -45;
  if (ruined) {
    burntHall(add, C, -14, W, 30);
    burntHall(add, C, 24, W, 34);
  } else {
    B(C, 24, -14, W, 48, 30, plaster); B(C, 48.6, -14, W + 2, 1.2, 32, slate, 'open');
    B(C, 13, 24, W, 26, 34, plaster); add.face(slate, 'body', [C - W / 2 - 1, 26, 42], [C + W / 2 + 1, 26, 42], [C + W / 2 + 1, 30.5, 24], [C - W / 2 - 1, 30.5, 24]); add.face(slate, 'body', [C - W / 2 - 1, 30.5, 24], [C + W / 2 + 1, 30.5, 24], [C + W / 2 + 1, 28, 1], [C - W / 2 - 1, 28, 1]);
    for (const s of [-1, 1]) { const p = [[C + s * W / 2, 26, 41], [C + s * W / 2, 26, 1], [C + s * W / 2, 28, 1], [C + s * W / 2, 30.5, 24]]; add.face(plaster, 'body', ...(s > 0 ? p : p.reverse())); }
    B(C, 19, 0.5, W, 38, 8, concrete); B(C, 38.4, 1.5, W + 1, 0.8, 9, slate, 'open');
    const BAYS = 16;
    for (let k = 0; k < BAYS; k++) {
      const x = C - W / 2 + (k + 0.5) * W / BAYS;
      B(x, 14.5, 41.05, 7.6, 15, 0.2, glass, 'glass'); B(x, 3, 41.05, k % 5 === 2 ? 6 : 3.4, k % 5 === 2 ? 6 : 2.4, 0.2, k % 5 === 2 ? dark : glass, 'open');
      B(x, 34, -29.05, 6, 20, 0.2, glass, 'glass'); B(x, 43.2, 1.05, 6, 5, 0.2, glass, 'glass'); B(x + W / BAYS / 2, 13, 41.3, 1, 26, 0.8, plaster, 'fine');
      if (k % 4 === 1) { loft(x, -14, [[49.2, 1.6], [57, 1.6]], steel, 8, { tag: 'fine', lid: dark }); B(x + 12, 51, -14, 9, 3.6, 12, steel, 'open'); }
      if (k % 4 === 2) B(x, 7, -36, 14, 14, 13, steel);
    }
    for (const s of [-1, 1]) for (const y of [14, 32]) B(C + s * (W / 2 + 0.05), y, -14, 0.2, 9, 22, glass, 'glass');
    // the belt that brings the coal up from the yard, in its gallery on trestles; the heaps
    const lo = [-162, 6, -58], hi = [-139, 42, 0], q = (p, dx, dy) => [p[0] + dx, p[1] + dy, p[2]], w = 2.4;
    B(-162, 6, -60, 13, 12, 10, plaster); B(-162, 12.3, -60, 14, 0.6, 11, slate, 'open'); B(-140.5, 41, 0, 9, 12, 10, plaster); B(-140.5, 47.3, 0, 10, 0.6, 11, slate, 'open');
    if (solid) solid.bar(lo, hi, w, 3.4);
    else {
      add.face(pale, 'body', q(lo, -w, 0), q(hi, -w, 0), q(hi, -w, 3.4), q(lo, -w, 3.4)); add.face(pale, 'body', q(hi, w, 0), q(lo, w, 0), q(lo, w, 3.4), q(hi, w, 3.4)); add.face(slate, 'body', q(lo, w, 3.4), q(lo, -w, 3.4), q(hi, -w, 3.4), q(hi, w, 3.4)); add.face(dark, 'body', q(hi, w, 0), q(hi, -w, 0), q(lo, -w, 0), q(lo, w, 0));
    }
    for (const f of [0.3, 0.6]) { const p = lo.map((v, i) => v + (hi[i] - v) * f); for (const s of [-1, 1]) tube([p[0] + s * 4, 0.2, p[2]], [p[0] + s * 1.6, p[1], p[2]], 0.4, steel); }
  }
  for (const [x, z, a, b, h] of [[-130, -72, 24, 14, 9], [-88, -76, 17, 12, 7]]) for (let i = 0; i < 10; i++) { const p = k => [x + a * Math.sin(k / 10 * TAU), 0, z + b * Math.cos(k / 10 * TAU)], t = k => [x + a * 0.35 * Math.sin(k / 10 * TAU), h, z + b * 0.35 * Math.cos(k / 10 * TAU)]; add.face(coke, 'body', p(i), p(i + 1), t(i + 1), t(i)); if (i === 0) add.face(coke, 'body', ...Array.from({ length: 10 }, (_, k) => t(k))); }
  // the switchyard in front of the turbine house: gantries, transformers, wires' beams
  for (let k = 0; k < 6; k++) { const x = -124 + k * 31; B(x, 3, 50, 7, 6, 5, steel, 'open'); for (const u of [-2, 0, 2]) add.cyl(x + u, 6, 50, x + u, 8.6, 50, 0.3, white, 'fine'); for (const s of [-1, 1]) tube([x + s * 11, 0, 62], [x + s * 11, 17, 62], 0.35, steel); B(x, 17, 62, 23, 0.6, 0.6, steel, 'open'); }
  // pipes from the turbine house to the cooling tower
  for (const z of [26, 30]) tube([49, 2, z], [84, 2, z], 1.1, steel, 'body');
}
