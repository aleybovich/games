// The plants of the fields (model/crops.js says which stand where), drawn only close to the eye: beyond that a field is
// its paint, which has the plants' colour. Each plant is drawn in one of two forms. Right by the eye it is the
// designer's plant (its distant form: a few hundred triangles), in a ring that is filled again as the eye moves; from there
// out it is a lump of a dozen triangles in the same colours, in square tiles that are filled once. Every plant has a
// number, and stands only where the picture is still denser than that: a tile's plants are in the order of their
// numbers, so a tile further off simply draws fewer of its list. The higher the eye, the shorter both ranges, down
// to nothing: from up there the paint does it.
import { THREE } from './three.js';
import { env } from './env.js';
import { makeFloraMaterial, floraGeometry, meshGeometry, makeRing, updateRing, switchRing } from './scenery-flora.js';
import { floraColour } from '../model/flora-kit.js';
import { makeBatch } from '../model/plants.js';
import { PLANT_KINDS, FIELD_PLANTS, PLANT, createCrops } from '../model/crops.js';
import { TILE_M } from '../model/pattern.js';
import { build as sunflower } from '../model/flora/sunflower.js';
import { build as corn } from '../model/flora/corn.js';
import { build as beet } from '../model/flora/sugar-beet.js';
import { build as poppy } from '../model/flora/poppy.js';
import { build as cornflower } from '../model/flora/cornflower.js';
import { build as daisy } from '../model/flora/daisy.js';

export const CROP_TILE_M = TILE_M / 12;
const TILE_PLANTS = 4000;             // no tile has more plants than this
const DENSE_TO = 0.30;                // every plant stands this share of the range out; from there they thin
const LOW_EYE_M = 24, HIGH_EYE_M = 95;            // the ranges are whole under this height of the eye over the ground, and nothing above that
const RING_STEP_M = 3;                // the ring of whole plants is filled again when the eye has moved this far
const RING_MOST = 1100;               // plants of one kind in it, at the most
const ALL_ROUND_M = 6;                // the ring holds what the view can show, and every plant this near
const WHOLE_LOW_M = 17, WHOLE_HIGH_M = 23;         // whole plants are drawn out to their range under this height of the eye, and none from the second up
const BEND_PER_MS = 0.010, BEND_MOST = 0.09;      // how far a stalk a metre high leans, metres, for each m/s of wind, and at the most
const WAVE_RAD_S = 0.45;              // a wave of wind runs over the field this many radians a second for each m/s
const DOWN_MARGIN = 0.15;             // the ring holds nothing nearer than the lowest line of the view meets the ground, with this to spare (radians)
const BUCKETS = 64;

// ---- the lumps: each at the designer's own size, metres, so the same stretch fits both forms

