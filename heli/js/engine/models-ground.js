// The enemy on the ground and on the water that models-units.js does not have: soldiers, armour, guns and boats. Each stands on its
// origin (the ground or the waterline) facing -z, real size, in Russian dark green with dust low down.
// A unit's outline is what tells it from the others two kilometres off, so each has its own.
import { THREE } from './three.js';
import { TAU, lin, hull, spin, slab, box, tube, post, ball, rod, plate, move, turn, stretch, plain, flat, part } from './models-kit.js';
import { mats, worn } from './models-paint.js';

const GREEN = lin(0x525a3d), DUST = lin(0x7c7256), RUBBER = lin(0x161616), TRACK = lin(0x24211d);
const STEEL = lin(0x4a4d4c), DARK = lin(0x1b1c1c), EARTH = lin(0x5f4f38), EARTH_DRY = lin(0x86765a), SANDBAG = lin(0x94885f);
const CRATE = lin(0x4c5535), SKIN = lin(0xb08a6a), CLOTH = lin(0x4b5136), BOAT_GREY = lin(0x2d3032), COLLAR = lin(0x1f2123), GLASS = [0.02, 0.028, 0.036];

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A paint that gathers dust toward the ground: full dust at the tracks, clean by `top` metres up. */
const dusty = (colour, top = 1.6, most = 0.6) => p => mix(colour, DUST, most * Math.max(0, 1 - p.y / top));
const green = (geometry, tone = 1) => worn(geometry, dusty([GREEN[0] * tone, GREEN[1] * tone, GREEN[2] * tone]));
const steel = geometry => worn(geometry, STEEL);
const dark = geometry => plain(geometry, DARK);
const glassy = geometry => plain(geometry, (p, n) => { const up = Math.max(0, n.y * 0.7 + 0.3); return [GLASS[0] + 0.04 * up, GLASS[1] + 0.06 * up, GLASS[2] + 0.08 * up]; });

/** A road wheel on an axle along x, centre at (x, y, z): a black tyre round a painted hub. */
function roadWheel(radius, width, x, y, z, hub = GREEN, sides = 10) {
  const w = width / 2, r = radius;
  const geometry = turn(spin([[-w, 0], [-w, r * 0.58], [-w, r], [w, r], [w, r * 0.58], [w, 0]], sides, 50), 0, Math.PI / 2, 0);
  flat(geometry, p => (Math.hypot(p.y, p.z) < r * 0.55 ? mix(hub, DUST, 0.45) : RUBBER));
  return move(geometry, x, y, z);
}
function wheels(shapes, radius, width, track, axles, hub) {
  for (const z of axles) for (const side of [-1, 1]) shapes.push(roadWheel(radius, width, side * track / 2, radius, z, hub));
}
/** The outline of a track belt seen from the side: flat underneath, round at both ends, `h` high. */
function belt(front, back, h) {
  const end = [[0.8, 0], [0.28, h * 0.22], [0.04, h * 0.5], [0.0, h * 0.68], [0.1, h * 0.9], [0.32, h]];
  return [...end.map(([z, y]) => [front + z, y]), ...end.slice().reverse().map(([z, y]) => [back - z, y])];
}
/** Two headlamps on the front of a vehicle. */
function headlamps(shapes, x, y, z) {
  for (const side of [-1, 1]) shapes.push(plain(move(tube(0.1, 0.1, 0.08, 8), side * x, y, z), (p) => (p.z < z ? [0.55, 0.55, 0.5] : DARK)));
}
/** A pair of tracks: a belt each side with its road wheels showing. `profile` is the belt's outline [[z, y], ...]. */
function tracks(shapes, profile, width, track, wheelRadius, axles) {
  for (const side of [-1, 1]) {
    shapes.push(worn(move(slab(profile, width), side * track / 2, 0, 0), dusty(TRACK, 1.0, 0.5)));
    for (const z of axles) shapes.push(roadWheel(wheelRadius, 0.12, side * (track / 2 + width / 2 + 0.02), wheelRadius + 0.02, z, GREEN, 8));
  }
}

