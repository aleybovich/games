// Norway spruce · Tree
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

  rod(origin, [0, 15.63, 0], 0.24, 0x634430);
  const fir = [0x244e40, 0x2a5f4c, 0x316955, 0x407755];
  for (let j = 0; j < 8; j++) {
    const y = 1.32 + j * 1.83,
      r = 3.36 - 0.315 * j,
      c = fir[Math.floor(j / 2)];
    const peak = [0, y + 4.2 - 0.13 * j, 0],
      base = [0, y + 0.16, 0];
    for (let i = 0; i < 14; i++) {
      const node = (k) =>
        at(
          origin,
          phase + j * 0.65 + (k * tau) / 14,
          r * (k % 2 ? 0.75 : 1),
          y + (k % 2 ? 0.52 : 0),
        );
      const a = node(i),
        b = node(i + 1);
      face(c, "body", peak, b, a);
      face(c, "body", base, a, b);
      const l = phase + j * 0.65 + (i * tau) / 14,
        p = at(origin, l, r * 0.44, y + 1.68),
        q = at(origin, l, r * 1.1, y + 0.14);
      for (let s of [-1, 1]) {
        const u = at(origin, l + s * 0.21, r * 0.75, y + 0.65);
        face(fir[(i + j) % 3], "fine", p, u, q);
        face(fir[(i + j) % 3], "fine", p, q, u);
      }
    }
  }
}