/** Lists for meshGeometry from triangles: each { p: three points, c: a colour or one for each corner, up: how much the light sees it as level ground, both }. */
export function lump(triangles) {
  const corners = [];
  for (const { p, c, up = 0.7, both = false } of triangles) {
    const [a, b, d] = p;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    const put = (order, sign) => {
      const x = nx * sign * (1 - up), y = ny * sign * (1 - up) + up, z = nz * sign * (1 - up), l = Math.hypot(x, y, z) || 1;
      for (const i of order) corners.push([p[i], [x / l, y / l, z / l], Array.isArray(c) ? c[i] : c]);
    };
    put([0, 1, 2], 1);
    if (both) put([0, 2, 1], -1);
  }
  const n = corners.length, rgb = [0, 0, 0];
  const mesh = { vertices: n, triangles: n / 3, position: new Float32Array(n * 3), normal: new Float32Array(n * 3), colour: new Float32Array(n * 3), centre: new Float32Array(n * 3), fine: new Uint8Array(n), index: new Uint16Array(n) };
  corners.forEach(([at, normal, colour], i) => {
    floraColour(colour, rgb);
    mesh.position.set(at, i * 3); mesh.normal.set(normal, i * 3); mesh.colour.set(rgb, i * 3); mesh.index[i] = i;
  });
  return meshGeometry(mesh);
}
/** A round of `sides` corners at height y, r from the stem. */
const round = (sides, r, y, from = 0) => Array.from({ length: sides }, (_, s) => { const a = from + s / sides * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
/** A lump of leaves: a tip, a round, a foot. */
function leaves(sides, r, top, middle, foot, light, dark) {
  const ring = round(sides, r, middle, 0.4), list = [];
  for (let s = 0; s < sides; s++) {
    const a = ring[s], b = ring[(s + 1) % sides];
    list.push({ p: [[0, top, 0], b, a], c: light[s % light.length] }, { p: [[0, foot, 0], a, b], c: dark, up: 0.2 });
  }
  return list;
}
function sunflowerLump() {
  const list = leaves(4, 0.40, 1.86, 1.25, 0.25, [0x5b8a3c, 0x4c7a38], 0x35562a);
  // the head: a disc that looks out and up, brown in the middle, petals at the rim; from behind, the petals' backs
  const tilt = 0.95, r = 0.29, middle = [0, 1.98, 0.10], rim = [];
  for (let s = 0; s < 6; s++) { const a = s / 6 * Math.PI * 2; rim.push([Math.cos(a) * r, middle[1] + Math.sin(a) * r * Math.sin(tilt), middle[2] - Math.sin(a) * r * Math.cos(tilt)]); }
  for (let s = 0; s < 6; s++) list.push({ p: [middle, rim[s], rim[(s + 1) % 6]], c: [0xd88a14, 0xffc317, 0xf8ae10], up: 0.4 });
  const core = rim.map(p => [p[0] * 0.56, middle[1] + (p[1] - middle[1]) * 0.56 + 0.02, middle[2] + (p[2] - middle[2]) * 0.56 + 0.03]);
  for (let s = 1; s < 5; s++) list.push({ p: [core[0], core[s], core[s + 1]], c: 0x573120, up: 0.4 });
  for (let s = 0; s < 6; s += 2) list.push({ p: [rim[s], rim[(s + 5) % 6], rim[(s + 4) % 6]], c: [0xe0a818, 0x8a9a35, 0xe0a818], up: 0.4 });
  list.push({ p: [rim[0], rim[4], rim[2]], c: 0x7f9438, up: 0.4 });
  return lump(list);
}
function cornLump() {
  // leaves that arch out all round, long ones and short ones in turn
  const long = round(3, 0.60, 1.28, 0.2), short = round(3, 0.20, 1.62, 0.2 + Math.PI / 3), list = [];
  for (let s = 0; s < 3; s++) {
    const before = short[(s + 2) % 3], after = short[s], c = [0x83a43f, 0x628735, 0x739a3b][s];
    list.push({ p: [[0, 2.1, 0], long[s], before], c: [c, c, 0x55772f] }, { p: [[0, 2.1, 0], after, long[s]], c: [c, 0x55772f, c] });
    list.push({ p: [[0, 0.1, 0], before, long[s]], c: 0x3f5f28, up: 0.2 }, { p: [[0, 0.1, 0], long[s], after], c: 0x3f5f28, up: 0.2 });
  }
  list.push({ p: [[-0.03, 2.0, 0], [0.04, 2.0, 0], [0.10, 2.48, 0.05]], c: 0xc39a52, both: true }, { p: [[0, 2.0, -0.03], [0, 2.0, 0.04], [-0.10, 2.42, -0.06]], c: 0xc39a52, both: true });
  return lump(list);
}
/** A metre of drilled wheat along x: a ragged crest of ears, light on top, the straw darker down both sides. */
function wheatLump() {
  const crest = [[-0.66, 0.60, 0.16], [-0.30, 1.00, -0.13], [0.12, 0.66, 0.15], [0.56, 0.95, -0.10]], list = [];
  const ear = [0xdcae4c, 0xbd8d34, 0xd2a344], straw = 0x94722f, side = 0.45, low = 0.46;
  for (let k = 0; k < 3; k++) {
    const a = crest[k], b = crest[k + 1], c = ear[k];
    const p = [a[0], low, side], q = [b[0], low, side], r = [a[0], low, -side], t = [b[0], low, -side];
    list.push({ p: [a, p, b], c: [c, straw, c], up: 0.8 }, { p: [b, p, q], c: [c, straw, straw], up: 0.8 });
    list.push({ p: [a, b, r], c: [c, c, straw], up: 0.8 }, { p: [b, t, r], c: [c, straw, straw], up: 0.8 });
  }
  return lump(list);
}
function beetLump() {
  const tips = round(5, 0.42, 0.20, 0.1), notches = round(5, 0.15, 0.26, 0.1 + Math.PI / 5), list = [];
  for (let s = 0; s < 5; s++) {
    const before = notches[(s + 4) % 5], c = [0x427632, 0x6e9b38, 0x578930][s % 3];
    list.push({ p: [[0, 0.40, 0], tips[s], before], c }, { p: [[0, 0.40, 0], notches[s], tips[s]], c });
  }
  return lump(list);
}

/** A clump of wild flowers a metre across: blooms of two triangles, a little over life size, over thin leaves. */
function flowerLump(petals, height, bloomM) {
  const list = [];
  for (let k = 0; k < 8; k++) {
    // (the golden angle spreads them evenly however many there are)
    const a = k * 2.39996, r = 0.16 + 0.55 * Math.sqrt(k / 8), x = Math.cos(a) * r, z = Math.sin(a) * r, y = height * (0.80 + 0.28 * ((k * 5) % 8) / 8), s = bloomM * (0.85 + 0.3 * ((k * 3) % 8) / 8);
    const lean = 0.35 * s, c = petals[k % petals.length];
    const e = [x + s, y - lean * 0.3, z], n = [x, y + lean, z - s], w = [x - s, y - lean * 0.2, z], q = [x, y - lean, z + s];
    list.push({ p: [e, n, w], c, up: 0.8 }, { p: [e, w, q], c, up: 0.8 });
  }
  for (let k = 0; k < 6; k++) {
    // thin leaves and stalks, in a green near the grass's own
    const a = k / 6 * Math.PI * 2 + 0.3, x = Math.cos(a), z = Math.sin(a), r = 0.30 + 0.28 * (k % 2), w = 0.07;
    list.push({ p: [[x * 0.12 + z * w, 0.04, z * 0.12 - x * w], [x * 0.12 - z * w, 0.04, z * 0.12 + x * w], [x * r, height * 0.75, z * r]], c: [0x66743c, 0x66743c, k % 3 ? 0x7f9450 : 0x6d8444], up: 0.9, both: true });
  }
  return lump(list);
}

/**
 * createCropScenery({ scene, map, planter, makePool, acquire, rangeM, wholeM, view }) -> { crops, pools, fill, update, setOn, range, stats }.
 * makePool, acquire: scenery.js's pools of meshes, whose tiles the lumps stand in; rangeM: how far lumps are drawn, wholeM: and the designer's plants;
 * view: which way the eye looks and how wide (scenery.js: lookRound), for the ring: stale() when that has changed.
 */
export function createCropScenery({ scene, map, planter, makePool, acquire, sendFilled, rangeM, wholeM, view }) {
  const crops = createCrops({ map, ground: planter.world.ground, keptOut: planter.world.plants.keptOut });
  const batch = makeBatch(TILE_PLANTS), order = new Uint16Array(TILE_PLANTS), first = new Int32Array(BUCKETS + 1);
  const counts = new Int32Array(PLANT_KINDS), meshes = new Array(PLANT_KINDS).fill(null);
  const small = makeFloraMaterial({ ring: true, fade: [wholeM * 0.62, wholeM * 0.86, 1e8, 2e8] });
  // (a clump of flowers stays, with one of the designer's in the middle of it near the eye; and wheat is tufts, a metre of a row each, at every distance: from the eye's height a single stalk is a speck, and the camera never comes lower)
  const sown = makeFloraMaterial({ ring: true });
  const whole = makeFloraMaterial({ ring: true, fade: [-2, -1, wholeM * 0.80, wholeM] });
  const materials = [small, sown, whole];
  const lumps = [];
  lumps[PLANT.wheat] = wheatLump(); lumps[PLANT.sunflower] = sunflowerLump(); lumps[PLANT.corn] = cornLump(); lumps[PLANT.beet] = beetLump();
  lumps[PLANT.poppy] = flowerLump([0xe02a1c, 0xf04426, 0xc92018], 0.62, 0.17);
  lumps[PLANT.cornflower] = flowerLump([0x3f5fd0, 0x5474e0, 0x3450b8], 0.55, 0.15);
  lumps[PLANT.daisy] = flowerLump([0xf4f0e2, 0xfffaf0, 0xf2cf5a], 0.42, 0.13);
  const pools = lumps.map((geometry, k) => {
    const pool = makePool(geometry, k === PLANT.wheat || k >= FIELD_PLANTS ? sown : small, CROP_TILE_M);
    // (a tile of plants is low and small: most of those round the eye are out of the view)
    pool.sphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), CROP_TILE_M * 0.7072 + 3);
    return pool;
  });
  let tiles = null, on = true, scale = 0, wholeNow = 0, wholeAt = 0, nearest = 0;
  const stats = { plants: 0, triangles: 0 };

  /** Fills one tile: a mesh for each kind of plant in it, the plants in the order of their numbers. */
  function fill(tile) {
    crops.plantsIn(tile.cx * CROP_TILE_M, tile.cz * CROP_TILE_M, CROP_TILE_M, batch);
    const n = batch.n;
    if (n === 0) return;
    first.fill(0);
    counts.fill(0);
    for (let i = 0; i < n; i++) { first[Math.min(BUCKETS - 1, Math.floor(batch.deep[i] * BUCKETS)) + 1]++; counts[batch.kind[i]]++; }
    for (let b = 0; b < BUCKETS; b++) first[b + 1] += first[b];
    for (let i = 0; i < n; i++) order[first[Math.min(BUCKETS - 1, Math.floor(batch.deep[i] * BUCKETS))]++] = i;
    const mx = (tile.cx + 0.5) * CROP_TILE_M, mz = (tile.cz + 0.5) * CROP_TILE_M, my = map.heightAt(mx, mz);
    for (let k = 0; k < PLANT_KINDS; k++) {
      meshes[k] = null;
      if (counts[k] === 0) continue;
      const mesh = meshes[k] = acquire(pools[k], counts[k]);
      mesh.position.set(mx, my, mz);
      mesh.updateMatrix();
      mesh.userData.kind = k;
      mesh.userData.all = counts[k];
      tile.meshes.push(mesh);
      tile.instances += counts[k];
      tile.triangles += counts[k] * pools[k].triangles;
      counts[k] = 0;
    }
    for (let o = 0; o < n; o++) {
      const i = order[o], k = batch.kind[i], mesh = meshes[k], at = counts[k]++;
      const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array, q = at * 16;
      const wide = batch.wide[i], cos = Math.cos(batch.turn[i]) * wide, sin = Math.sin(batch.turn[i]) * wide;
      m[q] = cos; m[q + 1] = 0; m[q + 2] = -sin; m[q + 3] = batch.deep[i];
      m[q + 4] = 0; m[q + 5] = batch.h[i]; m[q + 6] = 0; m[q + 7] = 0;
      m[q + 8] = sin; m[q + 9] = 0; m[q + 10] = cos; m[q + 11] = 0;
      m[q + 12] = batch.x[i] - mx; m[q + 13] = batch.y[i] - my; m[q + 14] = batch.z[i] - mz; m[q + 15] = 1;
      c[at * 3] = batch.r[i]; c[at * 3 + 1] = batch.g[i]; c[at * 3 + 2] = batch.b[i];
    }
    for (let k = 0; k < PLANT_KINDS; k++) {
      if (!meshes[k]) continue;
      sendFilled(meshes[k].instanceMatrix, counts[k] * 16);
      sendFilled(meshes[k].instanceColor, counts[k] * 3);
    }
  }

  // the whole plants round the eye are read off the tiles' lists: the same plants to the last number
  function fillWhole(ring, x, z) {
    const reach = wholeNow + 1.5 * RING_STEP_M;
    for (const tile of tiles.values()) {
      const dx = Math.max(tile.cx * CROP_TILE_M - x, 0, x - (tile.cx + 1) * CROP_TILE_M), dz = Math.max(tile.cz * CROP_TILE_M - z, 0, z - (tile.cz + 1) * CROP_TILE_M);
      if (dx * dx + dz * dz > reach * reach) continue;
      if (!tile.filled) return false;
      for (const mesh of tile.meshes) {
        if (mesh.userData.kind === PLANT.wheat) continue;
        const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array, px = mesh.position.x - x, pz = mesh.position.z - z;
        for (let i = 0; i < mesh.userData.all; i++) {
          const q = i * 16, ex = m[q + 12] + px, ez = m[q + 14] + pz;
          if (ex * ex + ez * ez > reach * reach || ex * ex + ez * ez < nearest * nearest) continue;
          if (!view.all && ex * ex + ez * ez > ALL_ROUND_M * ALL_ROUND_M && ex * view.x + ez * view.z < Math.sqrt(ex * ex + ez * ez) * view.cos) continue;
          const kind = mesh.userData.kind, y = m[q + 13] + mesh.position.y;
          ring.copy(kind, m, q, c, i * 3, ex, y, ez);
        }
      }
    }
    return true;
  }
  // (one mesh a kind; wheat's is never filled)
  const ring = makeRing(scene, { geometries: [beet, sunflower, corn, beet, poppy, cornflower, daisy].map(build => floraGeometry(build, { which: 'body' })), material: whole, capacity: RING_MOST, reachM: wholeM + 1.5 * RING_STEP_M, stepM: RING_STEP_M, fill: fillWhole });

  let waveRun = 0, waveT = env.time;
  /** Every frame: the eye, how high over the ground it is, and the layer's tiles. Returns how far plants are drawn now, metres. */
  function update(x, z, ground, highM, layerTiles) {
    tiles = layerTiles;
    scale = on ? Math.max(0, Math.min(1, (HIGH_EYE_M - highM) / (HIGH_EYE_M - LOW_EYE_M))) : 0;
    const reach = rangeM * scale;
    const toward = (env.mood.windFrom + 180) * Math.PI / 180, wx = Math.sin(toward), wz = -Math.cos(toward), wind = env.mood.wind;
    // (added up, not worked out from the time: the wind may change)
    waveRun = (waveRun + Math.max(0, env.time - waveT) * wind * WAVE_RAD_S) % (2 * Math.PI);
    waveT = env.time;
    for (let i = 0; i < materials.length; i++) {
      materials[i].uniforms.uThin.value.set(x, z, reach * DENSE_TO, Math.max(0.01, reach));
      materials[i].uniforms.uWind.value.set(wx, wz, waveRun, Math.min(BEND_MOST, wind * BEND_PER_MS));
    }
    stats.plants = 0; stats.triangles = 0;
    for (const tile of tiles.values()) {
      if (tile.meshes.length === 0) continue;
      const dx = Math.max(tile.cx * CROP_TILE_M - x, 0, x - (tile.cx + 1) * CROP_TILE_M), dz = Math.max(tile.cz * CROP_TILE_M - z, 0, z - (tile.cz + 1) * CROP_TILE_M);
      const d = Math.hypot(dx, dz), dense = Math.min(1, Math.max(0, (reach - d) / (reach * (1 - DENSE_TO) + 1e-6)));
      for (let i = 0; i < tile.meshes.length; i++) {
        const mesh = tile.meshes[i];
        // (the list is in 64 steps of the plants' numbers, not exactly in order: a step more is drawn)
        const count = dense <= 0 ? 0 : Math.min(mesh.userData.all, Math.ceil(mesh.userData.all * Math.min(1, dense * dense * 1.06 + 2 / BUCKETS)));
        mesh.count = count;
        mesh.visible = count > 0;
        stats.plants += count;
        stats.triangles += count * mesh.userData.pool.triangles;
      }
    }
    wholeNow = on ? wholeM * Math.max(0, Math.min(1, (WHOLE_HIGH_M - highM) / (WHOLE_HIGH_M - WHOLE_LOW_M))) : 0;
    small.uniforms.uFade.value.set(wholeNow * 0.62 - 1, wholeNow * 0.86, 1e8, 2e8);
    whole.uniforms.uFade.value.set(-2, -1, wholeNow * 0.80, wholeNow + 0.01);
    if (wholeNow > 0 !== ring.on) switchRing(ring, wholeNow > 0);
    const lowest = view.all || view.down + DOWN_MARGIN > 1.5 ? 0 : Math.max(0, highM / Math.tan(Math.max(0.05, view.down + DOWN_MARGIN)) - RING_STEP_M);
    if (Math.abs(lowest - nearest) > 1.5) { nearest = lowest; ring.stale = true; }
    if (Math.abs(wholeNow - wholeAt) > RING_STEP_M / 2) { wholeAt = wholeNow; ring.stale = true; }
    updateRing(ring, x, ground, z);
    return reach;
  }
  return { crops, pools, fill, update, ring, stats, setOn(next) { on = next; if (!on) switchRing(ring, false); }, stale() { ring.stale = true; } };
}
