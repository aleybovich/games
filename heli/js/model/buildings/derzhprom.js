// Derzhprom, the House of State Industry on the square at Kharkiv | 284 x 118 m | roofs to 63 m, mast to 108 m. +Z front
// (toward the square), Y up. The blocks are OpenStreetMap's building parts with their heights (ODbL), turned into boxes.
// [x, z, wide, deep, yaw, foot, top]: the ones whose foot is up in the air are the bridges between the towers.
const BLOCKS = [
  [36.7, -14.7, 11.8, 19.9, -0.225, 0, 63], [-26.9, -18.7, 13.9, 16.4, 0.214, 0, 58], [-30.9, -32.1, 16.2, 11.3, 0.208, 0, 55], [-25.5, -2.2, 18.4, 16.5, 0.231, 0, 55],
  [35.1, 0.1, 14.7, 9.6, -0.221, 0, 55], [43.3, -29.4, 18.3, 11.9, -0.246, 0, 55], [-72.2, -9.8, 5.9, 11.1, 0.292, 0, 50], [82.1, -5.4, 7.8, 11.3, -0.413, 0, 50],
  [-72.8, -4.5, 14.4, 41.4, 0.305, 0, 45], [74.8, 14.1, 21.5, 13.6, -0.386, 0, 45], [78.1, 3.6, 7.5, 8.5, -0.413, 0, 45], [83.8, -14.1, 11.3, 6, -0.413, 0, 45],
  [88.3, -1.5, 7, 25.4, -0.415, 0, 45], [-15.4, -20.7, 10.7, 15.4, 0.103, 0, 40], [25.5, -17.2, 10.9, 19.5, -0.211, 0, 40], [-112.7, 19.4, 14.8, 37.7, 0.753, 0, 35],
  [-86.8, -42.7, 3.5, 10.2, 0.328, 0, 35], [-80.1, -32.9, 10, 12.6, 0.335, 0, 35], [-64.3, 27.3, 4.1, 9, 0.314, 0, 35], [-62.7, 19.5, 11.5, 5.2, 0.304, 0, 35],
  [-36.7, -47.6, 9.9, 18.9, 0.193, 0, 35], [-23.9, 12.3, 3.5, 13, 0.277, 0, 35], [32.1, 12.4, 4.5, 15.8, -0.237, 0, 35], [37.9, 9, 5.1, 7, -0.237, 0, 35],
  [46.6, -51, 5.5, 7.9, -0.268, 0, 35], [48.2, -40.4, 14.3, 11.5, -0.27, 0, 35], [64, 20.1, 6.5, 5.5, -0.393, 0, 35], [67.5, 26, 4.5, 13.9, -0.393, 0, 35],
  [88.2, -26.8, 8.2, 18.8, -0.413, 0, 35], [110.2, 26.9, 34.8, 11.7, 0.678, 0, 35], [-137.2, -1.7, 9.9, 22.4, 0.77, 0, 30], [-95.1, 3.1, 31.4, 22.1, 0.541, 0, 30],
  [-94.5, 41.1, 10.1, 14.4, 0.745, 0, 30], [-82.1, -44.3, 6.3, 10.2, 0.328, 0, 30], [-58.7, 25.6, 7.5, 8.7, 0.309, 0, 30], [-42.6, 20.2, 26, 8.9, 0.318, 25, 30],
  [-40.2, -53.7, 6.7, 8.2, 0.185, 0, 30], [-27.6, 15.4, 5.5, 9, 0.266, 0, 30], [-8.6, -30.1, 5.6, 38, 0.095, 0, 30], [-6.3, -5.9, 5, 10.2, 0.037, 0, 30],
  [5.2, -18.5, 18.1, 15, -0.03, 0, 30], [17.3, -14.5, 5, 28.5, -0.161, 0, 30], [20.1, -37.7, 6, 18.4, -0.104, 0, 30], [36, 16.8, 5.3, 9.1, -0.235, 0, 30],
  [48.4, 21.1, 21.4, 8.7, -0.354, 25, 30], [53.4, -49, 8.7, 7.9, -0.268, 0, 30], [61.5, 26.5, 6.2, 8.2, -0.394, 0, 30], [90, -34.3, 6.3, 5.8, -0.409, 0, 30],
  [90.4, 45.1, 15.9, 8.8, 0.672, 0, 30], [99.7, 12, 24.4, 15.9, -0.616, 0, 30], [133.6, 9.3, 20.7, 11.1, 0.67, 0, 30], [-52.5, -17.5, 36.6, 6.3, 0.253, 20, 25],
  [4.4, -37.4, 24.2, 22.5, -0.062, 0, 25], [4.8, -6.4, 16.1, 8.1, -0.03, 0, 25], [62.2, -15.8, 36.4, 4.8, -0.308, 20, 25], [-137, -12.4, 5.1, 12, 0.752, 0, 15],
  [-90.4, -39.5, 5.5, 13.4, 0.348, 0, 15], [-85.8, -50.5, 10.5, 4.1, 0.338, 0, 15], [-77.7, -48.2, 5, 14.8, 0.248, 0, 15], [-61.4, -52.2, 28.6, 14.8, 0.241, 10, 15],
  [-45, -52.9, 3.5, 8.2, 0.241, 0, 15], [-41.1, -60.7, 15.5, 6.5, 0.132, 0, 15], [-28.6, -53.4, 6.7, 13.2, 0.19, 0, 15], [41.4, -51.9, 5, 8.8, -0.266, 0, 15],
  [53.6, -54.7, 17.3, 3.5, -0.283, 0, 15], [73.1, -43.7, 26.6, 11, -0.377, 10, 15], [92.3, -39.2, 11.7, 5, -0.414, 0, 15], [97.1, -27.6, 6.6, 12.1, -0.425, 0, 15],
  [136.2, -2.6, 10.3, 5, 0.643, 0, 15],
];
const FLOOR = 5;

