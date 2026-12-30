import { lin } from './scenery-geo.js';

const colours = {
  concrete: lin(0.50, 0.49, 0.47), ballast: lin(0.38, 0.35, 0.32), steel: lin(0.65, 0.66, 0.65),
  brick: lin(0.58, 0.42, 0.34), rust: lin(0.49, 0.28, 0.21), sheet: lin(0.52, 0.56, 0.55),
  glass: lin(0.16, 0.22, 0.27), dark: lin(0.13, 0.13, 0.14), cream: lin(0.79, 0.76, 0.66),
  gravel: lin(0.60, 0.57, 0.50), yard: lin(0.62, 0.60, 0.54), bank: lin(0.43, 0.46, 0.27), road: lin(0.40, 0.40, 0.40), soot: lin(0.20, 0.18, 0.16),
  green: lin(0.24, 0.37, 0.32), ochre: lin(0.77, 0.56, 0.21),
};

export function drawWorks(shape, item) {
  for (const [kind, paint, x, y, z, u, v, w] of item.parts) {
    const c = colours[paint];
    if (kind === 'bed') {
      // the made ground, with grassed banks twice as wide as they are high
      const r = 2 * (v - y), top = [[x, v, z], [u, v, z], [u, v, w], [x, v, w]], foot = [[x - r, y, z - r], [u + r, y, z - r], [u + r, y, w + r], [x - r, y, w + r]];
      shape.face([top[3], top[2], top[1], top[0]], c);
      for (let i = 0; i < 4; i++) shape.face([top[i], top[(i + 1) % 4], foot[(i + 1) % 4], foot[i]], colours.bank);
    } else if (kind === 'box') shape.box(x, y, z, u, v, w, c, { noBottom: y <= 0 });
    else if (kind === 'tube') shape.tube(x, y, z, u, v, w, 12, c, { cap: true });
    else if (kind === 'tank') shape.drum([x - 6, y, z], [x + 6, y, z], 1.5, 1.5, 10, c, { capA: true, capB: true });
    else if (kind === 'roof') {
      shape.face([[x, y, z], [x, y, w], [u, v, w], [u, v, z]], c);
      shape.face([[u, y, z], [u, v, z], [u, v, w], [u, y, w]], colours.glass);
      shape.face([[x, y, z], [u, v, z], [u, y, z]], colours.brick);
      shape.face([[x, y, w], [u, y, w], [u, v, w]], colours.brick);
    }
  }
}
