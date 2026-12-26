// Everything that stands on the ground near the camera: trees, town buildings, the bases and the landmarks.
// The terrain shader paints where they are (terrain.js); this file stands the third dimension on that paint.
// The land is cut into square tiles; each layer (trees close up, trees near, trees far, town buildings, the towns'
// skyline) keeps the tiles within its own range filled, a few a frame, nearest first. A filled tile is one InstancedMesh per kind of
// thing, taken from a pool and handed back when the tile falls behind, so flying on never builds anything new.
// Things do not pop in or out: the shader shrinks each one into the ground toward the end of its layer's range.
// Town buildings are drawn one of two ways (Settings > Buildings): Detailed, the owner's models, one geometry for
// each shape a kind is built in (scenery-parts.js); Plain, the shapes made in code (scenery-town.js), one a kind,
// which is also what a kind is drawn as until its model is. Both stand where the model says, and the solids the
// simulation flies among are the same either way.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { TILE_M } from '../model/pattern.js';
import { makeSceneryMaterial } from './scenery-shader.js';
import { treeGeometry, farTreeGeometry, TREE_FAR_COLOR, TREE_HALF_WIDTH } from './scenery-geo.js';
import { buildingGeometries, farBoxGeometry } from './scenery-town.js';
import { shapeGeometry, shapeLook, shapeCount, lookOf } from './scenery-parts.js';
import { createPlanter, makeBatch, MODEL_FROM } from './scenery-plant.js';
import { drawSite } from './scenery-sites.js';
import { shadowArea, shadesArea } from './shadow.js';

// ranges in metres from the eye; the wood step is how far apart the clumps of a wood's far form stand. spareM: the
// trees a wood can spare from far away (model/plants.js: three in five of those among trees) are drawn only this near,
// which is where the helicopter can meet one within a few seconds; 0 draws them as far as the others.
const QUALITY = {
  high: { closeM: 190, nearM: 900, farM: 3000, townM: 1200, skylineM: 5200, farWoodStepM: 28, spareM: 0 },
  low: { closeM: 0, nearM: 500, farM: 1600, townM: 700, skylineM: 2600, farWoodStepM: 38, spareM: 250 },
};
const FADE_FROM = 0.85;               // a layer's things shrink away over the last 15% of its range
const HANDOVER_FROM = 0.80, HANDOVER_TO = 0.93;   // the coarser form grows in over this stretch of the finer one's range
// A building and its far box are the same walls: the box is full height (inside the building, out of sight) before
// the building starts to go down, so nothing gets lower on the way, and both are never part-grown together.
const SKYLINE_FROM = 0.76, SKYLINE_TO = 0.87;     // the far boxes grow in over this stretch of the buildings' range
const TOWN_FADE_FROM = 0.88;                      // and the buildings go down over the rest of it
const LOAD_AHEAD_M = 140;             // a tile is filled this far before any of it could show
const KEEP_BEYOND_M = 260;            // and kept this much farther, so wobbling on a border does nothing
const EDGE_M = 16;                    // a tree is looked for in the tiles this far round it
const RESCAN_M = 30;                  // the eye must move this far before the tiles are looked over again
const RECAST_M = 25;                  // and the circle of shadows this far before its casters are picked again
const TREE_SHADE_M = 18, TOWN_SHADE_M = 64, SITE_SHADE_M = 60;     // the tallest of each: how long a shadow it can throw
const FRAME_BUDGET_MS = 2;            // filling stops for this frame once it has taken this long
const FAR_BLOCKS = 2;                 // a far tile is this many near tiles a side
const SPARE_TILES = 2;                // a near tile is this many tiles of spare trees a side: small ones, so that little more stands
                                      // filled than is in range (smaller still, and each would be draw calls of its own for a few trees)
const SPARE_AHEAD_M = 60, SPARE_KEEP_M = 60;       // which are quick to fill, so filled and dropped close to their range
const TREE_KINDS = 4;
const WINDOWS_LIT = 0.20, WINDOW_LIGHT = 0.55;    // by night: the share of a town's windows with a light on, and how bright
const SMALLEST_POOL_BITS = 5;         // pooled meshes hold 32, 64, 128... instances
const BATCH_CAPACITY = 12000;
const SITE_RANGE_M = 22000;           // bases and landmarks are not drawn beyond this (their lamps: scenery-shader.js)
const LAMP_RANGE_M = 27000;
const FORM = { tree: 0, farTree: 1, building: 2 };
const SKYLINE_BLOCKS = 2;             // a skyline tile is this many field blocks a side: one quarter of streets