/** Finishes a unit: the merged body, the glass if it has any, and where its weapon and its heat are. */
function unit(shapes, glass, info = {}) {
  const group = new THREE.Group();
  group.add(part(shapes, mats.worn, 'body'));
  if (glass && glass.length) group.add(part(glass, mats.glass, 'glass'));
  group.userData.info = { pylons: [], exhausts: [], lights: [], ...info };
  return group;
}

/* ---------- trucks ---------- */

const TRUCK_WHEEL_R = 0.58, TRUCK_TRACK = 2.05, FRAME_Y = 1.05, BED_Y = FRAME_Y + 0.29;
/**
 * A lorry's front half and chassis (Ural: a long bonnet ahead of the cab), `length` long, centred on the origin.
 * Returns where the cab ends and the tail is.
 */
function lorry(shapes, glass, length, axles) {
  const front = -length / 2, back = length / 2;
  shapes.push(worn(move(box(1.0, 0.28, length - 0.5), 0, FRAME_Y - 0.1, 0.1), dusty(DARK, 1.4, 0.7)));
  wheels(shapes, TRUCK_WHEEL_R, 0.4, TRUCK_TRACK, axles, GREEN);
  shapes.push(steel(move(box(2.4, 0.22, 0.14), 0, 0.82, front + 0.05)));
  headlamps(shapes, 0.95, 1.1, front + 0.06);
  for (const side of [-1, 1]) shapes.push(dark(move(box(0.05, 0.3, 0.45), side * 1.0, 0.85, back - 0.3)));   // mud flaps
  shapes.push(green(move(slab([[0, FRAME_Y], [0, 1.78], [0.12, 1.9], [1.55, 1.98], [1.55, FRAME_Y]], 1.5), 0, 0, front + 0.1)));
  for (const side of [-1, 1]) shapes.push(green(move(slab([[0, 1.2], [0.3, 1.42], [1.3, 1.42], [1.5, 1.2]], 0.42), side * 1.0, 0, front + 0.1), 0.85));
  shapes.push(dark(move(box(1.1, 0.5, 0.03), 0, 1.5, front + 0.09)));
  shapes.push(green(move(slab([[0, FRAME_Y], [0, 1.95], [0.32, 2.72], [1.55, 2.76], [1.6, FRAME_Y]], 2.34), 0, 0, front + 1.62)));
  glass.push(glassy(plate([[1.05, 2.02, front + 1.6], [-1.05, 2.02, front + 1.6], [-1.05, 2.64, front + 1.87], [1.05, 2.64, front + 1.87]])));
  for (const side of [-1, 1]) glass.push(glassy(plate([[side * 1.185, 2.05, front + 2.1], [side * 1.185, 2.05, front + 3.0], [side * 1.185, 2.6, front + 3.0], [side * 1.185, 2.6, front + 2.25]])));
  const cabEnd = front + 3.3;
  shapes.push(steel(move(tube(0.3, 0.3, 1.0, 8), 1.05, 0.95, cabEnd + 0.9)));
  return { cabEnd, back };
}
function flatbed(shapes, from, to, sides = 0.45) {
  const length = to - from, mid = (from + to) / 2;
  shapes.push(green(move(box(2.44, 0.14, length), 0, FRAME_Y + 0.22, mid)));
  if (!sides) return;
  for (const side of [-1, 1]) shapes.push(green(move(box(0.06, sides, length), side * 1.2, BED_Y + sides / 2, mid), 0.9));
  shapes.push(green(move(box(2.44, sides, 0.06), 0, BED_Y + sides / 2, to - 0.03), 0.9));
  shapes.push(green(move(box(2.44, sides, 0.06), 0, BED_Y + sides / 2, from + 0.03), 0.9));
}

