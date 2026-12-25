// The enemy on the ground and on the water: air defence, vehicles, guns, boats and dumps. Each stands on its
// origin (the ground or the waterline) facing -z, real size, in Russian dark green with dust low down.
// A unit's outline is what tells it from the others two kilometres off, so each has its own.
import { THREE } from './three.js';
import { TAU, lin, hull, spin, slab, box, tube, post, ball, rod, plate, move, turn, stretch, plain, flat, part, pivot } from './models-kit.js';
import { mats, worn } from './models-paint.js';
import { deltaShapes, GERAN } from './models-air.js';

const GREEN = lin(0x525a3d), GREEN_PALE = lin(0x6a7050), DUST = lin(0x7c7256), RUBBER = lin(0x161616), TRACK = lin(0x24211d);
const STEEL = lin(0x4a4d4c), DARK = lin(0x1b1c1c), CANVAS = lin(0x7b7551), EARTH = lin(0x5f4f38), EARTH_DRY = lin(0x86765a), SANDBAG = lin(0x94885f);
const CRATE = lin(0x4c5535), TARP = lin(0x5f6046), SKIN = lin(0xb08a6a), CLOTH = lin(0x4b5136), BOAT_GREY = lin(0x2d3032), COLLAR = lin(0x1f2123), GLASS = [0.02, 0.028, 0.036];
const RADAR_RAD_S = 0.63;                              // six turns a minute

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
 * A lorry's front half and chassis: `nose` 'bonnet' (Ural: a long bonnet ahead of the cab) or 'flat' (KamAZ: the cab
 * over the engine). The lorry is `length` long, centred on the origin. Returns where the cab ends and the tail is.
 */
function lorry(shapes, glass, length, nose, axles) {
  const front = -length / 2, back = length / 2;
  shapes.push(worn(move(box(1.0, 0.28, length - 0.5), 0, FRAME_Y - 0.1, 0.1), dusty(DARK, 1.4, 0.7)));
  wheels(shapes, TRUCK_WHEEL_R, 0.4, TRUCK_TRACK, axles, GREEN);
  shapes.push(steel(move(box(2.4, 0.22, 0.14), 0, 0.82, front + 0.05)));
  headlamps(shapes, 0.95, 1.1, front + 0.06);
  for (const side of [-1, 1]) shapes.push(dark(move(box(0.05, 0.3, 0.45), side * 1.0, 0.85, back - 0.3)));   // mud flaps
  let cabEnd;
  if (nose === 'bonnet') {
    shapes.push(green(move(slab([[0, FRAME_Y], [0, 1.78], [0.12, 1.9], [1.55, 1.98], [1.55, FRAME_Y]], 1.5), 0, 0, front + 0.1)));
    for (const side of [-1, 1]) shapes.push(green(move(slab([[0, 1.2], [0.3, 1.42], [1.3, 1.42], [1.5, 1.2]], 0.42), side * 1.0, 0, front + 0.1), 0.85));
    shapes.push(dark(move(box(1.1, 0.5, 0.03), 0, 1.5, front + 0.09)));
    shapes.push(green(move(slab([[0, FRAME_Y], [0, 1.95], [0.32, 2.72], [1.55, 2.76], [1.6, FRAME_Y]], 2.34), 0, 0, front + 1.62)));
    glass.push(glassy(plate([[1.05, 2.02, front + 1.6], [-1.05, 2.02, front + 1.6], [-1.05, 2.64, front + 1.87], [1.05, 2.64, front + 1.87]])));
    for (const side of [-1, 1]) glass.push(glassy(plate([[side * 1.185, 2.05, front + 2.1], [side * 1.185, 2.05, front + 3.0], [side * 1.185, 2.6, front + 3.0], [side * 1.185, 2.6, front + 2.25]])));
    cabEnd = front + 3.3;
  } else {
    shapes.push(green(move(slab([[0, FRAME_Y - 0.2], [0, 2.1], [0.22, 2.92], [1.85, 2.96], [1.9, FRAME_Y - 0.2]], 2.44), 0, 0, front + 0.12)));
    glass.push(glassy(plate([[1.1, 2.14, front + 0.1], [-1.1, 2.14, front + 0.1], [-1.1, 2.82, front + 0.285], [1.1, 2.82, front + 0.285]])));
    for (const side of [-1, 1]) glass.push(glassy(plate([[side * 1.235, 2.1, front + 0.55], [side * 1.235, 2.1, front + 1.5], [side * 1.235, 2.75, front + 1.5], [side * 1.235, 2.75, front + 0.7]])));
    shapes.push(dark(move(box(1.3, 0.45, 0.03), 0, 1.5, front + 0.11)));
    cabEnd = front + 2.15;
  }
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

function buildTruck() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 7.4, 'bonnet', [-2.45, 1.3, 2.7]);
  flatbed(shapes, cabEnd + 0.1, back, 0.5);
  // the canvas tilt: a rounded box of sun-bleached khaki over the load
  const mid = (cabEnd + 0.1 + back) / 2, half = (back - cabEnd - 0.1) / 2 - 0.09;
  shapes.push(worn(hull([[mid - half, 1.2, 1.0, 0.55, BED_Y + 0.85], [mid + half, 1.2, 1.0, 0.55, BED_Y + 0.85]], { around: 12, steps: 3, top: 4, bottom: 9 }), dusty(CANVAS, 3, 0.3)));
  return unit(shapes, glass, { exhausts: [[0.9, 1.0, -1.0]] });
}

