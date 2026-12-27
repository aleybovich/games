// The player's helicopter: a Mi-24V "Hind-E" in Ukrainian paint. Built to real size about its centre of mass:
// the rotor mast stands at z = 0, the nose is 6.2 m ahead of it and the wheels touch at y = -HELI.GEAR_HEIGHT_M.
import { THREE } from './three.js';
import { HELI } from '../model/config.js';
import { FILLER } from '../model/tanker-way.js';
import { TAU, lin, hull, band, hullPatch, decal, wing, spin, slab, box, tube, post, ball, wheel, rod, plate, move, turn, mirrorX, plain, flat, camo, part, pivot } from './models-kit.js';
import { mats, SCHEME, CELL, blurDisc } from './models-paint.js';
import { storeShapes } from './models-shots.js';

const GROUND_Y = -HELI.GEAR_HEIGHT_M;
const ROTOR_R = HELI.ROTOR_RADIUS_M;
const HUB_Y = 1.82, MAST_TILT_RAD = -0.05;          // the mast leans forward a little, as the real one does
const TAIL_HUB = [-0.5, 2.45, 10.62], TAIL_R = 1.95;
const TURRET = [0, -1.49, -5.3];
export const KILL_MARKS = 20;
const MAIN_RAD_S = 25.1, TAIL_RAD_S = 116;        // 240 and 1,110 turns a minute

const BELLY = lin(0x8da2b0), STEEL = lin(0x5d6163), DARK = lin(0x202224), RUBBER = lin(0x121213), SOOT = [0.012, 0.011, 0.01];
const TIP_YELLOW = lin(0xc9b022), BLADE = lin(0x2c302b), BLADE_EDGE = lin(0x6c7072), POD = lin(0x62685a), TUBE = lin(0x39422f), FILTER = lin(0x8c8f86);
const PORT_RED = [10, 0, 0], STARBOARD_GREEN = [0, 5, 0.5], TAIL_WHITE = [7, 7, 6.4], BEACON_RED = [9, 0, 0];

// [z, half width, top, bottom, y of the middle]
const FUSELAGE = [
  [-6.2, 0.10, 0.10, 0.10, -1.16], [-5.95, 0.34, 0.36, 0.30, -1.08], [-5.3, 0.54, 0.56, 0.46, -0.97], [-4.4, 0.66, 0.64, 0.60, -0.91],
  [-3.4, 0.78, 0.86, 0.66, -0.87], [-2.4, 0.88, 1.18, 0.70, -0.83], [-1.0, 0.91, 1.26, 0.72, -0.81], [1.3, 0.91, 1.26, 0.72, -0.81],
  [2.5, 0.84, 1.20, 0.60, -0.74], [3.6, 0.63, 0.92, 0.40, -0.44], [4.7, 0.42, 0.46, 0.38, 0.20], [5.4, 0.2, 0.2, 0.2, 0.34],
];
const FUSELAGE_SHAPE = { around: 24, steps: 3, top: 2.5, bottom: 3.0 };
const BOOM = [[3.2, 0.40, 0.42, 0.40, 0.18], [4.8, 0.41, 0.43, 0.39, 0.26], [7.2, 0.35, 0.37, 0.35, 0.42], [9.6, 0.28, 0.30, 0.29, 0.56], [10.7, 0.22, 0.26, 0.24, 0.62], [11.3, 0.07, 0.09, 0.09, 0.66]];
const BOOM_SHAPE = { around: 16, steps: 3, top: 2, bottom: 2 };
const COWLING = [[-2.3, 0.62, 0.26, 0.3, 0.80], [-1.7, 0.84, 0.46, 0.4, 0.80], [-0.5, 0.9, 0.52, 0.4, 0.81], [0.9, 0.86, 0.50, 0.4, 0.79], [1.9, 0.68, 0.42, 0.4, 0.70], [3.0, 0.44, 0.28, 0.3, 0.55], [4.0, 0.2, 0.1, 0.2, 0.5]];
const COWLING_SHAPE = { around: 16, steps: 3, top: 2.8, bottom: 2 };
const FRONT_CANOPY = [[-5.75, 0.06, 0.04, 0.04, -0.62], [-5.35, 0.40, 0.42, 0.16, -0.53], [-4.7, 0.56, 0.80, 0.18, -0.42], [-4.05, 0.60, 0.84, 0.18, -0.34], [-3.6, 0.5, 0.56, 0.16, -0.24]];
const REAR_CANOPY = [[-3.95, 0.08, 0.08, 0.05, -0.12], [-3.55, 0.50, 0.60, 0.18, -0.04], [-2.95, 0.66, 0.92, 0.2, 0.02], [-2.4, 0.67, 0.90, 0.2, 0.06], [-2.02, 0.56, 0.7, 0.18, 0.1]];
const CANOPY_SHAPE = { around: 14, steps: 4, top: 2.1, bottom: 2 };

