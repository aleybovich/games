// The enemy in the air: the Geran family of delta-winged attack drones, the Gerbera decoy, the Orlan-10 spotter,
// the Lancet loitering munition, the Kh-101 cruise missile and the Ka-52 gunship. Real sizes, nose along -z,
// origin at the centre of mass.
import { THREE } from './three.js';
import { TAU, lin, hull, band, hullPatch, decal, wing, spin, box, tube, post, ball, rod, around, move, turn, mirrorX, plain, flat, camo, part, pivot } from './models-kit.js';
import { mats, SCHEME, CELL, worn, propeller, blurDisc } from './models-paint.js';
import { storeShapes } from './models-shots.js';

const NIGHT_BLACK = lin(0x1a1b1d), EDGE_GREY = lin(0x393c40), FOAM = lin(0xb9b09a), PLY = lin(0x9c8f72), PALE = lin(0xb4b8b4);
const STEEL = lin(0x55595c), DARK = lin(0x1d1e20), SOOT = [0.012, 0.011, 0.01], GLASS = [0.02, 0.03, 0.04];
const JET_GLOW = [16, 7, 1.6];
const PISTON_RAD_S = 520, ORLAN_RAD_S = 420;
const both = (list, geometry, paint) => { list.push(paint(geometry.clone()), paint(mirrorX(geometry))); };

/* ---------- the delta drones ---------- */

/**
 * The shapes of a Geran-like delta: a round body with a blunt nose, a cropped delta wing blended into it, and a fin
 * above and below each wingtip. `d`: { length, span, body (radius), colour, edge (leading-edge colour) }.
 */
export function deltaShapes(d) {
  const L = d.length, half = d.span / 2, r = d.body, nose = -L / 2, tail = L / 2 - 0.12;
  const shapes = [];
  const paint = geometry => worn(geometry, p => (p.z < nose + L * 0.07 ? d.edge : d.colour));
  shapes.push(paint(hull([[nose, r * 0.3, r * 0.3], [nose + L * 0.05, r * 0.8, r * 0.8], [nose + L * 0.2, r, r], [L * 0.2, r, r], [tail - 0.1, r * 0.8, r * 0.8], [tail, r * 0.6, r * 0.6]], { around: 10, steps: 2 })));
  const rootLead = nose + L * 0.2, tipLead = tail - L * 0.24, tipChord = L * 0.2;
  const panel = wing([{ at: [0, 0, rootLead], chord: tail - rootLead + 0.02, thick: r * 1.15 }, { at: [half * 0.5, 0, (rootLead + tipLead) / 2], chord: (tail - rootLead + tipChord) / 2, thick: r * 0.5 }, { at: [half, 0, tipLead], chord: tipChord, thick: r * 0.22 }]);
  // the leading edge is a different, greyer black: a strip the eye can catch against a night sky
  const wingPaint = geometry => worn(geometry, (p) => {
    const lead = rootLead + (tipLead - rootLead) * Math.min(1, Math.abs(p.x) / half);
    return p.z < lead + 0.06 ? d.edge : d.colour;
  });
  both(shapes, panel, wingPaint);
  const fin = wing([{ at: [half, -L * 0.075, tipLead + tipChord * 0.3], chord: tipChord * 0.66, thick: 0.025 }, { at: [half, 0, tipLead + 0.02], chord: tipChord * 0.98, thick: 0.035 }, { at: [half, L * 0.095, tipLead + tipChord * 0.42], chord: tipChord * 0.55, thick: 0.025 }], { under: 1 });
  both(shapes, fin, geometry => worn(geometry, d.colour));
  return shapes;
}

const GERAN = { length: 3.5, span: 2.5, body: 0.2, colour: NIGHT_BLACK, edge: EDGE_GREY };
const GERBERA = { length: 2.0, span: 2.5, body: 0.13, colour: FOAM, edge: PLY };

function engineBlock(shapes, d) {
  const z = d.length / 2 - 0.12;
  shapes.push(worn(move(box(d.body * 1.5, d.body * 0.8, 0.16), 0, 0, z - 0.02), STEEL));
  shapes.push(worn(move(tube(0.035, 0.035, 0.14, 6), 0, 0, z + 0.07), STEEL));
}

