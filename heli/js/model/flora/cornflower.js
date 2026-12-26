// Cornflower · Flower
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
    stem = 0x578038;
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

  // Local polar frame. Tilt is measured from vertical toward +Z.
  function flower(
    p,
    r,
    n,
    tilt,
    spread,
    cup,
    colors,
    core,
    ratio = 0.25,
    tag = "body",
    angle = phase,
  ) {
    const sn = sin(tilt),
      cs = cos(tilt);
    function pt(a, u, v) {
      return sum(p, [
        r * u * cos(a),
        r * (v * cs + u * sin(a) * sn),
        r * (v * sn - u * sin(a) * cs),
      ]);
    }
    const peak = pt(0, 0, 0.2);
    for (let i = 0; i < n; i++) {
      const a = angle + (i * tau) / n,
        da = (spread * Math.PI) / n,
        col = colors[i % colors.length];
      const b = pt(a, 0.06, -0.03),
        l = pt(a - da, 0.69, cup * 0.53),
        q = pt(a + da, 0.69, cup * 0.53),
        e = pt(a, 1, cup),
        m = pt(a, 0.58, cup * 0.4 + 0.07);
      sheet(col, tag, b, l, m);
      sheet(col, tag, m, l, e);
      sheet(col, tag, m, e, q);
      sheet(col, tag, b, m, q);
    }
    for (let j = 0; j < 10; j++) {
      const a = (j * tau) / 10,
        b = ((j + 1) * tau) / 10;
      face(core, tag, peak, pt(a, ratio, 0.115), pt(b, ratio, 0.115));
      face(core, tag, p, pt(b, ratio, 0.115), pt(a, ratio, 0.115));
    }
    if (detail)
      for (let k = 0; k < 17; k++) {
        let a = k * turn,
          u = ratio * 0.76 * Math.sqrt(k / 17);
        const center = pt(a, u, 0.201 - u * 0.15);
        const c = core === 0x30202e ? 0x564055 : 0xf7c040;
        const tip = sum(center, [0, cs * r * 0.028, sn * r * 0.028]);
        const point = (j) =>
          sum(center, sum(pt((j * tau) / 3, 0.026, 0), mul(p, -1)));
        for (let j = 0; j < 3; j++)
          face(c, "fine", point(j), point(j + 1), tip);
      }
  }

  const p = [0, 0.59, 0];
  rod(origin, p, 0.0032, 0x668b64);
  for (let k = 0; k < 8; k++)
    blade(
      [0, 0.06 + 0.048 * k, 0],
      phase + k * turn,
      0.084,
      0.009,
      0.08,
      0.024,
      0x66935d,
    );
  for (let j of [-1, 0, 1]) {
    const q = j
        ? at(origin, phase + (j < 0 ? Math.PI : 0), 0.113, 0.411 + 0.058 * j)
        : p,
      t = j ? "fine" : "body";
    if (j) rod([0, 0.174, 0], q, 0.0024, stem, t);
    flower(
      q,
      0.046,
      13,
      0.61 + j * 0.29,
      0.78,
      0.6,
      [0x2852cd, 0x587ef9, 0x3e6ae2],
      0x291969,
      0.35,
      t,
    );
    flower(
      q,
      0.028,
      10,
      0.61 + j * 0.29,
      0.66,
      1.13,
      [0x2739ac, 0x4863de],
      0x292c64,
      0.25,
      "fine",
    );
  }
}
