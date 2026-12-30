// The places built by hand: the bases the helicopter flies from and the landmarks the drones come for. What stands
// where, and how big, is the model's (model/sites.js: a layout is a list of items); here each item is drawn, so the
// picture cannot show a wall the simulation does not have. Each site is one mesh of plain shapes (plus an apron and
// its lamps), built once on the ground as it is there. Nothing here moves; the parked helicopter and the vehicles
// that fight are someone else's.
import { THREE } from './three.js';
import * as DAM from '../model/buildings/dnipro-dam.js';
import { drawWorks } from './scenery-works.js';
import { makeShape, lin, PLAIN } from './scenery-geo.js';
import { makeSceneryMaterial, makeLampMaterial, lampGeometry } from './scenery-shader.js';
import { facesOf } from './actor.js';
import * as BASE_KIT from '../model/actors/base-kit.js';
import { KIT } from '../model/farps.js';
import { RAIL_GAUGE_HALF_M } from '../model/roads.js';
import { COOLING_PROFILE, PYLON_ARMS, GANTRY_POSTS } from '../model/sites.js';

const OLIVE = lin(0.36, 0.39, 0.26), OLIVE_DARK = lin(0.27, 0.30, 0.21), CANVAS = lin(0.47, 0.46, 0.33);
const CONCRETE = lin(0.66, 0.65, 0.61), CONCRETE_DARK = lin(0.50, 0.49, 0.47), ASPHALT = lin(0.27, 0.27, 0.28);
const BALLAST = lin(0.43, 0.40, 0.37);
const EARTH = lin(0.47, 0.40, 0.29), TURF = lin(0.42, 0.46, 0.25);
const STEEL = lin(0.58, 0.60, 0.61), SHEET = lin(0.52, 0.56, 0.55), RUST = lin(0.46, 0.30, 0.21);
const TYRE = lin(0.12, 0.12, 0.12), DARK = lin(0.07, 0.07, 0.08), GLASS = lin(0.16, 0.22, 0.27);
const WHITE = lin(0.86, 0.86, 0.83), RED = lin(0.78, 0.16, 0.12), ORANGE = lin(0.90, 0.42, 0.10);
const CRANE = [lin(0.82, 0.64, 0.18), lin(0.56, 0.62, 0.64), lin(0.74, 0.30, 0.18)];
const WINDOWS = [3.2, 3.4];
const LAMP_PAD = [1.2, 1.7, 3.2], LAMP_EDGE = [0.25, 0.55, 2.6], LAMP_RED = [3.4, 0.22, 0.12], LAMP_FLOOD = [7, 5.2, 2.9];
const APRON_STEP_M = 10;
const APRON_LIFT_M = 0.07;            // the apron lies this far above the ground; polygon offset does the rest far away
const BARE_LIFT_M = 0.02;             // (a base's bare ground: under the pad's plates)
const SOOT = 0.30;                    // what is left of a destroyed landmark keeps this share of its colour
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

let solidMaterial = null, padMaterial = null, lampMaterial = null;
function materials() {
  if (!solidMaterial) {
    solidMaterial = makeSceneryMaterial({ facade: true, litShare: 0.10, litPower: 0.5 });
    padMaterial = makeSceneryMaterial({ facade: true, polygonOffset: 40 });
    padMaterial.depthWrite = false;
    lampMaterial = makeLampMaterial();
  }
}

const lamp = (lamps, p, colour, sizeM, flashes = 0, byDay = 0) => lamps.push(p[0], p[1], p[2], colour[0], colour[1], colour[2], sizeM, flashes, byDay);

// ---- things that stand on a base (each built nose along -z about its own middle)

function wheel(shape, x, y, z, radius, width) {
  shape.drum([x - width / 2, y, z], [x + width / 2, y, z], radius, radius, 8, TYRE, { capA: true, capB: true });
}