let map = null, planter = null, spec = null, batch = null;
let detailed = true;                  // town buildings as the owner's models (false: as the plain shapes)
const layers = [];
const queue = [];                     // tiles waiting to be filled
const spareTiles = [];
const sites = [];                     // { x, z, solid: [meshes], lamps: mesh }
const stats = { trees: 0, buildings: 0, drawCalls: 0, triangles: 0, siteTriangles: 0, tiles: 0, queued: 0, pooledMeshes: 0 };
let counts = new Int32Array(64), cursors = new Int32Array(64);     // (as long as the layer with the most kinds of thing has kinds)
const current = [];
let lastX = Infinity, lastZ = Infinity;
let bridgesToBuild = [];              // the layouts of the plain bridges (model/sites.js), less the ones already built
const castAt = { live: false, x: 0, z: 0 };     // where the circle of ground with shadows was when the casters were last picked
let baseSites = [], assetSites = [], ruinSites = null;
const now = () => performance.now();

// ---- pools: InstancedMeshes of a few sizes, reused for ever

function makePool(geometry, material, tileM) {
  // every tile of a layer is the same size, so one sphere round the tile's middle serves all its meshes for culling
  const sphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), tileM * 0.7072 + 70);
  return { geometry, material, sphere, spare: [], triangles: geometry.userData.triangles };
}

/** A pool whose geometry is made the first time something is drawn from it: a model's shape that no town has stood yet costs nothing. */
function makeLazyPool(make, material, tileM) {
  const pool = makePool({ userData: { triangles: 0 } }, material, tileM);
  pool.make = make;
  return pool;
}

function acquire(pool, count) {
  if (pool.make) {
    pool.geometry = pool.make();
    pool.triangles = pool.geometry.userData.triangles;
    pool.make = null;
  }
  let bits = SMALLEST_POOL_BITS;
  while ((1 << bits) < count) bits++;
  const spare = pool.spare[bits] || (pool.spare[bits] = []);
  let mesh = spare.pop();
  if (!mesh) {
    mesh = new THREE.InstancedMesh(pool.geometry, pool.material, 1 << bits);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array((1 << bits) * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    // three.js would measure a sphere round the instances once and keep it; a tile has a known size, and a mesh
    // of the pool is filled again and again
    mesh.boundingSphere = pool.sphere;
    mesh.frustumCulled = true;
    mesh.customDepthMaterial = pool.material.userData.depth;
    mesh.userData.pool = pool;
    mesh.userData.bits = bits;
    gfx.scene.add(mesh);
    stats.pooledMeshes++;
  }
  mesh.count = count;
  mesh.visible = true;
  mesh.castShadow = false;
  return mesh;
}

function release(mesh) {
  mesh.visible = false;
  mesh.userData.pool.spare[mesh.userData.bits].push(mesh);
}

// ---- filling one tile

/** Has the first `count` numbers of an instance attribute sent to the GPU: the rest of a pooled mesh is not drawn. */
function sendFilled(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count);
  attribute.needsUpdate = true;
}

