// Where every tree and town building stands, as instances to draw. The rules are the model's: the painted ground
// (model/ground.js), the towns (model/town.js, model/streets.js), the trees (model/plants.js) and the ground the
// bases and landmarks keep clear (model/sites.js), all held by one world (model/world.js) that is the picture's own:
// the simulation flies in another made by the same rules, so what is drawn here is what can be hit there. Here each
// building gets its colour and its place in a batch of plain numbers that scenery.js turns into instances. The
// same tile always gives the same batch. A building is put in the batch one of two ways: as the shape of its model
// (model/buildings.js: which shape, mirrored or not, its washes), or as the plain shape of its kind
// (scenery-town.js), which is what Settings > Buildings: Plain draws and what a kind without a drawn model is.
import { cellHash } from '../model/pattern.js';
import { KIND, SPEC } from '../model/town.js';
import { BODY } from '../model/osm-town.js';
import { bodyColour, bodyCode } from './scenery-bodies.js';
import { RUIN_SHARE, shapeOfBuilding, mirroredBuilding, isModel } from '../model/town-hull.js';
import { ownNumber, washOf, farColourOf, WASHES, SHAPES } from '../model/buildings.js';
import { makeBatch, TREE, TREE_REACH, TREE_TOP, TREE_HALF_WIDTH } from '../model/plants.js';
import { createWorld, lotKey } from '../model/world.js';
import { buildingColor, farPartColor, farGridOf, PLAIN_SIZE } from './scenery-town.js';
import { SINK_STEP, SEED_STEP, GRID_STEP, FAR_FOOT_M } from './scenery-facade.js';
import { PLAIN_TREE, PLAIN_TREE_REACH, PLAIN_TREE_TOP, TREE_HALF_WIDTH as PLAIN_HALF_WIDTH } from './scenery-geo.js';

/** In a batch of buildings a `kind` under this is a model's shape; from this on, the plain shape of kind (kind - PLAIN_FROM). */
export const PLAIN_FROM = SHAPES.length;
const FAR_INSET_M = 0.3;              // a far box is this much smaller all round than the building: no wall of one lies in a wall of the other
const FAR_INSET_MOST = 0.2;           // but a slender one gives up no more than this share of its width
const SOOT = 0.16;                    // a burnt-out building's walls keep this share of their colour
// the plain shape that stands in for each kind of tree when Plants is set to Plain (model/trees.js: TREE's order)
const PLAIN_OF = [];
PLAIN_OF[TREE.oak] = PLAIN_TREE.oak; PLAIN_OF[TREE.birch] = PLAIN_TREE.acacia; PLAIN_OF[TREE.spruce] = PLAIN_TREE.pine;
PLAIN_OF[TREE.poplar] = PLAIN_TREE.poplar; PLAIN_OF[TREE.willow] = PLAIN_TREE.oak; PLAIN_OF[TREE.apple] = PLAIN_TREE.oak;

export { makeBatch, cellHash };

/**
 * createPlanter(map) -> { nearTrees, spareTrees, farTrees, buildings, homes, bodies, skyline, setRuins, setFelled, world }.
 * world.sites holds the
 * layouts of the bases, landmarks and bridges that scenery-sites.js draws.
 */
