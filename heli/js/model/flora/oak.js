// Pedunculate oak · Tree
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

  const bark = 0x654831,
    leaves = [0x487434, 0x60863a, 0x76963c, 0x496e2e];
  rod(origin, [0, 6.2, 0], 0.57, bark);
  for (let j = 0; j < 5; j++) {
    const a = j * turn + phase,
      tip = at(origin, a, 3.08, 6.09 + 0.65 * sin(j * 3.63));
    rod([0, 2.48 + j * 0.25, 0], tip, 0.244, bark);
    canopy(tip, 2.61, 2.35, 2.65, leaves, j);
    rod(at(origin, a, 0.96, 0.14), [0, 1.24, 0], 0.176, bark, "fine");
  }
  canopy([0, 8.45, 0], 3.8, 3.55, 3.6, leaves, 2);
}
