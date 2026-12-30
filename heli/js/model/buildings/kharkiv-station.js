// Kharkiv main railway station | 180 x 42 m | towers to 48 m. +Z front (the station square, east), Y up.
// The blocks and the ten columns stand where OpenStreetMap has them, with its heights (ODbL).
export function build(add) {
  const wall = 0xe3cfa6, cream = 0xf6ead0, stone = 0xa29b8c, glass = 0x3f5565, slate = 0x59666c, gold = 0xc9a545, dark = 0x323d43;
  const B = (x, y, z, w, h, d, c, t = 'body') => add.box(x, y, z, w, h, d, c, t);
  const sides = [-1, 1], TOWERS = [[-21, 13.3], [46, 12.1]], HALL = 12.4;

  /** A pane with a cream surround on a wall that looks along +z (out 1) or -z (out -1); round-headed when `round`. */
  function window(x, y, z, w, h, out = 1, round = false) {
    const list = (half, low, o) => {
      const p = [[-half, low], [half, low]], top = round ? h - w / 2 : h;
      if (round) for (let i = 0; i <= 5; i++) p.push([half * Math.cos(i * Math.PI / 5), top + half * Math.sin(i * Math.PI / 5)]);
      else p.push([half, top - low], [-half, top - low]);
      const q = p.map(([a, b]) => [x + a, y + b, z + out * o]);
      return out > 0 ? q : q.reverse();
    };
    add.face(cream, 'open', ...list(w / 2 + 0.3, -0.3, 0.06));
    add.face(glass, 'glass', ...list(w / 2, 0, 0.12));
  }
  /** The same on a wall that looks along +-x. */
  function sideWindow(x, y, z, w, h, out) {
    const list = (half, low, o) => { const q = [[-half, low], [half, low], [half, h - low], [-half, h - low]].map(([a, b]) => [x + out * o, y + b, z - out * a]); return q; };
    add.face(cream, 'open', ...list(w / 2 + 0.3, -0.3, 0.06));
    add.face(glass, 'glass', ...list(w / 2, 0, 0.12));
  }

  // the long front building, its cornice, and the great hall with its vault behind
  B(HALL, 9.5, -1.3, 80.4, 19, 31.5, wall);
  B(HALL, 1, -1.3, 81.2, 2, 32.3, stone, 'open');
  B(HALL, 19.4, -1.3, 82, 0.9, 33, cream, 'open');
  B(HALL, 13, -1.3, 35, 14, 31.9, wall);
  B(HALL, 19.8, -1.3, 35, 1.4, 31.9, wall);
  const R = 16, vault = (i, z) => { const a = Math.PI * i / 8; return [HALL - 17.5 * Math.cos(a), 20 + 6.6 * Math.sin(a), z]; };
  for (let i = 0; i < 8; i++) add.face(slate, 'body', vault(i, R - 1.3), vault(i + 1, R - 1.3), vault(i + 1, -R - 1.3), vault(i, -R - 1.3));
  for (const s of sides) {
    const rim = Array.from({ length: 9 }, (_, i) => vault(i, s * R - 1.3));
    add.face(wall, 'body', ...(s > 0 ? rim.reverse() : rim));
    const pane = Array.from({ length: 9 }, (_, i) => { const a = Math.PI * i / 8; return [HALL - 13 * Math.cos(a), 20.6 + 4.6 * Math.sin(a), s * (R + 0.1) - 1.3]; });
    add.face(glass, 'glass', ...(s > 0 ? pane.reverse() : pane));
  }

  // the porch: ten columns under a high entablature, tall round-headed windows behind them
  B(HALL + 0.2, 17, 18.5, 42.7, 4, 8, cream);
  B(HALL + 0.2, 19.4, 18.5, 43.6, 0.9, 9, stone, 'open');
  for (let i = 0; i < 10; i++) {
    const x = HALL - 20.3 + i * 40.6 / 9;
    add.cyl(x, 1.6, 21.7, x, 15, 21.7, 0.95, cream, 'open');
    B(x, 1.2, 21.7, 2.4, 1.2, 2.4, stone, 'open'); B(x, 14.6, 21.7, 2.3, 0.8, 2.3, cream, 'open');
    if (i < 9) { const m = x + 40.6 / 18; window(m, 6.2, 14.5, 2.9, 7.6, 1, true); B(m, 2.6, 14.6, 2.6, 4.2, 0.3, dark, 'open'); }
  }
  for (let k = 0; k < 4; k++) B(HALL, 0.15 + k * 0.3, 24.6 - k * 0.7, 44 - k, 0.3, 4, stone, 'open');

  // the two towers with their clocks, stepped tops and spires
  for (const [x, z] of TOWERS) {
    B(x, 16, z, 10.4, 32, 10.2, wall); B(x, 32.5, z, 11.8, 1, 11.6, cream, 'open'); B(x, 20.2, z, 11, 0.7, 10.8, cream, 'open');
    B(x, 36, z, 8.6, 6.4, 8.6, wall); B(x, 39.6, z, 9.6, 0.8, 9.6, cream, 'open');
    B(x, 41, z, 5.6, 2.2, 5.6, wall); add.cyl(x, 42, z, x, 48, z, 0.18, gold, 'fine');
    for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { B(x + a * 4.7, 34.2, z + b * 4.6, 1, 2.4, 1, cream, 'fine'); B(x + a * 2.3, 43, z + b * 2.3, 0.6, 2, 0.6, cream, 'fine'); }
    for (const out of sides) {
      const face = r => { const q = Array.from({ length: 10 }, (_, i) => [x + r * Math.cos(i * Math.PI / 5), 27.6 + r * Math.sin(i * Math.PI / 5), z + out * (5.16 + (r < 2.2 ? 0.08 : 0))]); return out > 0 ? q : q.reverse(); };
      add.face(gold, 'open', ...face(2.4)); add.face(0xf4f1e6, 'open', ...face(2.05));
      B(x, 28.3, z + out * 5.3, 0.2, 1.6, 0.1, dark, 'fine'); B(x + 0.5, 27.6, z + out * 5.3, 1.1, 0.2, 0.1, dark, 'fine');
      window(x, 4, z + out * 5.1, 2.6, 6, out, true); window(x, 12.4, z + out * 5.1, 2.4, 5.4, out);
      for (const u of [-2.2, 0, 2.2]) window(x + u, 33.8, z + out * 4.3, 1.2, 4, out, true);
      sideWindow(x + out * 5.2, 22.4, z, 2.4, 6, out); sideWindow(x + out * 4.3, 33.8, z, 2.2, 4, out);
    }
  }

  // the wings, three storeys, with hipped roofs
  const wing = (x, z, w, d, h) => {
    B(x, h / 2 - 1, z, w, h - 2, d, wall); B(x, 0.8, z, w + 0.6, 1.6, d + 0.6, stone, 'open'); B(x, h - 1.8, z, w + 1, 0.6, d + 1, cream, 'open');
    const x0 = x - w / 2 - 0.4, x1 = x + w / 2 + 0.4, z0 = z - d / 2 - 0.4, z1 = z + d / 2 + 0.4, y = h - 1.5, t = h + 1.6, k = Math.min(w, d) / 2 - 0.5;
    const a = [x0, y, z1], b = [x1, y, z1], c = [x1, y, z0], e = [x0, y, z0], p = [x0 + k, t, z], q = [x1 - k, t, z];
    add.face(slate, 'body', a, b, q, p); add.face(slate, 'body', c, e, p, q); add.face(slate, 'body', b, c, q); add.face(slate, 'body', e, a, p);
    const n = Math.max(2, Math.round(w / 4.4));
    for (let i = 0; i < n; i++) for (const out of sides) for (const [low, high] of [[2, 2.6], [5.8, 2.8], [9.6, 2]]) if (low + high < h - 2) window(x - w / 2 + (i + 0.5) * w / n, low, z + out * d / 2, 1.7, high, out);
  };
  wing(-38.2, 2.5, 18.7, 25, 15); wing(71.6, -1.2, 37.1, 22.6, 15); wing(-68.1, 2.6, 41.8, 25.1, 13);

  // the rest of the front, and the side to the platforms
  for (const x of [-12, 31, 37]) for (const [y, h] of [[3, 5], [10.4, 5.6]]) window(x, y, 14.45, 2.4, h, 1, y < 5);
  for (let i = 0; i < 13; i++) for (const [y, h] of [[2.6, 5.4], [10.6, 5.4]]) window(HALL - 36 + i * 6, y, -17.3, 2.8, h, -1, y < 5);
  B(HALL, 8.6, -19.6, 60, 0.5, 5, slate, 'open');
}
