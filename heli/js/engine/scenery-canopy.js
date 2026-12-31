// The standing crops from the air: the surfaces of model/canopy.js, in square tiles that are filled once each as they
// come into range, nearest first, and drawn before the ground, which they hide (so a pixel of crop costs what a pixel of field
// did). The plants themselves (scenery-crops.js) are only drawn close to a low eye; from where they thin out, and right from the eye once it is
// high, this is what a field is.
import { THREE } from './three.js';
import { canopyMaterial } from './terrain.js';
import { flatUniforms, FLAT_MOST, makeFloraMaterial, makeRing, updateRing, switchRing } from './scenery-flora.js';
import { lump } from './scenery-crops.js';
import { createCanopies, makeCanopy } from '../model/canopy.js';
import { TILE_M } from '../model/pattern.js';

const VERTICES_MOST = 6000, TRIANGLES_MOST = 4600;      // no tile has more than this
const AHEAD_M = 120, KEEP_M = 200;    // a tile is filled this far before it can show, and given up this far beyond
const FILL_MS = 2;                    // a frame goes on filling tiles until this much time is spent: a new place has nearly sixty to fill
const SINK_SHARE = 0.80;              // the crops sink into the ground over the last fifth of the range
const TALLER = 0.25;                  // far off they stand this much taller than life: a crop's edge is only a few pixels there
const TALLEST_M = 4;
const BALES_TO_M = 1100, BALE_RING_STEP_M = 70, BALES_DRAWN = 1600;      // straw bales are drawn this near, out of a ring filled again every so many metres
const BALE_R = 0.95, BALE_HALF_M = 0.85, BALE_SIDES = 10;                // a little over life size

/** A round bale on its side, its axis along x. */
function baleGeometry() {
  const list = [], at = (s, x, r = BALE_R) => { const a = (s + 0.5) / BALE_SIDES * Math.PI * 2; return [x, BALE_R * 0.96 + Math.cos(a) * r, Math.sin(a) * r]; };
  for (let s = 0; s < BALE_SIDES; s++) {
    const c = s % 2 ? 0xc9a24e : 0xbd9544;
    list.push({ p: [at(s, -BALE_HALF_M), at(s + 1, -BALE_HALF_M), at(s + 1, BALE_HALF_M)], c, up: 0.1 }, { p: [at(s, -BALE_HALF_M), at(s + 1, BALE_HALF_M), at(s, BALE_HALF_M)], c, up: 0.1 });
    for (const x of [-BALE_HALF_M, BALE_HALF_M]) list.push({ p: x < 0 ? [[x, BALE_R * 0.96, 0], at(s + 1, x), at(s, x)] : [[x, BALE_R * 0.96, 0], at(s, x), at(s + 1, x)], c: [0x9a7638, 0xcfae62, 0xcfae62], up: 0.1 });
  }
  return lump(list);
}