function buildZu23() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 7.4, 'bonnet', [-2.45, 1.3, 2.7]);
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

function buildRadar() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 8.2, 'flat', [-2.7, 1.8, 3.2]);
  // an equipment cabin, and the mast the aerial turns on
  shapes.push(green(move(box(2.5, 1.9, back - cabEnd - 0.3), 0, BED_Y + 0.95, (cabEnd + back) / 2 + 0.15)));
  shapes.push(dark(move(box(0.9, 0.5, 0.03), 0, BED_Y + 1.2, back + 0.01)));
  const mastZ = 1.2, mastTop = 5.4, cabinTop = BED_Y + 1.9;
  shapes.push(steel(move(post(0.16, 0.22, mastTop - cabinTop, 8), 0, (mastTop + cabinTop) / 2, mastZ)));
  const group = unit(shapes, glass, { exhausts: [[0.9, 1.0, -2.2]] });
  // the aerial: a wide curved lattice mirror with its feed held out in front, on a pivot that turns
  const aerial = pivot('prop', 0, mastTop, mastZ);
  const bits = [];
  const WIDTH_M = 5.6, HEIGHT_M = 2.0, PANELS = 6, CURVE_M = 0.7;
  const depth = x => CURVE_M * Math.pow(x / (WIDTH_M / 2), 2) - CURVE_M * 0.5;
  for (let i = 0; i <= PANELS; i++) {
    const x0 = -WIDTH_M / 2 + i * WIDTH_M / PANELS, x1 = x0 + WIDTH_M / PANELS;
    bits.push(steel(rod([x0, 0.2, -depth(x0)], [x0, 0.2 + HEIGHT_M, -depth(x0) + 0.25], 0.035, 4)));
    if (i === PANELS) break;
    const panel = plate([[x0, 0.2, -depth(x0)], [x1, 0.2, -depth(x1)], [x1, 0.2 + HEIGHT_M, -depth(x1) + 0.25], [x0, 0.2 + HEIGHT_M, -depth(x0) + 0.25]]);
    bits.push(worn(panel, i % 2 ? GREEN_PALE : mix(GREEN_PALE, DARK, 0.35)));
  }
  bits.push(steel(rod([0, 0.3, 0.3], [0, 0.9, -1.9], 0.04, 4)));
  bits.push(steel(move(box(0.5, 0.25, 0.2), 0, 0.95, -1.95)));
  bits.push(steel(move(post(0.3, 0.3, 0.25, 8), 0, 0.1, 0)));
  aerial.add(part(bits, mats.worn, 'aerial'));
  aerial.userData.spin = { axis: 'y', radS: RADAR_RAD_S, drive: 'prop' };
  group.add(aerial);
  return group;
}