/** Turns the batch into instances: one pooled mesh per kind present, placed about the tile's middle. */
function fillFromBatch(tile, pools, form) {
  const n = batch.n;
  if (n === 0) return;
  const single = pools.length === 1;
  if (pools.length > counts.length) {
    counts = new Int32Array(pools.length * 2);
    cursors = new Int32Array(pools.length * 2);
  }
  counts.fill(0);
  for (let i = 0; i < n; i++) counts[single ? 0 : batch.kind[i]]++;
  const size = tile.layer.tileM;
  const mx = (tile.cx + 0.5) * size, mz = (tile.cz + 0.5) * size, my = map.heightAt(mx, mz);
  for (let k = 0; k < pools.length; k++) {
    current[k] = null;
    cursors[k] = 0;
    if (counts[k] === 0) continue;
    const mesh = acquire(pools[k], counts[k]);
    mesh.position.set(mx, my, mz);
    mesh.updateMatrix();
    tile.meshes.push(mesh);
    current[k] = mesh;
  }
  for (let i = 0; i < n; i++) {
    const kind = batch.kind[i];
    const k = single ? 0 : kind;
    const mesh = current[k];
    const at = cursors[k]++;
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
    let sx = batch.wide[i], sy = batch.h[i], sz = batch.deep[i];
    let r = batch.r[i], g = batch.g[i], b = batch.b[i];
    if (form === FORM.tree) {
      sx *= sy;
      sz = sx;
    } else if (form === FORM.farTree) {
      sx *= sy * TREE_HALF_WIDTH[kind];
      sz = sx;
      const mean = TREE_FAR_COLOR[kind];
      r *= mean[0]; g *= mean[1]; b *= mean[2];
    }
    const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]);
    const o = at * 16;
    // (a building model's strip says where it stands in its building in what is no matrix's business: scenery-shader.js PARTS_PLACE)
    const model = form === FORM.building && kind >= MODEL_FROM && !single;
    m[o] = cos * sx; m[o + 1] = 0; m[o + 2] = -sin * sx; m[o + 3] = model ? batch.ox[i] : 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = model ? batch.oy[i] : 0;
    m[o + 8] = sin * sz; m[o + 9] = 0; m[o + 10] = cos * sz; m[o + 11] = 0;
    m[o + 12] = batch.x[i] - mx; m[o + 13] = batch.y[i] - my; m[o + 14] = batch.z[i] - mz; m[o + 15] = 1;
    c[at * 3] = r; c[at * 3 + 1] = g; c[at * 3 + 2] = b;
  }
  for (let k = 0; k < pools.length; k++) {
    const mesh = current[k];
    if (!mesh) continue;
    sendFilled(mesh.instanceMatrix, counts[k] * 16);
    sendFilled(mesh.instanceColor, counts[k] * 3);
    tile.instances += counts[k];
    tile.triangles += counts[k] * pools[k].triangles;
  }
}

function fillNearTrees(tile) {
  // (with a layer of spare trees, the layers that reach further leave them to it)
  planter.nearTrees(tile.cx, tile.cz, batch, spec.spareM > 0);
  fillFromBatch(tile, tile.layer.pools, FORM.tree);
}
function fillSpareTrees(tile) {
  const size = tile.layer.tileM;
  planter.spareTrees(tile.cx * size, tile.cz * size, (tile.cx + 1) * size, (tile.cz + 1) * size, batch);
  fillFromBatch(tile, tile.layer.pools, FORM.tree);
}
function fillFarTrees(tile) {
  planter.farTrees(tile.cx * FAR_BLOCKS, tile.cz * FAR_BLOCKS, FAR_BLOCKS, spec.farWoodStepM, batch);
  fillFromBatch(tile, tile.layer.pools, FORM.farTree);
}
function fillTown(tile) {
  const x0 = tile.cx * TILE_M, z0 = tile.cz * TILE_M;
  planter.buildings(x0, z0, x0 + TILE_M, z0 + TILE_M, batch, detailed);
  moreTownPools(tile.layer.pools);
  fillFromBatch(tile, tile.layer.pools, FORM.building);
}
function fillSkyline(tile) {
  const size = tile.layer.tileM;
  planter.skyline(tile.cx * size, tile.cz * size, (tile.cx + 1) * size, (tile.cz + 1) * size, batch, detailed);
  fillFromBatch(tile, tile.layer.pools, FORM.building);
}

// ---- layers and their tiles

/**
 * casts: the layer's things throw shadows (one form of a tree does, not all three). aheadM: a tile is filled this
 * far before any of it could show; keepM: and kept this much farther, so wobbling on a border does nothing.
 */
function makeLayer(name, tileM, rangeM, pools, fill, isTrees, casts, aheadM = LOAD_AHEAD_M, keepM = KEEP_BEYOND_M) {
  return { name, tileM, rangeM, pools, fill, isTrees, casts, aheadM, keepM, tiles: new Map() };
}