/** A three-axle army lorry, about 8 m long. load: 'fuel' (a tank), 'ammo' (a box body under canvas). */
function lorry(shape, load) {
  for (const z of [-2.7, 1.5, 2.9]) {
    wheel(shape, -1.05, 0.6, z, 0.6, 0.5);
    wheel(shape, 1.05, 0.6, z, 0.6, 0.5);
  }
  shape.box(-1.0, 0.75, -3.9, 1.0, 1.15, 3.9, OLIVE_DARK, { noBottom: false });
  shape.box(-0.95, 1.15, -3.9, 0.95, 2.0, -2.9, OLIVE);                       // bonnet
  shape.box(-1.2, 1.15, -2.9, 1.2, 2.75, -1.3, OLIVE);                        // cab
  shape.face([[1.1, 2.0, -2.93], [-1.1, 2.0, -2.93], [-1.1, 2.6, -2.93], [1.1, 2.6, -2.93]], GLASS);
  if (load === 'fuel') {
    shape.drum([0, 2.15, -1.0], [0, 2.15, 3.8], 1.05, 1.05, 10, OLIVE, { capA: true, capB: true });
    shape.box(-0.3, 3.1, 0.9, 0.3, 3.35, 1.9, OLIVE_DARK);
  } else {
    shape.box(-1.25, 1.15, -1.1, 1.25, 2.6, 3.9, CANVAS);
    shape.drum([0, 2.45, -1.1], [0, 2.45, 3.9], 1.25, 1.25, 8, CANVAS, { capA: true, capB: true });
  }
}

/** An arched hangar of ribbed sheet, its doors (at -z) standing open on a dark inside. */
function hangar(shape, halfWidth, height, length) {
  const ARCS = 9;
  const z0 = -length / 2, z1 = length / 2;
  const rim = [];
  for (let i = 0; i <= ARCS; i++) {
    const t = i / ARCS * Math.PI;
    rim.push([Math.cos(t) * halfWidth, Math.sin(t) * height]);
  }
  for (let i = 0; i < ARCS; i++) {
    const a = rim[i], b = rim[i + 1];
    const tone = scale(SHEET, 0.86 + 0.14 * ((i * 7) % 3) / 2);
    shape.face([[a[0], a[1], z1], [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1]], tone);
    shape.face([[0, 0, z0], [b[0], b[1], z0], [a[0], a[1], z0]], scale(SHEET, 0.8));
    shape.face([[0, 0, z1], [a[0], a[1], z1], [b[0], b[1], z1]], scale(SHEET, 0.8));
  }
  const door = halfWidth * 0.62;
  shape.box(-door, 0, z0 - 0.6, door, height * 0.66, z0, DARK, { noBottom: true });
  shape.box(-door - 5, 0, z0 - 0.9, -door + 1.5, height * 0.66, z0 - 0.6, scale(SHEET, 0.7));   // a door slid aside
}

/** An earth bank between two points on the ground (seen from above), flat on top, turf on its back. */
function bank(shape, ax, az, bx, bz, height, base, top) {
  const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
  const nx = -dz / l, nz = dx / l;
  const p = (x, z, side, y) => [x + nx * side, y, z + nz * side];
  const hb = base / 2, ht = top / 2;
  shape.face([p(ax, az, hb, -0.5), p(bx, bz, hb, -0.5), p(bx, bz, ht, height), p(ax, az, ht, height)], [EARTH, EARTH, TURF, TURF]);
  shape.face([p(bx, bz, -hb, -0.5), p(ax, az, -hb, -0.5), p(ax, az, -ht, height), p(bx, bz, -ht, height)], [EARTH, EARTH, TURF, TURF]);
  shape.face([p(ax, az, ht, height), p(bx, bz, ht, height), p(bx, bz, -ht, height), p(ax, az, -ht, height)], TURF);
  shape.face([p(ax, az, -hb, -0.5), p(ax, az, hb, -0.5), p(ax, az, ht, height), p(ax, az, -ht, height)], EARTH);
  shape.face([p(bx, bz, hb, -0.5), p(bx, bz, -hb, -0.5), p(bx, bz, -ht, height), p(bx, bz, ht, height)], EARTH);
}

/** A revetment: three banks round a parking spot, open toward -z. */
function revetment(shape, halfWidth, depth, height) {
  bank(shape, -halfWidth, depth, halfWidth, depth, height, 8, 1.6);
  bank(shape, -halfWidth, depth, -halfWidth, -depth * 0.6, height, 8, 1.6);
  bank(shape, halfWidth, -depth * 0.6, halfWidth, depth, height, 8, 1.6);
}

/** A windsock on its pole, streaming toward -z. */
function windsock(shape) {
  shape.tube(0, 0, 0, 6.5, 0.07, 0.05, 5, WHITE);
  const rings = [[0, 0.45], [-1.0, 0.38], [-2.0, 0.30], [-3.0, 0.20]];
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    shape.drum([0, 6.3 - i * 0.12, a[0]], [0, 6.3 - (i + 1) * 0.12, b[0]], a[1], b[1], 6, i % 2 ? WHITE : ORANGE);
  }
}

