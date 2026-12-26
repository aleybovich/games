// Weeping willow · Tree
export function build(add, { scale = 1, variant = 0, detail = true } = {}) {
  // Metres. Keep the emitter's origin at the root collar.
  if (!(Number.isFinite(scale) && scale > 0))
    throw RangeError("Expected a positive scale");
  const tau = 2 * Math.PI,
    sin = Math.sin,
    cos = Math.cos,
    turn = 2.39996323;
  const phase = (variant | 0) * turn;
  const origin = [0, 0, 0];
  const mul = (v, k) => v.map((x) => x * k);
  const sum = (a, b) => a.map((v, i) => v + b[i]);
  const at = (p, a, r, h = 0) => sum(p, [r * cos(a), h, r * sin(a)]);
  const toWorld = (p) => mul(p, scale);
  function face(c, t, ...points) {
    if (detail || t === "body") add.face(c, t, ...points.map(toWorld));
  }
  function rod(p, q, r, c, t = "body") {
    if (detail || t === "body")
      add.cyl(...toWorld(p), ...toWorld(q), scale * r, c, t);
  }

  // Staggered pentagons make a closed twenty-triangle crown or fruit.
  function crown(p, w, h, d, c, t = "body", angle = 0) {
    const ring = (i, s) => {
      const a = angle + ((i + (s > 0 ? 0.5 : 0)) * tau) / 5;
      return sum(p, [w * cos(a), s * h * 0.43, d * sin(a)]);
    };
    const top = sum(p, [0, h, 0]),
      base = sum(p, [0, -h, 0]);
    for (let i = 0; i < 5; i++) {
      const a = ring(i, -1),
        b = ring(i + 1, -1),
        u = ring(i, 1),
        v = ring(i + 1, 1);
      face(c, t, base, a, b);
      face(c, t, a, u, b);
      face(c, t, b, u, v);
      face(c, t, top, v, u);
    }
  }

  // Secondary foliage clusters are optional at distance.
  function canopy(p, w, h, d, palette, i) {
    crown(p, w, h, d, palette[i % palette.length], "body", i * turn);
    if (!detail) return;
    for (let k = 0; k < 9; k++) {
      const a = phase + k * turn + i,
        v = 0.46 * sin(3.21 * i + k * 1.7),
        q = sum(p, [w * 0.76 * cos(a), v * h, d * 0.76 * sin(a)]);
      crown(
        q,
        w * (0.34 + 0.12 * cos(k)),
        h * 0.42,
        d * 0.4,
        palette[(i + k + 1) % palette.length],
        "fine",
        a,
      );
    }
  }

  // Folded leaf with a central rib. Explicit reverse faces support back-face culling.
  function sheet(c, t, a, b, d) {
    face(c, t, a, b, d);
    face(c, t, d, b, a);
  }
  function blade(p, a, len, w, rise, bow, c, t = "body") {
    const m = at(p, a, len * 0.44, rise * 0.44 + bow),
      tip = at(p, a, len, rise);
    const r = at(m, a + Math.PI / 2, w, -w * 0.28),
      l = at(m, a - Math.PI / 2, w, -w * 0.28);
    sheet(c, t, p, l, m);
    sheet(c, t, p, m, r);
    sheet(c, t, m, l, tip);
    sheet(c, t, m, tip, r);
  }

  const leaves = [0x829f42, 0x9caf53, 0x638438, 0x77943f];
  rod(origin, [0, 4.94, 0], 0.45, 0x624e34);
  for (let i = 0; i < 4; i++) {
    const a = phase + (i * tau) / 4,
      p = at(origin, a, 2.44, 6.53 + 0.28 * sin(i));
    rod([0, 2.12, 0], p, 0.28, 0x614932);
    canopy(p, 2.9, 2.61, 2.87, leaves, i);
  }
  canopy([0, 7.6, 0], 3, 2.54, 3, leaves, 1);
  for (let j = 0; j < 28; j++) {
    const a = phase + (j * tau) / 28,
      r = 4.51 + 0.34 * sin(j * 7.53),
      p = at(origin, a, r * 0.85, 7.06 + 0.52 * cos(j)),
      tip = at(origin, a, r, 1.93 + 1.12 * sin(j * 4.31));
    const q = at(p, a + 1.57, 0.63, -1.6),
      v = at(p, a - 1.57, 0.63, -1.6);
    sheet(leaves[j % 4], "body", p, v, tip);
    sheet(leaves[j % 4], "fine", p, tip, q);
    for (let k = 0; k < 8; k++) {
      const t = k / 8,
        start = sum(mul(p, 1 - t), mul(tip, t));
      blade(
        start,
        a + (k % 2 ? 1 : -1),
        0.62,
        0.262,
        -1.04,
        0.1,
        leaves[(j + k) % 4],
        "fine",
      );
    }
  }
}