function buildLayers() {
  const { closeM, nearM, farM, townM, skylineM } = spec;
  const leaves = { wrap: 0.35, swayM: 0.010 };
  if (closeM > 0) {
    const material = makeSceneryMaterial({ ...leaves, fade: [-2, -1, closeM * FADE_FROM, closeM] });
    const pools = [];
    for (let k = 0; k < TREE_KINDS; k++) pools.push(makePool(treeGeometry(k, true), material, TILE_M));
    layers.push(makeLayer('close', TILE_M, closeM, pools, fillNearTrees, true, false));
  }
  const nearIn = closeM > 0 ? [closeM * HANDOVER_FROM, closeM * HANDOVER_TO] : [-2, -1];
  const near = makeSceneryMaterial({ ...leaves, fade: [nearIn[0], nearIn[1], nearM * FADE_FROM, nearM] });
  const nearPools = [];
  for (let k = 0; k < TREE_KINDS; k++) nearPools.push(makePool(treeGeometry(k, false), near, TILE_M));
  layers.push(makeLayer('near', TILE_M, nearM, nearPools, fillNearTrees, true, true));
  if (spec.spareM > 0) {
    // the same trees in the same form, which simply stop sooner: a wood near the eye has every tree it has
    const spare = makeSceneryMaterial({ ...leaves, fade: [-2, -1, spec.spareM * FADE_FROM, spec.spareM] });
    const sparePools = [], spareTileM = TILE_M / SPARE_TILES;
    for (let k = 0; k < TREE_KINDS; k++) sparePools.push(makePool(treeGeometry(k, false), spare, spareTileM));
    // (they throw no shadow of their own: each stands among trees whose shadows lie on the same ground)
    layers.push(makeLayer('spare', spareTileM, spec.spareM, sparePools, fillSpareTrees, true, false, SPARE_AHEAD_M, SPARE_KEEP_M));
  }
  const far = makeSceneryMaterial({ wrap: 0.35, fade: [nearM * HANDOVER_FROM, nearM * HANDOVER_TO, farM * FADE_FROM, farM] });
  layers.push(makeLayer('far', TILE_M * FAR_BLOCKS, farM, [makePool(farTreeGeometry(), far, TILE_M * FAR_BLOCKS)], fillFarTrees, true, false));
  const lit = { litShare: WINDOWS_LIT, litPower: WINDOW_LIGHT };
  layers.push(makeLayer('town', TILE_M, townM, makeTownPools(), fillTown, false, true));
  // the skyline: tall buildings as plain boxes from where the town's own shapes sink away, out to several kilometres
  // (too far to throw a shadow anyone could see)
  const boxes = makeSceneryMaterial({ facade: true, skyline: true, sinkOnly: true, ...lit, fade: [townM * SKYLINE_FROM, townM * SKYLINE_TO, skylineM * FADE_FROM, skylineM] });
  const skylineTileM = TILE_M * SKYLINE_BLOCKS;
  layers.push(makeLayer('skyline', skylineTileM, skylineM, [makePool(farBoxGeometry(), boxes, skylineTileM)], fillSkyline, false, false));
}

/**
 * The pools the town's buildings are drawn from, in the order the planter numbers them (scenery-plant.js
 * MODEL_FROM): the plain shape of every kind with one material between them, then every shape of the models. Of
 * those more are made as buildings need them (a block of flats is put together from strips cut for its number of
 * storeys), so their pools are added as they come: moreTownPools. The models have a material for each look (a
 * kind's washes and paints), all of one program, and one shadow material between them.
 */
let townLook = null, townDepth = null;
const townMaterials = new Map();
function makeTownPools() {
  townLook = { sinkOnly: true, litShare: WINDOWS_LIT, litPower: WINDOW_LIGHT, fade: [-2, -1, spec.townM * TOWN_FADE_FROM, spec.townM] };
  townMaterials.clear();
  townDepth = null;
  const walls = makeSceneryMaterial({ facade: true, town: true, ...townLook });
  const pools = buildingGeometries().map(geometry => makePool(geometry, walls, TILE_M));
  if (pools.length !== MODEL_FROM) throw new Error('the plain shapes are not one a kind');
  return moreTownPools(pools);
}
function moreTownPools(pools) {
  for (let at = pools.length - MODEL_FROM; at < shapeCount(); at++) {
    let material = townMaterials.get(lookOf(at));
    if (!material) {
      material = makeSceneryMaterial({ parts: true, look: shapeLook(at), depth: townDepth, ...townLook });
      townDepth = material.userData.depth;
      townMaterials.set(lookOf(at), material);
    }
    pools.push(makeLazyPool(() => shapeGeometry(at), material, TILE_M));
  }
  return pools;
}

