// Shapes for the scenery, built in code: a small kit (flat faces, boxes, tubes, leafy blobs) and with it the trees
// and the town buildings that are drawn many times over. Every shape stands on y = 0 and is in metres, except the
// trees, which are one unit tall so that an instance's scale is the tree's height.
import { THREE } from './three.js';
import { makeRandom } from '../model/rng.js';

/** A colour as the terrain shader writes it: display values squared. */
export const lin = (r, g, b) => [r * r, g * g, b * b];
const scaled = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mixed = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const PLAIN = [0, 0, 0];       // vertex info: takes no instance colour, no wall palette, gives no light
export const TINTED = [1, 0, 0];      // takes the instance's colour (leaves, roofs)
const NO_UV = [-1, -1];

const T = (1 + Math.sqrt(5)) / 2;
const ICO_POINTS = [[-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0], [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T], [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1]]
  .map(p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
const ICO_FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
  3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

/** The unit ball as points and faces: 20 faces, or 80 with `fine`. */
function ball(fine) {
  if (!fine) return { points: ICO_POINTS, faces: ICO_FACES };
  const points = ICO_POINTS.slice();
  const faces = [];
  const middles = new Map();
  const middle = (a, b) => {
    const key = a < b ? a * 1000 + b : b * 1000 + a;
    if (middles.has(key)) return middles.get(key);
    const p = [points[a][0] + points[b][0], points[a][1] + points[b][1], points[a][2] + points[b][2]];
    const l = Math.hypot(p[0], p[1], p[2]);
    points.push([p[0] / l, p[1] / l, p[2] / l]);
    middles.set(key, points.length - 1);
    return points.length - 1;
  };
  for (let i = 0; i < ICO_FACES.length; i += 3) {
    const a = ICO_FACES[i], b = ICO_FACES[i + 1], c = ICO_FACES[i + 2];
    const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    faces.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { points, faces };
}
const BALLS = [ball(false), ball(true)];

/** A shape being built: add faces to it, then build() gives the geometry. `at(matrix)` places what follows. */
export function makeShape() {
  const position = [], normal = [], color = [], info = [], uv = [], index = [];
  const v = new THREE.Vector3();
  let matrix = null;

  function vertex(x, y, z, nx, ny, nz, c, i = PLAIN, u = -1, w = -1) {
    if (matrix) {
      v.set(x, y, z).applyMatrix4(matrix);
      position.push(v.x, v.y, v.z);
      v.set(nx, ny, nz).transformDirection(matrix);
      normal.push(v.x, v.y, v.z);
    } else {
      position.push(x, y, z);
      normal.push(nx, ny, nz);
    }
    color.push(c[0], c[1], c[2]);
    info.push(i[0], i[1], i[2]);
    uv.push(u, w);
    return position.length / 3 - 1;
  }
  /** A flat face of three or four corners, counter-clockwise seen from outside. uvs: one [u, v] per corner. */
  function face(points, c, i = PLAIN, uvs = null, bothSides = false) {
    const [a, b, d] = points;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const first = position.length / 3;
    points.forEach((p, k) => vertex(p[0], p[1], p[2], nx, ny, nz, Array.isArray(c[0]) ? c[k] : c, i, uvs ? uvs[k][0] : -1, uvs ? uvs[k][1] : -1));
    index.push(first, first + 1, first + 2);
    if (points.length === 4) index.push(first, first + 2, first + 3);
    if (bothSides) face(points.slice().reverse(), Array.isArray(c[0]) ? c.slice().reverse() : c, i, uvs ? uvs.slice().reverse() : null);
  }
  /**
   * A box. options: { top: colour of the lid, noTop, noBottom (default true), info, windows: [moduleM, storeyM]
   * puts window coordinates on the four walls, blankEnds: no windows on the two x ends }.
   */
  function box(x0, y0, z0, x1, y1, z1, c, options = {}) {
    const i = options.info || PLAIN;
    const win = options.windows;
    const wall = (a, b, length, blank) => {
      let uvs = null;
      if (win && !blank) {
        const columns = Math.max(1, Math.round(length / win[0]));
        uvs = [[0, y0 / win[1]], [columns, y0 / win[1]], [columns, y1 / win[1]], [0, y1 / win[1]]];
      } else if (win) {
        uvs = [NO_UV, NO_UV, NO_UV, NO_UV];
      }
      face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], c, i, uvs);
    };
    wall([x1, z1], [x1, z0], z1 - z0, options.blankEnds);
    wall([x0, z0], [x0, z1], z1 - z0, options.blankEnds);
    wall([x0, z1], [x1, z1], x1 - x0, false);
    wall([x1, z0], [x0, z0], x1 - x0, false);
    if (!options.noTop) face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], options.top || c, options.topInfo || i);
    if (options.noBottom === false) face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c, i);
  }
  /** An upright tube from y0 to y1, radius r0 at the foot and r1 at the top. options: { cap, info, colorTop }. */
  function tube(cx, cz, y0, y1, r0, r1, sides, c, options = {}) {
    const i = options.info || PLAIN;
    const top = options.colorTop || c;
    const first = position.length / 3;
    const lean = (r0 - r1) / Math.max(y1 - y0, 0.001);
    for (let s = 0; s <= sides; s++) {
      const a = s / sides * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      const l = Math.hypot(1, lean);
      vertex(cx + nx * r0, y0, cz + nz * r0, nx / l, lean / l, nz / l, c, i);
      vertex(cx + nx * r1, y1, cz + nz * r1, nx / l, lean / l, nz / l, top, i);
    }
    for (let s = 0; s < sides; s++) {
      const a = first + s * 2;
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    if (options.cap) {
      const centre = vertex(cx, y1, cz, 0, 1, 0, top, i);
      const ring = position.length / 3;
      for (let s = 0; s < sides; s++) {
        const a = s / sides * Math.PI * 2;
        vertex(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, top, i);
      }
      for (let s = 0; s < sides; s++) index.push(centre, ring + (s + 1) % sides, ring + s);
    }
  }
  /**
   * A lump of leaves: a ball with every point pushed in or out a little, light on top and dark underneath so it
   * reads as a volume even with no shadow on it. radii: [x, y, z]; jag: how uneven (0..0.4).
   */
  function blob(cx, cy, cz, radii, jag, topColor, underColor, random, options = {}) {
    const { points, faces } = BALLS[options.fine ? 1 : 0];
    const i = options.info || TINTED;
    const turn = random() * Math.PI * 2;
    const cosT = Math.cos(turn), sinT = Math.sin(turn);
    const first = position.length / 3;
    for (const p of points) {
      const px = p[0] * cosT - p[2] * sinT, pz = p[0] * sinT + p[2] * cosT, py = p[1];
      const r = 1 + (random() - 0.5) * 2 * jag;
      // the normal leans upward: tops catch the sky, undersides stay dark
      const nx = px / radii[0], ny = py / radii[1] + 0.35 / radii[1], nz = pz / radii[2];
      const l = Math.hypot(nx, ny, nz);
      const shade = Math.min(1, Math.max(0, (py + 0.75) / 1.5));
      const c = scaled(mixed(underColor, topColor, shade * shade * (3 - 2 * shade)), 0.90 + 0.20 * random());
      vertex(cx + px * radii[0] * r, cy + py * radii[1] * r, cz + pz * radii[2] * r, nx / l, ny / l, nz / l, c, i);
    }
    for (const f of faces) index.push(first + f);
  }
  function at(m) {
    matrix = m;
  }
  function tri(a, b, c) {
    index.push(a, b, c);
  }
  /**
   * A round bar from point a to point b (any direction), radius r0 at a and r1 at b: wheels, tanks, pipes, legs.
   * options: { capA, capB, info, colorB }.
   */
  function drum(a, b, r0, r1, sides, c, options = {}) {
    const i = options.info || PLAIN;
    const cb = options.colorB || c;
    let ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
    const length = Math.hypot(ax, ay, az) || 1;
    ax /= length; ay /= length; az /= length;
    // two directions square to the bar and to each other
    let ux = -az, uy = 0, uz = ax;
    if (Math.abs(ay) > 0.9) { ux = 1 - ax * ax; uy = -ax * ay; uz = -ax * az; }
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul; uy /= ul; uz /= ul;
    const wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    const first = position.length / 3;
    for (let s = 0; s <= sides; s++) {
      const t = s / sides * Math.PI * 2;
      const nx = ux * Math.cos(t) + wx * Math.sin(t), ny = uy * Math.cos(t) + wy * Math.sin(t), nz = uz * Math.cos(t) + wz * Math.sin(t);
      vertex(a[0] + nx * r0, a[1] + ny * r0, a[2] + nz * r0, nx, ny, nz, c, i);
      vertex(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nx, ny, nz, cb, i);
    }
    for (let s = 0; s < sides; s++) {
      const k = first + s * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    const cap = (p, r, sign, colour) => {
      const centre = vertex(p[0], p[1], p[2], ax * sign, ay * sign, az * sign, colour, i);
      const ring = position.length / 3;
      for (let s = 0; s < sides; s++) {
        const t = s / sides * Math.PI * 2;
        vertex(p[0] + (ux * Math.cos(t) + wx * Math.sin(t)) * r, p[1] + (uy * Math.cos(t) + wy * Math.sin(t)) * r, p[2] + (uz * Math.cos(t) + wz * Math.sin(t)) * r, ax * sign, ay * sign, az * sign, colour, i);
      }
      for (let s = 0; s < sides; s++) {
        if (sign > 0) index.push(centre, ring + s, ring + (s + 1) % sides); else index.push(centre, ring + (s + 1) % sides, ring + s);
      }
    };
    if (options.capA) cap(a, r0, -1, c);
    if (options.capB) cap(b, r1, 1, cb);
  }
  function build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normal), 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(color), 3));
    geometry.setAttribute('aInfo', new THREE.BufferAttribute(new Float32Array(info), 3));
    geometry.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(new THREE.BufferAttribute(position.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
    geometry.computeBoundingSphere();
    geometry.userData.triangles = index.length / 3;
    return geometry;
  }
  return { vertex, face, box, tube, drum, blob, tri, at, build, triangles: () => index.length / 3 };
}

