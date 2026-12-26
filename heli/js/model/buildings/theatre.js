// Theatre | 48 x 54 m | top 27 m. +Z front, Y up.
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

  B(0, 8.26, -2.87, 47.34, 16.52, 47.74, 0xe5c396);
  B(0, 16.76, -3, 48, 0.48, 48, slate);
  B(0, 22, -13, 28, 10, 22, 0xc2a887);
  B(0, 14.94, 23.78, 38, 3.68, 5.56, cream);
  B(0, 1, 24, 39, 2, 6, stone);
  for (let j = 0; j < 7; j++)
    B(
      0,
      0.14 + j * 0.28,
      26.04 - j * 0.26,
      40 - j * 0.14,
      0.28,
      1.91 - j * 0.2,
      0xc7bbab,
      "open",
    );
  for (let i = -3.5; i <= 3.5; i++) {
    const x = i * 4.84;
    C(x, 2, 25.52, x, 13.2, 25.52, 0.91, cream, "open");
    for (let y of [2.43, 12.79]) B(x, y, 25.52, 2.31, 0.86, 2.3, cream, "open");
  }
  for (let j = -3; j <= 3; j++) {
    arch(j * 4.84, 21, 2, 3.33, 9.54);
    entry(j * 4.84, 21.21, 3.31, 5.75, 0x614435);
  }
  for (let s of sides) {
    for (let j = 0; j < 9; j++) {
      const z = -24 + j * 5.12;
      win(true, s, 23.67, z, 9.12, 2.67, 7.54, 3);
      B(s * 23.67, 8.14, z - 2.4, 0.64, 16.28, 0.83, cream, "fine");
    }
    for (let j = 0; j < 4; j++)
      win(true, s, 14, -20 + j * 4.64, 23.21, 2.76, 2.74, 1, stone);
    if (s === 1)
      for (let j = 0; j < 6; j++)
        win(false, -1, 26.74, -17.5 + j * 7, 9.4, 3.9, 5.25, 2);
  }
  for (let j = -18; j <= 18; j++)
    B(j, 15.96, 26.68, 0.45, 0.52, 0.48, stone, "fine");
  sign("ТЕАТР", 0, 14.64, 26.66, 0.36, 0x855033);
}
