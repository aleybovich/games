// The standing crops from the air: the surfaces of model/canopy.js, in square tiles that are filled once each as they
// come into range, nearest first, and drawn before the ground, which they hide (so a pixel of crop costs what a pixel of field
// did). The plants themselves (scenery-crops.js) are only drawn close to a low eye; from where they thin out, and right from the eye once it is
// high, this is what a field is.
import { THREE } from './three.js';
import { canopyMaterial } from './terrain.js';
import { createCanopies, makeCanopy } from '../model/canopy.js';
import { TILE_M } from '../model/pattern.js';

const VERTICES_MOST = 5000, TRIANGLES_MOST = 4600;      // no tile has more than this
const AHEAD_M = 120, KEEP_M = 200;    // a tile is filled this far before it can show, and given up this far beyond
const SINK_SHARE = 0.80;              // the crops sink into the ground over the last fifth of the range
const TALLER = 0.25;                  // far off they stand this much taller than life: a crop's edge is only a few pixels there
const TALLEST_M = 4;

/** createCanopyScenery({ scene, map, crops, rangeM }) -> { update, setOn, stats }. crops: model/crops.js: createCrops's. */
export function createCanopyScenery({ scene, map, crops, rangeM }) {
  const canopies = createCanopies({ map, crops });
  const range = new THREE.Vector4(rangeM * SINK_SHARE, rangeM, TALLER, 0), material = canopyMaterial(range);
  const tiles = new Map(), spare = [];
  const across = Math.ceil((rangeM + AHEAD_M) / TILE_M);
  const stats = { tiles: 0, triangles: 0, waiting: 0 };
  let on = true;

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
    return { cx, cz, mesh, triangles: lists.triangles };
  }
  const outside = (cx, cz, x, z) => Math.hypot(Math.max(cx * TILE_M - x, 0, x - (cx + 1) * TILE_M), Math.max(cz * TILE_M - z, 0, z - (cz + 1) * TILE_M));

  /** Every frame, with the eye's place: gives up what is far behind and fills the nearest missing tile (a millisecond at the most). Returns how many are still missing. */
  function update(x, z) {
    if (!on) return 0;
    for (const [key, tile] of tiles) {
      if (outside(tile.cx, tile.cz, x, z) < rangeM + KEEP_M) continue;
      tile.mesh.visible = false;
      spare.push(tile.mesh);
      tiles.delete(key);
      stats.triangles -= tile.triangles;
    }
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
      missing--;
    }
    stats.tiles = tiles.size; stats.waiting = missing;
    return missing;
  }
  const keyOf = (cx, cz) => (cx + 4096) * 8192 + cz + 4096;
  /** On with the designer's plants, off with the plain ones (scenery.js: setPlants). */
  function setOn(next) {
    on = next;
    for (const tile of tiles.values()) tile.mesh.visible = on && tile.triangles > 0;
  }
  return { update, setOn, stats };
}