function buildLauncher() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 8.2, 'flat', [-2.7, 1.8, 3.2]);
  flatbed(shapes, cabEnd + 0.1, back, 0);
  // a steel rail rack sloping up to the rear, and a Geran sitting on it ready to go
  const SLOPE_RAD = 0.36, from = cabEnd + 0.5, run = back - from + 0.6;
  const at = t => [0, BED_Y + 0.35 + Math.sin(SLOPE_RAD) * run * t, from + Math.cos(SLOPE_RAD) * run * t];
  for (const side of [-1, 1]) {
    const a = at(0), b = at(1);
    shapes.push(steel(rod([side * 0.5, a[1], a[2]], [side * 0.5, b[1], b[2]], 0.06, 4)));
    for (const t of [0.25, 0.6, 0.95]) {
      const p = at(t);
      shapes.push(steel(rod([side * 0.5, p[1], p[2]], [side * 0.9, BED_Y, p[2] + 0.2], 0.04, 4)));
    }
  }
  for (const t of [0.05, 0.5, 0.98]) {
    const p = at(t);
    shapes.push(steel(rod([-0.5, p[1], p[2]], [0.5, p[1], p[2]], 0.04, 4)));
  }
  const seat = at(0.5);
  for (const shape of deltaShapes(GERAN)) shapes.push(move(turn(turn(shape, 0, Math.PI, 0), -SLOPE_RAD, 0, 0), 0, seat[1] + 0.3, seat[2]));
  return unit(shapes, glass, { muzzle: at(1), exhausts: [[0.9, 1.0, -2.2]] });
}

/* ---------- air defence ---------- */

function buildPantsir() {
  const shapes = [], glass = [];
  const { cabEnd, back } = lorry(shapes, glass, 10.3, 'flat', [-3.6, -2.1, 2.2, 3.7]);
  // the combat module's base along the bed, and the turret near the rear
  shapes.push(green(move(box(2.5, 0.95, back - cabEnd - 0.2), 0, BED_Y + 0.4, (cabEnd + back) / 2 + 0.1)));
  const tz = 1.9, ty = BED_Y + 0.9;
  shapes.push(green(move(post(1.05, 1.15, 0.3, 12), 0, ty + 0.12, tz)));
  shapes.push(green(move(slab([[-1.2, 0], [-1.35, 0.6], [-0.9, 1.5], [1.1, 1.5], [1.3, 0.5], [1.2, 0]], 1.5), 0, ty + 0.25, tz)));
  const ELEVATION_RAD = 0.72, TUBE_M = 3.2;
  const up = Math.sin(ELEVATION_RAD), along = Math.cos(ELEVATION_RAD);
  let muzzle = [0, 0, 0];
  for (const side of [-1, 1]) {
    // six missile tubes in two columns of three, leaning back the way they point up
    for (let i = 0; i < 6; i++) {
      const x = side * (1.02 + (i % 2) * 0.27), lift = Math.floor(i / 2) * 0.27;
      const foot = [x, ty + 0.5 + lift * along, tz + 0.9 + lift * up];
      const top = [x, foot[1] + up * TUBE_M, foot[2] - along * TUBE_M];
      shapes.push(worn(rod(foot, top, 0.115, 6), p => (p.y > top[1] - 0.25 ? DARK : dusty(GREEN_PALE, 2, 0.2)(p))));
      muzzle = top;
    }
    // the twin 30 mm guns inboard of the tubes
    for (const dx of [0, 0.1]) shapes.push(dark(rod([side * (0.82 + dx), ty + 0.75, tz + 0.2], [side * (0.82 + dx), ty + 1.35, tz - 2.3], 0.04, 5)));
    shapes.push(green(move(box(0.34, 0.5, 1.2), side * 0.86, ty + 0.85, tz + 0.3), 0.85));
  }
  // the search radar's flat panel on top at the back, the tracking radar's round face on the front
  shapes.push(steel(rod([0, ty + 1.7, tz + 0.7], [0, ty + 2.5, tz + 0.9], 0.08, 5)));
  shapes.push(worn(move(turn(box(1.9, 0.95, 0.14), -0.25, 0, 0), 0, ty + 2.75, tz + 0.95), GREEN_PALE));
  shapes.push(worn(move(turn(post(0.52, 0.52, 0.3, 10), Math.PI / 2 - 0.2, 0, 0), 0, ty + 1.95, tz - 0.75), mix(GREEN_PALE, [0.5, 0.5, 0.45], 0.4)));
  return unit(shapes, glass, { muzzle, exhausts: [[0.9, 1.0, -3.0]] });
}

