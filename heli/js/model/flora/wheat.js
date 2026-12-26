// Wheat · Field crop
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

  // Six double-sided triangles per leaf create the arch of the blade.
  function ribbon(p, a, L, w, rise, bow, c) {
    const point = (u, s) =>
      at(
        at(p, a, L * u, rise * u + bow * sin(u * Math.PI)),
        a + Math.PI / 2,
        s * w * sin(u * Math.PI) ** 0.72,
      );
    for (let k = 0; k < 4; k++) {
      const u = k / 4,
        v = (k + 1) / 4;
      if (k > 0) sheet(c, "body", point(u, -1), point(u, 1), point(v, 1));
      if (k < 3) sheet(c, "body", point(v, 1), point(v, -1), point(u, -1));
    }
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

  // Three tillers, each with an ear, alternating kernels and awns.
  for (let j = -1; j <= 1; j++) {
    const a = phase + (j < 0 ? Math.PI : 0),
      p = at(
        origin,
        a,
        Math.abs(j) * 0.061,
        0.855 - Math.abs(j) * 0.117 + 0.018 * j,
      );
    rod(j ? [0, 0.0005, 0] : origin, p, 0.0036, 0xd4a552);
    crown(sum(p, [0, 0.057, 0]), 0.017, 0.078, 0.016, 0xdba848);
    for (let i = 0; i < 3; i++)
      ribbon(
        mul(p, 0.27 + i * 0.151),
        a + turn * i,
        0.143,
        0.0095,
        0.023 + i * 0.035,
        0.078,
        0xc6a344,
      );
    for (let k = 0; k < 16; k++) {
      const b = a + k * Math.PI + 0.2 * sin(k),
        q = sum(p, [0, k * 0.007, 0]),
        m = at(q, b, 0.012, 0.014);
      crown(m, 0.009, 0.016, 0.009, k % 3 ? 0xf0c165 : 0xe4af4a, "fine", b);
      sheet(
        0xe3b761,
        "fine",
        at(m, b, 0.001),
        at(m, b, -0.001),
        at(m, b, 0.018, 0.069),
      );
    }
  }
}