/**
 * Draws the town buildings as the owner's models (true) or as the plain shapes. A change takes the towns down and
 * stands them again the other way over the next frames; the far boxes too, whose colours are the near shapes'.
 */
export function setBuildingDetail(on) {
  if (on === detailed) return;
  detailed = on;
  for (const layer of layers) {
    if (layer.isTrees) continue;
    for (const tile of [...layer.tiles.values()]) dropTile(tile);
  }
  lastX = Infinity;
}

const tileKey = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);

/** How far a point is from a tile's square (0 inside it). */
function tileDistance(layer, cx, cz, x, z) {
  const size = layer.tileM;
  const dx = Math.max(cx * size - x, 0, x - (cx + 1) * size);
  const dz = Math.max(cz * size - z, 0, z - (cz + 1) * size);
  return Math.hypot(dx, dz);
}

function emptyTile(tile) {
  for (let i = 0; i < tile.meshes.length; i++) release(tile.meshes[i]);
  tile.meshes.length = 0;
  if (tile.filled) {
    if (tile.layer.isTrees) stats.trees -= tile.instances; else stats.buildings -= tile.instances;
    stats.triangles -= tile.triangles;
  }
  tile.instances = 0;
  tile.triangles = 0;
  tile.filled = false;
}

function dropTile(tile) {
  emptyTile(tile);
  tile.layer.tiles.delete(tile.key);
  if (tile.queued) {
    const at = queue.indexOf(tile);
    queue[at] = queue[queue.length - 1];
    queue.pop();
    tile.queued = false;
  }
  spareTiles.push(tile);
}

/** Queues the tiles of a layer that have come within reach and drops the ones left behind. */
function scanLayer(layer, x, z) {
  const reach = layer.rangeM + layer.aheadM;
  const size = layer.tileM;
  const cx1 = Math.floor((x + reach) / size), cz1 = Math.floor((z + reach) / size);
  for (let cz = Math.floor((z - reach) / size); cz <= cz1; cz++) {
    for (let cx = Math.floor((x - reach) / size); cx <= cx1; cx++) {
      const key = tileKey(cx, cz);
      if (layer.tiles.has(key) || tileDistance(layer, cx, cz, x, z) > reach) continue;
      const tile = spareTiles.pop() || { meshes: [] };
      tile.layer = layer; tile.key = key; tile.cx = cx; tile.cz = cz;
      tile.filled = false; tile.queued = true; tile.instances = 0; tile.triangles = 0;
      layer.tiles.set(key, tile);
      queue.push(tile);
    }
  }
  for (const tile of layer.tiles.values()) {
    if (tileDistance(layer, tile.cx, tile.cz, x, z) > reach + layer.keepM) dropTile(tile);
  }
}

/** Takes the nearest waiting tile out of the queue (or null). The queue is short: a plain search is enough. */
function nextTile(x, z) {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    // a layer with a short range goes first at the same distance: it is what the eye is closest to
    const d = tileDistance(tile.layer, tile.cx, tile.cz, x, z) + tile.layer.rangeM * 0.1;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0) return null;
  const tile = queue[best];
  queue[best] = queue[queue.length - 1];
  queue.pop();
  tile.queued = false;
  return tile;
}

/** Says which of a tile's meshes are drawn into the shadow picture: those near enough to shade the ground that has shadows. */
function flagCaster(tile) {
  const layer = tile.layer, size = layer.tileM;
  const casts = layer.casts && shadesArea((tile.cx + 0.5) * size, (tile.cz + 0.5) * size, size * 0.7072 + RECAST_M, layer.isTrees ? TREE_SHADE_M : TOWN_SHADE_M);
  for (let i = 0; i < tile.meshes.length; i++) tile.meshes[i].castShadow = casts;
}
/** Picks again what is drawn into the shadow picture: only what can shade the ground that has shadows. */
function flagCasters() {
  castAt.live = shadowArea.live; castAt.x = shadowArea.x; castAt.z = shadowArea.z;
  for (let i = 0; i < layers.length; i++) {
    if (!layers[i].casts) continue;
    for (const tile of layers[i].tiles.values()) flagCaster(tile);
  }
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    site.solid[0].castShadow = site.solid[0].visible && shadesArea(site.x, site.z, site.radius + RECAST_M, SITE_SHADE_M);
  }
}

