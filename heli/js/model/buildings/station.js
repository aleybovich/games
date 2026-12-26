// Main railway station | 84 x 26 m | top 31 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const C = (x, y, z, u, v, w, r, c, t = "body") =>
    add.cyl(x, y, z, u, v, w, r, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    teal = 0x356d69;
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

  B(0, 5.47, -1.08, 83.48, 10.94, 23.32, 0xeac392);
  gable(0, 0, 84, 26, 10.94, 12, teal, cream);
  B(0, 6, -1.07, 19.04, 12, 23.34, cream);
  B(0, 18.25, 0, 9.3, 12.5, 9.3, 0xecc287);
  B(0, 24.37, 0, 10, 0.46, 10, cream);
  for (let s of sides) {
    F(teal, "body", [-5 * s, 24.6, 5 * s], [5 * s, 24.6, 5 * s], [0, 31, 0]);
    F(teal, "body", [5 * s, 24.6, 5 * s], [5 * s, 24.6, -5 * s], [0, 31, 0]);
    for (let side of [false, true]) {
      const pt = (a, b, d) => (side ? [s * d, 20 + b, a] : [a, 20 + b, s * d]);
      C(...pt(0, 0, 4.66), ...pt(0, 0, 4.89), 3.25, dark, "open");
      C(...pt(0, 0, 4.89), ...pt(0, 0, 4.94), 2.96, cream, "open");
      for (let k = 0; k < 12; k++) {
        let a = (k * Math.PI) / 6;
        C(
          ...pt(2.42 * Math.sin(a), 2.42 * Math.cos(a), 5),
          ...pt(2.78 * Math.sin(a), 2.78 * Math.cos(a), 5),
          0.093,
          dark,
          "fine",
        );
      }
      C(...pt(0, 0, 5.1), ...pt(1.82, 1.16, 5.1), 0.11, dark, "fine");
      C(...pt(0, 0, 5.1), ...pt(-1.25, 0.76, 5.1), 0.15, dark, "fine");
    }
    B(s * 25.63, 5.47, 11.59, 32.22, 10.94, 2.02, 0xeac392);
    for (let j = 0; j < 6; j++) {
      let x = s * (12.54 + 5.3 * j);
      arch(x, 12.6, 1.35, 3.39, 7.63);
      B(x + s * 2.48, 5.31, 12.74, 0.66, 10.62, 0.47, cream, "fine");
      win(false, -1, 12.74, x, 5.15, 3.54, 6.73, 2);
    }
    for (let j = -2; j <= 2; j++)
      win(true, s, 41.74, 4.29 * j, 5.45, 2.93, 6.23, 2);
    B(s * 25.69, 10.5, 12.75, 32.61, 0.48, 0.36, cream, "fine");
  }
  for (let j = -1; j <= 1; j++) {
    arch(j * 5.72, 10.6, 0.23, 4.66, 9.02, stone);
    entry(j * 5.72, 10.87, 4.76, 3.57);
    panel(false, -1, 12.74, j * 5.72, 2.1, 4.62, 4.2, dark);
  }
  B(0, 4.03, 11.68, 19, 0.31, 2.59, teal, "open");
  sign("ВОКЗАЛ", 0, 10.57, 10.81, 0.31, 0x67432a);
}