/** A mast in red and white bands. stays: with its guy wires (which are drawn and cannot be hit). */
function mast(shape, height, stays) {
  const BANDS = 6;
  for (let i = 0; i < BANDS; i++) {
    const y0 = height * i / BANDS, y1 = height * (i + 1) / BANDS;
    shape.tube(0, 0, y0, y1, 0.45 - 0.3 * i / BANDS, 0.45 - 0.3 * (i + 1) / BANDS, 4, i % 2 ? WHITE : RED);
  }
  if (stays) for (const [x, z] of [[9, 0], [-4.5, 7.8], [-4.5, -7.8]]) shape.drum([x, 0, z], [0, height * 0.7, 0], 0.04, 0.04, 3, STEEL);
}

function crates(shape, count) {
  for (let i = 0; i < count; i++) {
    const x = (i % 3) * 1.5 - 1.5, z = Math.floor(i / 3) * 1.1;
    shape.box(x - 0.6, 0, z - 0.4, x + 0.6, 0.5 + 0.5 * ((i * 3) % 2), z + 0.4, i % 2 ? OLIVE : OLIVE_DARK);
  }
}

// ---- the apron: a slab laid over the ground as it is, the pad's paint drawn by the shader

const TRODDEN = lin(0.66, 0.555, 0.385);         // earth that lorries and boots have worn bare
function apronMesh(site, point, halfWidth, halfLength, bare, ringM) {
  const shape = makeShape();
  const colour = bare ? TRODDEN : CONCRETE;
  const nx = Math.round(halfWidth * 2 / APRON_STEP_M), nz = Math.round(halfLength * 2 / APRON_STEP_M);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const right = -halfWidth + i * halfWidth * 2 / nx, ahead = -halfLength + j * halfLength * 2 / nz;
      const p = point(right, ahead, bare ? BARE_LIFT_M : APRON_LIFT_M);
      shape.vertex(p[0], p[1], p[2], 0, 1, 0, colour, PLAIN, right, ahead);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      shape.tri(a, b, c);
      shape.tri(b, d, c);
    }
  }
  const material = makeSceneryMaterial({ apron: true, polygonOffset: 16, apronBox: [halfWidth, halfLength, bare ? 1 : 0, ringM] });
  const mesh = new THREE.Mesh(shape.build(), material);
  mesh.position.set(site.x, site.y, site.z);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---- a forward base: the designer's kit (model/actors/base-kit.js), its parts faces of the site's one mesh

const kitFaces = new Map();
const paint = colour => lin((colour >> 16 & 255) / 255, (colour >> 8 & 255) / 255, (colour & 255) / 255);
/** The faces of one of the kit's things, turned to look along -z as an item does: [{ points, colour, info }]. What moves of it (the windsock's sleeve) is engine/base-crew.js's. */
function facesOfKit(name, detail) {
  const key = name + detail;
  if (kitFaces.has(key)) return kitFaces.get(key);
  const faces = facesOf(BASE_KIT, { variant: KIT[name], detail }).filter(face => face.joint === 0).map(({ colour, tag, points }) => ({
    points: points.map(([x, y, z]) => [-x, y, -z]), colour: paint(colour), info: tag === 'light' ? [0, 0, KIT_GLOW] : PLAIN,
  }));
  kitFaces.set(key, faces);
  return faces;
}
const KIT_GLOW = 0.35;                // a lamp's glass shows this much of its own colour without any light on it
function drawFaces(shape, faces) {
  for (const { points, colour, info } of faces) {
    for (let i = 2; i < points.length; i += 2) shape.face(i + 1 < points.length ? [points[0], points[i - 1], points[i], points[i + 1]] : [points[0], points[i - 1], points[i]], colour, info);
  }
}
/**
 * The pad: steel plates on the ground as it lies there, each cut where the ground may bend. Its layers are a hand's
 * breadth thick in all, too little for the depth buffer from afar: they are painted one over the other in the order
 * they were built in, and leave no mark in it.
 */
