// The places built by hand: the bases the helicopter flies from and the landmarks the drones come for. Each is one
// mesh of plain shapes (plus an apron and its lamps), built once where the map says it stands, on the ground as it
// is there. Nothing here moves; the parked helicopter and the vehicles that fight are someone else's.
import { THREE } from './three.js';
import { makeShape, lin, PLAIN } from './scenery-geo.js';
import { makeSceneryMaterial, makeLampMaterial, lampGeometry } from './scenery-shader.js';
import { place } from '../model/geo.js';
import { findCrossings, RAIL_GAUGE_HALF_M } from '../model/roads.js';
import { ASSETS } from '../model/places.js';

const OLIVE = lin(0.36, 0.39, 0.26), OLIVE_DARK = lin(0.27, 0.30, 0.21), CANVAS = lin(0.47, 0.46, 0.33);
const CONCRETE = lin(0.66, 0.65, 0.61), CONCRETE_DARK = lin(0.50, 0.49, 0.47), ASPHALT = lin(0.27, 0.27, 0.28);
const BALLAST = lin(0.43, 0.40, 0.37);
const EARTH = lin(0.47, 0.40, 0.29), TURF = lin(0.42, 0.46, 0.25);
const STEEL = lin(0.58, 0.60, 0.61), SHEET = lin(0.52, 0.56, 0.55), RUST = lin(0.46, 0.30, 0.21);
const TYRE = lin(0.12, 0.12, 0.12), DARK = lin(0.07, 0.07, 0.08), GLASS = lin(0.16, 0.22, 0.27);
const WHITE = lin(0.86, 0.86, 0.83), RED = lin(0.78, 0.16, 0.12), ORANGE = lin(0.90, 0.42, 0.10);
const CRANE = [lin(0.82, 0.64, 0.18), lin(0.56, 0.62, 0.64), lin(0.74, 0.30, 0.18)];
const WINDOWS = [3.2, 3.4];
const LAMP_PAD = [1.2, 1.7, 3.2], LAMP_EDGE = [0.25, 0.55, 2.6], LAMP_RED = [3.4, 0.22, 0.12], LAMP_DIM = [0.9, 1.0, 1.3];
const PAD_CLEAR_M = 25;               // nothing stands this close to where the helicopter parks
const APRON_STEP_M = 10;
const APRON_LIFT_M = 0.07;            // the apron lies this far above the ground; polygon offset does the rest far away
const DECK_ABOVE_WATER_M = 15;
const DECK_WIDTH_M = 13;
const SPAN_M = 42;
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

let solidMaterial = null, lampMaterial = null;
function materials() {
  if (!solidMaterial) {
    solidMaterial = makeSceneryMaterial({ facade: true, litShare: 0.10, litPower: 0.5 });
    lampMaterial = makeLampMaterial();
  }
}

// ---- placing things on the ground round a point

/**
 * A site's own frame: `right` and `ahead` in metres from its middle, turned by a heading. at(right, ahead, turn)
 * gives the matrix that stands an object (nose along -z) there on the ground; point() the same spot as numbers.
 */
function makeFrame(map, x, z, yaw) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
  const y = map.heightAt(x, z);
  const worldX = (right, ahead) => x + rx * right + fx * ahead;
  const worldZ = (right, ahead) => z + rz * right + fz * ahead;
  const ground = (right, ahead) => map.heightAt(worldX(right, ahead), worldZ(right, ahead)) - y;
  function at(right, ahead, turn = 0, lift = 0) {
    const m = new THREE.Matrix4().makeRotationY(-(yaw + turn));
    m.setPosition(rx * right + fx * ahead, ground(right, ahead) + lift, rz * right + fz * ahead);
    return m;
  }
  const point = (right, ahead, height = 0) => [rx * right + fx * ahead, ground(right, ahead) + height, rz * right + fz * ahead];
  return { x, y, z, yaw, at, point, ground, worldX, worldZ };
}