/** Soot from the exhausts, swept back along the cowling and the boom; and a little grime low down. */
function stain(p) {
  const side = Math.min(1, Math.abs(p.x) / 0.3);
  // the plume sinks from the exhausts onto the flanks of the boom as it goes back
  const plumeY = 0.95 - 0.14 * Math.max(0, p.z - 0.8);
  const height = Math.exp(-Math.pow((p.y - plumeY) / 0.42, 2));
  const along = p.z < -0.3 ? 0 : p.z < 0.6 ? (p.z + 0.3) / 0.9 : Math.exp(-(p.z - 0.6) / 4.2);
  const soot = 0.88 * side * height * along;
  const grime = 0.82 + 0.18 * Math.min(1, Math.max(0, (p.y + 1.6) / 1.2));
  return grime * (1 - soot);
}
const PAINT = { belly: BELLY, bellyFrom: 0.75, tint: stain };
const camoUa = (geometry, options = PAINT) => camo(geometry, SCHEME.ua, options);
/** Glass with the sky in it: lighter where it faces up. */
const glassTint = (p, n) => { const up = Math.max(0, n.y * 0.8 + 0.2); return [0.018 + 0.05 * up, 0.024 + 0.075 * up, 0.03 + 0.105 * up]; };
const lamp = (x, y, z, colour, size = 0.055) => plain(move(new THREE.OctahedronGeometry(size, 0), x, y, z), colour);

function airframe(body, glass) {
  body.push(camoUa(hull(FUSELAGE, FUSELAGE_SHAPE)));
  body.push(camoUa(hull(BOOM, BOOM_SHAPE)));
  body.push(camoUa(hull(COWLING, COWLING_SHAPE), { tint: stain }));
  // the two bubbles, each with its frames
  for (const [canopy, hoops] of [[FRONT_CANOPY, [-5.36, -4.6, -3.74]], [REAR_CANOPY, [-3.58, -2.95, -2.14]]]) {
    glass.push(plain(hull(canopy, CANOPY_SHAPE), glassTint));
    for (const z of hoops) body.push(camoUa(band(canopy, CANOPY_SHAPE, z - 0.035, z + 0.035, 0.014), { tint: () => 0.7 }));
    const from = canopy[0][0] + 0.25, to = canopy[canopy.length - 1][0];
    body.push(camoUa(hullPatch(canopy, CANOPY_SHAPE, from, to, -0.045, 0.045, 1, null, 0.014, 6), { tint: () => 0.7 }));
    for (const side of [-1, 1]) body.push(camoUa(hullPatch(canopy, CANOPY_SHAPE, from, to, 0.44, 0.56, side, null, 0.02, 6), { tint: () => 0.8 }));
  }
  // the cabin's windows: two in each door, one behind
  for (const side of [-1, 1]) for (const z of [-1.55, -0.75, 0.35]) {
    glass.push(plain(hullPatch(FUSELAGE, FUSELAGE_SHAPE, z, z + 0.42, 0.335, 0.435, side, null, 0.012, 2), glassTint));
  }
}

