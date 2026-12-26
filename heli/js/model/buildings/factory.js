// Factory hall | 64 x 40 m | top 38 m. +Z front, Y up.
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
    red = 0xad5139,
    teal = 0x356d69;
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

  function stack(x, z, h, r) {
    loft(
      x,
      z,
      [
        [0, r],
        [h * 0.72, r * 0.68],
        [h, r * 0.54],
      ],
      red,
    );
    for (let k = 0; k < 3; k++) {
      const y = h * (0.736 + k * 0.096),
        a = r * (0.68 - 0.5 * (y / h - 0.72)) + 0.035;
      loft(
        x,
        z,
        [
          [y, a],
          [y + h * 0.046, a - r * 0.023],
        ],
        cream,
        false,
        "fine",
      );
    }
    B(x, h * 0.44, z + r * 0.98, 0.36, h * 0.88, 0.09, dark, "fine");
    for (let j = 1; j < h * 0.88; j += 0.79)
      B(x, j, z + r * 0.98 + 0.09, 0.61, 0.075, 0.12, stone, "fine");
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

  // Parallel production sheds with an inset stack.
  B(0, 4.35, 0, 63.48, 8.7, 39.44, 0xb3654b);
  for (let i = -1; i <= 1; i++) {
    const z = (i * 40) / 3;
    gable(0, z, 64, 40 / 3, 8.7, 11, slate, 0xc9845e);
    for (let j = -6; j <= 6; j++)
      for (let s of sides)
        C(j * 5, 8.74, z + s * 6.57, j * 5, 11, z, 0.069, stone, "fine");
  }
  for (let s of sides) {
    for (let j = -5; j <= 5; j++) {
      let x = j * 5.72;
      if (j === -3 || j === 3) {
        panel(false, s, 19.72, x, 3.21, 4.77, 6.42, teal);
        for (let i = 1; i < 12; i++)
          panel(false, s, 19.72, x, i * 0.51, 4.77, 0.052, dark, "fine", 0.09);
      } else win(false, s, 19.72, x, 5.25, 4.62, 4.81, 2, slate);
      B(x + 2.81, 4.34, s * 19.72, 0.3, 8.68, 0.54, stone, "fine");
    }
    for (let j = -4; j <= 4; j++)
      win(true, s, 31.74, j * 4.28, 5.25, 3.51, 4.81, 2, slate);
  }
  stack(25, -13, 38, 2.46);
}