function fillTile(tile) {
  tile.layer.fill(tile);
  tile.filled = true;
  flagCaster(tile);
  if (tile.layer.isTrees) stats.trees += tile.instances; else stats.buildings += tile.instances;
  stats.triangles += tile.triangles;
}

/** Empties every tile so the land is planted again (the keep-clear circles round bases and landmarks changed). */
function replant() {
  for (const layer of layers) {
    for (const tile of layer.tiles.values()) dropTile(tile);
  }
  lastX = Infinity;
}

// ---- bases and landmarks

/** Builds one of the plain bridges that have come into range, if there is one: one a call, so no frame waits for several. Returns how many it built. */
function buildBridge(x, z) {
  for (let i = 0; i < bridgesToBuild.length; i++) {
    const plan = bridgesToBuild[i];
    if (Math.hypot(plan.x - x, plan.z - z) > plan.rangeM) continue;
    const site = drawSite(map, plan);
    for (const mesh of site.solid) gfx.scene.add(mesh);
    sites.push(site);
    bridgesToBuild.splice(i, 1);
    return 1;
  }
  return 0;
}

function showSites(x, z) {
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    const d = Math.hypot(site.x - x, site.z - z);
    for (let k = 0; k < site.solid.length; k++) site.solid[k].visible = d < (site.rangeM || SITE_RANGE_M);
    if (site.lamps) site.lamps.visible = d < LAMP_RANGE_M;
  }
}

function clearSites(list) {
  for (const site of list) {
    for (const mesh of site.solid) { gfx.scene.remove(mesh); mesh.geometry.dispose(); }
    if (site.lamps) { gfx.scene.remove(site.lamps); site.lamps.geometry.dispose(); }
    sites.splice(sites.indexOf(site), 1);
  }
}

function addSites(list) {
  for (const site of list) {
    for (const mesh of site.solid) gfx.scene.add(mesh);
    if (site.lamps) gfx.scene.add(site.lamps);
    sites.push(site);
  }
  lastX = Infinity;
}

// ---- the contract

/**
 * Builds the pools and materials. quality: 'high' | 'low'; streets: the towns' street grid (model/streets.js: the
 * one the ground paints from); detailedBuildings: the town's buildings are the owner's models, not the plain
 * shapes (setBuildingDetail changes it later). Nothing stands anywhere until updateScenery runs.
 */
export function initScenery(mapData, quality, streets, detailedBuildings = true) {
  map = mapData;
  detailed = detailedBuildings;
  spec = QUALITY[quality] || QUALITY.high;
  batch = makeBatch(BATCH_CAPACITY);
  planter = createPlanter(map, streets);
  buildLayers();
  // what stands where is the world's (model/world.js): its layouts are drawn here, and the ground they keep clear
  // was the planter's from the start
  ruinSites = planter.world.sites.ruins.map(layout => drawSite(map, layout));
  addSites(ruinSites);
  bridgesToBuild = planter.world.sites.crossings.slice();
}

/**
 * Every frame, with the eye's place. Fills the tiles that have come into range, nearest first, for at most about
 * two milliseconds, and builds one bridge that has come into range; returns how many things still wait or were
 * just made (0: everything in range stands).
 */
export function updateScenery(eyeX, eyeY, eyeZ) {
  const rescan = Math.abs(eyeX - lastX) > RESCAN_M || Math.abs(eyeZ - lastZ) > RESCAN_M;
  if (rescan) {
    lastX = eyeX; lastZ = eyeZ;
    for (let i = 0; i < layers.length; i++) scanLayer(layers[i], eyeX, eyeZ);
    showSites(eyeX, eyeZ);
  }
  // the circle of shadows swings with the view as well as moving with the eye
  // (written as "not still close", so a place that is not a number, once, cannot stop the picking for good)
  if (rescan || castAt.live !== shadowArea.live || !(Math.abs(shadowArea.x - castAt.x) <= RECAST_M && Math.abs(shadowArea.z - castAt.z) <= RECAST_M)) flagCasters();
  const built = buildBridge(eyeX, eyeZ);
  if (queue.length === 0) return built;
  const start = now();
  do {
    const tile = nextTile(eyeX, eyeZ);
    if (!tile) break;
    fillTile(tile);
  } while (now() - start < FRAME_BUDGET_MS);
  return queue.length + built;
}

