// Steelworks: two blast furnaces, their stoves and stacks, four long halls | 390 x 320 m | top 104 m. +Z front, Y up.
// Of the kind that stands at Zaporizhzhia, not a copy of it: how many of each, the sizes and the colours are guesses.
export function build(add, { ruined = false, solid, burntHall } = {}) {
  const rust = 0x7d5140, iron = 0x5a4f4a, steel = 0x6d7a80, dark = 0x34393c, slate = 0x59636a, brick = 0x9c5f49, plaster = 0xb7ab95, concrete = 0xa9a498, glass = 0x46606e, white = 0xd8d4c8, red = 0xa84a35, ore = 0x6b3f33, coke = 0x2c2c2e, glow = 0xff9a3c;
  const B = (x, y, z, w, h, d, c, t = 'body', yaw = 0) => add.box(x, y, z, w, h, d, c, t, yaw);
  /** A round thing of rings [height, radius], n sides, with a lid. */
  function loft(x, z, rings, colour, n = 12, tag = 'body', lid = true) {
    if (solid) return solid.rings(x, z, rings);
    const p = ([y, r], i) => { const a = (i % n) / n * Math.PI * 2; return [x + r * Math.sin(a), y, z + r * Math.cos(a)]; };
    for (let j = 1; j < rings.length; j++) for (let i = 0; i < n; i++) add.face(Array.isArray(colour) ? colour[(j - 1) % colour.length] : colour, tag, p(rings[j - 1], i), p(rings[j - 1], i + 1), p(rings[j], i + 1), p(rings[j], i));
    if (lid) add.face(lid === true ? dark : lid, tag, ...Array.from({ length: n }, (_, i) => p(rings[rings.length - 1], i)));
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
  /** A stack with a dark mouth and, if asked, red and white rings near its top. */
  function stack(x, z, h, r, colour, rings) {
    if (ruined && rings) return loft(x, z, [[0, r], [36, 4]], iron, 10);
    if (h >= 80) solid?.stack(x, z, h, r);
    if (!rings) return loft(x, z, [[0, r], [h * 0.93, r * 0.68], [h * 0.93, r * 0.76], [h, r * 0.74]], [colour, dark, dark], 10);
    const at = f => [h * f, r * (1 - 0.36 * f)];
    loft(x, z, [at(0), at(0.55), at(0.64), at(0.73), at(0.82), at(0.91), at(1)], [colour, red, white, red, white, red], 10);
  }

  // ---- a blast furnace with what belongs to it, its middle at x; `s` 1 or -1 says on which side its stoves stand
  function furnace(x, z, s) {
    // the shaft in its frame, the bell on top, the cast house round its foot with the glow of the tap hole
    loft(x, z, [[0, 8.5], [12, 8.5], [18, 9.4], [24, 9.2], [44, 5.8], [49, 5.4], [54, 3]], [concrete, iron, iron, rust, iron, iron], 14);
    for (const u of [-1, 1]) for (const v of [-1, 1]) tube([x + u * 10.5, 0.2, z + v * 10.5], [x + u * 7, 60, z + v * 7], 0.8, steel, 'body');
    for (const [y, r] of [[27, 9.6], [36, 9], [45, 8.4], [54, 7.8], [60, 7.4]]) { B(x, y, z, r * 2 + 2.6, 0.5, r * 2 + 2.6, dark, 'open'); for (const v of [-1, 1]) { B(x, y + 1.3, z + v * (r + 1.2), r * 2 + 2.6, 0.15, 0.15, steel, 'fine'); B(x + v * (r + 1.2), y + 1.3, z, 0.15, 0.15, r * 2 + 2.6, steel, 'fine'); } }
    for (const [y0, y1, a, b] of [[27.3, 35.8, 9, 8.5], [36.3, 44.8, 8.5, 7.9], [45.3, 53.8, 7.9, 7.4]]) for (const v of [-1, 1]) { tube([x - a, y0, z + v * a], [x + b, y1, z + v * b], 0.3, steel, 'fine'); tube([x + v * a, y0, z + a], [x + v * b, y1, z - b], 0.3, steel, 'fine'); }
    B(x, 63, z, 9, 5, 9, iron); B(x, 66, z, 10, 0.6, 10, dark, 'open');
    B(x, 8, z + 22, 38, 16, 30, rust); B(x, 17.5, z + 22, 12, 3.5, 30, slate, 'open'); B(x, 16.3, z + 22, 39, 0.6, 31, slate, 'open'); B(x, 4, z + 37.1, 11, 8, 0.4, dark, 'open'); B(x, 1.6, z + 37.4, 4, 2.2, 0.3, glow, 'fine');
    for (let k = -2; k <= 2; k++) if (k) B(x + k * 7.2, 11.5, z + 37.1, 4.8, 4, 0.3, glass, 'glass');
    // the four hot stoves with their domes and the hot pipe along them
    for (let k = 0; k < 4; k++) { const u = x + s * (24 + k * 11); loft(u, z - 4, [[0, 4.6], [36, 4.6], [39.4, 3.6], [41.2, 1.6]], [steel, slate, slate], 12, 'body', slate); B(u, 14, z + 1.4, 1.6, 1.6, 3, iron, 'fine'); }
    tube([x + s * 9, 14, z + 3], [x + s * 58, 14, z + 3], 1.1, iron, 'body'); B(x + s * 58.2, 14, z + 3, 0.6, 2.4, 2.4, iron, 'open'); B(x + s * 40.5, 28, z - 4, 45, 0.4, 3, dark, 'fine');
    // the big gas pipes: up from the top, over and down into the dust catcher; the dust catcher itself
    const c = [x - s * 27, z - 6];
    for (const v of [-1, 1]) tube([x, 57, z + v * 4], [x, 76, z + v * 2], 1.2, rust, 'body');
    tube([x + s * 1.2, 75.5, z], [x - s * 14, 75.5, z - 3], 1.7, rust, 'body'); B(x, 75.6, z, 3.6, 3.6, 7, rust); tube([x - s * 13, 76.2, z - 3], [c[0], 31, c[1]], 1.7, rust, 'body');
    loft(...c, [[8, 1.4], [15, 6], [27, 6], [33, 1.8]], [iron, rust, iron], 12); for (const u of [-1, 1]) for (const v of [-1, 1]) tube([c[0] + u * 3.7, 0, c[1] + v * 3.7], [c[0] + u * 3.7, 16, c[1] + v * 3.7], 0.45, steel); B(x - s * 13.4, 75.7, z - 3, 3.7, 3.7, 3.7, rust, 'open');
    // the slanting bridge the ore goes up on, and the bins it starts from
    const lo = [x, 5, z - 62], hi = [x, 64, z - 4], w = 2.6, q = (p, dx, dy) => [p[0] + dx, p[1] + dy, p[2]];
    if (solid) solid.bar(lo, hi, w, 3.4);
    else {
      add.face(steel, 'body', q(lo, -w, 0), q(hi, -w, 0), q(hi, -w, 3.4), q(lo, -w, 3.4)); add.face(steel, 'body', q(hi, w, 0), q(lo, w, 0), q(lo, w, 3.4), q(hi, w, 3.4));
      add.face(dark, 'body', q(hi, w, 0), q(hi, -w, 0), q(lo, -w, 0), q(lo, w, 0)); add.face(slate, 'open', q(lo, w, 3.4), q(lo, -w, 3.4), q(hi, -w, 3.4), q(hi, w, 3.4));
    }
    tube([x - 2, 0, z - 30], [x - 2, 37, z - 30], 0.7, steel); tube([x + 2, 0, z - 30], [x + 2, 37, z - 30], 0.7, steel);
    B(x, 6, z - 72, 64, 12, 16, concrete); B(x, 12.4, z - 72, 66, 0.8, 18, slate, 'open'); for (let k = -3; k <= 3; k++) B(x + k * 9, 3, z - 63.8, 5, 5, 0.4, dark, 'open');
    stack(x + s * 66, z - 22, 82, 4.4, brick, false);
  }
  furnace(-112, -20, 1); furnace(52, -20, 1);

  // ---- the halls: low roofs with a raised strip of windows along the ridge, bays marked by pilasters
  function hall(x, z, w, d, h, bays, wall) {
    if (ruined && w > 260) return burntHall(add, x, z, w, d);
    B(x, h / 2, z, w, h, d, wall); const a = w / 2 + 0.6, b = d / 2 + 0.6, rise = d * 0.1;
    add.face(slate, 'body', [x - a, h, z + b], [x + a, h, z + b], [x + a, h + rise, z], [x - a, h + rise, z]); add.face(slate, 'body', [x + a, h, z - b], [x - a, h, z - b], [x - a, h + rise, z], [x + a, h + rise, z]);
    for (const s of [-1, 1]) { add.face(wall, 'body', [x + s * w / 2, h, z + s * d / 2], [x + s * w / 2, h, z - s * d / 2], [x + s * w / 2, h + rise, z]); B(x + s * (w / 2 + 0.1), h * 0.32, z, 0.4, h * 0.64, d * 0.3, dark, 'open'); }
    B(x, h + rise * 0.9, z, w - 8, 4.4, d * 0.2, glass, 'glass'); B(x, h + rise * 0.9 + 2.5, z, w - 7, 0.7, d * 0.2 + 1.6, slate, 'open');
    for (const s of [-1, 1]) for (const [y, k] of [[h * 0.4, 0.26], [h * 0.8, 0.16]]) B(x, y, z + s * (d / 2 + 0.05), w - 4, h * k, 0.2, glass, 'glass');
    for (let k = 0; k <= bays; k++) for (const s of [-1, 1]) B(x - w / 2 + 0.8 + (w - 1.6) * k / bays, h / 2, z + s * (d / 2 + 0.3), 1.3, h, 0.7, wall, 'fine');
  }
  hall(-20, 66, 330, 44, 24, 13, plaster); hall(-46, 115, 280, 38, 19, 11, brick); hall(150, 112, 78, 32, 30, 5, rust);
  hall(-28, -126, 250, 30, 17, 10, plaster);
  // the steel shop's row of stacks behind the longest hall, two tall ones, and the ringed one of the power house
  for (let k = 0; k < 6; k++) stack(-160 + k * 46, 38.5, 58, 2.9, k % 2 ? brick : concrete, false);
  stack(172, 30, 104, 5, concrete, true); stack(176, 72, 92, 4.6, brick, false);
  B(172, 14, 2, 40, 28, 30, plaster); B(172, 28.4, 2, 41, 0.8, 31, slate, 'open'); for (const s of [-1, 1]) for (const y of [8, 19]) B(172, y, 2 + s * 15.05, 34, 5, 0.2, glass, 'glass');
  // the ore yard: long heaps and the bridge crane over them
  for (const [x, c, w] of [[-150, ore, 60], [-78, coke, 50], [-10, ore, 56], [54, plaster, 44]]) {
    const z = -158 + 6, a = [[x - w / 2, 0, z + 11], [x + w / 2, 0, z + 11], [x + w / 2, 0, z - 11], [x - w / 2, 0, z - 11]].map(([p, q, r]) => [p, q, r - 10]), t = [[x - w / 2 + 9, 9, z - 10], [x + w / 2 - 9, 9, z - 10]];
    add.face(c, 'body', a[0], a[1], t[1], t[0]); add.face(c, 'body', a[2], a[3], t[0], t[1]); add.face(c, 'body', a[1], a[2], t[1]); add.face(c, 'body', a[3], a[0], t[0]);
  }
  for (const s of [-1, 1]) { tube([-44 + s * 7, 0.2, -178], [-44 + s * 2, 21, -178], 0.7, red); tube([-44 + s * 7, 0.2, -145.5], [-44 + s * 2, 21, -145.5], 0.7, red); }
  B(-44, 22.4, -162, 5, 3, 46, red, 'body'); B(-44, 19.6, -166, 4, 2.6, 4, dark, 'open');
  // gas pipes on posts across the works, and a gas holder
  for (const [a, b] of [[[-190, 11, 40], [190, 11, 40]], [[140, 11, 40], [140, 11, -120]]]) {
    tube(a, b, 1.2, steel, 'body'); for (const [x, y, z] of [a, b]) B(x, y, z, 2.8, 2.8, 2.8, dark, 'open'); const n = 8; for (let k = 0; k <= n; k++) { const p = a.map((v, i) => v + (b[i] - v) * k / n); B(p[0], 5, p[2], 0.8, 10, 0.8, dark, 'fine'); }
  }
  loft(178, -72, [[0, 19], [30, 19], [34, 17], [38, 9]], [steel, slate, slate], 18, 'body', slate);
  for (const y of [10, 20, 30]) loft(178, -72, [[y - 0.4, 19.4], [y + 0.4, 19.4]], dark, 18, 'fine', false);
}