function engines(body) {
  for (const side of [-1, 1]) {
    const x = side * 0.44;
    // intake lip, the dark throat, and the dust filter's dome standing in front of it
    body.push(camoUa(move(tube(0.31, 0.36, 0.95, 14), x, 0.93, -2.45), { tint: () => 0.9 }));
    body.push(plain(move(new THREE.CircleGeometry(0.28, 14).rotateY(Math.PI).toNonIndexed(), x, 0.93, -2.9), SOOT));
    body.push(plain(move(spin([[-0.36, 0], [-0.30, 0.13], [-0.16, 0.225], [0, 0.25], [0.1, 0.2], [0.3, 0.1]], 12), x, 0.93, -2.95), FILTER));
    // exhaust: a pipe out of the cowling into the boxy suppressor that turns the heat up into the rotor wash
    const ex = side * 1.14;
    body.push(camoUa(move(slab([[-0.95, -0.1], [-0.55, -0.25], [0.7, -0.25], [0.85, -0.12], [0.85, 0.2], [0.6, 0.27], [-0.5, 0.27], [-0.95, 0.06]], 0.5), ex, 0.93, 0.2), { tint: p => (p.y > 1.1 ? 0.3 : 0.62) }));
    body.push(decal(CELL.ua.grille, [ex - 0.19, 1.205, 0.74], [ex + 0.19, 1.205, 0.74], [ex + 0.19, 1.205, -0.2], [ex - 0.19, 1.205, -0.2]));
    body.push(plain(move(box(0.3, 0.3, 0.5), side * 0.9, 0.9, 0.2), DARK));
  }
  // the oil cooler's scoop between the intakes, the mast fairing, and the infrared jammer's lantern behind it
  body.push(camoUa(move(box(0.34, 0.2, 0.7), 0, 1.3, -1.5)));
  body.push(plain(move(box(0.3, 0.16, 0.02), 0, 1.3, -1.86), SOOT));
  body.push(camoUa(move(post(0.2, 0.34, 0.5, 12), 0, 1.5, 0.02)));
  body.push(plain(move(post(0.13, 0.17, 0.3, 8), 0, 1.12, 2.25), lin(0x4a4334)));
  body.push(plain(move(post(0.16, 0.16, 0.04, 8), 0, 1.29, 2.25), DARK));
}
const WING_ROOT = [0.84, 0.3, -0.45], WING_TIP = [3.28, -0.24, 0.12];
const wingY = x => WING_ROOT[1] + (WING_TIP[1] - WING_ROOT[1]) * (x - WING_ROOT[0]) / (WING_TIP[0] - WING_ROOT[0]);

function wings(body, info) {
  const panel = wing([{ at: WING_ROOT, chord: 2.05, thick: 0.27 }, { at: WING_TIP, chord: 1.42, thick: 0.17 }]);
  const endplate = wing([{ at: [3.28, -0.16, 0.2], chord: 1.25, thick: 0.1 }, { at: [3.28, -0.92, 0.42], chord: 0.95, thick: 0.08 }]);
  for (const side of [-1, 1]) {
    const flip = geometry => (side > 0 ? geometry : mirrorX(geometry));
    body.push(camoUa(flip(panel.clone()), { belly: BELLY, tint: stain }));
    body.push(camoUa(flip(endplate.clone()), { tint: stain }));
    // inner pylon: a B-8V20 pod of twenty 80 mm rockets
    const px = side * 1.72, py = wingY(1.72) - 0.56;
    body.push(plain(move(box(0.09, 0.3, 0.7), px, py + 0.36, 0.55), STEEL));
    body.push(plain(move(spin([[-0.92, 0.215], [-0.6, 0.262], [0.72, 0.262], [0.9, 0.17], [0.9, 0]], 14), px, py, 0.55), p => (p.z > 1.2 ? STEEL : POD)));
    body.push(decal(CELL.ua.pod, [px + 0.21, py - 0.21, -0.375], [px - 0.21, py - 0.21, -0.375], [px - 0.21, py + 0.21, -0.375], [px + 0.21, py + 0.21, -0.375]));
    info.pylons.push([px, py, -0.4]);
    // outer pylon: two R-60 on a forked rail
    const ax = side * 2.52, ay = wingY(2.52) - 0.5;
    body.push(plain(move(box(0.08, 0.3, 0.6), ax, ay + 0.3, 0.62), STEEL));
    body.push(plain(move(box(0.42, 0.07, 1.3), ax, ay + 0.12, 0.6), STEEL));
    for (const dx of [-0.16, 0.16]) body.push(...storeShapes('r60', ax + dx, ay, 0.55));
  }
  for (const side of [-1, 1]) info.pylons.push([side * 2.52, wingY(2.52) - 0.5, -0.5]);
  // wingtip: a frame under the endplate with two Shturm tubes
  for (const side of [-1, 1]) {
    const tx = side * 3.28, ty = -1.04;
    body.push(plain(move(box(0.5, 0.07, 0.9), tx, ty + 0.13, 0.5), STEEL));
    for (const dx of [-0.12, 0.12]) {
      body.push(plain(move(tube(0.083, 0.083, 1.86, 8), tx + dx, ty, 0.4), p => (p.z < -0.45 || p.z > 1.25 ? DARK : TUBE)));
    }
    info.pylons.push([tx, ty, -0.55]);
  }
}

