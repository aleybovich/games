// Annunciation cathedral, Kharkiv | 38 x 72 m | bell tower to 80 m. +Z front (the bell tower, west), Y up.
// Sizes and heights of the parts follow OpenStreetMap (ODbL): red brick in cream stripes, dark domes.
export function build(add) {
  const brick = 0xb4604c, cream = 0xf0ddc0, slate = 0x3b3f49, gold = 0xd8ae3a, glass = 0x384e5d, stone = 0xa29b8c;
  const B = (x, y, z, w, h, d, c, t = 'body') => add.box(x, y, z, w, h, d, c, t);
  const sides = [-1, 1];

  /** An eight-sided stack: levels of [height, radius], the radius measured to the flats. */
  function loft(x, z, levels, colour, tag = 'body', cap = true) {
    const point = ([y, r], i) => { const a = (i + 0.5) * Math.PI / 4, k = r / Math.cos(Math.PI / 8); return [x + k * Math.cos(a), y, z + k * Math.sin(a)]; };
    for (let j = 1; j < levels.length; j++) for (let i = 0; i < 8; i++) {
      const a = levels[j - 1], b = levels[j], p = [point(a, i), point(b, i)];
      if (b[1]) p.push(point(b, i + 1));
      add.face(colour, tag, ...p, point(a, i + 1));
    }
    const last = levels[levels.length - 1];
    if (cap && last[1]) add.face(colour, tag, ...Array.from({ length: 8 }, (_, i) => point(last, 7 - i)));
  }
  /** Cream courses round a box, and round an eight-sided drum. */
  const stripes = (x, z, w, d, y0, y1, step) => { for (let y = y0 + step / 2; y < y1 - 0.3; y += step) B(x, y, z, w + 0.16, 0.55, d + 0.16, cream, 'fine'); };
  const rings = (x, z, r, y0, y1, step) => { for (let y = y0 + step / 2; y < y1 - 0.3; y += step) loft(x, z, [[y, r + 0.07], [y + 0.5, r + 0.07]], cream, 'fine', false); };
  /** A round-headed window on a wall that looks along +-x or +-z: tall pane, its head, a cream surround. */
  function window(x, y, z, w, h, out) {
    const [ox, oz] = out, across = ox ? [0, 1] : [1, 0], P = (a, b, o) => [x + across[0] * a + ox * o, y + b, z + across[1] * a + oz * o], turn = (ox || 0) + (oz ? -oz : 0) > 0;
    const pane = [], rim = [];
    for (const [list, half, top, o] of [[pane, w / 2, h - w / 2, 0.2], [rim, w / 2 + 0.35, h - w / 2, 0.12]]) {
      list.push(P(-half, list === rim ? -0.35 : 0, o), P(half, list === rim ? -0.35 : 0, o));
      for (let i = 0; i <= 4; i++) list.push(P(half * Math.cos(i * Math.PI / 4), top + half * Math.sin(i * Math.PI / 4), o));
    }
    add.face(cream, 'open', ...(turn ? rim.reverse() : rim));
    add.face(glass, 'glass', ...(turn ? pane.reverse() : pane));
  }
  function cross(x, y, z, h) { B(x, y + h / 2, z, 0.35, h, 0.35, gold, 'open'); B(x, y + h * 0.68, z, h * 0.42, 0.3, 0.3, gold, 'fine'); }

  // the body: nave, transept, aisles, apse
  B(0, 1, -4.6, 33, 2, 47, stone);
  B(0, 10, -4.8, 28.6, 20, 45, brick); stripes(0, -4.8, 28.6, 45, 2, 20, 2.6);
  B(0, 10.7, -5.4, 37, 21.4, 16.5, brick); stripes(0, -5.4, 37, 16.5, 2, 21, 2.6);
  B(0, 20.4, -4.8, 30, 0.8, 46.4, slate, 'open');
  B(0, 21.8, -5.4, 38, 0.8, 17.5, slate, 'open');
  B(0, 12, -5.4, 21, 24, 21, brick);
  loft(0, -28, [[0, 8.6], [10, 8.6], [13, 5.5]], brick); rings(0, -28, 8.6, 1.5, 10, 2.6);
  loft(0, -26, [[10, 5.6], [15, 5.6], [17.5, 0]], slate);
  for (const s of sides) {
    for (const z of [-19.5, 6, 11.5]) { window(s * 14.3, 4, z, 2.4, 6, [s, 0]); window(s * 14.3, 12.6, z, 2, 4.6, [s, 0]); }
    for (const z of [-10, -5.4, -0.8]) window(s * 18.5, 6, z, 2.6, 10, [s, 0]);
  }
  // the great dome and the four small ones
  loft(0, -5.4, [[24, 9.7], [37, 9.7]], brick); rings(0, -5.4, 9.7, 25, 36, 2.6);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), x = c * 9.86, z = -5.4 + s * 9.86, p = (u, y) => [x - s * u, y, z + c * u];
    add.face(glass, 'glass', p(-1.3, 27), p(-1.3, 33.4), p(-0.7, 34.6), p(0.7, 34.6), p(1.3, 33.4), p(1.3, 27));
  }
  loft(0, -5.4, [[37, 10.3], [37.9, 10.3]], cream, 'open');
  loft(0, -5.4, [[37.9, 9.3], [41.5, 8.8], [45, 6.7], [47.6, 3.8], [49, 1.9]], slate);
  loft(0, -5.4, [[49, 1.5], [51.4, 1.5], [53.2, 0]], cream); cross(0, 53, -5.4, 6);
  for (const [x, z] of [[9.4, 8.9], [-9.4, 8.9], [-9.4, -19.7], [9.4, -19.7]]) {
    loft(x, z, [[20, 3.4], [25.5, 3.4]], brick); rings(x, z, 3.4, 20.4, 25.4, 1.9);
    loft(x, z, [[25.5, 3.8], [27.2, 3.5], [29.6, 2.1], [31, 0.6], [32.4, 0.35]], slate); cross(x, 32.2, z, 4.6);
  }
  // the porch and the bell tower over the door
  B(0, 5, 25, 29, 10, 14, brick); stripes(0, 25, 29, 14, 1, 10, 2.6); B(0, 10.3, 25, 30, 0.7, 15, slate, 'open');
  for (const s of sides) { loft(s * 11, 28.4, [[10, 3.5], [11.5, 3.3], [13.6, 1.9], [15, 0.4], [16, 0.3]], slate); cross(s * 11, 16, 28.4, 4); window(s * 14.5, 3, 25, 2.2, 5, [s, 0]); window(s * 10.6, 2.6, 32, 2.6, 5.4, [0, 1]); }
  B(0, 10, 27.8, 14, 20, 14, brick); stripes(0, 27.8, 14, 14, 1, 20, 2.6); B(0, 20.4, 27.8, 15, 0.8, 15, cream, 'open');
  B(0, 26.8, 27.8, 11.4, 12.4, 11.4, brick); stripes(0, 27.8, 11.4, 11.4, 21, 33, 2.6); B(0, 33.4, 27.8, 12.3, 0.8, 12.3, cream, 'open');
  B(0, 38, 27.8, 8.8, 8.6, 8.8, brick); stripes(0, 27.8, 8.8, 8.8, 34, 42, 2.4); B(0, 42.5, 27.8, 9.6, 0.7, 9.6, cream, 'open');
  B(0, 45.4, 27.8, 6.8, 5.4, 6.8, brick); B(0, 48.3, 27.8, 7.6, 0.6, 7.6, cream, 'open');
  loft(0, 27.8, [[48.6, 3.5], [51, 3.1], [55.5, 1.7], [60, 1.4], [60.5, 2], [67, 1], [73, 0.25]], slate); cross(0, 72.6, 27.8, 7.4);
  for (const [y, w, h, half] of [[3, 3, 7.4, 7], [12, 2.4, 6, 7], [22.6, 3, 8.4, 5.7], [35, 2.6, 6, 4.4], [43.4, 1.8, 3.6, 3.4]]) {
    window(0, y, 27.8 + half, w, h, [0, 1]);
    for (const s of sides) if (y > 11) window(s * half, y, 27.8, w, h, [s, 0]);
    if (y > 21) window(0, y, 27.8 - half, w, h, [0, -1]);
  }
  for (let k = 0; k < 4; k++) B(0, 0.2 + k * 0.4, 36.6 - k * 0.6, 12 - k, 0.4, 3.6, stone, 'open');
}