/** Stands the bases the world has (model/places.js: BASES, laid out by model/sites.js). Calling again replaces them. */
export function setBases() {
  clearSites(baseSites);
  baseSites = planter.world.sites.bases.map(layout => drawSite(map, layout));
  addSites(baseSites);
}

/**
 * Stands the landmarks the world has (model/places.js: ASSETS). lost: the ids of the ones the drones have
 * destroyed, which are drawn as what is left of them. Calling again replaces them.
 */
export function setAssets(lost = []) {
  clearSites(assetSites);
  const world = planter.world;
  assetSites = [];
  world.sites.assets.forEach((layout, i) => {
    if (!layout) return;
    const site = drawSite(map, lost.includes(layout.assetId) ? world.sites.wreckOf(i) : layout);
    site.assetId = layout.assetId;
    assetSites.push(site);
  });
  addSites(assetSites);
}

// ---- what the fighting has changed: burnt-out lots, felled trees, lost landmarks

const shownRuins = new Map(), shownFelled = new Map(), stale = new Set();
let ruinsMark = 0, felledMark = 0, lostShown = '';

/** Marks for refilling the filled tiles of the town layers (or the tree layers) that a thing at (x, z) is drawn in. */
function staleAt(x, z, trees) {
  for (const layer of layers) {
    if (layer.isTrees !== trees) continue;
    // (a tree of a wood's lattice may stand just over the line from the tile that plants it)
    for (let k = 0; k < (trees ? 4 : 1); k++) {
      const px = x + (trees ? (k & 1 ? EDGE_M : -EDGE_M) : 0), pz = z + (trees ? (k & 2 ? EDGE_M : -EDGE_M) : 0);
      const tile = layer.tiles.get(tileKey(Math.floor(px / layer.tileM), Math.floor(pz / layer.tileM)));
      if (tile && tile.filled) stale.add(tile);
    }
  }
}
/** Brings one list (the state's { mark, list }) to the planter and marks the tiles of whatever came or went. */
function follow(kept, shown, keyOf, set, trees) {
  const list = kept ? kept.list : [];
  const now = new Map();
  for (let i = 0; i < list.length; i++) now.set(list[i][keyOf], list[i]);
  for (const [key, entry] of now) if (!shown.has(key)) staleAt(entry.x, entry.z, trees);
  for (const [key, entry] of shown) if (!now.has(key)) staleAt(entry.x, entry.z, trees);
  shown.clear();
  for (const [key, entry] of now) shown.set(key, entry);
  set(now.keys());
}
/**
 * Shows the land as the state (or a replay's pose) has it: the lots that have burnt out drawn low and black, the
 * felled trees gone, a lost landmark as its wreck. Costs nothing while nothing has changed; a change refills the
 * few tiles it stands in at once. A state without these lists (the title's) has none.
 */
export function sceneryFollows(state) {
  const ruins = state.ruins ? state.ruins.mark : 0, felled = state.felled ? state.felled.mark : 0;
  if (ruins !== ruinsMark) { ruinsMark = ruins; follow(state.ruins, shownRuins, 'lot', planter.setRuins, false); }
  if (felled !== felledMark) { felledMark = felled; follow(state.felled, shownFelled, 'tree', planter.setFelled, true); }
  for (const tile of stale) { emptyTile(tile); fillTile(tile); }
  stale.clear();
  let lost = '';
  const assets = state.assets || [];
  for (let i = 0; i < assets.length; i++) if (assets[i].hp <= 0) lost += assets[i].id + ' ';
  if (lost !== lostShown) { lostShown = lost; setAssets(lost.split(' ')); }
}

/** Counts for the report: what stands now. drawCalls counts meshes switched on, before the camera culls any. */
export function sceneryStats() {
  let calls = 0, tiles = 0;
  for (const layer of layers) {
    tiles += layer.tiles.size;
    for (const tile of layer.tiles.values()) calls += tile.meshes.length;
  }
  let siteTriangles = 0;
  for (const site of sites) {
    for (const mesh of site.solid) calls += mesh.visible ? 1 : 0;
    calls += site.lamps && site.lamps.visible ? 1 : 0;
    if (site.solid.length && site.solid[0].visible) siteTriangles += site.triangles;
  }
  stats.drawCalls = calls;
  stats.siteTriangles = siteTriangles;
  stats.tiles = tiles;
  stats.queued = queue.length;
  return stats;
}
