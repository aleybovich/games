// Warehouse | 48 x 18 m | top 8.5 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const cream = 0xffefd1,
    dark = 0x323d43,
    slate = 0x586771,
    red = 0xad5139,
    gold = 0xe4aa3d;
  const sides = [-1, 1];

  // Gable parallel to X. All faces have outward winding.
  function gable(x, z, w, d, y, top, c, end) {
    const a = x - w / 2,
      b = x + w / 2,
      l = z - d / 2,
      r = z + d / 2;
    F(c, "body", [a, y, r], [b, y, r], [b, top, z], [a, top, z]);
    F(c, "body", [b, y, l], [a, y, l], [a, top, z], [b, top, z]);
    F(end, "body", [a, y, l], [a, y, r], [a, top, z]);
    F(end, "body", [b, y, r], [b, y, l], [b, top, z]);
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

  B(0, 3.42, -0.61, 47.48, 6.84, 16.68, 0x93a2a1);
  gable(0, 0, 48, 18, 6.84, 8.5, slate, 0x93a2a1);
  for (const s of sides) {
    for (let j = -23; j <= 23; j++)
      panel(
        false,
        s,
        s === 1 ? 7.73 : 8.95,
        j,
        3.42,
        0.065,
        6.84,
        0x788787,
        "fine",
        0,
        0.036,
      );
    for (let j = -8; j <= 8; j++)
      panel(true, s, 23.74, j, 3.42, 0.065, 6.84, 0x788787, "fine", 0, 0.036);
    for (let j = -2; j <= 2; j++)
      win(true, s, 23.74, j * 3.48, 5.51, 2.61, 1.02, 1);
  }
  for (let j = 0; j < 5; j++) {
    const x = -18 + j * 8;
    B(x, 2.42, 7.86, 5.46, 4.84, 0.31, dark, "open");
    B(x, 2.34, 8.05, 4.87, 4.66, 0.09, 0x52728a, "open");
    for (let k = 1; k < 10; k++)
      B(x, k * 0.46, 8.13, 4.87, 0.047, 0.055, slate, "fine");
    for (let t of sides)
      B(x + t * 2.74, 0.65, 8.14, 0.19, 1.3, 0.22, gold, "fine");
  }
  B(-2, 5.38, 8.31, 40, 0.19, 1.37, red, "open");
  entry(20.43, 7.73, 1.62, 2.64);
}