function padMesh(map, site, item, detail) {
  const shape = makeShape(), cos = Math.cos(item.heading), sin = Math.sin(item.heading);
  const corner = (x, y, z) => { const wx = item.x + x * cos - z * sin, wz = item.z + x * sin + z * cos; return [wx - site.x, map.heightAt(wx, wz) - site.y + y + BARE_LIFT_M, wz - site.z]; };
  for (const { points, colour, info } of facesOfKit('pad', detail)) {
    const ys = points.map(p => p[1]), top = Math.max(...ys);
    if (Math.min(...ys) < top - 1e-6 || points.length !== 4) continue;                       // (its edges are lower than a boot's sole)
    const [a, b, , d] = seamOf(points), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / PAD_STEP_M)), m = Math.max(1, Math.ceil(Math.hypot(d[0] - a[0], d[2] - a[2]) / PAD_STEP_M));
    if ((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) <= 0) continue;         // the undersides
    const at = (u, v) => corner(a[0] + (b[0] - a[0]) * u + (d[0] - a[0]) * v, top, a[2] + (b[2] - a[2]) * u + (d[2] - a[2]) * v);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) shape.face([at(i / n, j / m), at((i + 1) / n, j / m), at((i + 1) / n, (j + 1) / m), at(i / n, (j + 1) / m)], points[0] === a ? colour : SEAM, info);
  }
  const mesh = new THREE.Mesh(shape.build(), padMaterial);
  mesh.position.set(site.x, site.y, site.z);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2;                                                                       // after the ground, whichever is nearer
  return mesh;
}
const PAD_STEP_M = 6, SEAM_LEAST_M = 0.03, SEAM_M = 0.09, SEAM = lin(0.36, 0.38, 0.33);
/** The seams between the plates are thinner than a pixel from any distance and would break into dots: wider, and paler for it. */
function seamOf(points) {
  const xs = points.map(p => p[0]), zs = points.map(p => p[2]), wide = Math.max(...xs) - Math.min(...xs), long = Math.max(...zs) - Math.min(...zs);
  if (Math.min(wide, long) > SEAM_LEAST_M) return points;
  const k = wide < long ? 0 : 2, middle = (Math.max(...points.map(p => p[k])) + Math.min(...points.map(p => p[k]))) / 2;
  return points.map(p => p.map((v, i) => (i === k ? middle + Math.sign(v - middle) * SEAM_M / 2 : v)));
}

// ---- landmarks' own things

/** A portal crane: four legs astride the quay rails, a turning house, a tall jib out over the water (toward -z). down: only its legs are left. */
function portalCrane(shape, colour, down, lampAt) {
  const steel = colour, dark = scale(colour, 0.7);
  for (const [x, z] of [[-5, -5], [5, -5], [5, 5], [-5, 5]]) shape.drum([x, 0, z], [x * 0.55, 15, z * 0.55], 0.55, 0.45, 4, steel);
  shape.box(-3.6, 15, -3.6, 3.6, 16.4, 3.6, dark, { noBottom: false });
  if (down) return;
  shape.box(-3.2, 16.4, -2.5, 3.2, 21.5, 6.5, steel, { windows: [3.2, 5.1] });      // the machine house
  shape.drum([-2.2, 21.5, 1], [0, 33, 0.5], 0.35, 0.3, 4, steel);                    // the A-frame
  shape.drum([2.2, 21.5, 1], [0, 33, 0.5], 0.35, 0.3, 4, steel);
  shape.drum([0, 21.5, 5.5], [0, 33, 0.5], 0.3, 0.3, 4, dark);
  const tip = [0, 46, -30];
  shape.drum([-1.3, 20, -2.5], tip, 0.6, 0.3, 4, steel);                             // the jib
  shape.drum([1.3, 20, -2.5], tip, 0.6, 0.3, 4, steel);
  shape.drum([0, 33, 0.5], [0, 37, -15], 0.12, 0.12, 3, DARK);                       // its stays
  shape.drum([0, 33, 0.5], tip, 0.12, 0.12, 3, DARK);
  shape.drum([tip[0], tip[1], tip[2]], [0, 30, -30], 0.06, 0.06, 3, DARK);           // the hoist rope and hook block
  shape.box(-0.7, 28.5, -30.7, 0.7, 30, -29.3, dark, { noBottom: false });
  lampAt(tip[0], tip[1] + 0.6, tip[2], LAMP_RED, 0.8, 0, 1);
}

