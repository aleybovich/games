// Everything that stands on the ground near the camera: trees, town buildings, the bases and the landmarks.
// The terrain shader paints where they are (terrain.js); this file stands the third dimension on that paint.
// The land is cut into square tiles; each layer (trees close up, trees near, trees far, town buildings, the towns'
// skyline) keeps the tiles within its own range filled, a few a frame, nearest first. A filled tile is one InstancedMesh per kind of
// thing, taken from a pool and handed back when the tile falls behind, so flying on never builds anything new.
// Things do not pop in or out: the shader shrinks each one into the ground toward the end of its layer's range.
//
// The trees are the designer's six kinds (scenery-flora.js; model/trees.js) while Plants is set to Detailed: rings
// round the eye hold the nearest as the designer drew them (the distant form, and nearer its fine parts as well), a
// layer of tiles holds every tree as a lump fitted to that form, and beyond is the far layer as ever.
// Set to Plain they are the game's own four shapes (scenery-geo.js) in the layers this file always had.
//
// Town buildings are drawn one of two ways (Settings > Buildings): Detailed, the owner's models, one geometry for
// each shape a kind is built in (scenery-parts.js); Plain, the shapes made in code (scenery-town.js), one a kind,
// which is also what a kind is drawn as until its model is. Both stand where the model says, and the solids the
// simulation flies among are the same either way.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { TILE_M } from '../model/pattern.js';
import { WOOD_STEP_M } from '../model/plants.js';
import { makeSceneryMaterial } from './scenery-shader.js';
import { treeGeometry, farTreeGeometry, TREE_FAR_COLOR, TREE_HALF_WIDTH } from './scenery-geo.js';
import { buildingGeometries, LANDMARK_REACH_M, LANDMARK_TOP_M, unusedShapes } from './scenery-town.js';
import { shapeGeometry, shadeGeometry, shapeLook, shapeCount, lookOf } from './scenery-parts.js';
import { createPlanter, makeBatch, MODEL_FROM } from './scenery-plant.js';
import { createModelRing } from './scenery-near.js';
import { bodyGeometry } from './scenery-bodies.js';
import { usualShapes } from '../model/buildings.js';
import { drawSite } from './scenery-sites.js';
import { shadowArea, shadesArea } from './shadow.js';
import { makeFloraMaterial, treeGeometries, treeHulls, crownLump, treeSlot, treeVariant, makeRing, updateRing, switchRing } from './scenery-flora.js';
import { createCropScenery, CROP_TILE_M } from './scenery-crops.js';
import { createCanopyScenery } from './scenery-canopy.js';
import { setGroundCropRange, setGroundPlants } from './terrain.js';
import { TREE_KINDS as FLORA_KINDS, TREE_HALF_WIDTH as FLORA_HALF_WIDTH, TREE_LEAF_COLOUR } from '../model/trees.js';

// ranges in metres from the eye; the wood step is how far apart the clumps of a wood's far form stand. spareM: the
// trees a wood can spare from far away (model/plants.js: three in five of those among trees) are drawn only this near,
// which is where the helicopter can meet one within a few seconds; 0 draws them as far as the others.
// The designer's trees: fineM, their fine parts are drawn this near the eye; bodyM, their distant form (the body)
// this near; from there to nearM each tree is its hull (a spare one its lump), and beyond nearM a wood is clumps, on a
// grid of clumpStepM of their own: closer than the plain trees' and wide enough to close up.
// modelsM: the town's buildings are the owner's models this near (scenery-near.js), or as near as MODELS_NEAR_M with
// Settings > Detail distance: Near (setDetailDistance); beyond, each is a plain body in the same colours as far as bodiesM, and the tall and the big ones as far as skylineM. townM: with Buildings: Plain,
// their plain shapes are drawn this near.
// cropM: a field's plants are drawn this near the eye, wholeM: and this near as the designer has them (scenery-crops.js);
// canopyM: and out to here a field of a tall crop stands as a surface at its height (scenery-canopy.js).
const QUALITY = {
  high: { closeM: 190, nearM: 900, farM: 3000, townM: 1200, modelsM: 1200, bodiesM: 1900, skylineM: 5200, farWoodStepM: 28, spareM: 0, fineM: 110, bodyM: 400, clumpStepM: 26, cropM: 120, wholeM: 36, canopyM: 1500 },
  low: { closeM: 0, nearM: 500, farM: 1600, townM: 700, modelsM: 700, bodiesM: 1200, skylineM: 2600, farWoodStepM: 38, spareM: 250, fineM: 80, bodyM: 250, clumpStepM: 27, cropM: 90, wholeM: 29, canopyM: 900 },
};
const MODELS_NEAR_M = 250;             // Settings > Detail distance: Near
// From high up a building is small and there are many more of them in the view: the models are drawn less far off the
// higher the eye is over the ground, all of modelsM up to LIFT_FROM_M, LIFT_LEAST of it from LIFT_TO_M on.
const LIFT_FROM_M = 130, LIFT_TO_M = 600, LIFT_LEAST = 0.3, LIFT_STEP = 0.02;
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
const TREE_SHADE_M = 22, TOWN_SHADE_M = Math.max(64, LANDMARK_TOP_M), SITE_SHADE_M = 60;     // the tallest of each: how long a shadow it can throw
const FRAME_BUDGET_MS = 2;            // filling stops for this frame once it has taken this long
const FAR_BLOCKS = 2;                 // a far tile is this many near tiles a side
const SPARE_TILES = 2;                // a near tile is this many tiles of spare trees a side: small ones, so that little more stands
                                      // filled than is in range (smaller still, and each would be draw calls of its own for a few trees)