/** createCanopyScenery({ scene, map, crops, rangeM }) -> { update, setOn, stats }. crops: model/crops.js: createCrops's. */
export function createCanopyScenery({ scene, map, crops, rangeM }) {
  const canopies = createCanopies({ map, crops });
  const range = new THREE.Vector4(rangeM * SINK_SHARE, rangeM, TALLER, 0), material = canopyMaterial(range, flatUniforms, FLAT_MOST);
  const tiles = new Map(), spare = [], stale = new Set();
  const across = Math.ceil((rangeM + AHEAD_M) / TILE_M);
  const stats = { tiles: 0, triangles: 0, waiting: 0 };
  let on = true;
  const straw = makeFloraMaterial({ ring: true, fade: [-2, -1, BALES_TO_M * 0.86, BALES_TO_M] });
  straw.uniforms.uThin.value.set(0, 0, 1e8, 2e8);
  const bales = makeRing(scene, { geometries: [baleGeometry()], material: straw, capacity: BALES_DRAWN, reachM: BALES_TO_M + BALE_RING_STEP_M, stepM: BALE_RING_STEP_M, fill: layBales, casts: true });

  function makeMesh() {
    const lists = makeCanopy(VERTICES_MOST, TRIANGLES_MOST), geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(lists.position, 3), stand = new THREE.BufferAttribute(lists.stand, 2), index = new THREE.BufferAttribute(lists.index, 1);
    for (const attribute of [position, stand, index]) attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('aStand', stand);
    geometry.setIndex(index);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, TALLEST_M / 2, 0), TILE_M * Math.SQRT1_2 + 30);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = -1;            // before the ground
    mesh.matrixAutoUpdate = false;
    mesh.userData.lists = lists;
    scene.add(mesh);
    return mesh;
  }
  // Drawn once with nothing in it, behind the loading screen: no field may be in sight there, and the shader must be
  // compiled before the first one is. It goes when the first real tile stands.
  const first = makeMesh();
  first.geometry.setDrawRange(0, 0);
  first.frustumCulled = false;
  function send(attribute, count) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count);
    attribute.needsUpdate = true;
  }
  function fillTile(cx, cz) {
    const mesh = spare.pop() || makeMesh(), { geometry } = mesh, { lists } = mesh.userData;
    canopies.fill(cx * TILE_M, cz * TILE_M, TILE_M, lists);
    send(geometry.attributes.position, lists.vertices * 3);
    send(geometry.attributes.aStand, lists.vertices * 2);
    send(geometry.index, lists.triangles * 3);
    geometry.setDrawRange(0, lists.triangles * 3);
    mesh.position.set((cx + 0.5) * TILE_M, lists.midY, (cz + 0.5) * TILE_M);
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    mesh.visible = lists.triangles > 0;
    if (first.visible && mesh.visible) first.visible = false;
    return { cx, cz, mesh, triangles: lists.triangles };
  }
  function layBales(ring, x, z) {
    for (const { cx, cz, mesh } of tiles.values()) {
      if (outside(cx, cz, x, z) > ring.reachM) continue;
      const { bale, bales: n } = mesh.userData.lists, at = mesh.position;
      for (let i = 0; i < n * 4; i += 4) {
        const px = at.x + bale[i], pz = at.z + bale[i + 2];
        if (Math.hypot(px - x, pz - z) < ring.reachM) ring.put(0, px, at.y + bale[i + 1], pz, 1, 1, 1, bale[i + 3], 1, 1, 1);
      }
    }
    return true;
  }
  const outside = (cx, cz, x, z) => Math.hypot(Math.max(cx * TILE_M - x, 0, x - (cx + 1) * TILE_M), Math.max(cz * TILE_M - z, 0, z - (cz + 1) * TILE_M));

  /** Every frame, with the eye's place: gives up what is far behind and fills the nearest missing ones for a while (FILL_MS). Returns how many are still missing. */
  function update(x, z, ground) {
    if (!on) return 0;
    for (const [key, tile] of tiles) {
      if (outside(tile.cx, tile.cz, x, z) < rangeM + KEEP_M) continue;
      tile.mesh.visible = false;
      spare.push(tile.mesh);
      tiles.delete(key);
      stats.triangles -= tile.triangles;
    }
    const until = performance.now() + FILL_MS;
    let missing = fillNearest(x, z);
    while (missing > 0 && performance.now() < until) missing = fillNearest(x, z);
    if (missing === 0) renew();
    // (laid out once the ground round the eye is known, not again for every tile of it)
    if (missing === 0) updateRing(bales, x, ground, z);
    stats.tiles = tiles.size; stats.waiting = missing;
    return missing;
  }
  /** Fills the nearest tile that is missing. Returns how many are missing after that. */
  function fillNearest(x, z) {
    const ex = Math.floor(x / TILE_M), ez = Math.floor(z / TILE_M);
    let missing = 0, best = Infinity, bx = 0, bz = 0;
    for (let j = -across; j <= across; j++) {
      for (let i = -across; i <= across; i++) {
        const d = outside(ex + i, ez + j, x, z);
        if (d > rangeM + AHEAD_M || tiles.has(keyOf(ex + i, ez + j))) continue;
        missing++;
        if (d < best) { best = d; bx = ex + i; bz = ez + j; }
      }
    }
    if (missing > 0) {
      const tile = fillTile(bx, bz);
      tiles.set(keyOf(bx, bz), tile);
      stats.triangles += tile.triangles;
      if (tile.mesh.userData.lists.bales > 0) bales.stale = true;
      missing--;
    }
    return missing;
  }
  /** One tile whose crops have been trodden down is laid out again; the old one is shown until then. */
  function renew() {
    for (const key of stale) {
      stale.delete(key);
      const old = tiles.get(key);
      if (!old) continue;
      const tile = fillTile(old.cx, old.cz);
      tiles.set(key, tile);
      old.mesh.visible = false;
      spare.push(old.mesh);
      stats.triangles += tile.triangles - old.triangles;
      bales.stale = true;
      return;
    }
  }
  /** The crops within reachM of a place are no longer what they were. */
  function forget(x, z, reachM) {
    for (let cz = Math.floor((z - reachM) / TILE_M); cz <= Math.floor((z + reachM) / TILE_M); cz++) for (let cx = Math.floor((x - reachM) / TILE_M); cx <= Math.floor((x + reachM) / TILE_M); cx++) if (tiles.has(keyOf(cx, cz))) stale.add(keyOf(cx, cz));
  }
  const keyOf = (cx, cz) => (cx + 4096) * 8192 + cz + 4096;
  /** On with the designer's plants, off with the plain ones (scenery.js: setPlants). */
  function setOn(next) {
    on = next;
    switchRing(bales, on);
    for (const tile of tiles.values()) tile.mesh.visible = on && tile.triangles > 0;
  }
  return { update, setOn, forget, stats };
}