function silos(shape, count, R, H) {
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * (R * 2 + 0.3);
    for (const z of [-R - 0.1, R + 0.1]) shape.tube(x, z, -2, H, R, R, 12, scale(CONCRETE, 0.92 + 0.08 * (i % 2)), { cap: true, colorTop: CONCRETE });
  }
  const half = count * (R + 0.15);
  shape.box(-half, H, -2.5, half, H + 3.6, 2.5, SHEET, { top: CONCRETE_DARK });        // the gallery along the top
  shape.box(half, -2, -6, half + 9, H + 14, 6, CONCRETE, { top: CONCRETE_DARK, windows: [3, 6] });   // the elevator tower
  shape.drum([half + 4.5, H + 8, -6], [half + 4.5, 6, -34], 1.1, 1.1, 4, SHEET);       // a conveyor down to the quay
}

function shedHall(shape, halfWidth, halfLength, eave, ridge, wall, roof) {
  if (ridge <= eave) {
    // burnt out: the walls stand, the roof has fallen in
    shape.box(-halfWidth, -2, -halfLength, halfWidth, eave, halfLength, wall, { top: DARK });
    return;
  }
  shape.box(-halfWidth, -2, -halfLength, halfWidth, eave, halfLength, wall, { noTop: true });
  shape.face([[-halfWidth, eave, halfLength], [0, ridge, halfLength], [0, ridge, -halfLength], [-halfWidth, eave, -halfLength]], roof);
  shape.face([[0, ridge, halfLength], [halfWidth, eave, halfLength], [halfWidth, eave, -halfLength], [0, ridge, -halfLength]], scale(roof, 0.92));
  shape.face([[-halfWidth, eave, halfLength], [halfWidth, eave, halfLength], [0, ridge, halfLength]], wall);
  shape.face([[halfWidth, eave, -halfLength], [-halfWidth, eave, -halfLength], [0, ridge, -halfLength]], wall);
}

/** A tall chimney in bands, red lamps half way up and at the lip. broken: what is left of one, no paint, no lamps. */
function chimney(shape, item, lampAt) {
  const { height, footR, topR } = item;
  const BANDS = item.broken ? 6 : 14;
  for (let i = 0; i < BANDS; i++) {
    const t0 = i / BANDS, t1 = (i + 1) / BANDS;
    const striped = !item.broken && i >= BANDS - 6;
    const colour = striped ? (i % 2 ? WHITE : RED) : scale(CONCRETE, 0.9);
    shape.tube(0, 0, height * t0, height * t1, footR + (topR - footR) * t0, footR + (topR - footR) * t1, 10, colour);
  }
  shape.tube(0, 0, height - 0.5, height, topR * 0.8, topR * 0.8, 10, DARK, { cap: true });
  if (item.broken) return;
  lampAt(0, height + 1, 0, LAMP_RED, 1.0, 0, 1);
  lampAt(topR + 0.5, height * 0.55, 0, LAMP_RED, 1.0, 0, 1);
  lampAt(-topR - 0.5, height * 0.55, 0, LAMP_RED, 1.0, 0, 1);
}

function coolingTower(shape, height, radius) {
  for (let i = 0; i < COOLING_PROFILE.length - 1; i++) {
    const a = COOLING_PROFILE[i], b = COOLING_PROFILE[i + 1];
    shape.tube(0, 0, height * a[0] - 1, height * b[0], radius * a[1], radius * b[1], 14, scale(CONCRETE, 0.95 - 0.1 * a[0]), { colorTop: scale(CONCRETE, 0.95 - 0.1 * b[0]) });
  }
  shape.tube(0, 0, height - 2, height - 1.5, radius * 0.66, radius * 0.66, 14, DARK, { cap: true });
}

const HALL_LOOK = {
  boiler: [CONCRETE, [4.5, 9.5]], lantern: [scale(CONCRETE, 0.85), [4.5, 4]], turbine: [scale(CONCRETE, 0.9), [4.5, 8.5]], annexe: [CONCRETE_DARK, null],
};

// ---- one drawing for each kind of item of a layout (model/sites.js), in the item's own frame

