// Neighbourhood shop | 30 x 16 m | top 4.6 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const cream = 0xffefd1,
    dark = 0x323d43,
    slate = 0x586771,
    teal = 0x356d69,
    gold = 0xe4aa3d;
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

  // Block lettering on a five-row grid.
  function sign(text, x, y, z, p, c) {
    const glyphs = {
      Ц: [10, 10, 10, 14, 1],
      Я: [7, 5, 7, 3, 5],
      К: [5, 5, 6, 5, 5],
      Р: [6, 5, 6, 4, 4],
      А: [2, 5, 7, 5, 5],
      М: [17, 27, 21, 17, 17],
      Н: [5, 5, 7, 5, 5],
      И: [9, 11, 13, 9, 9],
      О: [7, 5, 5, 5, 7],
      В: [6, 5, 6, 5, 6],
      З: [7, 1, 3, 1, 7],
      Л: [3, 5, 5, 5, 5],
      Т: [7, 2, 2, 2, 2],
      Е: [7, 4, 7, 4, 7],
      У: [5, 5, 7, 1, 6],
      Ь: [4, 4, 6, 5, 6],
      Д: [6, 6, 6, 15, 9],
      І: [2, 2, 2, 2, 2],
      " ": [],
    };
    const width = (k) => (k === "М" ? 5 : "ИДЦ".includes(k) ? 4 : 3);
    let u = x - (([...text].reduce((n, k) => n + width(k) + 1, 0) - 2) * p) / 2;
    for (const k of text) {
      glyphs[k].forEach((row, j) => {
        for (let i = 0; i < width(k); i++)
          if (row & (1 << (width(k) - 1 - i)))
            B(
              u + i * p,
              y + (2 - j) * p,
              z,
              p * 1.01,
              p * 1.01,
              0.09,
              c,
              "fine",
            );
      });
      u += (width(k) + 1) * p;
    }
  }

  B(0, 4.54, 0, 30, 0.12, 16, teal);
  B(0, 1.7, -0.6, 29.4, 3.4, 14.6, 0xdbccb1);
  B(0, 3.94, -0.08, 30, 1.08, 15.84, teal);
  for (let j = -4; j <= 4; j++)
    if (j) win(false, 1, 6.7, j * 3.22, 1.8, 2.97, 2.57, 1, dark);
  entry(0, 6.7, 2.88, 2.94);
  B(0, 3.31, 7.26, 29.96, 0.17, 1.46, gold, "open");
  for (const s of sides)
    for (let j = 0; j < 3; j++)
      win(true, s, 14.7, 4.9 - j * 3.6, 1.8, 3.14, 2.57, 1, dark);
  panel(false, -1, 7.9, 7, 1.45, 3.33, 2.9, slate);
  sign("КРАМНИЦЯ", 0, 4.01, 7.93, 0.16, cream);
}