export function build(add) {
  const wall = 0xcfcbc1, band = 0xb9b4a8, glass = 0x3b4a55, roof = 0x6d6f70, red = 0xad5139, white = 0xe9e4da;
  const inside = (x, y, z) => BLOCKS.some(([bx, bz, w, d, yaw, y0, y1]) => {
    if (y < y0 || y > y1) return false;
    const dx = x - bx, dz = z - bz, cos = Math.cos(yaw), sin = Math.sin(yaw);
    return Math.abs(dx * cos - dz * sin) < w / 2 && Math.abs(dx * sin + dz * cos) < d / 2;
  });
  for (const [x, z, w, d, yaw, y0, y1] of BLOCKS) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // a point of the block's own frame, out in the model's
    const at = (u, y, v) => [x + u * cos + v * sin, y, z - u * sin + v * cos];
    add.box(x, (y0 + y1) / 2, z, w, y1 - y0, d, wall, 'body', yaw);
    add.box(x, y1 + 0.35, z, w + 0.5, 0.7, d + 0.5, y1 >= 45 ? band : roof, 'open', yaw);
    // long bands of windows, floor by floor, on every side that looks into the open
    for (const [side, long, deep] of [[0, w, d], [1, d, w], [2, w, d], [3, d, w]]) {
      if (long < 5) continue;
      const turn = (a, y, out) => (side === 0 ? at(a, y, out) : side === 1 ? at(out, y, -a) : side === 2 ? at(-a, y, -out) : at(-out, y, a));
      for (let y = y0; y + FLOOR <= y1 + 0.1; y += FLOOR) {
        const mid = turn(0, y + 2.6, deep / 2 + 0.6);
        if (inside(...mid)) continue;
        const half = long / 2 - 0.9, bays = long > 13 ? 2 : 1;
        for (let b = 0; b < bays; b++) {
          const a0 = -half + 2 * half * b / bays + (b ? 0.45 : 0), a1 = -half + 2 * half * (b + 1) / bays - (b < bays - 1 ? 0.45 : 0);
          add.face(glass, 'glass', turn(a0, y + 1.3, deep / 2 + 0.07), turn(a1, y + 1.3, deep / 2 + 0.07), turn(a1, y + 3.7, deep / 2 + 0.07), turn(a0, y + 3.7, deep / 2 + 0.07));
        }
      }
    }
  }
  // the old television mast on the tallest tower
  const [mx, mz] = BLOCKS[0], corner = (k, y, r) => [mx + [-1, 1, 1, -1][k] * r, y, mz + [-1, -1, 1, 1][k] * r];
  const levels = [[63, 4.6], [76, 1.9], [90, 1.1], [100, 0.5]];
  for (let j = 1; j < levels.length; j++) {
    const [a, r] = levels[j - 1], [b, t] = levels[j], colour = j % 2 ? red : white;
    for (let k = 0; k < 4; k++) {
      add.cyl(...corner(k, a, r), ...corner(k, b, t), 0.22, colour, 'open');
      add.cyl(...corner(k, a, r), ...corner((k + 1) % 4, b, t), 0.12, colour, 'fine');
      add.cyl(...corner(k, b, t), ...corner((k + 1) % 4, b, t), 0.12, colour, 'fine');
    }
  }
  add.cyl(mx, 100, mz, mx, 108, mz, 0.2, red, 'open');
  // the doors to the square
  for (const x of [-27, 0, 36]) {
    const front = Math.max(...BLOCKS.filter(b => b[5] === 0 && Math.abs(b[0] - x) < b[2] / 2).map(b => b[1] + b[3] / 2));
    if (Number.isFinite(front)) { add.box(x, 2, front + 0.3, 7, 4, 0.5, glass, 'open'); add.box(x, 4.3, front + 1.4, 9, 0.5, 3, band, 'open'); }
  }
}