function buildZu23() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 7.4, [-2.45, 1.3, 2.7]);
  flatbed(shapes, cabEnd + 0.1, back, 0.2);
  // the twin gun on its turntable, barrels up and to the rear, a drum of shells each side and the layer's seat
  const z = (cabEnd + back) / 2 + 0.3, y = BED_Y + 0.07;
  shapes.push(steel(move(post(0.75, 0.85, 0.16, 10), 0, y + 0.08, z)));
  shapes.push(green(move(box(0.7, 0.6, 1.1), 0, y + 0.55, z)));
  const ELEVATION_RAD = 0.6, LENGTH_M = 2.3;
  const tip = [0, Math.sin(ELEVATION_RAD) * LENGTH_M, Math.cos(ELEVATION_RAD) * LENGTH_M];
  for (const side of [-1, 1]) {
    shapes.push(dark(rod([side * 0.16, y + 0.8, z + 0.2], [side * 0.16, y + 0.8 + tip[1], z + 0.2 + tip[2]], 0.035, 6)));
    shapes.push(dark(rod([side * 0.16, y + 0.8 + tip[1] * 0.88, z + 0.2 + tip[2] * 0.88], [side * 0.16, y + 0.8 + tip[1], z + 0.2 + tip[2]], 0.06, 6)));
    shapes.push(green(move(box(0.34, 0.45, 0.55), side * 0.6, y + 0.6, z + 0.05), 0.8));
  }
  shapes.push(steel(move(box(0.4, 0.08, 0.4), 0, y + 0.5, z - 0.85)));
  return unit(shapes, glass, { muzzle: [0, y + 0.8 + tip[1], z + 0.2 + tip[2]], exhausts: [[0.9, 1.0, -1.0]] });
}

/* ---------- soldiers ---------- */

/** A figure about 1.75 m tall at (x, z), turned by `facing`; `aim` raises a launcher tube on the shoulder. */
function soldier(shapes, x, z, facing, aim = null, seated = false) {
  const bits = [];
  const hip = seated ? 0.45 : 0.9;
  if (seated) for (const side of [-1, 1]) bits.push(plain(move(box(0.15, 0.15, 0.5), side * 0.11, hip, -0.2), CLOTH));
  else for (const side of [-1, 1]) bits.push(plain(move(box(0.15, hip, 0.17), side * 0.11, hip / 2, 0), CLOTH));
  bits.push(plain(move(box(0.44, 0.58, 0.25), 0, hip + 0.29, 0), mix(CLOTH, DARK, 0.25)));
  bits.push(plain(move(ball(0.105, 7, 5), 0, hip + 0.7, 0), SKIN));
  bits.push(plain(move(stretch(ball(0.13, 7, 4), 1, 0.75, 1.1), 0, hip + 0.76, 0), mix(CLOTH, DARK, 0.4)));
  for (const side of [-1, 1]) bits.push(plain(rod([side * 0.27, hip + 0.52, 0], [side * 0.24, hip + 0.1, aim == null ? -0.08 : -0.3], 0.055, 5), CLOTH));
  if (aim != null) {
    const back = [0.2, hip + 0.52 - Math.sin(aim) * 0.6, 0.6 * Math.cos(aim)], front = [0.2, hip + 0.52 + Math.sin(aim) * 1.0, -Math.cos(aim)];
    bits.push(plain(rod(back, front, 0.05, 6), lin(0x39412c)));
    bits.push(plain(rod([0.2, front[1] - 0.12, front[2] + 0.14], front, 0.075, 6), DARK));
  }
  for (const bit of bits) shapes.push(move(turn(bit, 0, facing, 0), x, 0, z));
}

function buildManpads() {
  const shapes = [];
  // a ring of sandbags, two courses high, open at the back
  const RING_M = 1.55;
  for (let course = 0; course < 2; course++) for (let k = 0; k < 11; k++) {
    const angle = (k + course * 0.5) / 13 * TAU + 0.6;
    const bag = stretch(ball(0.3, 6, 4), 1.25, 0.42, 0.75);
    shapes.push(worn(move(turn(bag, 0, -angle, 0), Math.sin(angle) * RING_M, 0.13 + course * 0.24, Math.cos(angle) * RING_M), mix(SANDBAG, DUST, (k * 7 % 5) / 8)));
  }
  const AIM_RAD = 0.5;
  soldier(shapes, -0.2, -0.3, 0, AIM_RAD);
  soldier(shapes, 0.65, 0.35, 0.5);
  shapes.push(plain(move(box(0.35, 0.3, 1.7), -0.8, 0.15, 0.5), CRATE));
  return unit(shapes, null, { muzzle: [0, 0.9 + 0.52 + Math.sin(AIM_RAD), -0.3 - Math.cos(AIM_RAD)] });
}