function finishSite(frame, shape, lamps, extra, keepOut) {
  materials();
  const solid = new THREE.Mesh(shape.build(), solidMaterial);
  solid.position.set(frame.x, frame.y, frame.z);
  solid.updateMatrix();
  solid.matrixAutoUpdate = false;
  solid.customDepthMaterial = solidMaterial.userData.depth;
  const all = [solid, ...extra];
  let lampMesh = null;
  if (lamps.length) {
    lampMesh = new THREE.Mesh(lampGeometry(lamps), lampMaterial);
    lampMesh.position.set(frame.x, frame.y, frame.z);
    lampMesh.updateMatrix();
    lampMesh.matrixAutoUpdate = false;
    lampMesh.renderOrder = 5;
  }
  let triangles = 0;
  for (const mesh of all) triangles += mesh.geometry.index.count / 3;
  return { x: frame.x, z: frame.z, radius: solid.geometry.boundingSphere.radius, solid: all, lamps: lampMesh, keepOut, triangles };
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
function revetment(shape, halfWidth, depth) {
  bank(shape, -halfWidth, depth, halfWidth, depth, 3.6, 8, 1.6);
  bank(shape, -halfWidth, depth, -halfWidth, -depth * 0.6, 3.6, 8, 1.6);
  bank(shape, halfWidth, -depth * 0.6, halfWidth, depth, 3.6, 8, 1.6);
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

/** A mast in red and white bands. */
function mast(shape, height) {
  const BANDS = 6;
  for (let i = 0; i < BANDS; i++) {
    const y0 = height * i / BANDS, y1 = height * (i + 1) / BANDS;
    shape.tube(0, 0, y0, y1, 0.45 - 0.3 * i / BANDS, 0.45 - 0.3 * (i + 1) / BANDS, 4, i % 2 ? WHITE : RED);
  }
  for (const [x, z] of [[9, 0], [-4.5, 7.8], [-4.5, -7.8]]) shape.drum([x, 0, z], [0, height * 0.7, 0], 0.04, 0.04, 3, STEEL);
}

function tent(shape, halfWidth, halfLength, ridge) {
  const wall = 1.4;
  shape.box(-halfWidth, 0, -halfLength, halfWidth, wall, halfLength, CANVAS, { noTop: true });
  shape.face([[-halfWidth, wall, halfLength], [-halfWidth, wall, -halfLength], [0, ridge, -halfLength], [0, ridge, halfLength]].reverse(), scale(CANVAS, 1.08));
  shape.face([[halfWidth, wall, -halfLength], [halfWidth, wall, halfLength], [0, ridge, halfLength], [0, ridge, -halfLength]].reverse(), scale(CANVAS, 0.95));
  shape.face([[-halfWidth, wall, halfLength], [halfWidth, wall, halfLength], [0, ridge, halfLength]], CANVAS);
  shape.face([[halfWidth, wall, -halfLength], [-halfWidth, wall, -halfLength], [0, ridge, -halfLength]], CANVAS);
}

/** Camouflage netting thrown over poles: a low uneven canopy, mottled, seen from both sides. */
function net(shape, radius, height) {
  const tones = [OLIVE, OLIVE_DARK, lin(0.45, 0.42, 0.28), lin(0.30, 0.36, 0.20)];
  const SIDES = 9;
  const rim = [];
  for (let i = 0; i < SIDES; i++) {
    const t = i / SIDES * Math.PI * 2;
    const r = radius * (0.85 + 0.3 * ((i * 5) % 4) / 3);
    rim.push([Math.cos(t) * r, i % 2 ? 0.2 : height * 0.55, Math.sin(t) * r]);
  }
  for (let i = 0; i < SIDES; i++) {
    const a = rim[i], b = rim[(i + 1) % SIDES];
    shape.face([[0, height, 0], b, a], [tones[i % 4], tones[(i + 1) % 4], tones[(i + 2) % 4]], PLAIN, null, true);
  }
}

function crates(shape, count) {
  for (let i = 0; i < count; i++) {
    const x = (i % 3) * 1.5 - 1.5, z = Math.floor(i / 3) * 1.1;
    shape.box(x - 0.6, 0, z - 0.4, x + 0.6, 0.5 + 0.5 * ((i * 3) % 2), z + 0.4, i % 2 ? OLIVE : OLIVE_DARK);
  }
}

// ---- the apron: a slab laid over the ground as it is, the pad's paint drawn by the shader

function apronMesh(frame, halfWidth, halfLength, steel, ringM) {
  const shape = makeShape();
  const colour = steel ? lin(0.58, 0.57, 0.54) : CONCRETE;
  const nx = Math.round(halfWidth * 2 / APRON_STEP_M), nz = Math.round(halfLength * 2 / APRON_STEP_M);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const right = -halfWidth + i * halfWidth * 2 / nx, ahead = -halfLength + j * halfLength * 2 / nz;
      const p = frame.point(right, ahead, APRON_LIFT_M);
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
  const material = makeSceneryMaterial({ apron: true, polygonOffset: 16, apronBox: [halfWidth, halfLength, steel ? 1 : 0, ringM] });
  const mesh = new THREE.Mesh(shape.build(), material);
  mesh.position.set(frame.x, frame.y, frame.z);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---- bases

function airbase(map, base) {
  const frame = makeFrame(map, base.x, base.z, base.headingDeg * Math.PI / 180);
  const shape = makeShape();
  const lamps = [];
  const HALF_W = 60, HALF_L = 40, RING = 11;
  for (const right of [-33, 33]) {
    shape.at(frame.at(right, -64));
    hangar(shape, 13, 10.5, 36);
  }
  // the control hut between the hangars: two storeys and a glazed cab
  shape.at(frame.at(0, -62));
  shape.box(-6, -1, -5, 6, 6.8, 5, CONCRETE, { windows: WINDOWS, top: ASPHALT });
  shape.box(-2.6, 6.8, -2.6, 2.6, 9.6, 2.6, GLASS, { top: CONCRETE_DARK, info: [0, 0, 0.02] });
  shape.box(-3.0, 9.6, -3.0, 3.0, 9.9, 3.0, CONCRETE_DARK);
  for (const [right, ahead, turn] of [[-50, -10, Math.PI / 2], [-50, 22, Math.PI / 2], [50, 22, -Math.PI / 2]]) {
    shape.at(frame.at(right, ahead, turn));
    revetment(shape, 11, 9);
  }
  shape.at(frame.at(36, -24, 1.2));
  lorry(shape, 'fuel');
  shape.at(frame.at(47, -30, 1.35));
  lorry(shape, 'ammo');
  shape.at(frame.at(-50, 20, 0.3));
  crates(shape, 9);
  shape.at(frame.at(-66, 46, 0.9));
  windsock(shape);
  shape.at(frame.at(68, -60));
  mast(shape, 30);
  lamp(lamps, frame.point(68, -60, 30.5), LAMP_RED, 0.9, 0.5, 1);
  shape.at(null);
  // the pad's lights: a ring round the H, then blue ones along the apron's edge
  for (let i = 0; i < 8; i++) {
    const t = (i + 0.5) / 8 * Math.PI * 2;
    const p = frame.point(Math.cos(t) * (RING + 2), Math.sin(t) * (RING + 2), 0.3);
    lamp(lamps, p, LAMP_PAD, 0.45);
    shape.box(p[0] - 0.12, p[1] - 0.3, p[2] - 0.12, p[0] + 0.12, p[1], p[2] + 0.12, DARK);
  }
  for (let right = -HALF_W; right <= HALF_W; right += 20) {
    lamp(lamps, frame.point(right, HALF_L, 0.3), LAMP_EDGE, 0.35);
    lamp(lamps, frame.point(right, -HALF_L, 0.3), LAMP_EDGE, 0.35);
  }
  for (let ahead = -HALF_L + 20; ahead < HALF_L; ahead += 20) {
    lamp(lamps, frame.point(-HALF_W, ahead, 0.3), LAMP_EDGE, 0.35);
    lamp(lamps, frame.point(HALF_W, ahead, 0.3), LAMP_EDGE, 0.35);
  }
  const apron = apronMesh(frame, HALF_W, HALF_L, false, RING);
  return finishSite(frame, shape, lamps, [apron], [{ x: base.x, z: base.z, r: 112 }]);
}

function farp(map, base) {
  const frame = makeFrame(map, base.x, base.z, base.headingDeg * Math.PI / 180);
  const shape = makeShape();
  const lamps = [];
  const HALF = 20;
  shape.at(frame.at(-31, 4, 0.15));
  lorry(shape, 'fuel');
  shape.at(frame.at(-30, -9));
  for (const [x, z] of [[0, 0], [1.3, 0.3], [0.5, 1.4], [3.2, 0.8]]) shape.drum([x, 0, z], [x, 0.9, z], 0.3, 0.3, 7, x > 2 ? RUST : OLIVE_DARK, { capB: true });
  shape.at(frame.at(37, -8, Math.PI - 0.2));
  lorry(shape, 'ammo');
  shape.at(frame.at(37, -8, 0.4));
  net(shape, 9.5, 4.6);
  for (const [x, z] of [[6, 5], [-6, 5], [6, -6], [-6, -6]]) shape.drum([x, 0, z], [x, 3.0, z], 0.05, 0.05, 3, OLIVE_DARK);
  shape.at(frame.at(30, 11, 0.5));
  crates(shape, 8);
  shape.at(frame.at(3, -36, 0.1));
  tent(shape, 3.2, 4.5, 3.0);
  shape.at(frame.at(-26, 29, 2.2));
  windsock(shape);
  shape.at(null);
  for (const [right, ahead] of [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]]) {
    lamp(lamps, frame.point(right, ahead, 0.25), LAMP_DIM, 0.3);
  }
  const apron = apronMesh(frame, HALF, HALF, true, 7);
  return finishSite(frame, shape, lamps, [apron], [{ x: base.x, z: base.z, r: 58 }]);
}

/** One base: { id, name, kind: 'airbase' | 'farp', x, y, z, headingDeg }. The pad's middle is exactly (x, z). */
export function buildBase(map, base) {
  return base.kind === 'airbase' ? airbase(map, base) : farp(map, base);
}

// ---- landmarks

/** A portal crane: four legs astride the quay rails, a turning house, a tall jib out over the water (toward -z). */
function portalCrane(shape, colour, lamps, toSite) {
  const steel = colour, dark = scale(colour, 0.7);
  for (const [x, z] of [[-5, -5], [5, -5], [5, 5], [-5, 5]]) shape.drum([x, 0, z], [x * 0.55, 15, z * 0.55], 0.55, 0.45, 4, steel);
  shape.box(-3.6, 15, -3.6, 3.6, 16.4, 3.6, dark, { noBottom: false });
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
  lamp(lamps, toSite(tip[0], tip[1] + 0.6, tip[2]), LAMP_RED, 0.8, 0, 1);
}

function silos(shape, count) {
  const R = 6.2, H = 31;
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
  shape.box(-halfWidth, -2, -halfLength, halfWidth, eave, halfLength, wall, { noTop: true });
  shape.face([[-halfWidth, eave, halfLength], [0, ridge, halfLength], [0, ridge, -halfLength], [-halfWidth, eave, -halfLength]], roof);
  shape.face([[0, ridge, halfLength], [halfWidth, eave, halfLength], [halfWidth, eave, -halfLength], [0, ridge, -halfLength]], scale(roof, 0.92));
  shape.face([[-halfWidth, eave, halfLength], [halfWidth, eave, halfLength], [0, ridge, halfLength]], wall);
  shape.face([[halfWidth, eave, -halfLength], [-halfWidth, eave, -halfLength], [0, ridge, -halfLength]], wall);
}

/** The nearest stretch of shore to a point: { x, z } on land a few metres from the water and the way to the water. */
function findQuay(map, x, z) {
  const STEP = 25, REACH = 420;
  for (let r = 0; r <= REACH; r += STEP) {
    const n = Math.max(1, Math.round(Math.PI * 2 * r / STEP));
    for (let k = 0; k < n; k++) {
      const t = k / n * Math.PI * 2;
      const px = x + Math.cos(t) * r, pz = z + Math.sin(t) * r;
      if (map.isWater(px, pz)) continue;
      let wx = 0, wz = 0;
      for (let d = 0; d < 8; d++) {
        const u = d / 8 * Math.PI * 2;
        if (map.isWater(px + Math.cos(u) * 45, pz + Math.sin(u) * 45)) { wx += Math.cos(u); wz += Math.sin(u); }
      }
      const l = Math.hypot(wx, wz);
      if (l < 0.5) continue;
      wx /= l; wz /= l;
      // walk to the water's edge, then stand back from it
      let ex = px, ez = pz, steps = 0;
      while (!map.isWater(ex + wx * 4, ez + wz * 4) && steps++ < 20) { ex += wx * 4; ez += wz * 4; }
      return { x: ex - wx * 9, z: ez - wz * 9, wx, wz, shore: true };
    }
  }
  return { x, z, wx: 0, wz: 1, shore: false };
}

/** Moves a point back from the water (against wx, wz) until it stands on land with land all round it. */
function ontoLand(map, x, z, wx, wz, clearM) {
  for (let i = 0; i < 40; i++) {
    const dry = !map.isWater(x, z) && !map.isWater(x + clearM, z) && !map.isWater(x - clearM, z) && !map.isWater(x, z + clearM) && !map.isWater(x, z - clearM);
    if (dry) break;
    x -= wx * 12; z -= wz * 12;
  }
  return [x, z];
}

function port(map, asset) {
  const quay = findQuay(map, asset.x, asset.z);
  // the frame looks out over the water: "ahead" is toward it, "right" runs along the quay
  const frame = makeFrame(map, quay.x, quay.z, Math.atan2(quay.wx, -quay.wz));
  const shape = makeShape();
  const lamps = [];
  const keepOut = [{ x: quay.x, z: quay.z, r: 120 }];
  const standOn = (right, ahead, clearM) => {
    const p = ontoLand(map, frame.worldX(right, ahead), frame.worldZ(right, ahead), quay.wx, quay.wz, clearM);
    const dx = p[0] - frame.x, dz = p[1] - frame.z;
    const yaw = frame.yaw;
    return [dx * Math.cos(yaw) + dz * Math.sin(yaw), dx * Math.sin(yaw) - dz * Math.cos(yaw)];
  };
  const CRANES = 4;
  for (let i = 0; i < CRANES; i++) {
    let right = (i - (CRANES - 1) / 2) * 46, ahead = 0;
    // each crane finds its own bit of quay: forward to the edge if the shore bends away, back if it bends in
    let wx = frame.worldX(right, ahead), wz = frame.worldZ(right, ahead), tries = 0;
    while (!map.isWater(wx + quay.wx * 14, wz + quay.wz * 14) && tries++ < 8) { ahead += 8; wx = frame.worldX(right, ahead); wz = frame.worldZ(right, ahead); }
    [right, ahead] = standOn(right, ahead, 7);
    const m = frame.at(right, ahead, (i % 3 - 1) * 0.35);
    shape.at(m);
    portalCrane(shape, CRANE[i % CRANE.length], lamps, (x, y, z) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(m); return [v.x, v.y, v.z]; });
  }
  let [right, ahead] = standOn(-35, -75, 30);
  shape.at(frame.at(right, ahead));
  silos(shape, 5);
  keepOut.push({ x: frame.worldX(right, ahead), z: frame.worldZ(right, ahead), r: 62 });
  for (const [r0, a0] of [[70, -70], [75, -125]]) {
    [right, ahead] = standOn(r0, a0, 28);
    shape.at(frame.at(right, ahead, Math.PI / 2));
    shedHall(shape, 12, 32, 8, 11.5, scale(SHEET, 0.9), RUST);
    keepOut.push({ x: frame.worldX(right, ahead), z: frame.worldZ(right, ahead), r: 46 });
  }
  shape.at(null);
  return finishSite(frame, shape, lamps, [], keepOut);
}

/** A tall chimney in bands, red lamps half way up and at the lip. */
function chimney(shape, lamps, at, height, footR, topR) {
  const BANDS = 14;
  for (let i = 0; i < BANDS; i++) {
    const t0 = i / BANDS, t1 = (i + 1) / BANDS;
    const striped = i >= BANDS - 6;
    const colour = striped ? (i % 2 ? WHITE : RED) : scale(CONCRETE, 0.9);
    shape.tube(at[0], at[1], height * t0, height * t1, footR + (topR - footR) * t0, footR + (topR - footR) * t1, 10, colour);
  }
  shape.tube(at[0], at[1], height - 0.5, height, topR * 0.8, topR * 0.8, 10, DARK, { cap: true });
  return [[at[0], height + 1, at[1]], [at[0] + topR + 0.5, height * 0.55, at[1]], [at[0] - topR - 0.5, height * 0.55, at[1]]];
}

function coolingTower(shape, x, z, height, radius) {
  const profile = [[0, 1.0], [0.3, 0.78], [0.62, 0.64], [0.82, 0.62], [1.0, 0.68]];
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i], b = profile[i + 1];
    shape.tube(x, z, height * a[0] - 1, height * b[0], radius * a[1], radius * b[1], 14, scale(CONCRETE, 0.95 - 0.1 * a[0]), { colorTop: scale(CONCRETE, 0.95 - 0.1 * b[0]) });
  }
  shape.tube(x, z, height - 2, height - 1.5, radius * 0.66, radius * 0.66, 14, DARK, { cap: true });
}