const DRAW = {
  industry(shape, item, lampAt) {
    drawWorks(shape, item);
    for (const p of item.lamps) lampAt(...p, LAMP_RED, 1, 0, 1);
    drawFaces(shape, facesOf(item, item, []).map(({ points, colour }) => ({ points, colour: paint(colour) })));
  },
  dam(shape, item) {
    drawFaces(shape, facesOf(DAM, item, []).map(({ points, colour }) => ({ points, colour: paint(colour) })));
  },
  railYard: drawWorks, factory: drawWorks,
  hangar: (shape, item) => hangar(shape, item.halfWidth, item.height, item.length),
  hut(shape) {
    // the control hut between the hangars: two storeys and a glazed cab
    shape.box(-6, -1, -5, 6, 6.8, 5, CONCRETE, { windows: WINDOWS, top: ASPHALT });
    shape.box(-2.6, 6.8, -2.6, 2.6, 9.6, 2.6, GLASS, { top: CONCRETE_DARK, info: [0, 0, 0.02] });
    shape.box(-3.0, 9.6, -3.0, 3.0, 9.9, 3.0, CONCRETE_DARK);
  },
  revetment: (shape, item) => revetment(shape, item.halfWidth, item.depth, item.height),
  lorry: (shape, item) => lorry(shape, item.load),
  crates: (shape, item) => crates(shape, item.count),
  windsock: shape => windsock(shape),
  mast(shape, item, lampAt, wires) {
    mast(shape, item.height, wires);
    lampAt(0, item.height + 0.5, 0, LAMP_RED, 0.9, 0.5, 1);
  },
  crane: (shape, item, lampAt) => portalCrane(shape, CRANE[item.n % CRANE.length], item.down, lampAt),
  silos: (shape, item) => silos(shape, item.count, item.radius, item.height),
  shed: (shape, item) => shedHall(shape, item.halfWidth, item.halfLength, item.eave, item.ridge, scale(SHEET, 0.9), RUST),
  hall(shape, item) {
    for (const b of item.boxes) {
      const [colour, windows] = HALL_LOOK[b[6]];
      shape.box(b[0], b[1], b[2], b[3], b[4], b[5], colour, windows ? { windows, top: ASPHALT } : { top: ASPHALT });
    }
  },
  duct: shape => shape.drum([0, 20, -16], [0, 14, -44], 1.4, 1.4, 6, STEEL),
  chimney,
  cooling: (shape, item) => coolingTower(shape, item.height, item.radius),
  tank: (shape, item) => shape.tube(0, 0, -2, item.height, item.radius, item.radius, 14, WHITE, { cap: true, colorTop: scale(WHITE, 0.9) }),
  gantry(shape) {
    for (const x of GANTRY_POSTS) shape.drum([x, 0, 0], [x, 11, 0], 0.25, 0.2, 4, STEEL);
    shape.box(-41, 11, -0.4, 41, 11.9, 0.4, STEEL, { noBottom: false });
    for (let x = -34; x <= 34; x += 6.8) {
      shape.box(x - 0.6, 0, 3.4, x + 0.6, 2.4, 4.6, CONCRETE_DARK);
      shape.tube(x, 4, 2.4, 5.4, 0.28, 0.2, 5, lin(0.50, 0.33, 0.24));
    }
  },
  transformer(shape) {
    shape.box(-4, 0, -3, 4, 4.6, 3, STEEL, { top: scale(STEEL, 0.8) });
    for (const x of [-2.4, 0, 2.4]) shape.tube(x, 0, 4.6, 7.0, 0.3, 0.18, 5, lin(0.50, 0.33, 0.24));
    shape.box(-5.5, 0.4, -2.2, -4, 3.8, 2.2, CONCRETE_DARK);
  },
  house: shape => shape.box(-9, -1, -6, 9, 4.2, 6, WHITE, { windows: WINDOWS, top: ASPHALT }),
  // a forward base's things; the pad has a mesh of its own (padMesh)
  ...Object.fromEntries(Object.keys(KIT).filter(name => name !== 'pad').map(name => [name, (shape, item, lampAt, wires, detail) => {
    drawFaces(shape, facesOfKit(name, detail));
    if (name === 'floodlight') for (const x of [-0.36, 0.36]) lampAt(x, 4.81, -0.3, LAMP_FLOOD, 0.9);
    if (name === 'cabin') lampAt(-1.89, 6, 1, LAMP_RED, 0.5, 0.5);
  }])),
  pylon(shape, item, lampAt) {
    const height = item.height;
    for (const [x, z] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) shape.drum([x, 0, z], [x * 0.2, height, z * 0.2], 0.18, 0.12, 3, STEEL);
    for (const y of PYLON_ARMS) shape.box(-8 + y * 3, height * y, -0.25, 8 - y * 3, height * y + 0.4, 0.25, STEEL, { noBottom: false });
    lampAt(0, height + 0.5, 0, LAMP_RED, 0.8, 0, 1);
  },
};

