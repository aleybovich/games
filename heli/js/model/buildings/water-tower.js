// Steel water tower | 5 x 5 m | top 21 m. +Z front, Y up.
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

  loft(
    0,
    0,
    [
      [0, 1.44],
      [0.66, 1.44],
      [0.94, 0.91],
      [13.14, 0.91],
      [15.12, 2.5],
      [20.21, 2.5],
    ],
    0x638b94,
    false,
  );
  loft(
    0,
    0,
    [
      [20.21, 2.5],
      [21, 0],
    ],
    slate,
  );
  for (let y of [15.25, 17.8, 19.99])
    loft(
      0,
      0,
      [
        [y, 2.5],
        [y + 0.17, 2.5],
      ],
      cream,
      false,
      "fine",
    );
  for (let a of sides) {
    C(a * 0.29, 0.31, 1.19, a * 0.29, 12.94, 1.19, 0.038, dark, "fine");
    C(a * 0.29, 12.94, 1.19, a * 0.29, 15.4, 2.44, 0.038, dark, "fine");
  }
  for (let j = 0; j < 36; j++)
    B(0, 0.51 + j * 0.35, 1.19, 0.65, 0.045, 0.057, stone, "fine");
  B(0, 0.98, 0.922, 0.71, 1.72, 0.092, dark, "open");
}
