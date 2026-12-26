// Four village houses as a parts-list module (model/parts.js): a whitewashed khata under thatch, a painted timber
// house, a log house under shingles and a pale brick house with a glazed porch. The shapes, sizes and colours are
// the owner's own models, taken over part for part; only the gardens are left to the game (greens.js). Each stands
// on y = 0 with its front door to +z, its middle on the origin. Pure.
import { bar } from '../parts.js';

export const VILLAGE_HOMES = ['khata', 'timber', 'log', 'brick'];
const DARK = 0x49332a, WHITE = 0xfff6dc, GLASS = 0x344e59, STONE = 0x968779;
const WALL = [0xfff6de, 0x629797, 0x915131, 0xe2b481], TRIM = [0x2176a3, WHITE, 0xe5a15c, 0x914035];
const ROOF = [0xc28a44, 0x687989, 0x644033, 0x38645b];
const HALF_X = [5, 4.25, 4.4, 4.85], HALF_Z = [2.55, 2.9, 3, 3.28], WALL_H = [3, 3.38, 3.3, 3.55];
const ROOF_RISE = [2.37, 2.16, 3.46, 2.12], HIP = [2.75, 0, 0, 2.98], PORCH_REACH = [0.22, 1.15, 1.48, 1.64];
const EAVE_X = 0.61, EAVE_Z = 0.65;
const BRICKS = [0xefca96, 0xf7d5a1, 0xf5ce94], THATCH = [0xe0ad5d, 0xd29b4a, 0xdca557, 0xdaa459], SHINGLES = [0x754b39, 0x805744, 0x694638, 0x885a42];
const FOOT_M = 3;                     // the plinth goes this far under the ground, so a slope shows no daylight

/** The colours of a house that are its walls, its roof and its trim: what the game may wash differently on the next house. */
export function washesOf(type) {
  const id = VILLAGE_HOMES.indexOf(type);
  return [
    [WALL[id], 0x669f9d, 0xa76237, 0xe1a167, 0xb16a3b, ...(id === 3 ? BRICKS : [])],
    [ROOF[id], 0x8c9aa4, 0x507a71, ...(id === 0 ? THATCH : id === 2 ? SHINGLES : [])],
    [TRIM[id]],
  ];
}