const SPARE_AHEAD_M = 60, SPARE_KEEP_M = 60;       // which are quick to fill, so filled and dropped close to their range
const CROP_AHEAD_M = 45, CROP_KEEP_M = 30;
const TREE_KINDS = 4;
const WINDOWS_LIT = 0.20, WINDOW_LIGHT = 0.55;    // by night: the share of a town's windows with a light on, and how bright
const SMALLEST_POOL_BITS = 5;         // pooled meshes hold 32, 64, 128... instances
const BATCH_CAPACITY = 12000;
const SITE_RANGE_M = 22000;           // bases and landmarks are not drawn beyond this (their lamps: scenery-shader.js)
const LAMP_RANGE_M = 27000;
const FORM = { tree: 0, farTree: 1, building: 2 };
const SKYLINE_BLOCKS = 2;             // a skyline tile is this many field blocks a side: one quarter of streets
// ---- the designer's trees
const FINE_FROM = 0.70;               // a tree's fine parts shrink away over the last 30% of their range
const RING_STEP_M = 12;               // the rings of trees are filled again when the eye has moved this far
const RING_TURN = 0.12;               // or the view has turned this far (radians)
const VIEW_MARGIN = 0.30;             // a ring holds the trees within this (radians) of what the view shows to either side
const ALL_ROUND_M = 30;               // and every tree this near, wherever the eye looks: a crown reaches into the view
const SHADE_BACK = 0.14;              // a hull throws its tree's shadow from this share of the tree's width behind itself
const TILE_TREES = 1600;              // no tile has more trees than this
const TINT_SHARE = 0.5, TINT_LEAST = 0.82, TINT_MOST = 1.18;    // how much of a tree's own shade the designer's colours take
const KIND_TINT = [[1, 1, 1], [0.92, 0.95, 0.92], [1.70, 0.92, 0.42], [1, 1, 1], [1, 1, 1], [1, 1, 1]];    // a kind's colours against the designer's: a spruce's teal is drawn as a dark green
const FAR_WOOD_TONE = 0.72;            // a clump of far-off wood is its crowns and the shade between them
const LUMP_TONE = 1.25;                // a spare tree's lump: the kind's mean leaf, times this at its top
const FAR_TONE = 1.0;                 // the far form's colour: the kind's mean leaf, times this
const FLORA_TONE = 1.0;               // the designer's colours as they are

let map = null, planter = null, spec = null, batch = null;
let floraOn = true;                   // Plants: Detailed (the designer's trees) or Plain (the game's own)
let treeLayers = null, plainLayers = null, floraLayers = null;      // the tree layers in use, and each set once it has been built
let bodyRing = null, fineRing = null;  // the designer's trees round the eye: their bodies, and nearer the fine parts of the same trees
let canopy = null;
let crops = null, cropLayer = null;   // the plants of the fields, and the layer their tiles are in
let farDetail = true;                 // Detail distance: Far (as far as spec.modelsM) or Near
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

function makePool(geometry, material, tileM, marginM = 70) {
  // every tile of a layer is the same size, so one sphere round the tile's middle serves all its meshes for culling
  const sphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), tileM * 0.7072 + marginM);
  return { geometry, material, sphere, spare: [], triangles: geometry.userData.triangles };
}

function acquire(pool, count) {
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
  planter.nearTrees(tile.cx, tile.cz, batch, spec.spareM > 0, true);
  fillFromBatch(tile, tile.layer.pools, FORM.tree);
}
function fillSpareTrees(tile) {
  const size = tile.layer.tileM;
  planter.spareTrees(tile.cx * size, tile.cz * size, (tile.cx + 1) * size, (tile.cz + 1) * size, batch, true);
  fillFromBatch(tile, tile.layer.pools, FORM.tree);
}
function fillFarTrees(tile) {
  planter.farTrees(tile.cx * FAR_BLOCKS, tile.cz * FAR_BLOCKS, FAR_BLOCKS, spec.farWoodStepM, batch, true);
  fillFromBatch(tile, tile.layer.pools, FORM.farTree);
}

// ---- the designer's trees: a tile's silhouettes, the far form in their colours, the ring of fine parts

/** How much of a tree's own shade (plants.js gives every tree one) the designer's colours take. */
const gentle = c => Math.min(TINT_MOST, Math.max(TINT_LEAST, 1 + (c - 1) * TINT_SHARE));