/* ---------- armour ---------- */

function buildBtr() {
  const shapes = [], glass = [];
  // a boat-shaped hull on eight wheels: sharp bow, flat sloping sides, a low roof
  shapes.push(green(slab([[-3.82, 1.35], [-3.1, 1.95], [3.5, 1.95], [3.82, 1.6], [3.82, 1.0], [3.3, 0.6], [-3.0, 0.6], [-3.7, 1.0]], 2.5)));
  shapes.push(green(slab([[-2.9, 1.95], [-2.2, 2.32], [3.2, 2.32], [3.55, 1.95]], 2.0)));
  wheels(shapes, 0.56, 0.36, 2.55, [-2.75, -1.35, 0.55, 1.95], GREEN);
  for (const side of [-1, 1]) glass.push(glassy(plate([[side * 0.85, 2.03, -2.78], [side * 0.3, 2.03, -2.78], [side * 0.3, 2.26, -2.34], [side * 0.85, 2.26, -2.34]])));
  // lamps, side doors between the axles, periscopes and hatches on the roof
  headlamps(shapes, 0.95, 1.72, -3.42);
  for (const side of [-1, 1]) {
    shapes.push(green(move(box(0.05, 0.9, 0.8), side * 1.26, 1.45, -0.4), 0.72));
    shapes.push(green(move(post(0.3, 0.3, 0.07, 8), side * 0.5, 2.34, 1.0), 0.8));
  }
  shapes.push(dark(move(box(1.5, 0.03, 0.8), 0, 2.33, 2.4)));
  // the small turret with its 30 mm gun
  shapes.push(green(move(post(0.6, 0.85, 0.5, 10), 0, 2.56, -0.9)));
  shapes.push(dark(rod([0.15, 2.6, -1.4], [0.15, 2.8, -3.9], 0.05, 6)));
  shapes.push(steel(move(box(0.3, 0.3, 0.5), -0.4, 2.9, -0.9)));
  // the exhaust boxes along the rear deck
  for (const side of [-1, 1]) shapes.push(steel(move(box(0.25, 0.3, 1.4), side * 1.15, 2.1, 2.6)));
  return unit(shapes, glass, { muzzle: [0.15, 2.8, -3.9], exhausts: [[1.15, 2.2, 3.2]] });
}