export function createPlanter(map) {
  const colour = [0, 0, 0], shown = [0, 0, 0];
  const felled = new Set(), ruined = new Set();
  const world = createWorld(map);
  const town = world.town;
  const plants = world.plants;

  function put(batch, kind, x, y, z, h, wide, turn, r, g, b, deep = wide) {
    const i = batch.n;
    if (i >= batch.capacity) return;
    batch.kind[i] = kind; batch.x[i] = x; batch.y[i] = y; batch.z[i] = z;
    batch.h[i] = h; batch.wide[i] = wide; batch.deep[i] = deep; batch.turn[i] = turn;
    batch.r[i] = r; batch.g[i] = g; batch.b[i] = b;
    batch.n = i + 1;
  }

  // ---- towns: the model says what stands where; here each building gets its colour and its place in the batch
  let filling = null, models = true;
  /** A building's own number, 0..SEEDS-1, from where it stands: its near shape and its far box get the same one. */
  const seedAt = ownNumber;
  const inset = half => Math.max(half - FAR_INSET_M, half * (1 - FAR_INSET_MOST));
  /** A colour of the models ([r, g, b] as the eye sees it, 0..255) as the light the shaders reckon in, into `colour`. */
  function lightOf(shown) {
    colour[0] = shown[0] * shown[0] / 65025; colour[1] = shown[1] * shown[1] / 65025; colour[2] = shown[2] * shown[2] / 65025;
  }
  /**
   * A building as its model: `kind` in the batch is its shape (model/buildings.js SHAPES), wide is -1 for one built
   * as its mirror image, and its colour is no colour (scenery-shader.js PARTS_VERTEX): how much light its paint
   * keeps, its own number, its washes. A burnt-out one is the same shape squashed to what the simulation has left
   * standing, and blackened.
   */
  function addModel(rec, i, burnt) {
    const own = seedAt(rec.x_[i], rec.z_[i]), shapeAt = shapeOfBuilding(rec, i);
    const washes = washOf(own, 0) + WASHES * washOf(own, 1) + WASHES * WASHES * washOf(own, 2);
    put(filling, shapeAt, rec.x_[i], rec.y[i], rec.z_[i], burnt ? RUIN_SHARE : 1, mirroredBuilding(rec, i, shapeAt) ? -rec.long[i] : rec.long[i], rec.yaw[i],
      burnt ? SOOT : 1, SEED_STEP * own + SEED_STEP / 2, washes, rec.deep[i]);
  }
  /** True for a house that stands on its lot as one of the house models. */
  const isHome = kind => kind !== BODY && SPEC[kind].lot === true;
  let houses = false;
  function addBuilding(rec, i) {
    const kind = rec.kind[i];
    if (kind === BODY || isHome(kind) !== houses) return;
    const burnt = ruined.size > 0 && ruined.has(lotKey(rec.x_[i], rec.z_[i]));
    if (models && isModel(kind)) { addModel(rec, i, burnt); return; }
    // the plain shape of its kind (in the batch after all the models' shapes): for fewer storeys the same shape
    // stood lower, and the shader told by how many (scenery-facade.js); the building's number rides in the green;
    // a burnt-out one is the same shape squashed to what the simulation has left standing, and blackened
    const plain = PLAIN_SIZE[kind];
    const sunk = rec.sink[i] + (plain ? plain.sunk : 0), storeyM = plain ? plain.storeyM : SPEC[kind].storeyM;
    const long = plain ? SPEC[kind].halfX * rec.long[i] / plain.halfX : rec.long[i];
    buildingColor(kind, rec.roll[i], colour);
    const tone = burnt ? SOOT : 1;
    put(filling, PLAIN_FROM + kind, rec.x_[i], rec.y[i] - sunk * storeyM * (burnt ? RUIN_SHARE : 1), rec.z_[i], burnt ? RUIN_SHARE : 1, long, rec.yaw[i],
      colour[0] * tone + SINK_STEP * sunk, colour[1] * tone + SEED_STEP * seedAt(rec.x_[i], rec.z_[i]), colour[2] * tone, rec.deep[i]);
  }
  /**
   * Every building whose middle lies in the box (one tile). In the batch `kind` says what to draw it with: under
   * PLAIN_FROM the shape of a model, from PLAIN_FROM on the plain shape of kind (kind - PLAIN_FROM), wide
   * stretching its length. detailed: the kinds that are drawn as models are; else every building is its plain shape.
   */
  function buildings(x0, z0, x1, z1, batch, detailed = true) {
    batch.n = 0;
    filling = batch;
    houses = false;
    models = detailed;
    town.buildingsIn(x0, z0, x1, z1, addBuilding);
    return batch;
  }
  /** The houses of the box as their models (in the batch as buildings gives them). */
  function homes(x0, z0, x1, z1, batch) {
    batch.n = 0;
    filling = batch;
    houses = models = true;
    town.buildingsIn(x0, z0, x1, z1, addBuilding);
    return batch;
  }
  /**
   * Building i as its plain walls and roof (scenery-bodies.js). waits: it grows in only where its layer does (its
   * model stands there before). A burnt-out one is as low and as black as its model would be.
   */
  function putBody(rec, i, waits, asModel, insetM) {
    const own = seedAt(rec.x_[i], rec.z_[i]), burnt = ruined.size > 0 && ruined.has(lotKey(rec.x_[i], rec.z_[i]));
    const roof = bodyColour(rec, i, own, asModel, colour), tone = burnt ? SOOT : 1, share = burnt ? RUIN_SHARE : 1;
    // the ridge runs along the longer side, which is the shape's own length: turned a quarter if that is the depth
    const deeper = rec.d[i] > rec.w[i], halfX = (deeper ? rec.d[i] : rec.w[i]) / 2, halfZ = (deeper ? rec.w[i] : rec.d[i]) / 2;
    const slim = half => (insetM > 0 ? Math.max(half - insetM, half * (1 - FAR_INSET_MOST)) : half);
    put(filling, 0, rec.bx[i], rec.y[i] - FAR_FOOT_M, rec.bz[i], (rec.eave[i] - insetM) * share + FAR_FOOT_M, slim(halfX), rec.byaw[i] + (deeper ? Math.PI / 2 : 0),
      colour[0] * tone, colour[1] * tone + SEED_STEP * own, colour[2] * tone + GRID_STEP * bodyCode(rec.look[i], rec.rise[i] * share, roof, waits), slim(halfZ));
  }
  function addBody(rec, i) {
    const kind = rec.kind[i];
    if (kind === BODY) putBody(rec, i, false, false, 0);
    else if (isHome(kind)) putBody(rec, i, models, models, models ? FAR_INSET_M : 0);
  }
  /** Every plain body in the box: the buildings no model fits, and every house as what stands for it beyond its model's range. */
  function bodies(x0, z0, x1, z1, batch, detailed = true) {
    batch.n = 0;
    filling = batch;
    models = detailed;
    town.buildingsIn(x0, z0, x1, z1, addBody);
    return batch;
  }
  function addFarBox(rec, i, x, z, yaw, halfX, halfZ, top, part) {
    let y = 0, seed = 0, grid = 0, tone = 1, share = 1;
    const plain = rec.kind[i] === BODY || !SPEC[rec.kind[i]].far;
    if (plain) { putBody(rec, i, true, false, FAR_INSET_M); return; }
    {
      const kind = rec.kind[i];
      // the building's own number, and for a block of flats its own windows: the box shows what the building shows
      seed = seedAt(rec.x_[i], rec.z_[i]);
      if (models && isModel(kind)) lightOf(farColourOf(SPEC[kind].name, part, seed, shown));
      else if (part === 0 || kind === KIND.elevator || kind === KIND.tower || kind === KIND.mast) buildingColor(kind, rec.roll[i], colour);
      else farPartColor(kind, colour);
      y = rec.y[i];
      // a burnt-out building is on the skyline what it is close by: as low as the simulation has left it, black,
      // and no window lit
      if (ruined.size > 0 && ruined.has(lotKey(rec.x_[i], rec.z_[i]))) { tone = SOOT; share = RUIN_SHARE; }
      else if (part === 0) grid = farGridOf(kind);
    }
    put(filling, 0, x, y - FAR_FOOT_M, z, (top - FAR_INSET_M) * share + FAR_FOOT_M, inset(halfX), yaw,
      colour[0] * tone, colour[1] * tone + SEED_STEP * seed, colour[2] * tone + GRID_STEP * grid, inset(halfZ));
  }
  /**
   * The far view of the same towns: a box for each tall building in the box of ground (one quarter of streets),
   * coloured and windowed as the near shapes are (detailed: the models; else the plain shapes).
   */
  function skyline(x0, z0, x1, z1, batch, detailed = true) {
    batch.n = 0;
    filling = batch;
    models = detailed;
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
    plants.farTrees(cx, cz, blocks, woodStepM, batch);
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
  return { nearTrees, spareTrees, farTrees, buildings, skyline, setRuins, setFelled, homes, bodies, world, town, forestAt: world.ground.forestAt, builtAt: world.ground.builtAt, wetAt: world.ground.wetAt };
}