/**
 * Turns the batch of trees into instances of the designer's kinds: one pooled mesh for each kind present (pools:
 * one a kind, each tree as it stands; after them one for the lumps that a wood's spare trees are drawn as, in this
 * layer, a third as many triangles as a hull). far: the far form instead, one mesh for all. A lump and a far form are as wide
 * as their kind's crown and in its mean colour.
 */
function fillFlora(tile, pools, far) {
  const n = batch.n, meshes = far ? 1 : FLORA_KINDS + 1;
  if (n === 0) return;
  counts.fill(0, 0, meshes);
  for (let i = 0; i < n; i++) counts[far ? 0 : batch.spare[i] ? FLORA_KINDS : batch.kind[i]]++;
  const size = tile.layer.tileM;
  const mx = (tile.cx + 0.5) * size, mz = (tile.cz + 0.5) * size, my = map.heightAt(mx, mz);
  for (let k = 0; k < meshes; k++) {
    current[k] = null;
    cursors[k] = 0;
    if (counts[k] === 0) continue;
    const pool = pools[k];
    const mesh = acquire(pool, counts[k]);
    mesh.position.set(mx, my, mz);
    mesh.updateMatrix();
    tile.meshes.push(mesh);
    current[k] = mesh;
    tile.instances += counts[k];
    tile.triangles += counts[k] * pool.triangles;
  }
  for (let i = 0; i < n; i++) {
    const kind = batch.kind[i], k = far ? 0 : batch.spare[i] ? FLORA_KINDS : kind, lump = far || k === FLORA_KINDS;
    const mesh = current[k];
    const at = cursors[k]++;
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
    const sy = batch.h[i], sx = batch.wide[i] * sy * (lump ? FLORA_HALF_WIDTH[kind] : 1);
    const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]);
    const o = at * 16;
    m[o] = cos * sx; m[o + 1] = 0; m[o + 2] = -sin * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sin * sx; m[o + 9] = 0; m[o + 10] = cos * sx; m[o + 11] = 0;
    m[o + 12] = batch.x[i] - mx; m[o + 13] = batch.y[i] - my; m[o + 14] = batch.z[i] - mz; m[o + 15] = 1;
    const mean = TREE_LEAF_COLOUR[kind], tone = far ? (batch.wood[i] ? FAR_WOOD_TONE : FAR_TONE) : LUMP_TONE, tint = KIND_TINT[kind];
    c[at * 3] = gentle(batch.r[i]) * tint[0] * (lump ? mean[0] * tone : 1);
    c[at * 3 + 1] = gentle(batch.g[i]) * tint[1] * (lump ? mean[1] * tone : 1);
    c[at * 3 + 2] = gentle(batch.b[i]) * tint[2] * (lump ? mean[2] * tone : 1);
  }
  for (let k = 0; k < meshes; k++) {
    const mesh = current[k];
    if (!mesh) continue;
    sendFilled(mesh.instanceMatrix, counts[k] * 16);
    sendFilled(mesh.instanceColor, counts[k] * 3);
  }
}
function fillMidFlora(tile) {
  planter.nearTrees(tile.cx, tile.cz, batch);
  fillFlora(tile, tile.layer.pools, false);
}
function fillFarFlora(tile) {
  planter.farTrees(tile.cx * FAR_BLOCKS, tile.cz * FAR_BLOCKS, FAR_BLOCKS, spec.clumpStepM, batch);
  fillFlora(tile, tile.layer.pools, true);
}

// The trees round the eye, for the two rings (the bodies, and nearer the fine parts). A ring asks for every tree
// within its reach that the view can show; the trees of the few tiles that reach lies in are kept by heart (each
// worked out once, one a frame at the most), all of them: the spare trees of a wood too.
const keptTiles = [];
// which way the eye looks, level (a unit vector), and how far to either side the view shows (as a cosine); all: every way
const view = { x: 0, z: 0, cos: -1, half: Math.PI, all: true, yaw: 0, down: Math.PI / 2 };     // (down: how far under level its lowest line looks, radians)
let keptRound = 0, keptThisFrame = false;
/** The kept trees of tile (cx, cz), or else the kept tile to give up for them: the one asked for longest ago. */
function keptTile(cx, cz) {
  let oldest = keptTiles[0];
  for (let i = 0; i < keptTiles.length; i++) {
    const kept = keptTiles[i];
    if (kept.used >= 0 && kept.cx === cx && kept.cz === cz) { kept.used = keptRound; return kept; }
    if (kept.used < oldest.used) oldest = kept;
  }
  return oldest;
}
function staleRings() { if (bodyRing) bodyRing.stale = fineRing.stale = true; if (crops) crops.stale(); }
/** Forgets the kept trees: what stands has changed. */
function forgetTrees() {
  for (let i = 0; i < keptTiles.length; i++) keptTiles[i].used = -1;
  if (bodyRing) staleRings();
}
/**
 * Where the camera looks and how wide, for the rings: the level directions of the view's four corners, and the
 * widest of them from the level direction of its middle. The rings are filled again when the view has turned.
 */