function tail(body) {
  body.push(camoUa(wing([{ at: [0, 0.5, 8.55], chord: 2.3, thick: 0.3 }, { at: [0, 1.8, 9.5], chord: 1.75, thick: 0.24 }, { at: [0, 3.05, 10.3], chord: 1.12, thick: 0.17 }], { under: 1 }), { tint: stain }));
  // the gearbox fairing the tail rotor turns on
  body.push(camoUa(move(spin([[-0.5, 0.05], [-0.25, 0.17], [0.25, 0.19], [0.55, 0.05]], 8), -0.12, TAIL_HUB[1], TAIL_HUB[2])));
  const plane = wing([{ at: [0.2, 0.62, 8.95], chord: 1.05, thick: 0.12 }, { at: [1.63, 0.62, 9.22], chord: 0.68, thick: 0.07 }], { under: 1 });
  body.push(camoUa(plane.clone(), { belly: BELLY }), camoUa(mirrorX(plane), { belly: BELLY }));
  // tail bumper
  body.push(plain(rod([0, 0.35, 10.2], [0, -0.3, 10.7], 0.03), STEEL));
  body.push(plain(rod([0, 0.4, 10.9], [0, -0.3, 10.7], 0.02), STEEL));
  // aerials and boxes along the boom: flare dispensers under it, a blade aerial on top, the Doppler box
  body.push(plain(move(box(0.46, 0.16, 0.8), 0, -0.14, 5.9), lin(0x71828d)));
  for (const side of [-1, 1]) body.push(plain(move(box(0.16, 0.26, 0.9), side * 0.42, 0.24, 7.6), DARK));
  body.push(plain(plate([[0, 0.78, 6.5], [0, 1.2, 6.75], [0, 1.2, 6.95], [0, 0.78, 7.0]]), DARK));
  body.push(plain(plate([[0, 0.02, 8.6], [0, -0.3, 8.8], [0, -0.3, 8.95], [0, 0.04, 9.0]]), DARK));
}

function gear(body) {
  const tyre = (radius, width, x, z) => plain(move(wheel(radius, width, 12), x, GROUND_Y + radius, z), (p, n) => (Math.abs(n.x) > 0.9 && Math.hypot(p.y - GROUND_Y - radius, p.z - z) < radius * 0.5 ? STEEL : RUBBER));
  for (const side of [-1, 1]) {
    body.push(tyre(0.36, 0.22, side * 1.5, 1.28));
    body.push(plain(rod([side * 0.8, -1.2, 1.15], [side * 1.36, GROUND_Y + 0.36, 1.28], 0.06), STEEL));
    body.push(plain(rod([side * 0.82, -1.1, 2.2], [side * 1.36, GROUND_Y + 0.36, 1.28], 0.04), STEEL));
    body.push(tyre(0.24, 0.13, side * 0.14, -3.22));
  }
  body.push(plain(rod([0, -1.4, -3.4], [0, GROUND_Y + 0.24, -3.22], 0.055), STEEL));
  body.push(plain(rod([0, -1.5, -2.7], [0, GROUND_Y + 0.3, -3.22], 0.03), STEEL));
}

function nose(body, glass) {
  // the air-data boom with its two little vanes
  body.push(plain(rod([0.26, -0.78, -5.95], [0.26, -0.78, -7.5], 0.03, 6, 0.018), STEEL));
  body.push(plain(plate([[0.26, -0.72, -7.0], [0.26, -0.6, -6.94], [0.26, -0.6, -6.84], [0.26, -0.72, -6.8]]), STEEL));
  body.push(plain(plate([[0.3, -0.78, -7.0], [0.42, -0.78, -6.94], [0.42, -0.78, -6.84], [0.3, -0.78, -6.8]]), STEEL));
  // under the chin: the sight's box to starboard with its window, the guidance aerial's pod to port
  body.push(camoUa(move(hull([[-0.62, 0.1, 0.1], [-0.4, 0.2, 0.2], [0.45, 0.21, 0.21], [0.62, 0.12, 0.12]], { around: 10, steps: 2, top: 3, bottom: 3 }), 0.36, -1.5, -4.45), { tint: () => 0.85 }));
  glass.push(plain(move(box(0.26, 0.2, 0.02), 0.36, -1.5, -5.06), glassTint));
  body.push(camoUa(move(hull([[-0.4, 0.04, 0.04], [-0.2, 0.15, 0.15], [0.25, 0.15, 0.15], [0.42, 0.05, 0.05]], { around: 8, steps: 2 }), -0.38, -1.52, -4.3), { tint: () => 0.85 }));
  body.push(plain(rod([-0.38, -1.4, -4.3], [-0.38, -1.3, -4.3], 0.05), STEEL));
}

