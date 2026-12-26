// Cathedral | 34 x 60 m | top 64 m. +Z front, Y up.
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

  // Four walls and a roof. Ground-contact faces are omitted.
  function mass(x, y, z, w, h, d, c) {
    const a = x - w / 2,
      b = x + w / 2,
      m = z - d / 2,
      n = z + d / 2,
      l = y - h / 2,
      u = y + h / 2;
    F(c, "body", [a, l, n], [b, l, n], [b, u, n], [a, u, n]);
    F(c, "body", [b, l, m], [a, l, m], [a, u, m], [b, u, m]);
    F(c, "body", [a, l, m], [a, l, n], [a, u, n], [a, u, m]);
    F(c, "body", [b, l, n], [b, l, m], [b, u, m], [b, u, n]);
    F(c, "body", [a, u, n], [b, u, n], [b, u, m], [a, u, m]);
  }
  // Long nave, crossing and west-front bell tower.
  const plaster = 0xffe8ad;
  mass(0, 9, -4.86, 24, 18, 49.72, plaster);
  mass(0, 9.99, -6, 33.4, 19.98, 16, plaster);
  mass(0, 20, -5, 15, 6, 50, teal);
  mass(0, 17, 23.5, 12, 34, 11, cream);
  F(teal, "body", [-17, 20, 2], [17, 20, 2], [17, 20, -14], [-17, 20, -14]);
  loft(
    0,
    -6,
    [
      [23, 7.34],
      [32, 7.34],
    ],
    cream,
    false,
  );
  loft(
    0,
    -6,
    [
      [32, 7.34],
      [35.8, 8.15],
      [39.8, 6.3],
      [42, 0],
    ],
    gold,
  );
  loft(
    0,
    24,
    [
      [34, 6],
      [44, 5.75],
      [46, 4.52],
      [51, 4.52],
    ],
    plaster,
    false,
  );
  loft(
    0,
    24,
    [
      [51, 4.52],
      [53, 5.07],
      [60.5, 0],
    ],
    gold,
  );
  cross(0, -6, 45, 3.2);
  cross(0, 24, 64, 3.7);
  drumWindows(-6, 27.42, 7.34, 6.65);
  drumWindows(24, 39.2, 5.91, 6.98);
  drumWindows(24, 48.4, 4.52, 3.4);
  for (let s of sides) {
    for (let z of [-22, 11]) {
      mass(s * 9, 20.6, z, 5.9, 5.2, 6, cream);
      loft(
        s * 9,
        z,
        [
          [23.2, 3],
          [30, 0],
        ],
        gold,
      );
      win(false, 1, z + 3, s * 9, 20.6, 1.37, 3.49, 1, stone);
    }
    for (let z of [-26, -20, -15.8, 5, 10, 15.5]) {
      win(true, s, 12, z, 10.42, 2.66, 9.34, 3);
      B(s * 12, 8.88, z + 1.92, 0.54, 17.76, 0.69, cream, "fine");
    }
    for (let j = -1; j <= 1; j++)
      win(true, s, 16.7, -6 + 4.55 * j, 11.2, 2.92, 11, 3);
    arch(9 * s, 20, 3.1, 3.59, 12.69);
    for (let y of [s < 0 ? 1 : 16.7, s < 0 ? 20.6 : 32.3])
      B(0, y, 23.5, 12.54, 0.51, 11.54, stone, "fine");
    B(s * 5.31, 16.7, 29, 0.98, 33.4, 0.65, plaster, "open");
    for (let j = 0; j < 3; j++)
      win(true, s, 6, 24, 7.5 + 9.7 * j, 3.5, 6.46, 3, stone);
  }
  arch(0, 29, 0, 7.69, 12.46, stone);
  entry(0, 29.3, 6.52, 7.87, 0x72422d);
  arch(0, 29, 18.17, 5.61, 11.88, stone);
  for (let j = -2; j <= 2; j++)
    win(false, -1, 29.72, j * 4.52, 9.86, 2.82, 9.56, 3);
}
