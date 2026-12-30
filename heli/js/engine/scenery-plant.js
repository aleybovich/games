// Where every tree and town building stands, as instances to draw. The rules are the model's: the painted ground
// (model/ground.js), the towns (model/osm-town.js), the trees (model/plants.js) and the ground the
// bases and landmarks keep clear (model/sites.js), all held by one world (model/world.js) that is the picture's own:
// the simulation flies in another made by the same rules, so what is drawn here is what can be hit there. Here each
// building gets its colour and its place in a batch of plain numbers that scenery.js turns into instances. The
// same tile always gives the same batch. A building is put in the batch one of two ways: as the shape of its model
// (model/buildings.js: which shape, mirrored or not, its washes), or as the plain shape of its kind
// (scenery-town.js), which is what Settings > Buildings: Plain draws.
import { cellHash } from '../model/pattern.js';
import { KIND, SPEC } from '../model/town.js';
import { KIND_COUNT } from '../model/town.js';
import { RUIN_SHARE, standOfBuilding } from '../model/town-hull.js';
import { ownNumber, washOf, farColourOf, WASHES, KITS } from '../model/buildings.js';
import { makeBatch as makePlantBatch, TREE, TREE_REACH, TREE_TOP, TREE_HALF_WIDTH, CLUMP_APART, CLUMP_CLOSED } from '../model/plants.js';
import { BODY, LOOK, burntAtStart } from '../model/osm-town.js';
import { bodyColour, bodyCode, profileOf } from './scenery-bodies.js';
import { createWorld, lotKey } from '../model/world.js';
import { buildingColor, farPartColor, farGridOf, PLAIN_SIZE, PLAIN_STOREY_M } from './scenery-town.js';
import { SEEDS, SINK_STEP, SEED_STEP, GRID_STEP, FAR_FOOT_M, STOREY_STEP, BAY_STEP, BAYS_STEP, farGrid } from './scenery-facade.js';
import { PLAIN_TREE, PLAIN_TREE_REACH, PLAIN_TREE_TOP, TREE_HALF_WIDTH as PLAIN_HALF_WIDTH } from './scenery-geo.js';

/**
 * In a batch of buildings a `kind` under this is the plain shape of that kind; from this on, a model's shape
 * (model/buildings.js SHAPES: kind - MODEL_FROM), of which more are made as buildings need them.
 */
export const MODEL_FROM = KIND_COUNT;
/**
 * A batch of things to draw (model/plants.js), with room for what a building model adds: more kinds than a byte
 * counts, and where a strip of a building stands in the building (ox along it, oy up, in the shape's own metres).
 */
export function makeBatch(capacity) {
  const batch = makePlantBatch(capacity);
  batch.kind = new Uint16Array(capacity);
  batch.ox = new Float32Array(capacity);
  batch.oy = new Float32Array(capacity);
  return batch;
}
const FAR_INSET_M = 0.3;              // a far box is this much smaller all round than the building: no wall of one lies in a wall of the other
const FAR_INSET_MOST = 0.2;           // but a slender one gives up no more than this share of its width
const FENCE_M = 1.35, FENCE_OFF_LANE_M = 1.1;
const FENCE = [[0.22, 0.44, 0.28], [0.20, 0.38, 0.56], [0.55, 0.45, 0.31], [0.62, 0.60, 0.55], [0.38, 0.29, 0.20], [0.52, 0.24, 0.16]];      // linear: green, blue, bare boards, grey, dark boards, brick
const SOOT = 0.16;                    // a burnt-out building's walls keep this share of their colour
const SMOKED = 0.5;                   // and a block of flats that stands in ruins this much
// the plain shape that stands in for each kind of tree when Plants is set to Plain (model/trees.js: TREE's order)
const PLAIN_OF = [];
PLAIN_OF[TREE.oak] = PLAIN_TREE.oak; PLAIN_OF[TREE.birch] = PLAIN_TREE.acacia; PLAIN_OF[TREE.spruce] = PLAIN_TREE.pine;
PLAIN_OF[TREE.poplar] = PLAIN_TREE.poplar; PLAIN_OF[TREE.willow] = PLAIN_TREE.oak; PLAIN_OF[TREE.apple] = PLAIN_TREE.oak;

export { cellHash };

