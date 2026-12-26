// Boiler house | 18 x 14 m | top 46 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const C = (x, y, z, u, v, w, r, c, t = "body") =>
    add.cyl(x, y, z, u, v, w, r, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
    red = 0xad5139,
    teal = 0x356d69;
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

  function stack(x, z, h, r) {
    loft(
      x,
      z,
      [
        [0, r],
        [h * 0.72, r * 0.68],
        [h, r * 0.54],
      ],
      red,
    );
    for (let k = 0; k < 3; k++) {
      const y = h * (0.736 + k * 0.096),
        a = r * (0.68 - 0.5 * (y / h - 0.72)) + 0.035;
      loft(
        x,
        z,
        [
          [y, a],
          [y + h * 0.046, a - r * 0.023],
        ],
        cream,
        false,
        "fine",
      );
    }
    B(x, h * 0.44, z + r * 0.98, 0.36, h * 0.88, 0.09, dark, "fine");
    for (let j = 1; j < h * 0.88; j += 0.79)
      B(x, j, z + r * 0.98 + 0.09, 0.61, 0.075, 0.12, stone, "fine");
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

  B(0, 4.6, -0.22, 17.48, 9.2, 13.04, 0xb05a41);
  B(0, 9.35, 0, 18, 0.3, 14, slate);
  stack(5.85, -3.82, 46, 1.91);
  entry(5.7, 6.3, 3.32, 3.7, teal);
  for (let s of sides) {
    for (let j = 0; j < 3; j++)
      win(true, s, 8.74, j * 4.35 - 4.35, 5.28, 3.49, 5.86, 2, stone);
    for (let j = 0; j < 3; j++)
      win(
        false,
        s,
        s === 1 ? 6.3 : 6.74,
        j * 4.18 - 6.55,
        5.28,
        3.38,
        5.86,
        2,
        stone,
      );
  }
  for (let k = 0; k < 6; k++)
    B(5.73, 5.78 + 0.31 * k, 6.41, 3.51, 0.2, 0.21, slate, "fine");
  for (let j of [0, 1]) {
    C(
      1.73 + j * 0.64,
      9.5,
      -3,
      1.73 + j * 0.64,
      12.24 + j,
      -3,
      0.24,
      stone,
      "fine",
    );
    C(1.73 + j * 0.64, 12.24 + j, -3, 5.77, 12.24 + j, -3, 0.24, stone, "fine");
  }
}