function buildDelta(d, extras) {
  const group = new THREE.Group();
  const shapes = deltaShapes(d);
  const info = { muzzle: [0, 0, -d.length / 2], pylons: [], exhausts: [[0, 0, d.length / 2]], lights: [] };
  if (extras) extras(shapes, group, info);
  group.add(part(shapes, mats.worn, 'body'));
  group.userData.info = info;
  return group;
}
const pusher = d => (shapes, group) => {
  engineBlock(shapes, d);
  group.add(propeller('prop', [0, 0, d.length / 2 + 0.03], d.span * 0.13, 2, PISTON_RAD_S, mats.worn, PLY));
};

function buildGeran2() {
  return buildDelta(GERAN, pusher(GERAN));
}
/** The hunter-killer: an R-60 on its back pointing aft, and the camera that aims it. */
function buildGeran2Armed() {
  return buildDelta(GERAN, (shapes, group, info) => {
    pusher(GERAN)(shapes, group);
    shapes.push(worn(move(box(0.07, 0.1, 1.3), 0, 0.25, 0.25), STEEL));
    shapes.push(...storeShapes('r60ru', 0, 0.37, 0.25, Math.PI));
    shapes.push(worn(move(ball(0.075, 8, 5), 0, 0.2, 1.42), DARK));
    info.pylons.push([0, 0.37, 1.3]);
  });
}
function buildGerbera() {
  return buildDelta(GERBERA, pusher(GERBERA));
}
/** The jet: a small turbojet on the back, and its nozzle glowing. */
function buildGeran3() {
  return buildDelta(GERAN, (shapes, group, info) => {
    const y = 0.33, front = 0.35, back = 1.5;
    shapes.push(worn(move(spin([[front, 0.1], [front + 0.08, 0.14], [back - 0.3, 0.15], [back, 0.105]], 10), 0, y, 0), EDGE_GREY));
    shapes.push(worn(move(box(0.07, 0.16, 0.6), 0, 0.2, 0.9), NIGHT_BLACK));
    shapes.push(plain(move(new THREE.CircleGeometry(0.095, 10).rotateY(Math.PI).toNonIndexed(), 0, y, front - 0.003), SOOT));
    group.add(part([plain(move(new THREE.CircleGeometry(0.095, 10).toNonIndexed(), 0, y, back + 0.004), JET_GLOW)], mats.lamp, 'glow'));
    info.exhausts[0] = [0, y, back];
  });
}

/* ---------- Orlan-10 ---------- */

function buildOrlan() {
  const group = new THREE.Group(), shapes = [];
  const body = [[-0.95, 0.05, 0.05, 0.05, 0], [-0.82, 0.11, 0.11, 0.12, 0], [-0.3, 0.135, 0.15, 0.17, 0], [0.15, 0.11, 0.12, 0.13, 0.01], [0.55, 0.04, 0.045, 0.045, 0.05], [1.02, 0.028, 0.03, 0.03, 0.07]];
  shapes.push(worn(hull(body, { around: 10, steps: 3 }), PALE));
  const panel = wing([{ at: [0, 0.16, -0.36], chord: 0.36, thick: 0.045 }, { at: [0.9, 0.2, -0.34], chord: 0.3, thick: 0.035 }, { at: [1.55, 0.25, -0.3], chord: 0.2, thick: 0.02 }]);
  both(shapes, panel, geometry => worn(geometry, PALE));
  shapes.push(worn(wing([{ at: [0, 0.07, 0.72], chord: 0.3, thick: 0.025 }, { at: [0, 0.42, 0.84], chord: 0.2, thick: 0.02 }], { under: 1 }), PALE));
  both(shapes, wing([{ at: [0, 0.42, 0.84], chord: 0.2, thick: 0.02 }, { at: [0.42, 0.42, 0.88], chord: 0.14, thick: 0.015 }], { under: 1 }), geometry => worn(geometry, PALE));
  // the camera turret under the belly and the engine's cylinder head sticking out of the nose
  shapes.push(plain(move(ball(0.07, 8, 5), 0, -0.17, -0.25), GLASS));
  shapes.push(worn(move(box(0.2, 0.07, 0.09), 0, 0.02, -0.86), STEEL));
  group.add(part(shapes, mats.worn, 'body'));
  group.add(propeller('prop', [0, 0, -0.97], 0.2, 2, -ORLAN_RAD_S, mats.worn, lin(0x4a4034)));
  group.userData.info = { muzzle: [0, 0, -1], pylons: [], exhausts: [[0, 0, -0.85]], lights: [] };
  return group;
}