function powerPlant(map, asset) {
  const frame = makeFrame(map, asset.x, asset.z, 0.5);
  const shape = makeShape();
  const lamps = [];
  const lampsAt = (m, points) => {
    for (const p of points) { const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m); lamp(lamps, [v.x, v.y, v.z], LAMP_RED, 1.0, 0, 1); }
  };
  let m = frame.at(0, 0);
  shape.at(m);
  // the boiler house with its roof lantern, the lower turbine hall against it
  shape.box(-36, -3, -16, 36, 29, 16, CONCRETE, { windows: [4.5, 9.5], top: ASPHALT });
  shape.box(-30, 29, -6, 30, 33, 6, scale(CONCRETE, 0.85), { windows: [4.5, 4], top: ASPHALT });
  shape.box(-36, -3, 16, 36, 17, 40, scale(CONCRETE, 0.9), { windows: [4.5, 8.5], top: ASPHALT });
  shape.box(-44, -3, -8, -36, 12, 8, CONCRETE_DARK, { top: ASPHALT });
  for (const x of [-22, 0, 22]) shape.drum([x, 20, -16], [x, 14, -44], 1.4, 1.4, 6, STEEL);       // flue ducts to the stacks
  m = frame.at(-12, 52);
  shape.at(m);
  lampsAt(m, chimney(shape, lamps, [0, 0], 118, 4.6, 2.7));
  m = frame.at(26, 56);
  shape.at(m);
  lampsAt(m, chimney(shape, lamps, [0, 0], 92, 4.0, 2.4));
  shape.at(frame.at(-88, 10));
  coolingTower(shape, 0, 0, 42, 19);
  shape.at(frame.at(-84, -42));
  coolingTower(shape, 0, 0, 42, 19);
  for (const [right, ahead] of [[70, 44], [92, 30], [94, 56]]) {
    shape.at(frame.at(right, ahead));
    shape.tube(0, 0, -2, 11, 8.5, 8.5, 14, WHITE, { cap: true, colorTop: scale(WHITE, 0.9) });
  }
  shape.at(null);
  return finishSite(frame, shape, lamps, [], [{ x: asset.x, z: asset.z, r: 125 }]);
}

