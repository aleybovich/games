// Silver birch · Tree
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

  const bark = 0xe9e3d2,
    leaves = [0x80a643, 0x98b850, 0x729842, 0xa7bd57];
  rod(origin, [0, 11.65, 0], 0.187, bark);
  for (let i = 0; i < 7; i++) {
    const a = phase + i * turn,
      p = at(origin, a, 1.5 - 0.117 * i, 5.8 + i * 1.14);
    rod([0, p[1] - 2.24, 0], p, 0.085, bark, "fine");
    canopy(p, 1.49, 2.18, 1.54, leaves, i);
    for (let j = -1; j <= 1; j++) {
      const q = at(p, a + j * 0.64, 1.04, -0.55);
      rod(q, at(q, a, 0.08, -1.66), 0.019, 0x746243, "fine");
      for (let k = 0; k < 5; k++)
        blade(
          at(q, a, 0.016 * k, -0.31 * k),
          a + k * turn,
          0.31,
          0.14,
          -0.38,
          0.04,
          leaves[(i + k) % 4],
          "fine",
        );
    }
  }
  canopy([0, 13.16, 0], 1.43, 2.34, 1.49, leaves, 1);
  for (let j = 0; j < 27; j++) {
    const a = phase + j * turn,
      p = at(origin, a, 0.176, 0.24 + j * 0.29);
    if (detail)
      add.box(
        ...toWorld(p),
        scale * 0.065,
        scale * (0.061 + 0.04 * cos(j)),
        scale * 0.155,
        0x423c32,
        "fine",
        -a,
      );
  }
}