function buildTor() {
  const shapes = [];
  // a long tracked chassis with seven road wheels a side
  shapes.push(green(slab([[-3.75, 0.95], [-3.45, 1.55], [3.55, 1.55], [3.75, 1.05], [3.35, 0.5], [-3.3, 0.5]], 2.5)));
  tracks(shapes, belt(-3.72, 3.72, 1.02), 0.5, 2.75, 0.32, [-2.9, -1.95, -1.0, -0.05, 0.9, 1.85, 2.8]);
  // the tall slab-sided turret: its whole outline is this box
  shapes.push(green(move(box(2.35, 2.0, 2.9), 0, 2.6, 0.2)));
  shapes.push(green(move(post(1.2, 1.3, 0.12, 12), 0, 1.6, 0.2)));
  // the tracking radar: a square face standing proud of the turret front
  shapes.push(green(move(box(1.7, 1.75, 0.5), 0, 2.75, -1.45), 0.9));
  shapes.push(worn(move(box(1.45, 1.5, 0.06), 0, 2.75, -1.72), mix(GREEN_PALE, [0.45, 0.47, 0.4], 0.5)));
  // the search radar: a wide flat aerial held high over the back of the turret
  shapes.push(steel(rod([0, 3.6, 1.0], [0, 4.5, 1.25], 0.1, 5)));
  shapes.push(worn(move(turn(box(2.9, 0.85, 0.16), -0.2, 0, 0), 0, 4.85, 1.3), GREEN_PALE));
  shapes.push(steel(move(turn(box(3.0, 0.08, 0.3), -0.2, 0, 0), 0, 4.42, 1.2)));
  // the driver's hatch and lamps, stowage along the hull, louvres on the engine deck
  headlamps(shapes, 0.95, 1.3, -3.62);
  shapes.push(green(move(post(0.32, 0.34, 0.1, 8), -0.5, 1.6, -2.6), 0.8));
  for (const side of [-1, 1]) for (const z of [-2.3, 2.4]) shapes.push(green(move(box(0.36, 0.3, 1.2), side * 1.32, 1.3, z), 0.8));
  for (const z of [2.2, 2.6, 3.0]) shapes.push(dark(move(box(1.6, 0.03, 0.2), 0, 1.57, z)));
  for (const side of [-1, 1]) shapes.push(green(move(box(0.08, 1.2, 1.7), side * 1.2, 2.6, 0.3), 0.85));
  // launch cells in the turret roof
  for (const side of [-1, 1]) shapes.push(dark(move(box(0.7, 0.03, 2.0), side * 0.5, 3.61, 0.25)));
  return unit(shapes, null, { muzzle: [0, 3.7, 0.2], exhausts: [[0, 1.5, 3.4]] });
}

