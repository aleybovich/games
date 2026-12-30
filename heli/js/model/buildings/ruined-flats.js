// A five-storey block of flats of the 1960s with one of its four stairwells gone | 66 x 13 m (25 m with the rubble) | top 18 m. +Z front, Y up.
// The kind that stands ruined all over the towns at the front, no real one. The same every time: what is broken is worked out from
// the number of the window, not by chance.
export function build(add) {
  const wall = 0xb3aa9b, panel = 0xc3baa9, soot = 0x3b3734, hole = 0x1f1f20, glass = 0x46606e, slab = 0x99948a, inner = 0xa59b80, rust = 0x7c5241, brick = 0x935c48, board = 0xa88a5f;
  const B = (x, y, z, w, h, d, c, t = 'body', yaw = 0) => add.box(x, y, z, w, h, d, c, t, yaw);
  const UP = 3, FOOT = 0.9, FLOORS = 5, D = 12.5, Z = D / 2, TOP = FOOT + FLOORS * UP;
  /** A number 0..1 that belongs to a and b. */
  const odd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  /** An upright sheet on the front (s 1) or the back (s -1), `out` before the wall. */
  const sheet = (s, x, y, w, h, out, colour, tag) => { const z = s * (Z + out), a = s * w / 2; add.face(colour, tag, [x - a, y, z], [x + a, y, z], [x + a, y + h, z], [x - a, y + h, z]); };

  // the two parts still standing; the right one is torn down in steps toward the gap
  const LEFT = [-33, 1.5], RIGHT = [15.5, 33], STEP = [15.5, 18.5, 20.5];
  B((LEFT[0] + LEFT[1]) / 2, TOP / 2, 0, LEFT[1] - LEFT[0], TOP, D, wall);
  B((STEP[2] + RIGHT[1]) / 2, TOP / 2, 0, RIGHT[1] - STEP[2], TOP, D, wall);
  B((STEP[1] + STEP[2]) / 2, (FOOT + 3 * UP) / 2, 0, STEP[2] - STEP[1], FOOT + 3 * UP, D, inner); B((STEP[0] + STEP[1]) / 2, (FOOT + UP) / 2, 0, STEP[1] - STEP[0], FOOT + UP, D, inner);
  for (const [a, b] of [LEFT, [STEP[2], RIGHT[1]]]) { B((a + b) / 2, FOOT / 2, 0, b - a + 0.3, FOOT, D + 0.3, soot, 'open'); B((a + b) / 2, TOP + 0.2, 0, b - a + 0.5, 0.4, D + 0.6, slab, 'open'); }
  // the torn side of the left part: rooms cut open, floors that stick out by different lengths
  for (let f = 0; f <= FLOORS; f++) {
    const y = FOOT + f * UP, out = 0.6 + 3.4 * odd(f, 1);
    if (f) { B(LEFT[1] + out / 2, y - 0.12, -1.5 + 2 * odd(f, 2), out, 0.24, D * (0.5 + 0.35 * odd(f, 3)), slab, 'open'); B(STEP[f > 3 ? 2 : f > 1 ? 1 : 0] - 0.7, y - 0.12, 1, 1.6, 0.24, D * 0.6, slab, 'open'); }
    if (f < FLOORS) for (const [z, w, k] of [[-4.1, 3.6, 0], [0, 3.7, 1], [4.1, 3.6, 2]]) { const x = LEFT[1] + 0.04, a = w / 2, c = [inner, 0x8a9a8c, brick, soot, 0xb7a68f][Math.floor(odd(f * 3 + k, 7) * 5)]; add.face(c, 'open', [x, y + 0.15, z + a], [x, y + 0.15, z - a], [x, y + UP - 0.2, z - a], [x, y + UP - 0.2, z + a]); }
  }
  for (let k = 0; k < 4; k++) add.cyl(LEFT[1] + 1.5, FOOT + (k + 1) * UP - 0.2, -4 + k * 2.4, LEFT[1] + 3.6 + k * 0.4, FOOT + (k + 1) * UP - 1.6 - k * 0.3, -4 + k * 2.6, 0.05, rust, 'fine');

  // the windows: some with glass, most burnt out with soot above them, a few boarded up; balconies on the front, some broken off
  const spots = []; for (let x = LEFT[0] + 1.8; x < LEFT[1] - 1; x += 3.05) spots.push(x); for (let x = STEP[2] + 1.6; x < RIGHT[1] - 1; x += 3.05) spots.push(x);
  spots.forEach((x, i) => {
    for (let f = 0; f < FLOORS; f++) for (const s of [-1, 1]) {
      const y = FOOT + f * UP + 0.9, r = odd(i * 7 + f, s + 5), near = Math.min(Math.abs(x - LEFT[1]), Math.abs(x - STEP[2])) < 9 ? 0.25 : 0, door = f === 0 && s === 1 && i % 5 === 2;
      if (door) { sheet(1, x, FOOT - 0.7, 1.5, 2.3, 0.05, hole, 'open'); B(x, FOOT + 1.9, Z + 0.7, 2.4, 0.18, 1.4, slab, 'open'); continue; }
      const burnt = r + near > 0.62, boarded = !burnt && r < 0.14;
      sheet(s, x, y, 1.7, 1.45, 0.05, burnt ? hole : boarded ? board : glass, burnt || boarded ? 'open' : 'glass');
      if (burnt) { const z = s * (Z + 0.03), w = s, up = f === FLOORS - 1 ? 2.1 : 2.6; add.face(soot, 'fine', [x - w * 0.95, y + 0.6, z], [x + w * 0.95, y + 0.6, z], [x + w * (0.6 + 0.5 * odd(i, f)), y + up, z], [x - w * 0.7, y + up - 0.3, z]); }
      if (s === 1 && f && i % 3 === 1 && odd(i, f + 11) > 0.3) { B(x, y - 0.95, Z + 0.55, 2.7, 0.16, 1.1, slab, 'open'); if (odd(i, f + 23) > 0.35) sheet(1, x, y - 0.87, 2.7, 1, 1.1, panel, 'open'); }
    }
  });
  // the end walls' seams, a shell hole in one of them, the chimneys and what is left of the roof's edge
  for (let f = 1; f < FLOORS; f++) for (const s of [-1, 1]) B(s * 33.02, FOOT + f * UP, 0, 0.08, 0.12, D, soot, 'fine');
  const at = (u, v) => [33.06, 9 + v, 1.5 - u]; add.face(hole, 'open', at(-1.5, 0.2), at(-0.6, -1.4), at(0.9, -1.1), at(1.6, 0.3), at(0.7, 1.5), at(-0.8, 1.3));
  for (const x of [-26, -14, -4, 27]) B(x, TOP + 1.1, -1, 1.5, 1.5, 0.9, brick, 'fine');
  // the heap where the third stairwell stood: rubble, slabs lying on it, more thrown out before and behind
  const N = 14, cx = 8.6, ridge = [cx + 0.6, 4.6, -0.6], rim = k => { const a = (k % N) / N * Math.PI * 2, r = 0.85 + 0.35 * odd(k % N, 31); return [cx + Math.sin(a) * 8.6 * r, 0, Math.cos(a) * 11.5 * r]; }, mid = k => { const [x, , z] = rim(k); return [cx + (x - cx) * 0.55, 2.5 + 1.3 * odd(k % N, 41), z * 0.5]; };
  for (let k = 0; k < N; k++) { const c = k % 3 ? slab : 0x857e73; add.face(c, 'body', rim(k), rim(k + 1), mid(k)); add.face(c, 'body', rim(k + 1), mid(k + 1), mid(k)); add.face(0x918a7e, 'body', mid(k), mid(k + 1), ridge); }
  for (let k = 0; k < 11; k++) {
    // a floor slab leaning on the heap: a sheet with an upper and an under side
    const x = cx - 6 + 12 * odd(k, 51), z = -9 + 18 * odd(k, 52), y = 0.7 + 3.4 * Math.max(0, 1 - Math.hypot((x - cx) / 8, z / 10)), a = odd(k, 53) * 6.28, w = 1.2 + odd(k, 54), l = 1.6 + 1.6 * odd(k, 55), t = 0.5 * odd(k, 56);
    const p = [[-w, -l], [-w, l], [w, l], [w, -l]].map(([u, v]) => [x + u * Math.cos(a) + v * Math.sin(a), y + 0.35 + t * v / 2, z - u * Math.sin(a) + v * Math.cos(a)]);
    add.face(k % 4 ? panel : inner, 'open', ...p); add.face(soot, 'fine', ...p.map(([u, v, q]) => [u, v - 0.2, q]).reverse()); for (let i = 0; i < 4; i++) { const u = p[i], v = p[(i + 1) % 4]; add.face(slab, 'fine', [u[0], u[1] - 0.2, u[2]], [v[0], v[1] - 0.2, v[2]], v, u); }
  }
  for (let k = 0; k < 9; k++) B(-20 + 46 * odd(k, 61), 0.3, (k % 2 ? 1 : -1) * (8.2 + 4 * odd(k, 62)), 0.8 + odd(k, 63), 0.6, 0.7 + odd(k, 64), k % 3 ? slab : brick, 'fine', odd(k, 65) * 3);
}