// ---- trees -------------------------------------------------------------------------------------------------------

export const TREE = { poplar: 0, acacia: 1, oak: 2, pine: 3 };
/** What an instance's colour should average for each kind: the far form has no colour of its own. */
export const TREE_FAR_COLOR = [lin(0.25, 0.37, 0.16), lin(0.33, 0.42, 0.19), lin(0.23, 0.35, 0.15), lin(0.17, 0.30, 0.18)];
/** Half the crown's width as a share of the height: how wide the far form is drawn. */
export const TREE_HALF_WIDTH = [0.13, 0.33, 0.37, 0.25];

const BARK = lin(0.34, 0.29, 0.24);
const PINE_BARK = lin(0.52, 0.33, 0.22);
// each kind: the trunk [top y, foot radius, top radius, lean x], then crown lumps [x, y, z, rx, ry, rz]
const TREE_PLANS = [
  { // Lombardy poplar: the tall spindle that lines every road and field in the south
    trunk: [0.22, 0.020, 0.014, 0], bark: BARK, top: lin(0.33, 0.47, 0.20), under: lin(0.13, 0.22, 0.10), jag: 0.20,
    lumps: [[0, 0.36, 0.01, 0.115, 0.24, 0.115], [0.01, 0.60, 0, 0.100, 0.26, 0.100], [0, 0.82, -0.01, 0.065, 0.19, 0.065]],
  },
  { // robinia (white acacia): what the shelterbelts are planted with; an open, uneven crown on a bare stem
    trunk: [0.50, 0.024, 0.014, 0.05], bark: BARK, top: lin(0.44, 0.53, 0.24), under: lin(0.17, 0.24, 0.11), jag: 0.30,
    lumps: [[-0.10, 0.62, 0.05, 0.22, 0.15, 0.20], [0.13, 0.70, -0.07, 0.21, 0.16, 0.22], [0.02, 0.85, 0.04, 0.18, 0.15, 0.17]],
  },
  { // oak, ash, maple: a round head
    trunk: [0.38, 0.032, 0.020, 0], bark: BARK, top: lin(0.31, 0.45, 0.19), under: lin(0.11, 0.19, 0.09), jag: 0.26,
    lumps: [[0, 0.64, 0, 0.33, 0.33, 0.33], [0.19, 0.50, 0.10, 0.21, 0.17, 0.21], [-0.17, 0.54, -0.13, 0.22, 0.18, 0.20]],
  },
  { // pine of the sand plantations: a red stem with a flat dark crown at the top
    trunk: [0.72, 0.024, 0.014, 0.03], bark: PINE_BARK, top: lin(0.22, 0.38, 0.22), under: lin(0.08, 0.16, 0.10), jag: 0.24,
    lumps: [[0.02, 0.76, 0, 0.25, 0.15, 0.25], [0.04, 0.90, -0.02, 0.16, 0.10, 0.16]],
  },
];