/* ---------- Lancet ---------- */

function buildLancet() {
  const group = new THREE.Group(), shapes = [];
  const GREY = lin(0x70757a);
  shapes.push(worn(spin([[-0.82, 0.03], [-0.74, 0.075], [-0.5, 0.085], [0.6, 0.085], [0.78, 0.06]], 8), GREY));
  shapes.push(plain(move(ball(0.062, 8, 5), 0, 0, -0.78), GLASS));
  const big = wing([{ at: [0.05, 0, -0.32], chord: 0.2, thick: 0.02 }, { at: [0.5, 0, -0.28], chord: 0.13, thick: 0.012 }], { under: 1 });
  const small = wing([{ at: [0.05, 0, 0.48], chord: 0.15, thick: 0.016 }, { at: [0.3, 0, 0.51], chord: 0.1, thick: 0.01 }], { under: 1 });
  shapes.push(...around(worn(big, GREY), 4, Math.PI / 4), ...around(worn(small, GREY), 4, Math.PI / 4));
  group.add(part(shapes, mats.worn, 'body'));
  group.add(propeller('prop', [0, 0, 0.8], 0.13, 2, PISTON_RAD_S, mats.worn));
  group.userData.info = { muzzle: [0, 0, -0.82], pylons: [], exhausts: [[0, 0, 0.8]], lights: [] };
  return group;
}

/* ---------- Kh-101 ---------- */

function buildKh101() {
  const group = new THREE.Group(), shapes = [];
  const GREY = lin(0x4e5357), NOSE = lin(0x6d6f6a);
  // a flattened body with a chined, faceted nose: flat underneath, shallow on top
  const body = [[-3.72, 0.04, 0.03, 0.03, 0], [-3.4, 0.2, 0.13, 0.1, 0], [-2.6, 0.36, 0.24, 0.2, 0], [-0.5, 0.38, 0.27, 0.22, 0], [2.6, 0.36, 0.26, 0.22, 0], [3.4, 0.24, 0.2, 0.17, 0.02], [3.72, 0.12, 0.1, 0.1, 0.03]];
  shapes.push(worn(hull(body, { around: 12, steps: 3, top: 2.2, bottom: 3.6 }), p => (p.z < -3.0 ? NOSE : GREY)));
  // the wings swing out from under the body and sweep back
  const panel = wing([{ at: [0.15, -0.2, -0.35], chord: 0.6, thick: 0.05 }, { at: [1.5, -0.2, 0.45], chord: 0.3, thick: 0.03 }], { under: 1 });
  both(shapes, panel, geometry => worn(geometry, GREY));
  // tail: a fin on top, two tailplanes drooping, the turbofan slung underneath
  shapes.push(worn(wing([{ at: [0, 0.2, 2.9], chord: 0.7, thick: 0.04 }, { at: [0, 0.78, 3.35], chord: 0.38, thick: 0.03 }], { under: 1 }), GREY));
  both(shapes, wing([{ at: [0.2, 0.05, 3.0], chord: 0.6, thick: 0.035 }, { at: [0.95, -0.2, 3.35], chord: 0.32, thick: 0.025 }], { under: 1 }), geometry => worn(geometry, GREY));
  const nacelleY = -0.42;
  shapes.push(worn(move(spin([[2.55, 0.13], [2.65, 0.17], [3.35, 0.17], [3.62, 0.12]], 10), 0, nacelleY, 0), GREY));
  shapes.push(worn(move(box(0.1, 0.16, 0.7), 0, -0.26, 3.05), GREY));
  shapes.push(plain(move(new THREE.CircleGeometry(0.115, 10).rotateY(Math.PI).toNonIndexed(), 0, nacelleY, 2.547), SOOT));
  group.add(part(shapes, mats.worn, 'body'));
  group.add(part([plain(move(new THREE.CircleGeometry(0.105, 10).toNonIndexed(), 0, nacelleY, 3.624), JET_GLOW)], mats.lamp, 'glow'));
  group.userData.info = { muzzle: [0, 0, -3.72], pylons: [], exhausts: [[0, nacelleY, 3.62]], lights: [] };
  return group;
}