/**
 * createPlanter(map) -> { nearTrees, spareTrees, farTrees, buildings, models, bodies, skyline, setRuins, setFelled, world }.
 * world.sites holds the
 * layouts of the bases, landmarks and bridges that scenery-sites.js draws.
 */
export function createPlanter(map) {
  const colour = [0, 0, 0], shown = [0, 0, 0];
  const felled = new Set(), ruined = new Set();
  const world = createWorld(map);
  const town = world.town;
  const plants = world.plants;

  function put(batch, kind, x, y, z, h, wide, turn, r, g, b, deep = wide, ox = 0, oy = 0) {
    const i = batch.n;
    if (i >= batch.capacity) return;
    batch.kind[i] = kind; batch.x[i] = x; batch.y[i] = y; batch.z[i] = z;
    batch.h[i] = h; batch.wide[i] = wide; batch.deep[i] = deep; batch.turn[i] = turn;
    batch.r[i] = r; batch.g[i] = g; batch.b[i] = b;
    batch.ox[i] = ox; batch.oy[i] = oy;
    batch.n = i + 1;
  }

  // ---- towns: the model says what stands where; here each building gets its colour and its place in the batch
  let filling = null, detailed = true, near = false;
  /** A building's own number, 0..SEEDS-1, from where it stands: its near shape and its far box get the same one. */
  const seedAt = ownNumber;
  const inset = half => Math.max(half - FAR_INSET_M, half * (1 - FAR_INSET_MOST));
  /** A colour of the models ([r, g, b] as the eye sees it, 0..255) as the light the shaders reckon in, into `colour`. */
  function lightOf(shown) {
    colour[0] = shown[0] * shown[0] / 65025; colour[1] = shown[1] * shown[1] / 65025; colour[2] = shown[2] * shown[2] / 65025;
  }
  /**
   * A building as its model: an entry in the batch for each shape it is made of (model/buildings.js standOf: one,
   * or a strip for every bay or storey of a building put together from a kit), all at the building's place and
   * turn, each with where it stands in the building (ox, oy). wide and deep stretch it (wide negative: built as
   * its mirror image), and its colour is no colour (scenery-facade.js STOREY_STEP): how much light its paint
   * keeps, its own number, its washes, and which bay and storey the strip is. A burnt-out one is the same shapes
   * squashed to what the simulation has left standing, and blackened.
   */
  function addModel(rec, i, burnt) {
    const own = seedAt(rec.x_[i], rec.z_[i]), stand = standOfBuilding(rec, i);
    const washes = washOf(own, 0) + WASHES * washOf(own, 1) + WASHES * WASHES * washOf(own, 2) + BAYS_STEP * stand.bays;
    for (let k = 0; k < stand.n; k++) {
      put(filling, MODEL_FROM + stand.shape[k], rec.x_[i], rec.y[i], rec.z_[i], burnt ? RUIN_SHARE : 1, stand.sx, rec.yaw[i],
        toneOf(rec, i, burnt) + STOREY_STEP * stand.floor[k], SEED_STEP * own + SEED_STEP / 2, washes + BAY_STEP * stand.bay[k], stand.sz, stand.ox[k], stand.oy[k]);
    }
  }
  function burntOut(rec, i) {
    return burntAtStart(rec, i) ? rec.kind[i] !== KIND.ruinedFlats : ruined.size > 0 && ruined.has(lotKey(rec.x_[i], rec.z_[i]));
  }
  const toneOf = (rec, i, burnt) => (burnt ? SOOT : rec.kind[i] === KIND.ruinedFlats ? SMOKED : 1);
  // A number above the usual range gives the plain walls no windows.
  function wallSeed(rec, i) {
    return burntAtStart(rec, i) ? SEEDS : seedAt(rec.x_[i], rec.z_[i]);
  }
  function addBuilding(rec, i) {
    const kind = rec.kind[i];
    if (kind === BODY) return;
    const burnt = burntOut(rec, i);
    if (detailed) { addModel(rec, i, burnt); return; }
    if (bodyInPlain(kind)) return;
    // the plain shape of its kind: for fewer storeys the same shape stood lower, and the shader told by how many
    // (scenery-facade.js); the building's number rides in the green; a burnt-out one is the same shape squashed
    // to what the simulation has left standing, and blackened
    const plain = PLAIN_SIZE[kind];
    const sunk = rec.sink[i] + (plain ? plain.sunk : 0), storeyM = plain ? plain.storeyM : PLAIN_STOREY_M[kind] || SPEC[kind].storeyM;
    const long = plain ? SPEC[kind].halfX * rec.long[i] / plain.halfX : rec.long[i];
    buildingColor(kind, rec.roll[i], colour);
    const tone = toneOf(rec, i, burnt);
    put(filling, kind, rec.x_[i], rec.y[i] - sunk * storeyM * (burnt ? RUIN_SHARE : 1), rec.z_[i], burnt ? RUIN_SHARE : 1, long, rec.yaw[i],
      colour[0] * tone + SINK_STEP * sunk, colour[1] * tone + SEED_STEP * wallSeed(rec, i), colour[2] * tone, rec.deep[i]);
  }
  /** With Buildings: Plain the houses and the old rows are plain bodies from the eye out: their plain shapes carry a whole lot, or a whole block's end. */
  const bodyInPlain = kind => SPEC[kind].lot === true || kind === KIND.oldRow || kind === KIND.oldCorner;
  /**
   * The buildings whose middle lies in the box as their models: in the batch `kind` is MODEL_FROM and the shape
   * (scenery-near.js draws them). Those no model fits are not among them (bodies).
   */
  function models(x0, z0, x1, z1, batch) {
    batch.n = 0;
    filling = batch;
    if (!town) return batch;              // the towns' file did not load: the land is flown without them
    detailed = true;
    town.buildingsIn(x0, z0, x1, z1, addBuilding);
    return batch;
  }
  /** The same buildings as the plain shapes of their kinds: `kind` is the kind, wide stretches its length. */
  function buildings(x0, z0, x1, z1, batch) {
    batch.n = 0;
    filling = batch;
    if (!town) return batch;
    detailed = false;
    town.buildingsIn(x0, z0, x1, z1, addBuilding);
    return batch;
  }
  /**
   * Building i as its plain walls and roof (scenery-bodies.js). waits: it grows in only where its layer does (its
   * model stands there before). A burnt-out one is as low and as black as its model would be.
   */
  function putBody(rec, i, waits, asModel, insetM) {
    const own = wallSeed(rec, i), burnt = burntOut(rec, i);
    const roof = bodyColour(rec, i, own, asModel, colour), tone = toneOf(rec, i, burnt), share = burnt ? RUIN_SHARE : 1;
    let eave = rec.eave[i], rise = rec.rise[i];
    if (asModel && rec.kind[i] !== BODY) { profileOf(rec, i, profile); eave = profile.eave; rise = profile.rise; }
    // the ridge runs along the longer side, which is the shape's own length: turned a quarter if that is the depth
    const deeper = rec.d[i] > rec.w[i], halfX = (deeper ? rec.d[i] : rec.w[i]) / 2, halfZ = (deeper ? rec.w[i] : rec.d[i]) / 2;
    const slim = half => (insetM > 0 ? Math.max(half - insetM, half * (1 - FAR_INSET_MOST)) : half);
    put(filling, 0, rec.bx[i], rec.y[i] - FAR_FOOT_M, rec.bz[i], (eave - insetM) * share + FAR_FOOT_M, slim(halfX), rec.byaw[i] + (deeper ? Math.PI / 2 : 0),
      colour[0] * tone, colour[1] * tone + SEED_STEP * own, colour[2] * tone + GRID_STEP * bodyCode(rec.look[i], rise * share, roof, waits), slim(halfZ));
  }
  const profile = { eave: 0, rise: 0 };
  const lane = {};
  /** The fence of a house along its lane, where a lane passes its front: a plain board wall as low as a fence, with nothing solid about it. */
  function putFence(rec, i) {
    const own = seedAt(rec.x_[i], rec.z_[i]), pick = cellHash(own, 3, 95);
    if (!world.streets || pick > 0.78) return;
    const fx = -Math.sin(rec.byaw[i]), fz = -Math.cos(rec.byaw[i]);
    for (let ahead = 4; ahead < 26; ahead += 8) {
      const px = rec.bx[i] + fx * (rec.d[i] / 2 + ahead), pz = rec.bz[i] + fz * (rec.d[i] / 2 + ahead);
      world.streets.near(px, pz, lane);
      if (!(lane.cover > -10)) continue;
      // from the point back toward the house, to a little outside the lane
      const back = lane.cover + FENCE_OFF_LANE_M, nx = -lane.dz, nz = lane.dx, side = (rec.bx[i] - px) * nx + (rec.bz[i] - pz) * nz < 0 ? -1 : 1;
      const x = px + nx * side * back, z = pz + nz * side * back, half = Math.min(11, rec.w[i] / 2 + 2 + 4 * pick);
      if ((x - rec.bx[i]) * fx + (z - rec.bz[i]) * fz < rec.d[i] / 2 + 1) return;
      const ux = lane.dx * half, uz = lane.dz * half;
      if (!world.streets.clear(x + ux, z + uz, 0.4) || !world.streets.clear(x - ux, z - uz, 0.4) || !world.streets.clear(x, z, 0.4)) return;
      const c = FENCE[own % FENCE.length], y = Math.min(map.heightAt(x + ux, z + uz), map.heightAt(x - ux, z - uz));
      put(filling, 0, x, y - FAR_FOOT_M, z, FENCE_M + FAR_FOOT_M, half, Math.atan2(-lane.dz, lane.dx), c[0], c[1] + SEED_STEP * own, c[2] + GRID_STEP * bodyCode(LOOK.shed, 0, 0, false), 0.06);
      return;
    }
  }
  /** The window grid of a building's far box when it is drawn as its model: a kit's bays, as this building has them. */
  function modelGrid(rec, i) {
    const kit = KITS[SPEC[rec.kind[i]].name];
    if (!kit) return 0;
    const bays = standOfBuilding(rec, i).bays;
    return farGrid(Math.min(bays, 63), kit.across ? Math.min(bays, 7) : kit.endBays, kit.blankEnds, kit.tarRoof);
  }
  function addFarBox(rec, i, x, z, yaw, halfX, halfZ, top, part) {
    let y = 0, seed = 0, grid = 0, tone = 1, share = 1;
    const kind = rec.kind[i];
    if (kind === BODY) { putBody(rec, i, !near, false, near ? 0 : FAR_INSET_M); return; }
    if (bodyInPlain(kind) || !SPEC[kind].far) {
      const waits = !near || detailed || !bodyInPlain(kind);
      if (part === 0) putBody(rec, i, waits, detailed, waits ? FAR_INSET_M : 0);
      if (near && SPEC[kind].lot) putFence(rec, i);
      return;
    }
    {
      // the building's own number, and for a block of flats its own windows: the box shows what the building shows
      seed = wallSeed(rec, i);
      if (detailed) lightOf(farColourOf(SPEC[kind].name, part, seed, shown));
      else if (part === 0 || kind === KIND.elevator || kind === KIND.tower || kind === KIND.mast || kind === KIND.kharkivTower || kind === KIND.derzhprom) buildingColor(kind, rec.roll[i], colour);
      else farPartColor(kind, colour);
      y = rec.y[i];
      // a burnt-out building is on the skyline what it is close by: as low as the simulation has left it, black,
      // and no window lit
      tone = toneOf(rec, i, burntOut(rec, i));
      if (tone === SOOT) share = RUIN_SHARE;
      else if (part === 0) grid = detailed ? modelGrid(rec, i) : farGridOf(kind);
    }
    put(filling, 0, x, y - FAR_FOOT_M, z, (top - FAR_INSET_M) * share + FAR_FOOT_M, inset(halfX), yaw,
      colour[0] * tone, colour[1] * tone + SEED_STEP * seed, colour[2] * tone + GRID_STEP * grid, inset(halfZ));
  }
  /**
   * What stands for every building of the box beyond its model's range, and throws its shadow within it: a plain
   * body, or for the tall kinds their far boxes; and the buildings no model fits, which are plain bodies near the
   * eye too, and the fences of the houses. asModels: in the models' colours (else the plain shapes').
   */
  function bodies(x0, z0, x1, z1, batch, asModels = true) {
    batch.n = 0;
    filling = batch;
    if (!town) return batch;
    detailed = asModels;
    near = true;
    town.skylineIn(x0, z0, x1, z1, addFarBox, true);
    return batch;
  }
  /** The far view of the same towns: the same for the tall and the big buildings only. */
  function skyline(x0, z0, x1, z1, batch, asModels = true) {
    batch.n = 0;
    filling = batch;
    if (!town) return batch;
    detailed = asModels;
    near = false;
    town.skylineIn(x0, z0, x1, z1, addFarBox);
    return batch;
  }

  /**
   * The trees of tile (cx, cz) as they stand (model/plants.js), less the felled. withoutSpare: less the spare
   * trees of the woods as well, which spareTrees then draws near the eye. plain: as the plain shapes (asPlain).
   */
  function nearTrees(cx, cz, batch, withoutSpare = false, plain = false) {
    plants.nearTrees(cx, cz, batch);
    if (felled.size || withoutSpare) thin(batch, withoutSpare);
    return plain ? asPlain(batch, false) : batch;
  }
  /** The spare trees of the woods in a box of ground, less the felled: with a tile's other trees, all of them. */
  function spareTrees(x0, z0, x1, z1, batch, plain = false) {
    plants.spareTrees(x0, z0, x1, z1, batch);
    if (felled.size) thin(batch, false);
    return plain ? asPlain(batch, false) : batch;
  }
  /** The same land from far away over `blocks` x `blocks` tiles: every other belt tree, a wood as clumps. */
  function farTrees(cx, cz, blocks, woodStepM, batch, plain = false) {
    plants.farTrees(cx, cz, blocks, woodStepM, batch, plain ? CLUMP_APART : CLUMP_CLOSED);
    if (felled.size) thin(batch);
    return plain ? asPlain(batch, true) : batch;
  }
  /**
   * The same trees for the plain shapes (scenery-geo.js): each kind becomes the plain shape that stands in for it,
   * as tall as the tree the simulation has and its crown as wide (from far away: its far form as wide), so the
   * plain picture's tops and crowns are the solid ones too. Where the two shapes differ (a plain pine's crown
   * begins higher than a spruce's, a plain oak's than a willow's) the simulation's tree is the designer's.
   */
  function asPlain(batch, far) {
    for (let i = 0; i < batch.n; i++) {
      const kind = batch.kind[i], plain = PLAIN_OF[kind];
      const h = batch.h[i] * TREE_TOP[kind] / PLAIN_TREE_TOP[plain];
      const wide = far ? batch.wide[i] * batch.h[i] * TREE_HALF_WIDTH[kind] / (h * PLAIN_HALF_WIDTH[plain]) : batch.wide[i] * batch.h[i] * TREE_REACH[kind] / (h * PLAIN_TREE_REACH[plain]);
      batch.kind[i] = plain; batch.h[i] = h; batch.wide[i] = wide; batch.deep[i] = wide;
    }
    return batch;
  }
  /** Takes the felled trees out of a batch, and the spare ones when asked. */
  function thin(batch, withoutSpare) {
    let n = 0;
    for (let i = 0; i < batch.n; i++) {
      if (withoutSpare && batch.spare[i]) continue;
      if (felled.size && felled.has(lotKey(batch.x[i], batch.z[i]))) continue;
      if (n !== i) {
        batch.kind[n] = batch.kind[i]; batch.wood[n] = batch.wood[i]; batch.spare[n] = batch.spare[i]; batch.x[n] = batch.x[i]; batch.y[n] = batch.y[i]; batch.z[n] = batch.z[i];
        batch.h[n] = batch.h[i]; batch.wide[n] = batch.wide[i]; batch.deep[n] = batch.deep[i]; batch.turn[n] = batch.turn[i];
        batch.r[n] = batch.r[i]; batch.g[n] = batch.g[i]; batch.b[n] = batch.b[i];
      }
      n++;
    }
    batch.n = n;
    return batch;
  }
  /** Which lots have burnt out, which trees have been felled: lists of keys (model/world.js: lotKey), as the simulation's state has them. */
  function setRuins(keys) { ruined.clear(); for (const key of keys) ruined.add(key); }
  function setFelled(keys) { felled.clear(); for (const key of keys) felled.add(key); }
  return { nearTrees, spareTrees, farTrees, buildings, skyline, setRuins, setFelled, models, bodies, world, town, forestAt: world.ground.forestAt, builtAt: world.ground.builtAt, wetAt: world.ground.wetAt };
}
