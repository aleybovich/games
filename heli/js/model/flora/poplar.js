// Lombardy poplar · Tree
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

  const leaves = [0x557f32, 0x769c40, 0x638833, 0x8fa846];
  rod(origin, [0, 18, 0], 0.313, 0x68553e);
  for (let i = 0; i < 10; i++) {
    const a = phase + i * turn,
      r = 1 - 0.051 * i,
      p = at(origin, a, r, 5.9 + 1.46 * i);
    canopy(p, 1.21 - 0.043 * i, 3.94 - 0.12 * i, 1.28 - 0.047 * i, leaves, i);
    rod([0, p[1] - 4.3, 0], p, 0.115, 0x756447, "fine");
  }
  canopy([0, 19.86, 0], 0.89, 2.14, 0.87, leaves, 3);
}