/** The parts of one house. type: 'khata' | 'timber' | 'log' | 'brick'. */
export function build(add, { type = 'khata' } = {}) {
  const id = VILLAGE_HOMES.indexOf(type);
  if (id < 0) throw new Error('no such village house: ' + type);
  // the model's own run of chance: the same bricks and bundles of straw every time
  let seed = 126 + id;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = a => a[id];
  const wall = pick(WALL), trim = pick(TRIM), roof = pick(ROOF);
  // what a part is, for the far view: the walls and roof planes are the body, window surrounds and doors open, panes glass
  const box = (x, y, z, w, h, d, c, tag) => add.box(x, y, z, w, h, d, c, tag || (c === GLASS ? 'glass' : 'fine'));
  const face = (c, ...points) => add.face(c, 'fine', ...points);
  const plane = (c, ...points) => add.face(c, 'body', ...points);
  const line = (a, b, r, c, round = false) => (round ? add.cyl(a[0], a[1], a[2], b[0], b[1], b[2], r, c, 'fine') : bar(add, a, b, r, c, 'fine'));
  const X = pick(HALF_X), Z = pick(HALF_Z), H = pick(WALL_H);
  const doorX = pick([1.4, 2.85, 0, 2.6]);
  box(0, -FOOT_M / 2, 0, 2 * X + 0.12, FOOT_M, 2 * Z + 0.12, STONE, 'body');
  box(0, 0.23, 0, 2 * X + 0.12, 0.46, 2 * Z + 0.12, STONE, 'body');
  box(0, (H + 0.4) / 2, 0, X * 2, H - 0.4, Z * 2, wall, 'body');
  if (id === 0) box(0, 0.34, 0, 10.15, 0.43, 5.26, 0x5097bc);
  for (const s of [-1, 1]) {
    if (id === 1) {
      for (let j = 0; j < 17; j++) {
        box(0, 0.49 + j * 0.175, s * Z, 2 * X, 0.157, 0.08, j % 3 ? wall : 0x669f9d);
        box(s * X, 0.49 + j * 0.175, 0, 0.08, 0.157, 2 * Z, wall);
      }
      for (const t of [-1, 1]) box(t * X, 1.9, s * Z, 0.17, 3, 0.17, WHITE);
    }
    if (id === 2) {
      for (let j = 0; j < 14; j++) {
        const y = 0.52 + j * 0.207;
        line([-X - 0.24, y, s * Z], [X + 0.24, y, s * Z], 0.123, j % 3 ? wall : 0xa76237, true);
        line([s * X, y, -Z - 0.26], [s * X, y, Z + 0.26], 0.123, wall, true);
        for (const t of [-1, 1]) line([X * t, y, s * (Z + 0.26)], [X * t, y, s * (Z + 0.28)], 0.102, 0xe1a167, true);
      }
    }
    if (id === 3) {
      // staggered pale brickwork with darker corner stones
      for (let j = 0; j < 22; j++) {
        const y = 0.475 + j * 0.14;
        for (let side = 0; side < 2; side++) {
          const L = side ? Z : X;
          for (let x = -L - (j % 2) * 0.2; x < L; x += 0.4) {
            const l = Math.max(-L, x), r = Math.min(L, x + 0.4), mid = (l + r) / 2;
            const c = Math.abs(mid) > L - 0.32 || j === 20 ? trim : BRICKS[Math.floor(rand() * 3)];
            if (side) box(s * X, y, mid, 0.045, 0.128, r - l - 0.013, c);
            else box(mid, y, s * Z, r - l - 0.013, 0.128, 0.045, c);
          }
        }
      }
    }
  }
  /** A window or a door at x along a wall: s which of the two, side: an end wall. */
  function opening(x, s = 1, side = false, door = false) {
    const w = door ? 1.02 : pick([0.95, 1.08, 1.02, 1.29]), y = door ? 1.49 : 1.79, h = door ? 2.15 : 1.38;
    function rect(dx, dy, d, a, b, c, col, tag) {
      const z = s * ((side ? X : Z) + 0.14 + d);
      if (side) box(z, y + dy, x + dx, c, b, a, col, tag);
      else box(x + dx, y + dy, z, a, b, c, col, tag);
    }
    rect(0, 0, -0.06, w + 0.22, h + 0.2, 0.19, trim, 'open');
    rect(0, 0, 0.05, w, h, 0.07, door ? DARK : GLASS, door ? 'open' : 'glass');
    if (door) {
      for (let i = -1; i <= 1; i++) rect(i * 0.3, 0, 0.095, 0.27, 2, 0.035, id === 0 ? 0x3e8592 : 0x875333);
      rect(0.35, -0.12, 0.15, 0.09, 0.09, 0.1, 0xffc455);
      return;
    }
    rect(0, 0.4, 0.095, w, 0.05, 0.04, WHITE);
    rect(0, 0, 0.096, 0.055, h, 0.04, WHITE);
    for (const a of [-1, 1]) {
      rect(a * (w / 2 - 0.025), 0, 0.095, 0.055, h, 0.04, WHITE);
      rect(0, (a * h) / 2, 0.09, w + 0.06, 0.065, 0.04, WHITE);
      if (id === 0 && !side) {
        // the khata's shutters
        rect(a * 0.75, 0, 0.02, 0.37, h + 0.12, 0.09, trim);
        for (const t of [-0.52, 0.52]) rect(a * 0.75, t, 0.075, 0.36, 0.055, 0.04, 0x85c8d3);
      }
    }
    rect(0, -h / 2 - 0.11, 0.11, w + 0.36, 0.09, 0.27, trim);
    rect(0, h / 2 + 0.13, 0.08, w + 0.37, 0.11, 0.19, trim);
    if (id === 1) for (let i = -3; i <= 3; i++) rect(i * 0.19, 0.91, 0.06, 0.12, 0.19 - Math.abs(i) * 0.04, 0.1, WHITE);
  }
  opening(doorX, 1, false, true);
  for (const x of pick([[-3.55, -1.2, 3.66], [-3, -0.98, 1.02], [-2.72, 2.72], [-3.48, -1.45, 0.45]])) opening(x);
  for (const x of [-2.9, 0, 2.9]) opening(x, -1);
  for (const s of [-1, 1]) for (const x of [-1.2, 1.2]) opening(x, s, true);
  // a hipped roof draws in to a short ridge; a gabled one keeps its whole length
  const A = X + EAVE_X, B = Z + EAVE_Z, R = pick(ROOF_RISE), hip = pick(HIP), ridge = H + R;
  for (const s of [-1, 1]) {
    if (!hip) {
      plane(wall, [s * X, H, -B], [s * X, ridge, 0], [s * X, H, B]);
      for (let i = -14; i <= 14; i++) {
        const z = i * 0.2, h = R * (1 - Math.abs(z) / B);
        box(s * (X + 0.03), H + h / 2, z, 0.075, h, 0.18, id === 1 ? wall : 0xb16a3b);
      }
      box(s * (X + 0.08), H + 0.78, 0, 0.14, 0.99, 0.87, trim);
      box(s * (X + 0.16), H + 0.78, 0, 0.04, 0.83, 0.72, GLASS);
      box(s * (X + 0.2), H + 0.78, 0, 0.05, 0.81, 0.05, WHITE);
      box(s * (X + 0.2), H + 0.78, 0, 0.05, 0.05, 0.73, WHITE);
    }
    for (let end = 0; end <= (hip ? 1 : 0); end++) {
      const point = (u, t, offset = 0) => {
        const y = H + t * R + offset;
        return end ? [s * (A - hip * t), y, u * B * (1 - t)] : [u * (A - hip * t), y, s * B * (1 - t)];
      };
      plane(roof, point(-1, 0), point(1, 0), point(1, 1), point(-1, 1));
      const thick = id === 0 ? 0.35 : 0.15;
      face(roof, point(-1, 0, -thick), point(1, 0, -thick), point(1, 0), point(-1, 0));
      line(point(-1, 0, -thick), point(1, 0, -thick), 0.091, id === 1 ? WHITE : DARK);
      if (id === 0 || id === 2) {
        // overlapping courses of straw bundles, or of split shingles
        const n = id === 0 ? 7 : 18;
        for (let j = 0; j < n; j++) {
          const t = j / n, k = Math.ceil((2 * (end ? B * (1 - t) : A - hip * t)) / (id === 0 ? 0.105 : 0.255));
          for (let i = 0; i < k; i++) {
            const u = (2 * i) / k - 1, b = (2 * (i + 1)) / k - 1, o = (id === 0 ? 0.108 : 0.047) + rand() * 0.022;
            const c = (id === 0 ? THATCH : SHINGLES)[Math.floor(rand() * 4)];
            face(c, point(u, t, o), point(b, t, o), point(b, t + 1 / n), point(u, t + 1 / n));
            face(roof, point(u, t), point(b, t), point(b, t, o), point(u, t, o));
          }
        }
      } else {
        // standing seams (the timber house), ribs (the brick one)
        for (let a = -(end ? B : A); a < (end ? B : A); a += id === 1 ? 0.165 : 0.48) {
          const t = hip ? Math.min(1, ((end ? B : A) - Math.abs(a)) / (end ? B : hip)) : 1;
          line(end ? [s * A, H, a] : [a, H, s * B], end ? [s * (A - hip * t), H + t * R, a] : [a, H + t * R, s * B * (1 - t)], 0.047, id === 1 ? 0x8c9aa4 : 0x507a71);
        }
      }
      if (!end) for (const a of [-1, 1]) line(point(a, 0, 0.04), point(a, 1, 0.04), 0.155, hip ? roof : trim);
    }
  }
  line([hip - A, ridge + 0.05, 0], [A - hip, ridge + 0.05, 0], id === 0 ? 0.2 : 0.11, roof, true);
  box(-1.87, ridge - 0.36, -0.74, 0.56, 2.05, 0.55, id === 0 ? WHITE : 0xa45439, 'body');
  box(-1.87, ridge + 0.68, -0.74, 0.72, 0.15, 0.72, DARK);
  box(-1.87, ridge + 0.82, -0.74, 0.56, 0.14, 0.55, STONE);
  // the porch, the veranda, the steps to the door
  const reach = pick(PORCH_REACH);
  for (let i = 0; i < 3; i++) box(doorX, 0.073 * (3 - i), Z + reach + 0.16 + i * 0.32, 1.65, 0.146 * (3 - i), 0.33, STONE);
  if (id) {
    const x = id === 2 ? 0 : doorX, w = pick([0, 2.12, 8.54, 3.75]);
    box(x, 0.26, Z + reach / 2, w, 0.45, reach, id === 2 ? DARK : STONE);
    for (const s of [-1, 1]) {
      line([x + (s * w) / 2, 3.23, Z], [x + (s * w) / 2, 2.81, Z + reach + 0.25], 0.14, DARK);
      for (let j = 0; j < (id === 2 ? 2 : 1); j++) {
        const a = x + s * (w / 2 - 0.1 - j * 3.11);
        box(a, 1.67, Z + reach - 0.09, 0.16, 2.55, 0.16, trim);
        if (id === 2) {
          line([a, 2.29, Z + reach - 0.09], [a + s * (j ? 1 : -1) * 0.62, 2.89, Z + reach - 0.09], 0.105, trim);
          box(s * 2.66, 1.28, Z + reach - 0.09, 3.1, 0.12, 0.14, trim);
          for (let k = 0; k < 16; k++) box(s * (1.22 + k * 0.19), 0.84, Z + reach - 0.09, 0.115, 0.8, 0.09, wall);
        }
      }
    }
    if (id === 3) {
      // the brick house's glazed porch
      box(x, 1.58, Z + reach / 2, w - 0.1, 2.35, reach, WHITE);
      for (const s of [-1, 1]) {
        box(x + s * (w / 2 - 0.025), 1.97, Z + reach / 2, 0.055, 1.36, reach - 0.25, GLASS);
        for (let j = 1; j <= 3; j++) box(x + (s * w) / 2, 1.97, Z + j * 0.4, 0.09, 1.4, 0.05, WHITE);
        for (let j = 0; j < 2; j++) box(x + s * (0.83 + j * 0.52), 1.97, Z + reach, 0.46, 1.36, 0.05, GLASS);
      }
      box(x, 1.55, Z + reach, 1.03, 2.19, 0.1, trim);
      box(x, 2, Z + reach + 0.07, 0.83, 1, 0.05, GLASS);
      box(x, 2.34, Z + reach + 0.12, w - 0.28, 0.06, 0.05, WHITE);
    }
    const e = w / 2 + 0.16, z = Z + reach + 0.25;
    face(roof, [x - e, 3.25, Z], [x + e, 3.25, Z], [x + e, 2.83, z], [x - e, 2.83, z]);
    box(x, 2.8, z, e * 2, 0.16, 0.12, id === 2 ? trim : roof);
  }
}