/** A bridge's spans and piers (model/sites.js: layoutBridge), in the bridge's own frame: x along it. */
function drawBridge(shape, layout) {
  const hw = layout.halfWidth, T = layout.thick, rail = layout.rail;
  shape.at(new THREE.Matrix4().makeRotationY(layout.yaw));
  for (const span of layout.spans) {
    const a = { s: span.s0 }, b = { s: span.s1 }, ay = span.y0, by = span.y1;
    shape.face([[a.s, ay, hw], [b.s, by, hw], [b.s, by, -hw], [a.s, ay, -hw]], rail ? BALLAST : ASPHALT);
    shape.face([[a.s, ay - T, hw], [b.s, by - T, hw], [b.s, by, hw], [a.s, ay, hw]], CONCRETE);
    shape.face([[b.s, by - T, -hw], [a.s, ay - T, -hw], [a.s, ay, -hw], [b.s, by, -hw]], CONCRETE);
    shape.face([[a.s, ay - T, -hw], [b.s, by - T, -hw], [b.s, by - T, hw], [a.s, ay - T, hw]], CONCRETE_DARK);
    if (rail) {
      // the track: two rails proud of the ballast
      for (const side of [-1, 1]) {
        const z0 = side * RAIL_GAUGE_HALF_M - 0.08, z1 = side * RAIL_GAUGE_HALF_M + 0.08;
        shape.face([[a.s, ay + 0.15, z1], [b.s, by + 0.15, z1], [b.s, by + 0.15, z0], [a.s, ay + 0.15, z0]], scale(STEEL, 0.7));
      }
      continue;
    }
    // kerbs and a rail either side
    for (const side of [-1, 1]) {
      const z0 = side * (hw - 0.5), z1 = side * hw;
      shape.face([[a.s, ay + 1.0, z1], [b.s, by + 1.0, z1], [b.s, by, z1], [a.s, ay, z1]], scale(STEEL, 0.8), PLAIN, null, true);
      shape.face([[a.s, ay + 0.25, Math.max(z0, z1)], [b.s, by + 0.25, Math.max(z0, z1)], [b.s, by + 0.25, Math.min(z0, z1)], [a.s, ay + 0.25, Math.min(z0, z1)]], CONCRETE);
    }
  }
  for (const pier of layout.piers) {
    shape.box(pier.s - 1.4, pier.foot, -hw + 1.2, pier.s + 1.4, pier.top, hw - 1.2, CONCRETE, { noTop: true });
    shape.box(pier.s - 2.2, pier.foot, -hw + 0.4, pier.s + 2.2, Math.min(pier.top - 1.5, 1.2), hw - 0.4, CONCRETE_DARK);
  }
  shape.at(null);
}

/** A base's pad lights and its apron. */
function drawApron(map, layout, shape, lamps, extra) {
  const { halfWidth, halfLength, bare, ringM } = layout.apron;
  const point = (right, ahead, height = 0) => {
    const wx = layout.worldX(right, ahead), wz = layout.worldZ(right, ahead);
    return [wx - layout.x, map.heightAt(wx, wz) - layout.y + height, wz - layout.z];
  };
  if (bare) {
    // (the pad's own four lamps, at its corners)
    for (const [right, ahead] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lamp(lamps, point(right * 11.34, ahead * 11.34, 0.12), LAMP_PAD, 0.35);
  } else {
    // the pad's lights: a ring round the H, then blue ones along the apron's edge
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.5) / 8 * Math.PI * 2;
      const p = point(Math.cos(t) * (ringM + 2), Math.sin(t) * (ringM + 2), 0.3);
      lamp(lamps, p, LAMP_PAD, 0.45);
      shape.box(p[0] - 0.12, p[1] - 0.3, p[2] - 0.12, p[0] + 0.12, p[1], p[2] + 0.12, DARK);
    }
    for (let right = -halfWidth; right <= halfWidth; right += 20) {
      lamp(lamps, point(right, halfLength, 0.3), LAMP_EDGE, 0.35);
      lamp(lamps, point(right, -halfLength, 0.3), LAMP_EDGE, 0.35);
    }
    for (let ahead = -halfLength + 20; ahead < halfLength; ahead += 20) {
      lamp(lamps, point(-halfWidth, ahead, 0.3), LAMP_EDGE, 0.35);
      lamp(lamps, point(halfWidth, ahead, 0.3), LAMP_EDGE, 0.35);
    }
  }
  extra.push(apronMesh(layout, point, halfWidth, halfLength, bare, ringM));
}

/**
 * The shape of a layout, about the layout's own middle: what drawSite makes a mesh of (and what the tests hold the
 * simulation's solids to). wires: with the guy wires, which are drawn and are not solid. detail: false for what is seen of a forward base from afar.
 */
