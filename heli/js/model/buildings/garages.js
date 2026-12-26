// Double garage row | 40 x 13 m | top 2.8 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
    red = 0xad5139,
    teal = 0x356d69,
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

  B(0, 1.34, 0, 40, 2.68, 12.3, 0xb6a892);
  B(0, 2.73, 0, 40, 0.14, 13, dark);
  for (const s of sides)
    for (let j = 0; j < 10; j++) {
      const x = (j - 4.5) * 4;
      const p = (a, y, w, h, c, t, o) =>
        panel(false, s, 6.15, x + a, y, w, h, c, t, o);
      p(0, 1.23, 3.67, 2.46, dark, "open", 0);
      const c = [red, slate, teal, 0x707953, 0x9e7253, blue][
        (j * 5 + s + 1) % 6
      ];
      for (let k of sides) {
        p(k * 0.896, 1.21, 1.76, 2.34, c, "open", 0.084);
        for (let t of [0.44, 1.96])
          p(k * 1.58, t, 0.36, 0.084, dark, "fine", 0.17);
      }
      p(0.13, 1.12, 0.28, 0.16, stone, "fine", 0.17);
      if (j % 3 === 0) p(-0.88, 1.03, 1, 1.93, dark, "fine", 0.17);
      if (j % 3 === 0) p(-0.88, 1.03, 0.92, 1.87, c, "fine", 0.255);
    }
}