/** One kind of tree, a unit tall. `fine` rounds the crowns off for the trees right under the helicopter. */
export function treeGeometry(kind, fine) {
  const plan = TREE_PLANS[kind];
  const random = makeRandom(101 + kind * 17);
  const shape = makeShape();
  const [trunkTop, r0, r1, lean] = plan.trunk;
  const sides = fine ? 6 : 4;
  shape.tube(0, 0, 0, trunkTop, r0, r0 * 0.8, sides, scaled(plan.bark, 0.75), { colorTop: plan.bark });
  if (lean || fine) shape.tube(lean, 0, trunkTop, trunkTop + 0.14, r0 * 0.8, r1, sides, plan.bark);
  for (const l of plan.lumps) {
    // lower lumps sit in the shade of the ones above
    const depth = 0.80 + 0.20 * Math.min(1, l[1] / 0.8);
    shape.blob(l[0] + lean, l[1], l[2], [l[3], l[4], l[5]], plan.jag, scaled(plan.top, depth), scaled(plan.under, depth), random, { fine });
  }
  return shape.build();
}

/** A tree from far away: one stretched eight-sided crown, no trunk. x and z scale is the crown's half width. */
export function farTreeGeometry() {
  const shape = makeShape();
  const white = [1.25, 1.25, 1.25], middle = [0.80, 0.80, 0.80], dark = [0.42, 0.42, 0.42];
  const top = shape.vertex(0, 1, 0, 0, 1, 0, white, TINTED);
  const foot = shape.vertex(0, 0.08, 0, 0, -1, 0, dark, TINTED);
  const ring = [];
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2 + 0.6;
    ring.push(shape.vertex(Math.cos(a), 0.50, Math.sin(a), Math.cos(a) * 0.85, 0.5, Math.sin(a) * 0.85, middle, TINTED));
  }
  const geometry = shape.build();
  const index = [];
  for (let s = 0; s < 4; s++) {
    const a = ring[s], b = ring[(s + 1) % 4];
    index.push(top, b, a, foot, a, b);
  }
  geometry.setIndex(index);
  geometry.userData.triangles = 8;
  return geometry;
}