function markings(body) {
  for (const side of [-1, 1]) {
    body.push(hullPatch(BOOM, BOOM_SHAPE, 5.75, 6.45, 0.26, 0.72, side, CELL.ua.roundel, 0.012, 4));
    body.push(hullPatch(FUSELAGE, FUSELAGE_SHAPE, 1.7, 2.5, 0.37, 0.47, side, CELL.ua.number, 0.012, 3));
    // the flag on the fin
    const x = side * 0.14, z0 = side > 0 ? 10.55 : 9.85, z1 = side > 0 ? 9.85 : 10.55;
    body.push(decal(CELL.ua.flag, [x, 1.45, z0], [x, 1.45, z1], [x, 1.9, z1], [x, 1.9, z0]));
  }
  // identification bands round the boom, yellow ahead of blue
  body.push(plain(band(BOOM, BOOM_SHAPE, 8.05, 8.3, 0.008), lin(0xf2c81a)));
  body.push(plain(band(BOOM, BOOM_SHAPE, 8.3, 8.55, 0.008), lin(0x1458b8)));
}

/** The fuel fillers, one each side behind the wing: a collar, the dark mouth in it, and the cap hanging on its chain. */
function fillers(body) {
  const y = GROUND_Y + FILLER.up;
  for (const side of [-1, 1]) {
    const x = side * FILLER.x, at = (geometry, out, up = 0) => move(turn(geometry, 0, side * Math.PI / 2, 0), x + side * out, y + up, FILLER.z);
    body.push(plain(at(tube(0.115, 0.13, 0.12, 12), -0.03), lin(0xb02a1e)));
    body.push(plain(at(tube(0.075, 0.075, 0.012, 12), 0.032), SOOT));
    body.push(plain(at(tube(0.085, 0.085, 0.03, 12), 0.02, -0.25), STEEL));
    body.push(plain(rod([x + side * 0.02, y - 0.12, FILLER.z], [x + side * 0.02, y - 0.17, FILLER.z], 0.008), STEEL));
  }
}

function killMarks() {
  const marks = [];
  for (let i = 0; i < KILL_MARKS; i++) {
    const row = Math.floor(i / 10), z = -5.5 + (i % 10) * 0.15;
    marks.push(hullPatch(FUSELAGE, FUSELAGE_SHAPE, z, z + 0.125, 0.4 + row * 0.07, 0.455 + row * 0.07, -1, CELL.ua.kill, 0.012, 1));
  }
  return marks;
}

function mainRotor() {
  const rotor = pivot('rotor', 0, HUB_Y, 0.0);
  const hub = [], blades = [];
  hub.push(plain(move(post(0.2, 0.24, 0.5, 10), 0, -0.25, 0), STEEL));
  hub.push(plain(move(post(0.36, 0.42, 0.2, 10), 0, 0, 0), DARK));
  hub.push(plain(move(post(0.3, 0.3, 0.05, 10), 0, -0.3, 0), DARK));
  hub.push(plain(move(ball(0.17, 8, 5), 0, 0.14, 0), STEEL));
  const DROOP_M = 0.6;
  const droop = r => -DROOP_M * Math.pow((r - 0.9) / (ROTOR_R - 0.9), 2);
  const stations = [1.3, 3.5, 6, ROTOR_R - 0.4, ROTOR_R];
  for (let k = 0; k < 5; k++) {
    const angle = k / 5 * TAU;
    hub.push(plain(turn(move(box(1.0, 0.13, 0.2), 0.75, 0, 0), 0, angle, 0), lin(0x3d4142)));
    hub.push(plain(turn(rod([0.3, -0.28, 0.16], [0.75, -0.02, 0.2], 0.022), 0, angle, 0), DARK));
    const blade = wing(stations.map(r => ({ at: [r, droop(r), -0.2], chord: 0.58, thick: 0.075 })), { under: 0.8 });
    flat(blade, p => (p.x > ROTOR_R - 0.4 ? TIP_YELLOW : p.z < -0.1 ? BLADE_EDGE : BLADE));
    blades.push(turn(blade, 0, angle, 0));
  }
  rotor.add(part(hub, mats.ua, 'hub'));
  rotor.add(part(blades, mats.ua, 'blades'));
  rotor.add(blurDisc(ROTOR_R, 48, 'y', mats.disc5, 0.06));
  rotor.userData.spin = { axis: 'y', radS: -MAIN_RAD_S, drive: 'rotor', droop: true };
  return rotor;
}

