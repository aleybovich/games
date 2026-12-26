// Grain elevator | 44 x 14 m | top 43 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
    gold = 0xe4aa3d,
    blue = 0x3d758d;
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

  // Two banks of five bins with a full-height processing head at the east end.
  for (let j = 0; j < 5; j++)
    for (let s of sides) {
      const x = -18.5 + j * 7,
        z = s * 3.5;
      loft(
        x,
        z,
        [
          [0, 3.5],
          [30, 3.5],
        ],
        j % 2 ? 0xd4cfc1 : 0xe1dccd,
      );
      for (let y of [1.2, 27.8, 29.7])
        loft(
          x,
          z,
          [
            [y, 3.5],
            [y + 0.16, 3.5],
          ],
          stone,
          false,
          "fine",
        );
    }
  B(17.5, 42.84, 0, 9, 0.32, 14, slate);
  B(17.35, 21.34, -0.24, 8.7, 42.68, 12.96, 0xb4b3a9);
  B(-4.5, 31.39, 0, 35, 2.78, 3.1, slate);
  for (let s of sides) {
    for (let k = 0; k < 9; k++)
      win(
        false,
        s,
        s === 1 ? 6.24 : 6.72,
        17.5,
        5.98 + k * 4.15,
        5.77,
        1.54,
        2,
        slate,
      );
    for (let j = -1; j <= 1; j++)
      win(true, s, s === 1 ? 21.7 : -13, j * 3.42, 40, 2.26, 3.11, 1, slate);
    for (let j = 0; j < 10; j++)
      win(false, s, 1.55, -20 + j * 3.26, 31.44, 2.2, 1.17, 1, stone);
  }
  entry(17.5, 6.24, 4.12, 3.21);
  B(17.35, 37.9, -0.24, 8.97, 0.75, 13.31, blue, "fine");
  B(17.35, 37.19, -0.24, 8.97, 0.56, 13.31, gold, "fine");
}
