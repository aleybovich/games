// Village church | 18 x 28 m | top 31 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const C = (x, y, z, u, v, w, r, c, t = "body") =>
    add.cyl(x, y, z, u, v, w, r, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    teal = 0x356d69,
    gold = 0xe4aa3d;
  const sides = [-1, 1];

  function cross(x, z, top, h) {
    B(x, top - h / 2, z, h * 0.087, h, h * 0.087, gold);
    B(x, top - h * 0.32, z, h * 0.56, h * 0.08, h * 0.09, gold);
  }
  function drumWindows(z, y, r, h) {
    for (const s of sides)
      for (const side of [true, false]) {
        const x = side ? z : 0;
        panel(
          side,
          s,
          side ? r : r + s * z,
          x,
          y,
          r * 0.47,
          h,
          0x344f59,
          "glass",
        );
      }
  }

  // Octagonal loft. Radii are measured to the flats. Each layer is [height, radius].
  function loft(x, z, levels, col, cap = true, tag = "body") {
    const point = ([y, r], i) => {
      const a = ((i + 0.5) * Math.PI) / 4,
        k = r / Math.cos(Math.PI / 8);
      return [x + k * Math.cos(a), y, z + k * Math.sin(a)];
    };
    for (let j = 1; j < levels.length; j++) {
      const a = levels[j - 1],
        b = levels[j];
      for (let i = 0; i < 8; i++) {
        const p = [point(a, i), point(b, i)];
        if (b[1]) p.push(point(b, i + 1));
        F(col, tag, ...p, point(a, i + 1));
      }
    }
    const last = levels[levels.length - 1];
    if (cap && last[1])
      F(col, tag, ...Array.from({ length: 8 }, (_, i) => point(last, 7 - i)));
  }

  // Arched recess with a semicircular fanlight.
  function arch(x, z, y, w, h, frame = cream) {
    const r = w / 2,
      cy = y + h - r;
    B(x, (y + cy) / 2, z + 0.07, w, cy - y, 0.14, 0x384e5d, "glass");
    for (const s of sides)
      B(
        x + s * (r + 0.11),
        (cy + y) / 2,
        z + 0.14,
        0.22,
        cy - y,
        0.28,
        frame,
        "open",
      );
    let a = [x + r, cy, z + 0.14];
    for (let i = 1; i <= 8; i++) {
      const t = (i * Math.PI) / 8,
        b = [x + r * Math.cos(t), cy + r * Math.sin(t), z + 0.14];
      F(0x384e5d, "glass", [x, cy, z + 0.14], a, b);
      C(...a, ...b, 0.144, frame, "open");
      a = b;
    }
    B(x, cy, z + 0.18, w, 0.11, 0.1, frame, "fine");
    B(x, y + h / 2, z + 0.18, 0.095, h, 0.1, frame, "fine");
  }

  // Wall-local coordinates. The last offset is measured outwards.
  function panel(
    side,
    s,
    edge,
    x,
    y,
    w,
    h,
    col,
    tag = "open",
    offset = 0,
    depth = 0.08,
  ) {
    const a = s * (edge + offset + depth / 2);
    if (side) B(a, y, x, depth, h, w, col, tag);
    else B(x, y, a, w, h, depth, col, tag);
  }
  function win(side, s, edge, x, y, w, h, style = 1, frame = cream) {
    const p = (dx, dy, a, b, c, t, o) =>
      panel(side, s, edge, x + dx, y + dy, a, b, c, t, o);
    p(0, 0, w + 0.15, h + 0.15, frame, "open", 0);
    p(0, 0, w, h, 0x426175, "glass", 0.083);
    if (style > 0) p(0, 0, 0.065, h, frame, "fine", 0.17);
    if (style > 1) p(0, h * 0.19, w, 0.065, frame, "fine", 0.17);
    if (style > 2) p(0, -h / 2 - 0.1, w + 0.39, 0.115, frame, "fine", 0.18);
  }

  function entry(x, z, w = 2.6, h = 2.65, col = dark) {
    B(x, h / 2, z + 0.08, w, h, 0.16, col, "open");
    for (const s of sides) {
      B(
        x + s * w * 0.237,
        h * 0.59,
        z + 0.18,
        w * 0.412,
        h * 0.67,
        0.06,
        0x365567,
        "glass",
      );
      B(x + s * 0.115, h * 0.46, z + 0.24, 0.055, 0.44, 0.06, cream, "fine");
    }
    B(x, h + 0.12, z + 0.34, w + 0.44, 0.19, 0.72, col, "open");
  }

  const plaster = 0xb3d5d4;
  // Nave, transept, low sanctuary and square entrance belfry.
  B(0, 5.2, -2, 11, 10.4, 24, plaster);
  B(0, 5.2, -1, 17.4, 10.4, 8, plaster);
  // Hipped shoulders meet a flat ridge under the drum.
  for (const s of sides) {
    const p = [s * 5.5, 10.4, -14],
      q = [s * 5.5, 10.4, 10],
      u = [s * 3.8, 13, 8],
      v = [s * 3.8, 13, -12];
    F(teal, "body", ...(s === 1 ? [q, p, v, u] : [p, q, u, v]));
    F(
      teal,
      "body",
      [-s * 5.5, 10.4, s * 12 - 2],
      [s * 5.5, 10.4, s * 12 - 2],
      [s * 3.8, 13, s * 10 - 2],
      [-s * 3.8, 13, s * 10 - 2],
    );
  }
  B(0, 12.9, -2, 7.6, 0.2, 20, teal);
  B(0, 11.38, -1, 18, 1.96, 8, teal);

  B(0, 9.4, 10.04, 7, 18.8, 6.08, cream);
  loft(
    0,
    -1,
    [
      [13, 3.85],
      [17.6, 3.85],
    ],
    cream,
    false,
  );
  loft(
    0,
    -1,
    [
      [17.6, 3.85],
      [20.3, 4.51],
      [22.7, 3.53],
      [25.2, 0],
    ],
    teal,
  );
  loft(
    0,
    10.5,
    [
      [18.8, 3.48],
      [21, 3.48],
      [22.6, 3.5],
      [28.8, 0],
    ],
    teal,
  );
  cross(0, -1, 27, 2);
  cross(0, 10.5, 31, 2.42);
  drumWindows(-1, 15.29, 3.85, 3);
  for (let s of sides) {
    for (let z of [-11, -7.4, 5.2, 8.1])
      win(true, s, 5.5, z, 5.96, 1.55, 5.65, 2);
    for (let z of [-3, 1]) win(true, s, 8.7, z, 5.96, 2, 5.65, 2);
    for (let z of [7.66, 12.74])
      B(s * 3.5, 9.4, z, 0.26, 18.8, 0.41, 0xecc38a, "fine");
    arch(s * 7, 3, 3.4, 1.62, 5.54);
    panel(true, s, 3.5, 10.5, 15.5, 2.7, 4.43, dark, "open");
  }
  for (const y of [1.02, 10.25, 12.66, 18.6])
    B(0, y, 10.04, 7.42, 0.32, 6.52, 0xd8ad68, "fine");
  arch(0, 13.08, 13.25, 3, 4.81, stone);
  arch(0, 13.08, 5.3, 2.15, 4.52, stone);
  arch(0, 13.08, 0.1, 3.49, 4.76, stone);
  entry(0, 13.28, 3, 3.07, 0x6d4231);
}
