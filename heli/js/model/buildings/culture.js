// House of culture | 28 x 20 m | top 11 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const C = (x, y, z, u, v, w, r, c, t = "body") =>
    add.cyl(x, y, z, u, v, w, r, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771;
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

  const ochre = 0xe0ae72;
  B(0, 4.54, -1.37, 27.4, 9.08, 16.74, ochre);
  B(0, 9.18, -1.5, 28, 0.2, 17, stone);
  B(0, 8.91, 8.41, 19, 1.28, 2.82, cream);
  F(ochre, "body", [-9.5, 9.55, 10], [9.5, 9.55, 10], [0, 11, 10]);
  F(slate, "body", [-9.5, 9.55, 10], [0, 11, 10], [0, 11, 7], [-9.5, 9.55, 7]);
  F(slate, "body", [0, 11, 10], [9.5, 9.55, 10], [9.5, 9.55, 7], [0, 11, 7]);
  F(ochre, "body", [9.5, 9.55, 7], [-9.5, 9.55, 7], [0, 11, 7]);
  for (let j = -2.5; j <= 2.5; j++) {
    const x = j * 3.38;
    C(x, 0.43, 9.35, x, 8.31, 9.35, 0.48, cream, "open");
    for (let y of [0.63, 8.14]) B(x, y, 9.35, 1.26, 0.45, 1.18, cream, "open");
  }
  for (let i = 0; i < 3; i++)
    B(
      0,
      0.08 + i * 0.16,
      8.5 - i * 0.19,
      20 - i * 0.4,
      0.16,
      3 - i * 0.38,
      stone,
      "open",
    );
  for (let j = -1; j <= 1; j++) entry(j * 3.37, 7, 2.53, 3.41);
  for (let s of sides) {
    for (let j = 0; j < 5; j++)
      win(true, s, 13.7, -8 + j * 3.21, 4.88, 1.84, 5.33, 3);
    for (let j = 0; j < 2; j++)
      win(false, 1, 7, s * 11.7, 2.66 + 3.8 * j, 2.16, 2.93, 3);
    for (let j = -3; j <= 3; j++)
      win(false, -1, 9.74, j * 3.67, 4.87, 1.94, 5.08, 2);
  }
  sign("ДІМ КУЛЬТУРИ", 0, 8.98, 9.92, 0.166, 0x8b482c);
}
