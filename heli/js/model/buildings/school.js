// Three-storey school | 54 x 12 m | top 11 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
    teal = 0x356d69,
    gold = 0xe4aa3d,
    blue = 0x3d758d;
  const sides = [-1, 1];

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

  B(0, 5.4, -0.9, 53.4, 10.8, 9.6, 0xe0c394);
  B(0, 10.9, 0, 54, 0.2, 12, slate);
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const y = 2.28 + i * 3.46;
      panel(
        false,
        s,
        s === 1 ? 3.9 : 5.7,
        0,
        y,
        53.38,
        2.23,
        0xa86b4a,
        "fine",
        0,
        0.035,
      );
      for (let j = -6; j <= 6; j++) {
        if (!j && s === 1) continue;
        win(false, s, s === 1 ? 3.9 : 5.7, j * 4, y, 3.22, 1.92, 2);
      }
      for (let j = -1; j <= 1; j++)
        win(true, s, 26.7, j * 3.42, y, 2.27, 1.88, 2);
    }
  }
  B(0, 5.46, 4.01, 5.28, 10.66, 0.28, teal, "open");
  for (const s of sides)
    for (let i = 0; i < 2; i++)
      win(false, 1, 4.15, s * 1.04, 5.63 + 3.46 * i, 1.72, 2.64, 2);
  entry(0, 4.16, 3.84, 2.92);
  B(0, 3.29, 4.8, 6.52, 0.24, 2.28, cream, "open");
  for (const s of sides)
    B(s * 2.86, 1.59, 5.58, 0.24, 3.18, 0.24, stone, "open");
  for (let j = 0; j < 11; j++)
    B(
      -25.88,
      1 + j * 0.81,
      4.02,
      1.06,
      0.55,
      0.13,
      [blue, gold, teal, cream][j % 4],
      "fine",
      Math.PI / 4,
    );
}
