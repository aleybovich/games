// Sixteen-storey point tower | 19 x 19 m | top 50 m. +Z front, Y up.
export function build(add, { floors = 16, bays = 5 } = {}) {
  const B = (x, y, z, w, h, d, c, t = "body") =>
    add.box(x, y, z, w, h, d, c, t);
  const F = (c, t, ...p) => add.face(c, t, ...p);
  const cream = 0xffefd1,
    stone = 0xa29b8c,
    dark = 0x323d43,
    slate = 0x586771,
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
    // Flat cladding, glazing and mullions use one outward quad per detail.
    if (tag !== "open" || depth === 0.08 || (compact && depth === 0.11)) {
      const coord = (u, v) => (side ? [a, y + v, x + u] : [x + u, y + v, a]);
      const q = [
        coord(-w / 2, -h / 2),
        coord(w / 2, -h / 2),
        coord(w / 2, h / 2),
        coord(-w / 2, h / 2),
      ];
      if (side ? s === 1 : s === -1) q.reverse();
      F(col, tag, ...q);
      return;
    }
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

  // Each extra bay adds 3.8 m on both axes. Storeys keep their 2.875 m pitch.
  if (
    !Number.isInteger(floors) ||
    floors < 1 ||
    !Number.isInteger(bays) ||
    bays < 3
  )
    throw RangeError("Expected positive floors and at least three bays");
  // Above the default density, switch the projecting railings to flat panels.
  const compact = floors * (8 * bays + 338) > 11200 || floors * bays > 110;
  const pitch = 3.8,
    L = (bays * pitch) / 2,
    H = 1 + floors * 2.875,
    m = Math.floor(bays / 2);
  B(0, H / 2, 0, 2 * L - 1.6, H, 2 * L - 1.6, 0xd6cfbc);
  B(0, H - 0.12, 0, 2 * L, 0.24, 2 * L, stone);
  B(0, H + 1.5, 0, 6, 3, 5, stone);
  B(0, H - 0.22, 0, 2 * L - 0.01, 0.42, 2 * L - 0.01, slate, "fine");
  for (const side of [false, true])
    for (const s of sides) {
      for (let j = 0; j < bays; j++) {
        const x = (j - (bays - 1) / 2) * pitch;
        const front = !side && s === 1;
        const p = (y, w, h, c, t, o, d) =>
          panel(side, s, L - 0.8, x, y, w, h, c, t, o, d);
        if (j === m)
          p(H / 2, 0.94 * pitch, H - 0.1, 0x567f87, "fine", 0, 0.014);
        for (let i = 0; i < floors; i++) {
          const y = 2.12 + i * 2.875;
          if (front && !i && j === m) {
            entry(x, L - 0.8, 2.7, 2.53);
            continue;
          }
          const balcony =
            !(front && j === m) && i > 0 && (j === 1 || j === bays - 2);
          win(
            side,
            s,
            L - 0.8,
            x,
            y,
            balcony ? 2.65 : 1.94,
            balcony ? 2.23 : 1.54,
            1,
          );
          if (balcony) {
            p(y - 1.28, 3.54, 0.16, stone, "open", 0, 0.8);
            p(
              y - 0.72,
              3.44,
              1.02,
              [teal, 0x9b6448, cream, slate][(i * 3 + j + (side ? 1 : 0)) % 4],
              "open",
              0.69,
              0.11,
            );
            if (!compact)
              for (const a of sides)
                panel(
                  side,
                  s,
                  L - 0.8,
                  x + a * 1.67,
                  y - 0.72,
                  0.1,
                  1,
                  stone,
                  "open",
                  0,
                  0.76,
                );
          }
        }
      }
      for (let i = 1; i < floors; i++)
        panel(
          side,
          s,
          L - 0.8,
          0,
          0.64 + i * 2.875,
          L * 2 - 1.6,
          0.044,
          stone,
          "fine",
          0.02,
          0.02,
        );
    }
}