// ---- town buildings ----------------------------------------------------------------------------------------------

export const BUILDING = { gable: 0, wing: 1, hip: 2, townhouse: 3, slab: 4, tower: 5 };
export const STOREY_M = 2.9;
export const SLAB_STOREYS = 9, TOWER_STOREYS = 14, TOWNHOUSE_STOREYS = 4;
export const SLAB_LENGTH_M = 44;
const FOOT_M = -3;                    // walls go this far under the floor so a slope never shows daylight under them
const WALL = [1, 1, 1];
const WALL_INFO = [0, 1, 0];          // walls take the palette: each house its own wash
const ROOF = [1, 1, 1];
const BRICK = lin(0.45, 0.27, 0.22);
const HOUSE_WINDOWS = [2.4, STOREY_M];

function gableRoof(shape, x0, x1, halfZ, eaveY, ridgeY, over) {
  const e = halfZ + over;
  const dropY = eaveY - (ridgeY - eaveY) * over / halfZ;
  shape.face([[x0 - over, dropY, e], [x1 + over, dropY, e], [x1 + over, ridgeY, 0], [x0 - over, ridgeY, 0]], ROOF, TINTED);
  shape.face([[x1 + over, dropY, -e], [x0 - over, dropY, -e], [x0 - over, ridgeY, 0], [x1 + over, ridgeY, 0]], ROOF, TINTED);
  // the two end walls up to the ridge
  shape.face([[x1, eaveY, halfZ], [x1, eaveY, -halfZ], [x1, ridgeY, 0]], WALL, WALL_INFO, [NO_UV, NO_UV, NO_UV]);
  shape.face([[x0, eaveY, -halfZ], [x0, eaveY, halfZ], [x0, ridgeY, 0]], WALL, WALL_INFO, [NO_UV, NO_UV, NO_UV]);
}