/** A switchyard: rows of gantries with their gear under them, two transformers, the line leaving on pylons. */
function substation(map, asset) {
  const frame = makeFrame(map, asset.x, asset.z, 0.3);
  const shape = makeShape();
  const lamps = [];
  const pylon = (m, height) => {
    shape.at(m);
    for (const [x, z] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) shape.drum([x, 0, z], [x * 0.2, height, z * 0.2], 0.18, 0.12, 3, STEEL);
    for (const y of [0.62, 0.78, 0.94]) shape.box(-8 + y * 3, height * y, -0.25, 8 - y * 3, height * y + 0.4, 0.25, STEEL, { noBottom: false });
    const v = new THREE.Vector3(0, height + 0.5, 0).applyMatrix4(m);
    lamp(lamps, [v.x, v.y, v.z], LAMP_RED, 0.8, 0, 1);
  };
  for (let row = 0; row < 4; row++) {
    shape.at(frame.at(0, -45 + row * 26));
    for (const x of [-40, -20, 0, 20, 40]) shape.drum([x, 0, 0], [x, 11, 0], 0.25, 0.2, 4, STEEL);
    shape.box(-41, 11, -0.4, 41, 11.9, 0.4, STEEL, { noBottom: false });
    for (let x = -34; x <= 34; x += 6.8) {
      shape.box(x - 0.6, 0, 3.4, x + 0.6, 2.4, 4.6, CONCRETE_DARK);
      shape.tube(x, 4, 2.4, 5.4, 0.28, 0.2, 5, lin(0.50, 0.33, 0.24));
    }
  }
  for (const right of [-58, 58]) {
    shape.at(frame.at(right, -6));
    shape.box(-4, 0, -3, 4, 4.6, 3, STEEL, { top: scale(STEEL, 0.8) });
    for (const x of [-2.4, 0, 2.4]) shape.tube(x, 0, 4.6, 7.0, 0.3, 0.18, 5, lin(0.50, 0.33, 0.24));
    shape.box(-5.5, 0.4, -2.2, -4, 3.8, 2.2, CONCRETE_DARK);
  }
  shape.at(frame.at(-62, 46));
  shape.box(-9, -1, -6, 9, 4.2, 6, WHITE, { windows: WINDOWS, top: ASPHALT });
  pylon(frame.at(0, 78), 34);
  pylon(frame.at(8, 250), 34);
  shape.at(null);
  return finishSite(frame, shape, lamps, [], [{ x: asset.x, z: asset.z, r: 98 }]);
}