function lookRound() {
  const camera = gfx.camera, m = camera.matrixWorld.elements;
  const ty = Math.tan(camera.fov * Math.PI / 360), tx = ty * camera.aspect;
  const fx = -m[8], fz = -m[10], level = Math.hypot(fx, fz);
  let cos = 1, all = level < 0.2;
  for (let corner = 0; corner < 4 && !all; corner++) {
    const a = corner & 1 ? tx : -tx, b = corner & 2 ? ty : -ty;
    const cx = fx + a * m[0] + b * m[4], cz = fz + a * m[2] + b * m[6], length = Math.hypot(cx, cz);
    if (length < 0.05) all = true;
    else cos = Math.min(cos, (cx * fx + cz * fz) / (length * level));
  }
  view.down = Math.PI / 2;
  if (!all) view.down = Math.min(Math.PI / 2, Math.atan2(m[9], level) + camera.fov * Math.PI / 360);
  const half = all ? Math.PI : Math.acos(Math.max(-1, cos)) + VIEW_MARGIN;
  if (half >= Math.PI) all = true;
  const yaw = all ? 0 : Math.atan2(fx, -fz);
  let turned = Math.abs(yaw - view.yaw);
  if (turned > Math.PI) turned = 2 * Math.PI - turned;
  if (all === view.all && turned < RING_TURN && Math.abs(half - view.half) < RING_TURN / 2) return;
  view.all = all; view.yaw = yaw; view.half = half; view.cos = all ? -1 : Math.cos(half);
  view.x = all ? 0 : fx / level; view.z = all ? 0 : fz / level;
  staleRings();
}
function fillTreeRing(ring, x, z) {
  keptRound++;
  const reach = ring.reachM;
  const cx0 = Math.floor((x - reach - EDGE_M) / TILE_M), cx1 = Math.floor((x + reach + EDGE_M) / TILE_M);
  const cz0 = Math.floor((z - reach - EDGE_M) / TILE_M), cz1 = Math.floor((z + reach + EDGE_M) / TILE_M);
  // first every tile is made sure of, one new one a call; only then is anything put into the ring
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const kept = keptTile(cx, cz);
      if (kept.used === keptRound && kept.cx === cx && kept.cz === cz) continue;
      if (keptThisFrame) { kept.used = Math.min(kept.used, keptRound - 1); return false; }
      keptThisFrame = true;
      kept.cx = cx; kept.cz = cz; kept.used = keptRound;
      planter.nearTrees(cx, cz, kept.batch);
      return false;
    }
  }
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const trees = keptTile(cx, cz).batch;
      for (let i = 0; i < trees.n; i++) {
        const dx = trees.x[i] - x, dz = trees.z[i] - z, d = Math.hypot(dx, dz);
        if (d > reach) continue;
        const kind = trees.kind[i], tint = KIND_TINT[kind], sy = trees.h[i], sx = trees.wide[i] * sy;
        if (!view.all && d > ALL_ROUND_M && dx * view.x + dz * view.z < d * view.cos) continue;
        ring.put(treeSlot(kind, treeVariant(kind, cx, cz)), trees.x[i], trees.y[i], trees.z[i], sx, sy, sx, trees.turn[i], gentle(trees.r[i]) * tint[0], gentle(trees.g[i]) * tint[1], gentle(trees.b[i]) * tint[2], 0);
      }
    }
  }
  return true;
}
function fillTown(tile) {
  if (detailed) return;                // (the models are the ring's: scenery-near.js)
  const x0 = tile.cx * TILE_M, z0 = tile.cz * TILE_M;
  planter.buildings(x0, z0, x0 + TILE_M, z0 + TILE_M, batch);
  fillFromBatch(tile, tile.layer.pools, FORM.building);
}
function fillBodies(tile) {
  const x0 = tile.cx * TILE_M, z0 = tile.cz * TILE_M;
  planter.bodies(x0, z0, x0 + TILE_M, z0 + TILE_M, batch, detailed);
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

/** The plain trees' layers: the game's own shapes, close up (the full scenery), near, a wood's spare ones (the light scenery), far. */
function buildPlainTrees() {
  const { closeM, nearM, farM } = spec;
  const made = [];
  const leaves = { wrap: 0.35, swayM: 0.010 };
  if (closeM > 0) {
    const material = makeSceneryMaterial({ ...leaves, fade: [-2, -1, closeM * FADE_FROM, closeM] });
    const pools = [];
    for (let k = 0; k < TREE_KINDS; k++) pools.push(makePool(treeGeometry(k, true), material, TILE_M));
    made.push(makeLayer('close', TILE_M, closeM, pools, fillNearTrees, true, false));
  }
  const nearIn = closeM > 0 ? [closeM * HANDOVER_FROM, closeM * HANDOVER_TO] : [-2, -1];
  const near = makeSceneryMaterial({ ...leaves, fade: [nearIn[0], nearIn[1], nearM * FADE_FROM, nearM] });
  const nearPools = [];
  for (let k = 0; k < TREE_KINDS; k++) nearPools.push(makePool(treeGeometry(k, false), near, TILE_M));
  made.push(makeLayer('near', TILE_M, nearM, nearPools, fillNearTrees, true, true));
  if (spec.spareM > 0) {
    // the same trees in the same form, which simply stop sooner: a wood near the eye has every tree it has
    const spare = makeSceneryMaterial({ ...leaves, fade: [-2, -1, spec.spareM * FADE_FROM, spec.spareM] });
    const sparePools = [], spareTileM = TILE_M / SPARE_TILES;
    for (let k = 0; k < TREE_KINDS; k++) sparePools.push(makePool(treeGeometry(k, false), spare, spareTileM));
    // (they throw no shadow of their own: each stands among trees whose shadows lie on the same ground)
    made.push(makeLayer('spare', spareTileM, spec.spareM, sparePools, fillSpareTrees, true, false, SPARE_AHEAD_M, SPARE_KEEP_M));
  }
  made.push(makeLayer('far', TILE_M * FAR_BLOCKS, farM, [makePool(farTreeGeometry(), farMaterial(), TILE_M * FAR_BLOCKS)], fillFarTrees, true, false));
  return made;
}

let farForm = null;
/** The far form's material: the same for the plain trees and the designer's, whose far form it is too. */
function farMaterial() {
  const { nearM, farM } = spec;
  if (!farForm) farForm = makeSceneryMaterial({ wrap: 0.35, fade: [nearM * HANDOVER_FROM, nearM * HANDOVER_TO, farM * FADE_FROM, farM] });
  return farForm;
}

/**
 * The designer's trees. Round the eye, rings: every tree's distant form (its body) out to bodyM, and nearer the
 * fine parts of the same trees. From there to where the plain near trees end, a layer of tiles with each tree as
 * its kind's hull (a lump of three dozen triangles fitted to the body); beyond, the far layer as ever (a wood as
 * clumps), each far form in its kind's own colour and width.
 */
function buildFloraTrees() {
  const { nearM, farM, fineM, bodyM } = spec;
  const made = [];
  // (the hulls throw the shadows of all the trees, of those the rings draw as well: a shadow is no finer than a hull)
  const mid = makeFloraMaterial({ swayM: 0.010, tone: FLORA_TONE, fade: [bodyM * HANDOVER_FROM, bodyM * HANDOVER_TO, nearM * FADE_FROM, nearM], shadeNear: true, shadeBack: SHADE_BACK });
  made.push(makeLayer('mid', TILE_M, nearM, [...treeHulls(), crownLump()].map(geometry => makePool(geometry, mid, TILE_M)), fillMidFlora, true, true));
  made.push(makeLayer('far', TILE_M * FAR_BLOCKS, farM, [makePool(farTreeGeometry(), farMaterial(), TILE_M * FAR_BLOCKS)], fillFarFlora, true, false));
  const body = makeFloraMaterial({ swayM: 0.010, tone: FLORA_TONE, fade: [-2, -1, bodyM * FADE_FROM, bodyM] });
  const fine = makeFloraMaterial({ swayM: 0.010, tone: FLORA_TONE, fine: [fineM * FINE_FROM, fineM] });
  // (a ring is filled a step before its trees can show, and every tile its reach can lie in is kept)
  const reach = bodyM + 1.5 * RING_STEP_M, tiles = Math.ceil(2 * (reach + EDGE_M) / TILE_M) + 1;
  for (let i = 0; i < tiles * tiles + 2; i++) keptTiles.push({ cx: 0, cz: 0, used: -1, batch: makeBatch(TILE_TREES) });
  // no more trees of one kind stand in a ring than its squares of a wood's grid
  const most = radius => Math.ceil(Math.PI * radius * radius / (WOOD_STEP_M * WOOD_STEP_M) * 1.15) + 64;
  bodyRing = makeRing(gfx.scene, { geometries: treeGeometries('body'), material: body, capacity: most(reach), reachM: reach, stepM: RING_STEP_M, fill: fillTreeRing });
  fineRing = makeRing(gfx.scene, { geometries: treeGeometries('fine'), material: fine, capacity: most(fineM + 1.5 * RING_STEP_M), reachM: fineM + 1.5 * RING_STEP_M, stepM: RING_STEP_M, fill: fillTreeRing });
  return made;
}

/** Puts the tree layers of the Plants setting in use, building them the first time, and plants the land again. */
function useTrees() {
  if (treeLayers) {
    for (const layer of treeLayers) {
      for (const tile of layer.tiles.values()) dropTile(tile);
      layers.splice(layers.indexOf(layer), 1);
    }
  }
  setGroundPlants(floraOn, spec.farM);
  if (floraOn) treeLayers = floraLayers || (floraLayers = buildFloraTrees());
  else treeLayers = plainLayers || (plainLayers = buildPlainTrees());
  layers.push(...treeLayers);
  if (floraOn && !cropLayer) {
    crops = createCropScenery({ scene: gfx.scene, map, planter, makePool, acquire, sendFilled, rangeM: spec.cropM, wholeM: spec.wholeM, view });
    cropLayer = makeLayer('crops', CROP_TILE_M, spec.cropM, crops.pools, crops.fill, false, false, CROP_AHEAD_M, CROP_KEEP_M);
  }
  if (crops && !canopy) canopy = createCanopyScenery({ scene: gfx.scene, map, crops: crops.crops, rangeM: spec.canopyM });
  if (canopy) canopy.setOn(floraOn);
  if (cropLayer) {
    const at = layers.indexOf(cropLayer);
    if (floraOn && at < 0) layers.push(cropLayer);
    if (!floraOn && at >= 0) { for (const tile of cropLayer.tiles.values()) dropTile(tile); layers.splice(at, 1); }
    crops.setOn(floraOn);
    if (!floraOn) setGroundCropRange(0);
  }
  if (bodyRing) { switchRing(bodyRing, floraOn); switchRing(fineRing, floraOn); }
  lastX = Infinity;
}

function buildLayers() {
  const { townM, bodiesM, skylineM } = spec;
  useTrees();
  const lit = { litShare: WINDOWS_LIT, litPower: WINDOW_LIGHT };
  const walls = makeSceneryMaterial({ facade: true, town: true, sinkOnly: true, ...lit, fade: [-2, -1, townM * TOWN_FADE_FROM, townM] });
  const margin = Math.max(70, Math.hypot(LANDMARK_REACH_M, LANDMARK_TOP_M));
  const pools = buildingGeometries(true).map(geometry => makePool(geometry, walls, TILE_M, margin)), body = bodyGeometry();
  if (pools.length !== MODEL_FROM) throw new Error('the plain shapes are not one a kind');
  layers.push(makeLayer('town', TILE_M, townM, pools, fillTown, false, true));
  modelRing = createModelRing({ scene: gfx.scene, planter, batch, geometryOf: shapeGeometry, materialOf: modelMaterial, shadeOf: shadeGeometry, rangeM: modelsReach() });
  modelRing.show(detailed);
  bodyLook = makeSceneryMaterial({ facade: true, skyline: true, bodies: true, sinkOnly: true, ...lit, fade: [0, 1, bodiesM * TOWN_FADE_FROM, bodiesM] });
  handOver();
  layers.push(makeLayer('bodies', TILE_M, bodiesM, [makePool(body, bodyLook, TILE_M, margin)], fillBodies, false, true));
  const boxes = makeSceneryMaterial({ facade: true, skyline: true, bodies: true, sinkOnly: true, ...lit, fade: [bodiesM * SKYLINE_FROM, bodiesM * SKYLINE_TO, skylineM * FADE_FROM, skylineM] });
  const skylineTileM = TILE_M * SKYLINE_BLOCKS;
  layers.push(makeLayer('skyline', skylineTileM, skylineM, [makePool(body, boxes, skylineTileM, margin)], fillSkyline, false, false));
}

let modelRing = null, bodyLook = null, modelDepth = null;
/** The bodies grow in where what is drawn near the eye goes down: the models, or with Buildings: Plain the plain shapes. */
let lift = 1;                         // the share of the models' reach that the eye's height leaves
const modelsReach = () => Math.max(farDetail ? spec.modelsM * lift : 0, Math.min(spec.modelsM, MODELS_NEAR_M));
function handOver() {
  const nearM = detailed ? modelsReach() : spec.townM, fade = bodyLook.uniforms.uFade.value;
  fade.x = nearM * SKYLINE_FROM; fade.y = nearM * SKYLINE_TO;
}
/** The models have a material for each look (a kind's washes and paints), all of one program. */
const modelMaterials = new Map();
function modelMaterial(at) {
  let material = modelMaterials.get(lookOf(at));
  if (!material) {
    const fade = [-2, -1, modelsReach() * TOWN_FADE_FROM, modelsReach()];
    material = makeSceneryMaterial({ parts: true, sinkOnly: true, litShare: WINDOWS_LIT, litPower: WINDOW_LIGHT, fade, look: shapeLook(at), depth: modelDepth });
    modelDepth = material.userData.depth;
    modelMaterials.set(lookOf(at), material);
  }
  return material;
}

let toReady = null;
/**
 * Makes one more of the models the towns are built of, and says whether there are more to make: the loading screen
 * calls it until there are none, so that in flight a new kind of building coming near is only drawn, not worked
 * out. Nothing to do while the towns are drawn plain; whatever was left out is made when it is first needed.
 */
export function readyTowns() {
  return detailed && readyOne();
}
let raising = false;                    // the models are being made for a change to Detailed in flight
function readyOne() {
  if (!toReady) toReady = usualShapes().filter(at => !unusedShapes.has(at));
  if (toReady.length) { const at = toReady.pop(); shapeGeometry(at); shadeGeometry(at); }
  return toReady.length > 0;
}

/** The Detail distance setting, 'far' or 'near': how far off the buildings are the owner's models. Works from the next frame on. */
export function setDetailDistance(distance) {
  const far = distance !== 'near';
  if (far === farDetail) return;
  farDetail = far;
  setModelsReach();
}
function setModelsReach() {
  const reachM = modelsReach();
  for (const material of modelMaterials.values()) { const fade = material.uniforms.uFade.value; fade.z = reachM * TOWN_FADE_FROM; fade.w = reachM; }
  modelRing.setRange(reachM);
  handOver();
}

/**
 * Draws the town buildings as the owner's models (true) or as the plain shapes. A change takes the towns down and
 * stands them again the other way over the next frames; the far boxes too, whose colours are the near shapes'.
 */
export function setBuildingDetail(on) {
  // (started plain, the models are not made yet: one a frame, and the towns change when they are all there)
  raising = on && !detailed && (!toReady || toReady.length > 0);
  if (!raising && on !== detailed) changeBuildings(on);
}
function changeBuildings(on) {
  detailed = on;
  modelRing.show(on);
  handOver();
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

/** Adds a filled tile to the numbers for the report, or takes it out (sign -1); the plants of the fields are counted by themselves. */
function count(tile, sign) {
  if (tile.layer === cropLayer) return;
  if (tile.layer.isTrees) stats.trees += sign * tile.instances; else stats.buildings += sign * tile.instances;
  stats.triangles += sign * tile.triangles;
}

function emptyTile(tile) {
  for (let i = 0; i < tile.meshes.length; i++) release(tile.meshes[i]);
  tile.meshes.length = 0;
  if (tile.filled) {
    count(tile, -1);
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
  const reach = layer.rangeM + layer.aheadM + (layer.fill === fillBodies || layer.fill === fillSkyline ? LANDMARK_REACH_M : 0);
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
  const radius = size * 0.7072 + RECAST_M + (layer.isTrees ? 0 : LANDMARK_REACH_M);
  const casts = layer.casts && shadesArea((tile.cx + 0.5) * size, (tile.cz + 0.5) * size, radius, layer.isTrees ? TREE_SHADE_M : TOWN_SHADE_M);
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
  count(tile, 1);
}

/** Empties every tile so the land is planted again (the keep-clear circles round bases and landmarks changed). */
function replant() {
  if (modelRing) modelRing.forget();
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
    for (let k = 0; k < site.solid.length; k++) {
      const { fromM = 0, toM = site.rangeM || SITE_RANGE_M } = site.solid[k].userData;
      site.solid[k].visible = d >= fromM && d < toM;
    }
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
 * Builds the pools and materials. quality: 'high' | 'low'; detailedBuildings: the town's buildings are the owner's models, not the plain
 * shapes (setBuildingDetail changes it later); plants: the Plants setting, 'detailed' or 'plain' (setPlants
 * changes it later); detailDistance: 'far' or 'near' (setDetailDistance). Nothing stands anywhere until updateScenery runs.
 */
export function initScenery(mapData, quality, detailedBuildings = true, plants = 'detailed', detailDistance = 'far') {
  map = mapData;
  detailed = detailedBuildings;
  farDetail = detailDistance !== 'near';
  spec = QUALITY[quality] || QUALITY.high;
  floraOn = plants !== 'plain';
  batch = makeBatch(BATCH_CAPACITY);
  planter = createPlanter(map);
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
  if (raising && !readyOne()) { raising = false; changeBuildings(true); }
  const high = Math.min(1, Math.max(0, (eyeY - map.heightAt(eyeX, eyeZ) - LIFT_FROM_M) / (LIFT_TO_M - LIFT_FROM_M))), left = high === 1 ? LIFT_LEAST : 1 - (1 - LIFT_LEAST) * high;
  if (Math.abs(left - lift) >= LIFT_STEP || (left !== lift && (left === 1 || left === LIFT_LEAST))) {
    const reachM = modelsReach();
    lift = left;
    if (modelsReach() !== reachM) setModelsReach();
  }
  const rescan = Math.abs(eyeX - lastX) > RESCAN_M || Math.abs(eyeZ - lastZ) > RESCAN_M;
  if (rescan) {
    lastX = eyeX; lastZ = eyeZ;
    for (let i = 0; i < layers.length; i++) scanLayer(layers[i], eyeX, eyeZ);
    showSites(eyeX, eyeZ);
  }
  let rings = canopy && floraOn ? canopy.update(eyeX, eyeZ, map.heightAt(eyeX, eyeZ)) : 0;
  lookRound();
  if (bodyRing && floraOn) {
    keptThisFrame = false;
    const ground = map.heightAt(eyeX, eyeZ);
    updateRing(bodyRing, eyeX, ground, eyeZ);
    updateRing(fineRing, eyeX, ground, eyeZ);
    rings += bodyRing.stale || fineRing.stale ? 1 : 0;
  }
  if (crops && floraOn) {
    const ground = map.heightAt(eyeX, eyeZ);
    setGroundCropRange(crops.update(eyeX, eyeZ, ground, eyeY - ground, cropLayer.tiles));
  }
  // the circle of shadows swings with the view as well as moving with the eye
  // (written as "not still close", so a place that is not a number, once, cannot stop the picking for good)
  if (rescan || castAt.live !== shadowArea.live || !(Math.abs(shadowArea.x - castAt.x) <= RECAST_M && Math.abs(shadowArea.z - castAt.z) <= RECAST_M)) flagCasters();
  const waiting = modelRing.update(eyeX, eyeZ, view, FRAME_BUDGET_MS);
  const built = buildBridge(eyeX, eyeZ) + rings + waiting;
  if (queue.length === 0) return built;
  const start = now();
  do {
    const tile = nextTile(eyeX, eyeZ);
    if (!tile) break;
    fillTile(tile);
  } while (now() - start < FRAME_BUDGET_MS);
  return queue.length + built;
}

/**
 * The Plants setting: 'detailed' draws the designer's trees, 'plain' the game's own shapes as it always drew them.
 * The trees are the same trees either way (the simulation's: model/plants.js); the land is planted again at once.
 */
export function setPlants(plants) {
  const next = plants !== 'plain';
  if (next === floraOn) return;
  floraOn = next;
  useTrees();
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
  if (!trees) modelRing.forget(x, z);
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
  if (felled !== felledMark) { felledMark = felled; follow(state.felled, shownFelled, 'tree', planter.setFelled, true); forgetTrees(); }
  for (const tile of stale) { emptyTile(tile); fillTile(tile); }
  stale.clear();
  let lost = '';
  const assets = state.assets || [];
  for (let i = 0; i < assets.length; i++) if (assets[i].hp <= 0) lost += assets[i].id + ' ';
  if (lost !== lostShown) { lostShown = lost; setAssets(lost.split(' ')); }
}

const shownTrodden = new Map(), staleCrops = new Set();
let troddenList = null;
const TRODDEN_A_FRAME = 2;
/** The crops the troops have trodden down (model/front-field.js: troopsOf(map).cleared): the tiles of what has come or gone are laid out again, a few a frame. */
export function sceneryTrodden(cleared) {
  if (cleared !== troddenList) {
    troddenList = cleared;
    const now = new Map(cleared.map(one => [one.id, one]));
    for (const [id, one] of now) if (!shownTrodden.has(id)) forgetCrops(one);
    for (const [id, one] of shownTrodden) if (!now.has(id)) forgetCrops(one);
    shownTrodden.clear();
    for (const [id, one] of now) shownTrodden.set(id, one);
  }
  let left = TRODDEN_A_FRAME;
  for (const tile of staleCrops) {
    staleCrops.delete(tile);
    if (!tile.filled) continue;
    emptyTile(tile);
    fillTile(tile);
    if (--left <= 0) return;
  }
}
function forgetCrops({ x, z, long, wide }) {
  const reach = Math.hypot(long, wide);
  if (canopy) canopy.forget(x, z, reach);
  if (!cropLayer) return;
  for (let cz = Math.floor((z - reach) / CROP_TILE_M); cz <= Math.floor((z + reach) / CROP_TILE_M); cz++) for (let cx = Math.floor((x - reach) / CROP_TILE_M); cx <= Math.floor((x + reach) / CROP_TILE_M); cx++) {
    const tile = cropLayer.tiles.get(tileKey(cx, cz));
    if (tile && tile.filled) staleCrops.add(tile);
  }
}

/** Counts for the report: what stands now. drawCalls counts meshes switched on, before the camera culls any. */
export function sceneryStats() {
  let calls = 0, tiles = 0;
  stats.byLayer = {};
  for (const layer of layers) {
    const sum = stats.byLayer[layer.name] = { tiles: layer.tiles.size, instances: 0, triangles: 0, calls: 0 };
    tiles += layer.tiles.size;
    for (const tile of layer.tiles.values()) { sum.calls += tile.meshes.length; sum.instances += tile.instances; sum.triangles += tile.triangles; }
    calls += sum.calls;
  }
  if (modelRing) { stats.byLayer.models = { ...modelRing.stats, tiles: modelRing.stats.cells }; calls += modelRing.stats.calls; }
  let siteTriangles = 0;
  for (const site of sites) {
    for (const mesh of site.solid) calls += mesh.visible ? 1 : 0;
    calls += site.lamps && site.lamps.visible ? 1 : 0;
    if (site.solid.length && site.solid[0].visible) siteTriangles += site.triangles;
  }
  stats.drawCalls = calls;
  stats.ringTrees = bodyRing ? bodyRing.instances : 0;
  stats.ringTriangles = bodyRing ? bodyRing.triangles + fineRing.triangles : 0;
  stats.fineTrees = fineRing ? fineRing.instances : 0;
  stats.canopyTiles = canopy ? canopy.stats.tiles : 0;
  stats.canopyTriangles = canopy ? canopy.stats.triangles : 0;
  stats.cropPlants = crops ? crops.stats.plants : 0;
  stats.cropTriangles = crops ? crops.stats.triangles + crops.ring.triangles : 0;
  stats.wholePlants = crops ? crops.ring.instances : 0;
  stats.siteTriangles = siteTriangles;
  stats.tiles = tiles;
  stats.queued = queue.length;
  return stats;
}