/* ---------- Ka-52 ---------- */

const KA_ROTOR_R = 7.25, KA_RAD_S = 32;                 // 14.5 m across, about 310 turns a minute
const KA_LOWER_Y = 1.85, KA_UPPER_Y = 3.25;
const KA_BELLY = lin(0x8a9fad), KA_BLADE = lin(0x2b2e2c);
const KA_FUSELAGE = [
  [-5.3, 0.16, 0.16, 0.2, -0.3], [-4.95, 0.5, 0.45, 0.45, -0.24], [-4.2, 0.86, 0.72, 0.66, -0.14], [-3.2, 1.0, 0.98, 0.78, -0.1], [-2.0, 1.02, 1.05, 0.82, -0.1],
  [-0.4, 0.96, 1.02, 0.82, -0.1], [1.6, 0.84, 0.95, 0.76, -0.08], [3.2, 0.58, 0.74, 0.52, 0.08], [5.2, 0.34, 0.44, 0.34, 0.32], [7.2, 0.22, 0.3, 0.24, 0.5], [8.5, 0.08, 0.12, 0.1, 0.6],
];
const KA_SHAPE = { around: 20, steps: 3, top: 2.7, bottom: 3.2 };
const KA_CANOPY = [[-4.5, 0.42, 0.06, 0.06, 0.3], [-3.95, 0.82, 0.48, 0.25, 0.26], [-3.15, 0.95, 0.72, 0.25, 0.26], [-2.45, 0.93, 0.7, 0.25, 0.28], [-2.05, 0.8, 0.5, 0.25, 0.28]];
const KA_CANOPY_SHAPE = { around: 14, steps: 3, top: 3.2, bottom: 2 };
const KA_ENGINE = [[-1.7, 0.2, 0.2], [-1.3, 0.4, 0.4], [1.5, 0.43, 0.43], [2.3, 0.34, 0.36], [2.9, 0.16, 0.2]];
const kaPaint = (geometry, options = {}) => camo(geometry, SCHEME.ru, { belly: KA_BELLY, bellyFrom: 0.75, ...options });
const kaGlass = (p, n) => { const up = Math.max(0, n.y * 0.8 + 0.2); return [0.018 + 0.05 * up, 0.024 + 0.075 * up, 0.03 + 0.105 * up]; };

function kaRotor(name, y, direction) {
  const rotor = pivot(name, 0, y, 0);
  const hub = [plain(post(0.3, 0.34, 0.22, 10), DARK)], blades = [];
  const droop = r => -0.4 * Math.pow(r / KA_ROTOR_R, 2);
  for (let k = 0; k < 3; k++) {
    const angle = k / 3 * TAU;
    hub.push(plain(turn(move(box(0.9, 0.12, 0.18), 0.65, 0, 0), 0, angle, 0), STEEL));
    const blade = wing([1.0, 3.6, KA_ROTOR_R - 0.6, KA_ROTOR_R].map((r, i) => ({ at: [r, droop(r), -0.18 + (i === 3 ? 0.2 : 0)], chord: i === 3 ? 0.3 : 0.53, thick: 0.07 })), { under: 0.8 });
    flat(blade, p => (p.x > KA_ROTOR_R - 0.6 ? lin(0xb9b9b0) : KA_BLADE));
    blades.push(turn(blade, 0, angle, 0));
  }
  rotor.add(part(hub, mats.ru, 'hub'));
  rotor.add(part(blades, mats.ru, 'blades'));
  rotor.add(blurDisc(KA_ROTOR_R, 40, 'y', mats.disc3, 0.05));
  rotor.userData.spin = { axis: 'y', radS: direction * KA_RAD_S, drive: 'rotor', droop: true };
  return rotor;
}

