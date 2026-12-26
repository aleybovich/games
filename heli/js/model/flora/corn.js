// Corn · Field crop
export function build(add, { scale = 1, variant = 0, detail = true } = {}) {
  // Metres. Keep the emitter's origin at the root collar.
  if (!(Number.isFinite(scale) && scale > 0))
    throw RangeError("Expected a positive scale");
  const tau = 2 * Math.PI,
    sin = Math.sin,
    cos = Math.cos,
    turn = 2.39996323;
  const phase = (variant | 0) * turn;
  const origin = [0, 0, 0],
    green = 0x457335,
    lime = 0x82a443;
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

  rod(origin, [0, 2.27, 0], 0.022, 0x709039);
  for (let k = 0; k < 11; k++) {
    const a = phase + k * Math.PI + 0.31 * sin(k * 2),
      len = 0.69 - 0.026 * k;
    ribbon(
      [0, 0.174 + k * 0.178, 0],
      a,
      len,
      0.068,
      -0.14 + k * 0.048,
      0.29,
      k % 2 ? green : lime,
    );
  }
  for (let k = 0; k < 2; k++) {
    const a = phase + 1.18 + k * Math.PI,
      p = at(origin, a, 0.074, 1.04 + k * 0.375);
    crown(p, 0.062, 0.212, 0.062, 0xe5ae2c);
    for (let s of [-1, 1])
      blade(
        sum(p, [0, -0.21, 0]),
        a + s * 1.42,
        0.075,
        0.044,
        0.39,
        0.057,
        0x94ab3c,
      );
    for (let i = 0; i < 7; i++) {
      let q = sum(p, [0, 0.2, 0]);
      rod(
        q,
        at(q, a + i * turn, 0.048, 0.077 + 0.03 * cos(i)),
        0.003,
        0x995426,
        "fine",
      );
    }
  }
  for (let j = 0; j < 9; j++) {
    let p = [0, 2.17, 0],
      q = at(p, phase + j * turn, 0.14, 0.217 + 0.05 * sin(j));
    rod(p, q, 0.006, 0xc8a763, "fine");
  }
}