export function siteShape(layout, lamps = [], wires = true, detail = true) {
  const shape = makeShape();
  const v = new THREE.Vector3();
  for (const item of layout.items) {
    if (item.type === 'pad') continue;
    const m = new THREE.Matrix4().makeRotationY(-item.heading);
    m.setPosition(item.x - layout.x, item.y - layout.y, item.z - layout.z);
    shape.at(m);
    DRAW[item.type](shape, item, (x, y, z, colour, sizeM, flashes, byDay) => {
      v.set(x, y, z).applyMatrix4(m);
      lamp(lamps, [v.x, v.y, v.z], colour, sizeM, flashes, byDay);
    }, wires, detail);
  }
  shape.at(null);
  if (layout.kind === 'bridge') drawBridge(shape, layout);
  return shape;
}

const KIT_NEAR_M = 700;               // a forward base has its small parts nearer than this
function standing(layout, geometry) {
  const mesh = new THREE.Mesh(geometry, solidMaterial);
  mesh.position.set(layout.x, layout.y, layout.z);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.customDepthMaterial = solidMaterial.userData.depth;
  return mesh;
}
/** The same geometry in small numbers, a little over half the room: for shapes of many small faces with no windows. */
function slim(geometry) {
  const { normal, aColor, aInfo } = geometry.attributes, count = normal.count;
  const pack = (from, Kind, most) => { const to = new Kind(count * 4); for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) to[i * 4 + k] = Math.round(from.array[i * 3 + k] * most); return new THREE.BufferAttribute(to, 4, true); };
  geometry.setAttribute('normal', pack(normal, Int8Array, 127));
  geometry.setAttribute('aColor', pack(aColor, Uint16Array, 65535));
  geometry.setAttribute('aInfo', pack(aInfo, Uint8Array, 255));
  geometry.setAttribute('aUv', new THREE.BufferAttribute(new Int8Array(count * 4).fill(-1), 4));
  geometry.setAttribute('aStyle', new THREE.BufferAttribute(new Uint8Array(count * 4), 4));
  return geometry;
}

/**
 * One layout (model/sites.js) as meshes: { x, z, radius, solid: [meshes], lamps: mesh or null, triangles, rangeM }.
 * A mesh with userData.fromM or toM is drawn only from that far off, or only to there. A destroyed landmark's layout is drawn blackened.
 */
export function drawSite(map, layout) {
  materials();
  const lamps = [], extra = [];
  const shape = siteShape(layout, lamps);
  if (layout.apron) drawApron(map, layout, shape, lamps, extra);
  const geometry = shape.build();
  if (layout.ruined && layout.assetId) {
    const colour = geometry.getAttribute('aColor').array, info = geometry.getAttribute('aInfo').array;
    for (let i = 0; i < colour.length; i++) colour[i] *= SOOT;
    for (let i = 2; i < info.length; i += 3) info[i] = 0;                // and no window of it is lit
  }
  const solid = standing(layout, geometry);
  const all = [solid, ...extra];
  if (layout.kind === 'farp') {
    // the whole kit near the eye, its big parts from afar; the pad beside it the same way
    const pad = layout.items.find(item => item.type === 'pad'), far = standing(layout, slim(siteShape(layout, [], false, false).build()));
    slim(geometry);
    const nearBy = [solid, padMesh(map, layout, pad, true)], away = [far, padMesh(map, layout, pad, false)];
    for (const mesh of nearBy) mesh.userData.toM = KIT_NEAR_M;
    for (const mesh of away) mesh.userData.fromM = KIT_NEAR_M;
    all.push(nearBy[1], ...away);
  }
  let lampMesh = null;
  if (lamps.length && !(layout.ruined && layout.assetId)) {
    lampMesh = new THREE.Mesh(lampGeometry(lamps), lampMaterial);
    lampMesh.position.set(layout.x, layout.y, layout.z);
    lampMesh.updateMatrix();
    lampMesh.matrixAutoUpdate = false;
    lampMesh.renderOrder = 5;
  }
  let triangles = 0;
  for (const mesh of all) if (!mesh.userData.fromM) triangles += mesh.geometry.index.count / 3;
  return { x: layout.x, z: layout.z, radius: solid.geometry.boundingSphere.radius, solid: all, lamps: lampMesh, triangles, rangeM: layout.rangeM || 0 };
}