function buildKa52() {
  const group = new THREE.Group(), body = [], glass = [];
  const info = { muzzle: [1.12, -0.55, -3.9], pylons: [], exhausts: [[-1.3, 0.75, 2.6], [1.3, 0.75, 2.6]], lights: [] };
  body.push(kaPaint(hull(KA_FUSELAGE, KA_SHAPE)));
  // the wide greenhouse for two side by side: flat panes between heavy frames
  glass.push(plain(hull(KA_CANOPY, KA_CANOPY_SHAPE), kaGlass));
  for (const z of [-3.95, -3.1, -2.2]) body.push(kaPaint(band(KA_CANOPY, KA_CANOPY_SHAPE, z - 0.05, z + 0.05, 0.016), { tint: () => 0.7 }));
  body.push(kaPaint(hullPatch(KA_CANOPY, KA_CANOPY_SHAPE, -4.4, -2.1, -0.05, 0.05, 1, null, 0.016, 5), { tint: () => 0.7 }));
  for (const side of [-1, 1]) body.push(kaPaint(hullPatch(KA_CANOPY, KA_CANOPY_SHAPE, -4.4, -2.1, 0.4, 0.56, side, null, 0.02, 5), { tint: () => 0.75 }));
  // the nose: a pale radome cap and the sight's ball under the chin
  body.push(plain(band(KA_FUSELAGE, KA_SHAPE, -5.3, -4.75, 0.01), lin(0x3f4440)));
  body.push(plain(move(ball(0.24, 10, 6), 0, -0.98, -3.9), DARK));
  // engines high on the shoulders, with their intakes and the downturned exhausts
  for (const side of [-1, 1]) {
    const x = side * 0.98, y = 0.78;
    body.push(kaPaint(move(hull(KA_ENGINE, { around: 12, steps: 2, top: 2.4 }), x, y, 0), { belly: null }));
    body.push(plain(move(new THREE.CircleGeometry(0.3, 12).rotateY(Math.PI).toNonIndexed(), x, y, -1.52), SOOT));
    body.push(plain(move(spin([[-0.2, 0], [-0.1, 0.14], [0.1, 0.2]], 10), x, y, -1.62), lin(0x80837c)));
    body.push(kaPaint(move(box(0.4, 0.5, 0.9), side * 1.36, y - 0.02, 2.3), { belly: null, tint: () => 0.45 }));
    body.push(decal(CELL.ru.grille, [side * 1.57, y - 0.2, 2.3 + side * 0.36], [side * 1.57, y - 0.2, 2.3 - side * 0.36], [side * 1.57, y + 0.16, 2.3 - side * 0.36], [side * 1.57, y + 0.16, 2.3 + side * 0.36]));
  }
  // the gearbox hump between them and the tall mast the two rotors share
  body.push(kaPaint(hull([[-1.2, 0.3, 0.2, 0.3, 1.0], [-0.4, 0.5, 0.42, 0.3, 1.05], [1.2, 0.46, 0.4, 0.3, 1.0], [2.4, 0.2, 0.15, 0.2, 0.9]], { around: 10, steps: 2, top: 2.6 }), { belly: null }));
  body.push(plain(move(post(0.17, 0.24, KA_UPPER_Y - 1.2, 10), 0, (KA_UPPER_Y + 1.2) / 2, 0), DARK));
  body.push(plain(move(post(0.3, 0.3, 0.1, 10), 0, (KA_UPPER_Y + KA_LOWER_Y) / 2, 0), STEEL));
  // stub wings with a rocket pod, a rack of Vikhr tubes and a pod on each tip
  const panel = wing([{ at: [0.8, 0.1, 0.1], chord: 1.7, thick: 0.24 }, { at: [3.55, 0.0, 0.5], chord: 1.25, thick: 0.15 }]);
  for (const side of [-1, 1]) {
    const flip = geometry => (side > 0 ? geometry : mirrorX(geometry));
    body.push(kaPaint(flip(panel.clone()), { belly: KA_BELLY }));
    body.push(kaPaint(move(spin([[-0.9, 0.02], [-0.6, 0.14], [0.8, 0.14], [1.1, 0.03]], 8), side * 3.62, 0, 1.1), { belly: null }));
    const px = side * 1.75, py = -0.5;
    body.push(plain(move(box(0.08, 0.3, 0.6), px, py + 0.34, 1.0), STEEL));
    body.push(plain(move(spin([[-0.9, 0.215], [-0.6, 0.262], [0.72, 0.262], [0.9, 0.17], [0.9, 0]], 12), px, py, 1.0), lin(0x5a6052)));
    body.push(decal(CELL.ru.pod, [px + 0.21, py - 0.21, 0.095], [px - 0.21, py - 0.21, 0.095], [px - 0.21, py + 0.21, 0.095], [px + 0.21, py + 0.21, 0.095]));
    const vx = side * 2.75, vy = -0.52;
    body.push(plain(move(box(0.08, 0.3, 0.5), vx, vy + 0.3, 1.1), STEEL));
    for (let i = 0; i < 6; i++) body.push(plain(move(tube(0.07, 0.07, 1.7, 6), vx + (i % 3 - 1) * 0.16, vy - Math.floor(i / 3) * 0.16 + 0.08, 0.95), p => (p.z < 0.15 ? DARK : lin(0x4b5340))));
    info.pylons.push([px, py, 0.1], [vx, vy, 0.1]);
  }
  // the 30 mm cannon on the starboard cheek
  body.push(plain(move(box(0.3, 0.36, 1.5), 1.08, -0.55, -1.6), lin(0x3c4038)));
  body.push(plain(rod([1.12, -0.55, -2.3], [1.12, -0.55, -3.9], 0.045, 6), DARK));
  body.push(plain(move(tube(0.07, 0.07, 0.25, 6), 1.12, -0.55, -3.8), DARK));
  // tail: tailplane with a fin on each tip, and the big fin at the very end
  const tailplane = wing([{ at: [0.15, 0.5, 6.3], chord: 0.95, thick: 0.1 }, { at: [1.75, 0.5, 6.5], chord: 0.75, thick: 0.07 }], { under: 1 });
  const tipFin = wing([{ at: [1.75, 0.0, 6.5], chord: 0.8, thick: 0.05 }, { at: [1.75, 0.5, 6.45], chord: 0.95, thick: 0.06 }, { at: [1.75, 1.15, 6.75], chord: 0.6, thick: 0.05 }], { under: 1 });
  for (const side of [-1, 1]) {
    const flip = geometry => (side > 0 ? geometry : mirrorX(geometry));
    body.push(kaPaint(flip(tailplane.clone()), { belly: KA_BELLY }), kaPaint(flip(tipFin.clone()), { belly: null }));
    body.push(decal(CELL.ru.star, [side * 1.79, 0.3, 6.95 + side * 0.25], [side * 1.79, 0.3, 6.95 - side * 0.25], [side * 1.79, 0.8, 6.95 - side * 0.25], [side * 1.79, 0.8, 6.95 + side * 0.25]));
    body.push(hullPatch(KA_FUSELAGE, KA_SHAPE, 3.4, 4.2, 0.3, 0.62, side, CELL.ru.number, 0.012, 3));
  }
  body.push(kaPaint(wing([{ at: [0, 0.45, 6.9], chord: 1.9, thick: 0.2 }, { at: [0, 1.6, 7.6], chord: 1.4, thick: 0.15 }, { at: [0, 2.5, 8.1], chord: 0.85, thick: 0.1 }], { under: 1 }), { belly: null }));
  for (const side of [-1, 1]) body.push(decal(CELL.ru.star, [side * 0.1, 1.2, 8.3 + side * 0.33], [side * 0.1, 1.2, 8.3 - side * 0.33], [side * 0.1, 1.86, 8.3 - side * 0.33], [side * 0.1, 1.86, 8.3 + side * 0.33]));
  group.add(part(body, mats.ru, 'body'));
  group.add(part(glass, mats.glass, 'glass'));
  const lights = [{ at: [-3.66, 0, 1.2], colour: [10, 0, 0], name: 'port' }, { at: [3.66, 0, 1.2], colour: [0, 5, 0.5], name: 'starboard' }, { at: [0, 0.62, 8.55], colour: [7, 7, 6.4], name: 'tail' }];
  group.add(part(lights.map(light => plain(move(new THREE.OctahedronGeometry(0.07, 0), light.at[0], light.at[1], light.at[2]), light.colour)), mats.lamp, 'lamps'));
  info.lights = lights;
  group.add(kaRotor('rotor', KA_UPPER_Y, -1));
  group.add(kaRotor('rotor2', KA_LOWER_Y, 1));
  group.userData.info = info;
  return group;
}

export const AIR_BUILDERS = {
  geran2: buildGeran2, geran2armed: buildGeran2Armed, gerbera: buildGerbera, geran3: buildGeran3,
  orlan: buildOrlan, lancet: buildLancet, kh101: buildKh101, ka52: buildKa52,
};
export { GERAN };
