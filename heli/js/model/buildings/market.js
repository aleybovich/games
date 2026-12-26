// Covered market | 30 x 24 m | top 4 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const cream = 0xffefd1,
    dark = 0x323d43,
    red = 0xad5139,
    teal = 0x356d69,
    gold = 0xe4aa3d;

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

  // Three parallel covered aisles, connected by low stall counters.
  for (let j = -1; j <= 1; j++) {
    let z = j * 8;
    gable(0, z, 30, 8, 3, 4, teal, cream);
    B(0, 2.91, z + 3.94, 30, 0.18, 0.12, 0x225254);
    for (let k = -2; k <= 2; k++) {
      const x = k * 6;
      B(x, 0.5, z, 5.44, 1, 1.7, 0xbb8260);
      B(x, 1.04, z, 5.6, 0.12, 1.84, cream, "open");
      for (let a = -2; a <= 2; a++)
        B(
          x + a,
          1.26,
          z + 0.28,
          0.86,
          0.32,
          0.71,
          [red, gold, teal, 0x71923d, 0xd67e32][a + 2],
          "fine",
        );
    }
  }
  for (let z = -11.88; z <= 12; z += 7.92)
    for (let j = 0; j <= 5; j++)
      B(
        (j - 2.5) * 5.93,
        1.5,
        z,
        0.21,
        3,
        0.21,
        dark,
        (j === 0 || j === 5) && Math.abs(z) > 11 ? "body" : "open",
      );
  for (let j = -12; j <= 12; j += 6) {
    if (!j) continue;
    F(
      j % 4 ? cream : 0xe1a23a,
      "open",
      [j - 3, 2.38, 11.98],
      [j + 3, 2.38, 11.98],
      [j + 3, 2.98, 11.2],
      [j - 3, 2.98, 11.2],
    );
    B(j, 2.28, 11.96, 6, 0.22, 0.07, j % 4 ? cream : 0xe1a23a, "open");
  }
  B(0, 2.42, 11.84, 5.4, 0.95, 0.15, teal, "open");
  sign("РИНОК", 0, 2.43, 11.95, 0.152, cream);
}