function buildTank() {
  const shapes = [];
  // T-72: a low hull, the tracks half hidden by skirts, the round turret and a very long gun
  shapes.push(green(slab([[-3.45, 1.0], [-2.55, 1.42], [3.3, 1.42], [3.45, 1.2], [3.45, 0.8], [3.0, 0.5], [-2.9, 0.5]], 2.2)));
  tracks(shapes, belt(-3.42, 3.45, 1.0), 0.58, 2.8, 0.38, [-2.6, -1.6, -0.6, 0.4, 1.4, 2.4]);
  for (const side of [-1, 1]) {
    shapes.push(green(move(box(0.7, 0.07, 6.6), side * 1.42, 1.42, 0), 0.9));
    shapes.push(worn(move(box(0.05, 0.5, 5.6), side * 1.73, 1.15, 0.2), dusty(mix(GREEN, DARK, 0.3), 1.6, 0.7)));
  }
  const turretZ = -0.35;
  headlamps(shapes, 0.85, 1.28, -2.95);
  shapes.push(dark(move(box(1.7, 0.03, 0.9), 0, 1.435, 2.5)));
  // blocks of reactive armour on the glacis and round the front of the turret
  for (let i = 0; i < 4; i++) shapes.push(green(move(turn(box(0.46, 0.09, 0.5), 0.44, 0, 0), -0.78 + i * 0.52, 1.24, -3.02), 0.82));
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const angle = side * (0.42 + i * 0.36);
    shapes.push(green(move(turn(box(0.42, 0.3, 0.14), 0.35, -angle, 0), Math.sin(angle) * 1.4, 1.72, turretZ - Math.cos(angle) * 1.52), 0.82));
  }
  const dome = turn(spin([[0, 1.38], [0.22, 1.36], [0.52, 1.05], [0.72, 0.5], [0.78, 0]], 14, 50), -Math.PI / 2, 0, 0);
  shapes.push(green(move(stretch(dome, 1, 1, 1.12), 0, 1.42, turretZ)));
  const gunFrom = [0, 1.85, turretZ - 1.3], gunTo = [0, 1.98, turretZ - 6.1];
  shapes.push(green(rod(gunFrom, gunTo, 0.085, 8)));
  shapes.push(green(rod([0, 1.91, turretZ - 3.3], [0, 1.935, turretZ - 4.2], 0.13, 8)));
  shapes.push(green(move(box(0.7, 0.5, 0.7), 0, 1.85, turretZ - 1.25), 0.9));
  // the commander's cupola with its machine gun, the searchlight, and the stowage round the back of the turret
  shapes.push(green(move(post(0.32, 0.36, 0.22, 8), 0.55, 2.25, turretZ + 0.1)));
  shapes.push(dark(rod([0.55, 2.5, turretZ + 0.4], [0.55, 2.62, turretZ - 1.0], 0.03, 5)));
  shapes.push(steel(move(box(0.36, 0.3, 0.2), 0.75, 1.95, turretZ - 1.2)));
  shapes.push(green(move(box(1.5, 0.35, 0.45), 0, 1.85, turretZ + 1.45), 0.85));
  // two fuel drums and the unditching log across the tail
  for (const side of [-1, 1]) shapes.push(green(move(turn(tube(0.29, 0.29, 0.95, 8), 0, Math.PI / 2, 0), side * 0.55, 1.5, 3.62), 0.9));
  shapes.push(worn(move(turn(tube(0.13, 0.13, 2.6, 6), 0, Math.PI / 2, 0), 0, 1.0, 3.6), lin(0x5a442c)));
  return unit(shapes, null, { muzzle: gunTo, exhausts: [[-1.5, 1.3, 1.0]] });
}

/* ---------- on the water ---------- */

function buildBoat() {
  const shapes = [];
  // a rigid hull, V underneath, inside a fat inflatable collar that runs round the bow
  shapes.push(worn(hull([[-3.3, 0.1, 0.1, 0.1, 0.3], [-2.4, 0.75, 0.3, 0.4, 0.1], [0, 1.0, 0.3, 0.5, 0.05], [3.3, 0.95, 0.3, 0.45, 0.05]], { around: 10, steps: 2, top: 6, bottom: 1.3 }), BOAT_GREY));
  const collar = [[1.08, 0.42, 3.4], [1.12, 0.42, 0], [0.92, 0.46, -2.2], [0.4, 0.55, -3.25]];
  for (const side of [-1, 1]) {
    for (let i = 0; i < collar.length - 1; i++) {
      const a = collar[i], b = collar[i + 1];
      shapes.push(worn(rod([side * a[0], a[1], a[2]], [side * b[0], b[1], b[2]], 0.27, 8), COLLAR));
    }
    for (const joint of [collar[0], collar[1], collar[2], collar[3]]) shapes.push(worn(move(ball(0.27, 8, 5), side * joint[0], joint[1], joint[2]), COLLAR));
  }
  shapes.push(worn(rod([-0.4, 0.55, -3.25], [0.4, 0.55, -3.25], 0.27, 8), COLLAR));
  // the helmsman's console, the outboard, and the men sitting along the sides
  shapes.push(worn(move(box(0.7, 0.85, 0.5), 0, 0.75, 1.1), lin(0x3a3d3f)));
  shapes.push(dark(move(box(0.5, 0.75, 0.45), 0, 0.85, 3.65)));
  shapes.push(plain(move(box(0.14, 0.9, 0.2), 0, 0.1, 3.75), STEEL));
  const crew = [];
  soldier(crew, 0, 1.55, 0);
  for (const [x, z, facing] of [[-0.55, -1.4, -0.3], [0.55, -1.2, 0.3], [-0.6, -0.1, -0.2], [0.6, 0.2, 0.2]]) soldier(crew, x, z, facing, null, true);
  for (const bit of crew) shapes.push(move(bit, 0, 0.3, 0));
  return unit(shapes, null, { exhausts: [[0, 0.5, 3.8]] });
}

