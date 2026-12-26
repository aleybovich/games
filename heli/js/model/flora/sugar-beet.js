// Sugar beet · Field crop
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

  crown([0, 0.058, 0], 0.102, 0.058, 0.097, 0xe3d1a3);
  for (let k = 0; k < 15; k++) {
    const a = phase + turn * k,
      b = [0, 0.081, 0],
      len = 0.441 - 0.024 * k,
      h = 0.024 + 0.028 * k,
      q = at(b, a, len * 0.27, 0.147);
    rod(b, q, 0.009, 0xb9c965, "fine");
    blade(
      b,
      a,
      len,
      0.113 - 0.003 * k,
      h,
      0.141,
      [0x427632, 0x6e9b38, 0x578930][k % 3],
    );
    const m = at(b, a, len * 0.44, h * 0.44 + 0.145);
    rod(b, m, 0.005, 0xa8bd57, "fine");
    rod(m, at(b, a, len, h), 0.003, 0x98b84a, "fine");
  }
}