function buildStrela() {
  const shapes = [];
  // the MT-LB: a low wide box with a long sloping nose
  shapes.push(green(slab([[-3.2, 0.85], [-2.1, 1.42], [3.05, 1.42], [3.2, 1.0], [3.0, 0.45], [-2.8, 0.45]], 2.3)));
  tracks(shapes, belt(-3.15, 3.15, 0.86), 0.36, 2.5, 0.3, [-2.3, -1.4, -0.5, 0.4, 1.3, 2.2]);
  shapes.push(green(move(box(1.0, 0.25, 0.9), 0.45, 1.5, -1.5), 0.9));
  headlamps(shapes, 0.95, 1.08, -2.9);
  shapes.push(green(move(post(0.3, 0.32, 0.12, 8), -0.55, 1.47, -1.5), 0.85));
  for (const z of [2.0, 2.4]) shapes.push(dark(move(box(1.4, 0.03, 0.22), 0, 1.435, z)));
  // the launcher: a pedestal with two boxes of missiles each side of the sight, tipped up
  const pz = 0.9, py = 1.42;
  shapes.push(green(move(post(0.55, 0.65, 0.35, 10), 0, py + 0.17, pz)));
  shapes.push(green(move(box(0.5, 0.7, 0.8), 0, py + 0.7, pz)));
  const ELEVATION_RAD = 0.3, BOX_M = 2.4;
  const mouthZ = pz - 0.2 - BOX_M / 2 * Math.cos(ELEVATION_RAD);
  for (const side of [-1, 1]) for (const k of [0, 1]) {
    const canister = move(turn(box(0.3, 0.3, BOX_M), ELEVATION_RAD, 0, 0), side * (0.48 + k * 0.34), py + 1.0, pz - 0.2);
    shapes.push(worn(canister, p => (p.z < mouthZ + 0.12 ? DARK : dusty(GREEN_PALE, 2, 0.2)(p))));
  }
  return unit(shapes, null, { muzzle: [0, py + 1.0 + Math.sin(ELEVATION_RAD) * BOX_M / 2, mouthZ], exhausts: [[0.8, 1.45, -1.6]] });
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

function buildDepot() {
  const shapes = [];
  // an earth bank twenty metres across with a gap to drive in by
  shapes.push(berm(9.3, 0.35, TAU - 0.35, 1.8, 3.0, 30, 7));
  // stacks of ammunition boxes
  const stack = (x, z, facing, across, high) => {
    for (let level = 0; level < high; level++) for (let i = 0; i < across - (level > 1 ? 1 : 0); i++) {
      const crate = move(box(1.25, 0.42, 0.5), 0, 0.21 + level * 0.43, (i - (across - 1) / 2) * 0.54);
      shapes.push(worn(move(turn(crate, 0, facing, 0), x, 0, z), mix(CRATE, DUST, ((i + level * 3) % 4) / 9)));
    }
  };
  stack(-3.2, -2.5, 0.2, 4, 3);
  stack(-4.0, 1.8, 1.3, 3, 4);
  stack(1.0, 3.8, -0.4, 5, 2);
  stack(3.9, -3.0, 0.9, 4, 3);
  // the big pile under a tarpaulin
  const pile = hull([[-2.6, 0.5, 0.35, 0.02, 0], [-1.9, 1.7, 1.5, 0.02, 0], [0.2, 1.9, 1.85, 0.02, 0], [1.9, 1.6, 1.4, 0.02, 0], [2.6, 0.5, 0.3, 0.02, 0]], { around: 10, steps: 2, top: 3.2, bottom: 2 });
  shapes.push(worn(move(pile, 1.2, 0, -0.2), p => mix(TARP, DUST, 0.3 * Math.max(0, 1 - p.y))));
  // fuel drums
  for (let i = 0; i < 6; i++) shapes.push(worn(move(post(0.29, 0.29, 0.88, 8), -0.8 + (i % 3) * 0.62, 0.44, -5.4 + Math.floor(i / 3) * 0.62), i % 2 ? lin(0x3d4a5a) : lin(0x5c3a2a)));
  return unit(shapes, null, {});
}

export const GROUND_BUILDERS = {
  tor: buildTor, pantsir: buildPantsir, strela: buildStrela, manpads: buildManpads, zu23: buildZu23, truck: buildTruck,
  btr: buildBtr, tank: buildTank, boat: buildBoat, artillery: buildArtillery, radar: buildRadar, launcher: buildLauncher, depot: buildDepot,
};