/* ---------- earthworks and what stands in them ---------- */

/**
 * A bank of thrown-up earth along an arc: a ridge with a rough crest. Angles in radians, 0 toward -z, clockwise
 * seen from above.
 */
function berm(radius, from, to, height, width, segments, seed = 1) {
  const pos = [];
  const rough = k => { const s = Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453; return s - Math.floor(s); };
  const ring = [];
  for (let i = 0; i <= segments; i++) {
    const angle = from + (to - from) * i / segments, s = Math.sin(angle), c = -Math.cos(angle);
    const end = Math.min(1, Math.min(i, segments - i) / 1.5);
    const r = radius + (rough(i) - 0.5) * 0.5, h = height * (0.75 + 0.4 * rough(i + 40)) * (0.25 + 0.75 * end);
    ring.push([[s * (r - width / 2), 0, c * (r - width / 2)], [s * r, h, c * r], [s * (r + width / 2), 0, c * (r + width / 2)]]);
  }
  const quad = (a, b, c, d) => pos.push(...a, ...c, ...b, ...a, ...d, ...c);
  for (let i = 0; i < segments; i++) {
    const p = ring[i], q = ring[i + 1];
    quad(p[1], q[1], q[0], p[0]);
    quad(p[2], q[2], q[1], p[1]);
  }
  pos.push(...ring[0][0], ...ring[0][2], ...ring[0][1], ...ring[segments][2], ...ring[segments][0], ...ring[segments][1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  return plain(geometry, p => mix(EARTH, EARTH_DRY, Math.min(1, p.y / height) * 0.7 + 0.3 * rough(Math.round(p.x * 3) + Math.round(p.z * 5))));
}

function buildArtillery() {
  const shapes = [];
  shapes.push(berm(5.2, -2.3, 2.3, 1.3, 2.6, 16, 3));
  // a towed howitzer: two wheels, the trails spread behind, the shield, and the long barrel raised
  wheels(shapes, 0.52, 0.3, 2.1, [0], GREEN);
  for (const side of [-1, 1]) shapes.push(green(rod([side * 0.4, 0.6, 0.2], [side * 1.7, 0.18, 4.2], 0.11, 5)));
  shapes.push(green(move(box(1.3, 0.5, 1.2), 0, 0.85, 0.1)));
  shapes.push(green(move(turn(box(2.0, 1.1, 0.05), 0.2, 0, 0), 0, 1.35, -0.5), 0.9));
  const ELEVATION_RAD = 0.45, BARREL_M = 5.6;
  const up = Math.sin(ELEVATION_RAD), along = Math.cos(ELEVATION_RAD);
  const breech = [0, 1.25, 0.8], muzzle = [0, 1.25 + up * BARREL_M, 0.8 - along * BARREL_M];
  shapes.push(green(rod(breech, muzzle, 0.085, 8)));
  shapes.push(green(rod(breech, [0, 1.25 + up * 1.6, 0.8 - along * 1.6], 0.16, 8)));
  shapes.push(dark(rod([0, muzzle[1] - up * 0.5, muzzle[2] + along * 0.5], muzzle, 0.14, 6)));
  // shells stacked to hand
  for (let i = 0; i < 3; i++) shapes.push(plain(move(box(1.1, 0.3, 0.45), -2.4, 0.15 + i * 0.3, 1.5), mix(CRATE, DUST, i * 0.12)));
  return unit(shapes, null, { muzzle });
}

export const GROUND_BUILDERS = { manpads: buildManpads, zu23: buildZu23, btr: buildBtr, tank: buildTank, boat: buildBoat, artillery: buildArtillery };