function shed(shape, x, z) {
  shape.box(x - 1.8, FOOT_M, z - 1.5, x + 1.8, 2.1, z + 1.5, scaled(WALL, 0.8), { info: WALL_INFO, noTop: true });
  shape.face([[x - 2.1, 2.0, z + 1.8], [x + 2.1, 2.0, z + 1.8], [x + 2.1, 2.7, z - 1.8], [x - 2.1, 2.7, z - 1.8]], lin(0.42, 0.43, 0.45));
  shape.face([[x + 1.8, 2.1, z - 1.5], [x - 1.8, 2.1, z - 1.5], [x - 1.8, 2.7, z - 1.5], [x + 1.8, 2.7, z - 1.5]], scaled(WALL, 0.8), WALL_INFO);
}

function gableHouse() {
  const shape = makeShape();
  shape.box(-5, FOOT_M, -3.5, 5, 2.9, 3.5, WALL, { info: WALL_INFO, noTop: true, windows: HOUSE_WINDOWS });
  gableRoof(shape, -5, 5, 3.5, 2.9, 5.1, 0.5);
  shape.box(1.6, 4.0, 0.5, 2.3, 5.9, 1.2, BRICK);
  return shape.build();
}

function wingHouse() {
  const shape = makeShape();
  shape.box(-4.6, FOOT_M, -3.3, 4.6, 2.9, 3.3, WALL, { info: WALL_INFO, noTop: true, windows: HOUSE_WINDOWS });
  gableRoof(shape, -4.6, 4.6, 3.3, 2.9, 5.0, 0.5);
  // a wing toward the yard, its ridge running into the main roof
  shape.box(-4.4, FOOT_M, 3.3, -0.4, 2.7, 6.6, WALL, { info: WALL_INFO, noTop: true, windows: HOUSE_WINDOWS });
  shape.face([[-4.8, 2.4, 7.0], [-2.4, 4.3, 7.0], [-2.4, 4.3, 1.0], [-4.8, 2.4, 1.0]], ROOF, TINTED);
  shape.face([[-2.4, 4.3, 7.0], [0.0, 2.4, 7.0], [0.0, 2.4, 1.0], [-2.4, 4.3, 1.0]], ROOF, TINTED);
  shape.face([[-4.4, 2.7, 6.6], [-0.4, 2.7, 6.6], [-2.4, 4.3, 6.6]], WALL, WALL_INFO, [NO_UV, NO_UV, NO_UV]);
  shape.box(-2.6, 4.0, -1.4, -1.9, 5.8, -0.7, BRICK);
  shed(shape, 6.0, 6.0);
  return shape.build();
}