function tailRotor() {
  const rotor = pivot('tailRotor', TAIL_HUB[0], TAIL_HUB[1], TAIL_HUB[2]);
  const shapes = [plain(turn(post(0.11, 0.11, 0.3, 8), 0, 0, Math.PI / 2), STEEL)];
  for (let k = 0; k < 3; k++) {
    const blade = wing([{ at: [0, 0.2, -0.13], chord: 0.27, thick: 0.045 }, { at: [0, TAIL_R - 0.2, -0.13], chord: 0.27, thick: 0.032 }, { at: [0, TAIL_R, -0.13], chord: 0.27, thick: 0.03 }], { under: 1 });
    flat(blade, p => (p.y > TAIL_R - 0.2 ? TIP_YELLOW : BLADE));
    shapes.push(turn(blade, k / 3 * TAU, 0, 0));
  }
  rotor.add(part(shapes, mats.ua, 'blades'));
  rotor.add(blurDisc(TAIL_R, 28, 'x', mats.discTail));
  rotor.userData.spin = { axis: 'x', radS: TAIL_RAD_S, drive: 'rotor' };
  return rotor;
}

/** The chin turret: a small barbette that turns, and the four-barrel Yak-B that tips up and down in it. */
function turret() {
  const base = pivot('turret', TURRET[0], TURRET[1], TURRET[2]);
  base.add(part([plain(move(post(0.2, 0.17, 0.12, 10), 0, 0.02, 0), DARK), plain(move(ball(0.17, 10, 6), 0, -0.07, 0), camoGrey)], mats.ua, 'turretBody'));
  const gun = pivot('gun', 0, -0.1, 0);
  const shapes = [plain(move(box(0.13, 0.13, 0.36), 0, 0, -0.1), DARK)];
  for (let k = 0; k < 4; k++) {
    const angle = k / 4 * TAU + Math.PI / 4, x = Math.cos(angle) * 0.036, y = Math.sin(angle) * 0.036;
    shapes.push(plain(rod([x, y, -0.2], [x, y, -1.2], 0.02, 6), DARK));
  }
  shapes.push(plain(move(tube(0.065, 0.065, 0.05, 8), 0, 0, -0.75), STEEL));
  shapes.push(plain(move(tube(0.065, 0.065, 0.06, 8), 0, 0, -1.16), STEEL));
  gun.add(part(shapes, mats.ua, 'gunBody'));
  base.add(gun);
  return base;
}
const camoGrey = lin(0x3a4630);

export function buildMi24() {
  const group = new THREE.Group();
  const info = {
    muzzle: [TURRET[0], TURRET[1] - 0.1, TURRET[2] - 1.2],
    pylons: [],                       // rocket pods (port, starboard), R-60 rails, Shturm tubes
    exhausts: [[-1.16, 1.25, 0.3], [1.16, 1.25, 0.3]],
    lights: [],
  };
  const body = [], glass = [], lamps = [];
  airframe(body, glass);
  engines(body);
  wings(body, info);
  tail(body);
  gear(body);
  nose(body, glass);
  markings(body);
  fillers(body);
  const beaconAt = [0, 0.86, 5.3];
  body.push(plain(move(post(0.05, 0.06, 0.1, 6), beaconAt[0], beaconAt[1] - 0.09, beaconAt[2]), DARK));
  group.add(part(body, mats.ua, 'body'));
  group.add(part(glass, mats.glass, 'glass'));
  group.add(part(killMarks(), mats.ua, 'kills'));
  const lights = [
    { at: [-3.36, -0.2, 0.7], colour: PORT_RED, name: 'port' },
    { at: [3.36, -0.2, 0.7], colour: STARBOARD_GREEN, name: 'starboard' },
    { at: [0, 0.68, 11.34], colour: TAIL_WHITE, name: 'tail' },
  ];
  for (const light of lights) lamps.push(lamp(light.at[0], light.at[1], light.at[2], light.colour));
  group.add(part(lamps, mats.lamp, 'lamps'));
  group.add(part([lamp(beaconAt[0], beaconAt[1], beaconAt[2], BEACON_RED, 0.09)], mats.lamp, 'beacon'));
  info.lights = [...lights.map(l => ({ at: l.at, colour: l.colour, name: l.name })), { at: beaconAt, colour: BEACON_RED, name: 'beacon', blink: true }];
  const mast = pivot('mast');
  mast.rotation.x = MAST_TILT_RAD;
  mast.add(mainRotor());
  group.add(mast);
  group.add(tailRotor());
  group.add(turret());
  group.userData.info = info;
  return group;
}