// ---- bridges

/**
 * The narrowest way over the water through (or near) a point: { ax, az, bx, bz } the two banks, or null. It tries
 * every ten degrees and keeps the shortest crossing, which is how a bridge is sited.
 */
function findCrossing(map, x, z, maxM) {
  const STEP = 15;
  let sx = x, sz = z;
  for (let r = 40; r <= 900 && !map.isWater(sx, sz); r += 40) {
    for (let k = 0; k < 16 && !map.isWater(sx, sz); k++) {
      const t = k / 16 * Math.PI * 2;
      if (map.isWater(x + Math.cos(t) * r, z + Math.sin(t) * r)) { sx = x + Math.cos(t) * r; sz = z + Math.sin(t) * r; }
    }
  }
  if (!map.isWater(sx, sz)) return null;
  let best = null;
  for (let deg = 0; deg < 180; deg += 10) {
    const dx = Math.cos(deg * Math.PI / 180), dz = Math.sin(deg * Math.PI / 180);
    let a = 0, b = 0;
    while (a < maxM && map.isWater(sx - dx * a, sz - dz * a)) a += STEP;
    while (b < maxM && map.isWater(sx + dx * b, sz + dz * b)) b += STEP;
    if (a >= maxM || b >= maxM) continue;
    if (!best || a + b < best.length) best = { length: a + b, ax: sx - dx * a, az: sz - dz * a, bx: sx + dx * b, bz: sz + dz * b };
  }
  return best;
}