function hipRoof(shape, halfX, halfZ, eaveY, ridgeY, ridgeHalf, over) {
  const ex = halfX + over, ez = halfZ + over;
  shape.face([[-ex, eaveY, ez], [ex, eaveY, ez], [ridgeHalf, ridgeY, 0], [-ridgeHalf, ridgeY, 0]], ROOF, TINTED);
  shape.face([[ex, eaveY, -ez], [-ex, eaveY, -ez], [-ridgeHalf, ridgeY, 0], [ridgeHalf, ridgeY, 0]], ROOF, TINTED);
  shape.face([[ex, eaveY, ez], [ex, eaveY, -ez], [ridgeHalf, ridgeY, 0]], ROOF, TINTED);
  shape.face([[-ex, eaveY, -ez], [-ex, eaveY, ez], [-ridgeHalf, ridgeY, 0]], ROOF, TINTED);
}

function hipHouse() {
  const shape = makeShape();
  shape.box(-4.6, FOOT_M, -3.9, 4.6, 2.9, 3.9, WALL, { info: WALL_INFO, noTop: true, windows: HOUSE_WINDOWS });
  hipRoof(shape, 4.6, 3.9, 2.8, 5.2, 1.4, 0.5);
  shape.box(-0.4, 4.4, -1.6, 0.3, 5.9, -0.9, BRICK);
  shed(shape, -6.2, -6.0);
  return shape.build();
}

/** A two- to four-storey house of an old town centre: plastered walls, a low hipped roof in the plot's colour. */
function townhouse() {
  const shape = makeShape();
  const top = TOWNHOUSE_STOREYS * STOREY_M;
  shape.box(-6.4, FOOT_M, -4.6, 6.4, top, 4.6, scaled(WALL, 0.92), { info: [0, 0.8, 0], noTop: true, windows: [2.1, STOREY_M] });
  shape.box(-6.7, top, -4.9, 6.7, top + 0.4, 4.9, scaled(WALL, 0.8), { info: [0, 0.8, 0] });
  hipRoof(shape, 6.4, 4.6, top + 0.4, top + 2.4, 3.2, 0.2);
  return shape.build();
}

const PANEL = lin(0.74, 0.72, 0.68);
const TAR = lin(0.26, 0.26, 0.27);

/** A nine-storey slab of flats: the long panel block of every Soviet housing estate. Sunk in the ground for fewer storeys. */
function slab() {
  const shape = makeShape();
  const top = SLAB_STOREYS * STOREY_M;
  const halfX = SLAB_LENGTH_M / 2;
  shape.box(-halfX, FOOT_M, -5.8, halfX, top + 0.6, 5.8, PANEL, { info: [0, 0.3, 0], top: TAR, topInfo: PLAIN, windows: [3.1, STOREY_M], blankEnds: true });
  // lift motor rooms on the roof
  shape.box(-halfX + 8, top + 0.6, -2, -halfX + 12, top + 3.2, 2, scaled(PANEL, 0.8), { top: TAR });
  shape.box(halfX - 12, top + 0.6, -2, halfX - 8, top + 3.2, 2, scaled(PANEL, 0.8), { top: TAR });
  return shape.build();
}

/** A point block: fourteen storeys on a square plan. */
function tower() {
  const shape = makeShape();
  const top = TOWER_STOREYS * STOREY_M;
  shape.box(-8.5, FOOT_M, -8.5, 8.5, top + 0.6, 8.5, scaled(PANEL, 1.05), { info: [0, 0.25, 0], top: TAR, topInfo: PLAIN, windows: [2.8, STOREY_M] });
  shape.box(-3, top + 0.6, -3, 3, top + 3.6, 3, scaled(PANEL, 0.8), { top: TAR });
  return shape.build();
}

/** The town buildings in the order of BUILDING. */
export function buildingGeometries() {
  return [gableHouse(), wingHouse(), hipHouse(), townhouse(), slab(), tower()];
}

/** The roof colour the terrain shader paints on a plot whose second hash byte is `g`: terracotta, pale grey or dark. */
export function roofColor(g, out) {
  const c = g >= 0.8 ? ROOF_DARK : g >= 0.45 ? ROOF_GREY : ROOF_TERRACOTTA;
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  return out;
}
const ROOF_TERRACOTTA = lin(0.62, 0.34, 0.26), ROOF_GREY = lin(0.70, 0.69, 0.66), ROOF_DARK = lin(0.33, 0.34, 0.37);
