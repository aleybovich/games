// Garden tulip · Flower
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

  rod(origin, [0, 0.376, 0], 0.006, stem);
  for (let k = 0; k < 5; k++)
    blade(
      [0, 0.016 + 0.029 * k, 0],
      phase + k * turn,
      0.148,
      0.044,
      0.202,
      0.082,
      0x447f50,
    );
  // Overlapping flared petals form a hollow cup.
  for (let j = 0; j < 6; j++) {
    const a = phase + (j * tau) / 6,
      r = j % 2 ? 0.057 : 0.061,
      c = [0xe63250, 0xf65664, 0xd12140][j % 3];
    const p = [0, 0.365, 0],
      tip = at(p, a, r * 0.94, 0.144),
      m = at(p, a, r, 0.076);
    for (let s of [-1, 1]) {
      const q = at(p, a + s * 0.69, r * 0.85, 0.063),
        e = at(p, a + s * 0.58, r * 0.93, 0.122);
      sheet(c, "body", p, q, m);
      sheet(c, "body", q, m, e);
      sheet(c, "body", m, tip, e);
    }
    const end = at(p, a, 0.022, 0.098);
    rod(p, end, 0.0021, 0xeebb4c, "fine");
  }
}