/**
 * A bridge on piers from bank to bank, with ramps down to the ground at both ends. look: { deckM: how high it
 * stands over the water, rampM: how long each ramp is, widthM, broken: spans down mid-river, rail: a railway's,
 * plate girders and track instead of a roadway, open: no ground is kept clear round it (the road's own keep-out
 * does that) }.
 */
function bridge(map, crossing, look) {
  const deckM = look.deckM, broken = !!look.broken, rail = !!look.rail;
  const RAMP_M = look.rampM || 120;
  const dx = crossing.bx - crossing.ax, dz = crossing.bz - crossing.az;
  const span = Math.hypot(dx, dz);
  const ux = dx / span, uz = dz / span;
  const mx = (crossing.ax + crossing.bx) / 2, mz = (crossing.az + crossing.bz) / 2;
  const water = map.heightAt(mx, mz);
  const half = span / 2 + RAMP_M;
  const count = Math.max(2, Math.round(half * 2 / SPAN_M));
  const shape = makeShape();
  const lamps = [];
  shape.at(new THREE.Matrix4().makeRotationY(Math.atan2(-uz, ux)));
  const hw = (look.widthM || DECK_WIDTH_M) / 2;
  const stations = [];
  for (let i = 0; i <= count; i++) {
    const s = -half + i * half * 2 / count;
    const ground = map.heightAt(mx + ux * s, mz + uz * s) - water;
    const wet = map.isWater(mx + ux * s, mz + uz * s);
    // level over the water, then down a ramp to meet the ground at each end
    const out = Math.max(0, Math.abs(s) - span / 2) / RAMP_M;
    const level = Math.max(deckM, ground + 2);
    const y = level + (ground + 0.4 - level) * out * out * (3 - 2 * out);
    stations.push({ s, y, ground, wet });
  }
  const gapFrom = Math.round(count * 0.46), gapTo = gapFrom + 3;
  for (let i = 0; i < count; i++) {
    const a = stations[i], b = stations[i + 1];
    let ay = a.y, by = b.y;
    if (broken && i >= gapFrom && i < gapTo) {
      if (i !== gapFrom) continue;
      by = -3;                                   // one span hangs from its pier into the river
    }
    const T = rail ? 2.4 : 1.5;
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
  for (let i = 1; i < count; i++) {
    const st = stations[i];
    const foot = st.wet ? -6 : st.ground - 1;
    if (st.y - 1.5 - foot < 2.5) continue;
    shape.box(st.s - 1.4, foot, -hw + 1.2, st.s + 1.4, st.y - 1.5, hw - 1.2, CONCRETE, { noTop: true });
    shape.box(st.s - 2.2, foot, -hw + 0.4, st.s + 2.2, Math.min(st.y - 3, 1.2), hw - 0.4, CONCRETE_DARK);
  }
  shape.at(null);
  const frame = { x: mx, y: water, z: mz };
  const keepOut = [];
  if (!look.open) for (let s = -half; s <= half; s += 30) keepOut.push({ x: mx + ux * s, z: mz + uz * s, r: 26 });
  const site = finishSite(frame, shape, lamps, [], keepOut);
  site.rangeM = bridgeRangeM(span);
  return site;
}
/** A small bridge is not drawn from as far off as a great one. */
const bridgeRangeM = spanM => Math.min(22000, Math.max(5000, spanM * 25));

// where the roads and railways cross water (model/roads.js), worked out once for a map
const crossingsOf = new WeakMap();
function crossings(map) {
  if (!crossingsOf.has(map)) crossingsOf.set(map, findCrossings(map.roads, map.isWater, 8));
  return crossingsOf.get(map);
}
/** The road crossing whose middle is nearest a point, or null when none lies within reachM. */
function roadCrossingNear(map, x, z, reachM) {
  let best = null, bestD = reachM;
  for (const c of crossings(map)) {
    const d = Math.hypot((c.ax + c.bx) / 2 - x, (c.az + c.bz) / 2 - z);
    if (!c.rail && d < bestD) { best = c; bestD = d; }
  }
  return best;
}
const RUIN_AT = place(46.672, 32.720);          // the Antonivka bridge
const RUIN_REACH_M = 6000, ASSET_REACH_M = 2500;

/**
 * A plain low bridge wherever a road or a railway crosses water, so that a line does not end at a bank. There
 * are some eighty of them, so none is built here: the answer is a list of { x, z, rangeM, build() }, and
 * scenery.js calls build() (which returns the site) when the eye first comes within rangeM of one. The
 * crossings the named bridges stand on are left to them.
 */
export function planCrossings(map) {
  const named = new Set([roadCrossingNear(map, RUIN_AT.x, RUIN_AT.z, RUIN_REACH_M)]);
  for (const asset of ASSETS) if (asset.kind === 'bridge') named.add(roadCrossingNear(map, asset.x, asset.z, ASSET_REACH_M));
  const out = [];
  for (const c of crossings(map)) {
    if (named.has(c)) continue;
    const deckM = Math.min(9, 2.5 + c.lengthM / 130);
    out.push({
      x: (c.ax + c.bx) / 2, z: (c.az + c.bz) / 2, rangeM: bridgeRangeM(Math.hypot(c.bx - c.ax, c.bz - c.az)),
      build: () => bridge(map, c, { deckM, rampM: Math.max(30, deckM * 10), widthM: c.rail ? 6.4 : 11, rail: c.rail, open: true }),
    });
  }
  return out;
}

/** One landmark: { id, kind: 'port' | 'bridge' | 'power', x, z }. Returns null when there is nothing to build. */
export function buildAsset(map, asset) {
  if (asset.kind === 'port') return port(map, asset);
  if (asset.kind === 'power') return /substation/.test(asset.id) ? substation(map, asset) : powerPlant(map, asset);
  if (asset.kind === 'bridge') {
    // on the road, where a road crosses near by; else the narrowest way over the water there
    const crossing = roadCrossingNear(map, asset.x, asset.z, ASSET_REACH_M) || findCrossing(map, asset.x, asset.z, 1600);
    return crossing ? bridge(map, crossing, { deckM: DECK_ABOVE_WATER_M }) : null;
  }
  return null;
}

/** What the war has left standing: the Antonivka road bridge at Kherson, its middle spans in the river. */
export function buildRuins(map) {
  const crossing = roadCrossingNear(map, RUIN_AT.x, RUIN_AT.z, RUIN_REACH_M) || findCrossing(map, RUIN_AT.x, RUIN_AT.z, 2200);
  return crossing ? [bridge(map, crossing, { deckM: 24, broken: true })] : [];
}

export { PAD_CLEAR_M };
