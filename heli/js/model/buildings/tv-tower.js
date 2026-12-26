// TV tower | 24 x 24 m | top 196 m. +Z front, Y up.
export function build(add, { floors, bays } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const C = (x, y, z, u, v, w, r, c, t = "body") =>
    add.cyl(x, y, z, u, v, w, r, c, t);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
    red = 0xad5139;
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

  // Four steel legs. Square sections taper independently of diagonal bracing.
  const levels = [
    [0, 11.27, 0.73],
    [38, 6.5, 0.54],
    [92, 3.8, 0.38],
    [120, 2.63, 0.31],
  ];
  for (let j = 1; j < levels.length; j++) {
    const [a, r, u] = levels[j - 1],
      [b, t, v] = levels[j];
    const n = [0, 6, 10, 5][j];
    for (let x of sides)
      for (let z of sides) {
        const corner = (y, L, h, k) => [
          x * L + [-1, 1, 1, -1][k] * h,
          y,
          z * L + [-1, -1, 1, 1][k] * h,
        ];
        for (let k = 0; k < 4; k++) {
          let l = (k + 1) % 4;
          F(
            slate,
            "body",
            corner(a, r, u, k),
            corner(b, t, v, k),
            corner(b, t, v, l),
            corner(a, r, u, l),
          );
        }
      }
    for (let i = 0; i < n; i++) {
      const point = (k, x, z) => {
        let m = k / n,
          L = r + (t - r) * m;
        return [x * L, Math.max(0.15, a + m * (b - a)), z * L];
      };
      for (let s of sides) {
        C(...point(i, s, -1), ...point(i, s, 1), 0.146, slate, "fine");
        C(...point(i, -1, s), ...point(i, 1, s), 0.146, slate, "fine");
        for (let m of sides) {
          C(...point(i, s, m), ...point(i + 1, s, -m), 0.096, stone, "fine");
          C(...point(i, m, s), ...point(i + 1, -m, s), 0.096, stone, "fine");
        }
      }
    }
  }
  loft(
    0,
    0,
    [
      [0, 1.66],
      [119, 1.66],
    ],
    stone,
    false,
  );
  loft(
    0,
    0,
    [
      [112, 3.16],
      [116, 7],
      [126, 7],
      [128, 3.1],
    ],
    slate,
  );
  loft(
    0,
    0,
    [
      [128, 3.11],
      [153, 1.45],
      [177, 0.72],
      [196, 0.25],
    ],
    red,
  );
  for (let y of [117, 121, 124])
    loft(
      0,
      0,
      [
        [y, 7.05],
        [y + 1.47, 7.05],
      ],
      0x304e66,
      false,
      "glass",
    );
  for (let y of [115.8, 119.32, 123.58, 125.61])
    loft(
      0,
      0,
      [
        [y, 7.24],
        [y + 0.36, 7.24],
      ],
      cream,
      false,
      "fine",
    );
  for (let y of [130, 142, 154, 166, 178, 190]) {
    const radius = (k) =>
      0.04 +
      (k < 153
        ? 3.11 - ((k - 128) * 1.66) / 25
        : k < 177
          ? 1.45 - ((k - 153) * 0.73) / 24
          : 0.72 - ((k - 177) * 0.47) / 19);
    loft(
      0,
      0,
      [
        [y, radius(y)],
        [y + 5, radius(y + 5)],
      ],
      cream,
      false,
      "fine",
    );
  }
  for (let y of [135, 149, 162]) C(0, y, 0, 0, y + 0.55, 0, 3.8, slate, "fine");
  B(0, 1.51, 1.74, 1.61, 3.02, 0.21, dark, "open");
}
