// Where every tree stands: worked out from the map and the same hash table and noise the terrain shader paints with,
// so a tree stands on its painted shelterbelt and a wood on its painted canopy. The picture plants its tiles from
// these rules (engine/scenery-plant.js) and the simulation asks the same rules what the helicopter can hit
// (world.js): every tree is a stem and a crown, in a wood as anywhere, and the same trees whatever the quality. No
// drawing here: each function fills a batch of plain numbers. The same tile always gives the same batch. Pure.
//
// Inside a wood three trees in five are marked as ones the far view can do without (batch.spare): the light
// scenery draws those only near the eye, where the helicopter can meet them, and the wood beyond is a wood still.
//
// A road or a railway is a lane: no leaf of any tree comes within LANE_HALF_M of its middle line, so a helicopter
// that keeps to the middle of a road has air for its rotor at any height.
import { COVER } from './mapdata.js';
import { TILE_M, SEAM_HALF_M, ihash, cellHash, districtAt, districtOf, toU, toV, toX, toZ, beltOnLowU, beltOnLowV } from './pattern.js';
import { ROAD_HALF_M, RAIL_BED_HALF_M, ROADSIDE_M, roadsideStands } from './roads.js';
import { nextRandom, smoothstep, clamp } from './rng.js';
import { lonToX, latToZ } from './geo.js';
import { BLOCK_M, ROADWAY_HALF_M, gridU, gridV, worldX, worldZ } from './streets.js';
import { SHORE } from './ground.js';

export const TREE = { poplar: 0, acacia: 1, oak: 2, pine: 3 };
/** Half the crown's width as a share of the height: how wide the far form is drawn. */
export const TREE_HALF_WIDTH = [0.13, 0.33, 0.37, 0.25];
/** How far the crown's furthest leaf is from the stem, as a share of the height: the crown the simulation hits. */
export const TREE_REACH = [0.14, 0.44, 0.46, 0.33];
export const TREE_TOP = 1.03;         // and how far over its nominal height its top leaf stands
export const TREE_MOST_H = 20;        // no tree's nominal height is more than this (the tallest pine of a wood)
/** Where each kind's crown begins, and how thick its stem is at the foot, as shares of the height. */
export const TREE_CROWN_FOOT = [0.14, 0.47, 0.33, 0.61];
export const TREE_STEM = [0.020, 0.024, 0.032, 0.024];
export const TREE_SUNK_M = 0.2;       // a tree's foot is this far under the ground
export const WOOD_STEP_M = 14;        // the trees of a wood stand on a grid of this size
export const LANE_HALF_M = 10;        // no leaf within this of the middle of a road or a railway (the rotor is 17.3 m across)
const WOOD_MEMORY = 40000;            // squares of woodland remembered as having a tree or not
const CLOSED_WOOD = 5;                // a tree with trees in this many of the eight squares round it stands in closed wood
const AMONG_TREES = 3;                // and with this many it is among trees: from far away one of them is not missed
const BELT_MIN_CROP = 0.40;           // the shader fades belts out between 0.3 and 0.5 of cropland
const WOOD_MIN_PAINT = 0.60;          // a wood tree needs this much painted canopy under it
const TOWN_MIN_PAINT = 0.50;          // and a yard tree this much painted town
const TREE_OFF_WALL_M = 2.5;          // a yard tree stands this far from any wall
const YARDS_A_BLOCK = 4;              // a block of streets is this many yards a side: a tree or two in each
const YARD_M = BLOCK_M / YARDS_A_BLOCK;
const STREET_TREE_M = 4.8;            // a street's trees stand this far from its middle line: on the pavement
const STREET_TREE_OFF_WALL_M = 0.8;   // and may stand this close to a house front
const STREET_TREES = 0.30;            // the share of the pavement's places that have a tree
const MARSH_STEP_M = 58;              // lone willows in the reed beds stand about this far apart
const DISTRICT_PROBE_M = 220;         // a tile is asked this often which districts reach into it
const BELT_REACH_M = 7;               // a belt's trees stand up to this far from its line
const ROADSIDE_STEP_M = 7;            // roadside trees stand about this far apart
const ROADSIDE_SPREAD_M = 2.5;        // and up to this far either side of their line
const ROAD_AIR = 1.6;                 // a thing that needs `margin` metres of air keeps this many times that from a carriageway
// the Dnipro and its estuary as a line (lon, lat): south of it are the left-bank sands with their pine plantations
const RIVER_LINE = [[31.40, 46.59], [32.30, 46.56], [32.62, 46.60], [33.37, 46.75], [33.60, 46.80]].map(p => [lonToX(p[0]), latToZ(p[1])]);

/** A batch of things to draw: plain arrays, reused for every tile. */
export function makeBatch(capacity) {
  return {
    n: 0, capacity, kind: new Uint8Array(capacity), wood: new Uint8Array(capacity), spare: new Uint8Array(capacity),
    x: new Float64Array(capacity), y: new Float32Array(capacity), z: new Float64Array(capacity),
    h: new Float32Array(capacity), wide: new Float32Array(capacity), deep: new Float32Array(capacity), turn: new Float32Array(capacity),
    r: new Float32Array(capacity), g: new Float32Array(capacity), b: new Float32Array(capacity),
  };
}

export { cellHash };

function onLeftBank(x, z) {
  if (x < RIVER_LINE[0][0]) return false;
  let i = 0;
  while (i < RIVER_LINE.length - 2 && x > RIVER_LINE[i + 1][0]) i++;
  const a = RIVER_LINE[i], b = RIVER_LINE[i + 1];
  const lineZ = a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
  return z > lineZ + 800;
}

/**
 * createPlants({ map, ground, streets, town, onSite }) -> { nearTrees, spareTrees, farTrees, keptOut }.
 * ground: the painted masks (ground.js); streets, town: the towns' grid and model (their trees stand in the yards
 * and along the pavements; null where there are no towns); onSite(x, z, marginM): true on the ground a base or a
 * landmark keeps clear. gone(x, z), when given, is true for a tree that has been felled: it is not planted.
 */
export function createPlants({ map, ground, streets, town, onSite, gone = null }) {
  const seed = { seed: 1 };
  const district = {}, here = {}, districts = [], pieces = [];
  const roads = map.roads || null;
  const { forestAt, builtAt, wetAt } = ground;

  function keptOut(x, z, marginM) {
    // nothing stands on a road or a railway, or hard against one
    if (roads && !roads.clear(x, z, ROAD_HALF_M + marginM * ROAD_AIR, RAIL_BED_HALF_M + marginM * ROAD_AIR)) return true;
    return onSite(x, z, marginM);
  }

  /** One thing into the batch. wide scales it along its own x and, unless `deep` is given, along its z too. */
  function put(batch, kind, x, y, z, h, wide, turn, r, g, b, deep = wide) {
    const i = batch.n;
    if (i >= batch.capacity) return;
    batch.kind[i] = kind; batch.wood[i] = 0; batch.spare[i] = 0; batch.x[i] = x; batch.y[i] = y; batch.z[i] = z;
    batch.h[i] = h; batch.wide[i] = wide; batch.deep[i] = deep; batch.turn[i] = turn;
    batch.r[i] = r; batch.g[i] = g; batch.b[i] = b;
    batch.n = i + 1;
  }
  /** True when a crown that reaches `reachM` from a stem at (x, z) would hang into the lane of a road or a railway. */
  const inLane = (x, z, reachM) => roads !== null && !roads.clear(x, z, LANE_HALF_M + reachM, LANE_HALF_M + reachM);
  /**
   * One tree. `a` and `b` are two random numbers that pick its shade: most a little off the mean, a few gone yellow.
   * widen: how much wider than it stands it is being drawn (the far forms); 0 when the caller has seen to the lane.
   */
  function tree(batch, kind, x, z, h, wide, turn, a, b, pale, wood = 0, widen = 1) {
    if (gone && gone(x, z)) return;
    if (widen > 0 && inLane(x, z, TREE_REACH[kind] * wide / widen * h)) return;
    const bright = 0.80 + 0.40 * a;
    const dry = b > 0.88 ? 1 : 0;
    const r = bright * (0.92 + 0.22 * b + 0.30 * dry + 0.45 * pale);
    const g = bright * (1 + 0.06 * dry + 0.10 * pale);
    const blue = bright * (1.10 - 0.25 * b - 0.35 * dry + 1.1 * pale);
    put(batch, kind, x, map.heightAt(x, z) - TREE_SUNK_M, z, h, wide, turn, r, g, blue);
    if (wood && batch.n > 0) batch.wood[batch.n - 1] = 1;
  }

  // ---- shelterbelts: a ragged double row along the block edges the shader paints dark
  /** One belt: the low-u edge of block (cu, cv) of a district when `alongV`, else its low-v edge. Only the trees inside the box are kept. */
  function belt(batch, d, cu, cv, alongV, every, widen, x0, z0, x1, z1) {
    seed.seed = (Math.imul(cu, 73856093) ^ Math.imul(cv, 19349663) ^ Math.imul(d.id, 83492791) ^ (alongV ? 0x5bd1e995 : 0x2545f491)) | 0;
    const style = nextRandom(seed);
    const main = style < 0.42 ? TREE.acacia : style < 0.74 ? TREE.poplar : TREE.oak;
    const length = alongV ? d.blockV : d.blockU;
    let t = nextRandom(seed) * 5, side = nextRandom(seed) < 0.5 ? 1 : -1, gap = 0, count = 0;
    while (t < length) {
      // every number is drawn whether or not the tree is planted, so the far form's trees are the near form's,
      // and a belt cut by a tile's edge is the same belt on both sides of it
      const step = 7 + 3 * nextRandom(seed);
      const off = side * (1.6 + 4.2 * nextRandom(seed));
      const pick = nextRandom(seed), tall = nextRandom(seed), a = nextRandom(seed), b = nextRandom(seed);
      const turn = nextRandom(seed) * Math.PI * 2, hole = nextRandom(seed);
      const along = t;
      t += step;
      side = -side;
      if (gap > 0) { gap--; continue; }
      if (hole < 0.03) { gap = 1 + Math.floor(hole / 0.03 * 5); continue; }
      if (count++ % every !== 0) continue;
      const u = alongV ? cu * d.blockU + off : cu * d.blockU + along;
      const v = alongV ? cv * d.blockV + along : cv * d.blockV + off;
      const x = toX(d, u, v), z = toZ(d, u, v);
      if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
      // the block ends where the next district begins
      if (districtAt(x, z, here).ci !== d.ci || here.cj !== d.cj || here.seamM < SEAM_HALF_M + 5) continue;
      if (map.coverAt(COVER.crop, x, z) < BELT_MIN_CROP || wetAt(x, z) > SHORE || builtAt(x, z) > TOWN_MIN_PAINT || keptOut(x, z, 6)) continue;
      const kind = pick < 0.80 ? main : pick < 0.90 ? TREE.oak : TREE.acacia;
      const h = kind === TREE.poplar ? 12 + 5 * tall : 9 + 5 * tall;
      tree(batch, kind, x, z, h, (0.85 + 0.35 * a) * widen, turn, a, b, 0, 0, widen);
    }
  }
  /** Every belt tree that stands in the box: for each district that reaches into it, the belts of its blocks there. */
  function belts(batch, x0, z0, x1, z1, every, widen) {
    const n = Math.ceil((x1 - x0) / DISTRICT_PROBE_M);
    // (each district found is kept as two numbers, its cell)
    districts.length = 0;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        districtAt(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * j / n, here);
        let known = false;
        for (let k = 0; k < districts.length; k += 2) known = known || (districts[k] === here.ci && districts[k + 1] === here.cj);
        if (!known) districts.push(here.ci, here.cj);
      }
    }
    for (let k = 0; k < districts.length; k += 2) {
      const d = districtOf(districts[k], districts[k + 1], district);
      if (d.pivots) continue;
      // the box's four corners in the district's own axes
      const ua = toU(d, x0, z0), ub = toU(d, x1, z0), uc = toU(d, x0, z1), ud = toU(d, x1, z1);
      const va = toV(d, x0, z0), vb = toV(d, x1, z0), vc = toV(d, x0, z1), vd = toV(d, x1, z1);
      const cu1 = Math.floor((Math.max(ua, ub, uc, ud) + BELT_REACH_M) / d.blockU), cv1 = Math.floor((Math.max(va, vb, vc, vd) + BELT_REACH_M) / d.blockV);
      for (let cv = Math.floor((Math.min(va, vb, vc, vd) - BELT_REACH_M) / d.blockV); cv <= cv1; cv++) {
        for (let cu = Math.floor((Math.min(ua, ub, uc, ud) - BELT_REACH_M) / d.blockU); cu <= cu1; cu++) {
          if (beltOnLowU(d, cu, cv)) belt(batch, d, cu, cv, true, every, widen, x0, z0, x1, z1);
          if (beltOnLowV(d, cu, cv)) belt(batch, d, cu, cv, false, every, widen, x0, z0, x1, z1);
        }
      }
    }
  }

  // ---- the trees along roads and railways: a line either side on most stretches, each stretch of one kind
  function roadsides(batch, x0, z0, x1, z1, every, widen) {
    if (!roads) return;
    roads.piecesIn(x0 - ROADSIDE_M - ROADSIDE_SPREAD_M, z0 - ROADSIDE_M - ROADSIDE_SPREAD_M, x1 + ROADSIDE_M + ROADSIDE_SPREAD_M, z1 + ROADSIDE_M + ROADSIDE_SPREAD_M, pieces);
    for (let n = 0; n < pieces.length; n++) {
      const p = pieces[n];
      const dx = roads.x1[p] - roads.x0[p], dz = roads.z1[p] - roads.z0[p], length = Math.hypot(dx, dz);
      const ux = dx / length, uz = dz / length, line = roads.line[p], from = roads.along[p];
      // trees are numbered along the whole line, so a line cut into pieces, or by a tile's edge, keeps its trees
      const last = Math.ceil((from + length) / ROADSIDE_STEP_M);
      for (let k = Math.ceil(from / ROADSIDE_STEP_M); k < last; k++) {
        if (k % every !== 0) continue;
        for (let side = 0; side < 2; side++) {
          const along = k * ROADSIDE_STEP_M;
          if (!roadsideStands(line, side, along)) continue;
          const h1 = ihash(line * 2 + side + 4001, k), h2 = ihash(line * 2 + side + 9001, k);
          const a = (h1 & 255) / 255, b = ((h1 >>> 8) & 255) / 255, tall = ((h1 >>> 16) & 255) / 255, pick = (h1 >>> 24) / 255;
          if ((h2 & 255) < 20) continue;                      // a tree that died
          const s = along - from + (((h2 >>> 8) & 255) / 255 - 0.5) * 5;
          // the stretch's own kind of tree: poplars in a row, acacias, or walnuts and oaks
          const style = (ihash(line * 2 + side + 2001, Math.floor(along / 260)) & 255) / 255;
          const main = style < 0.36 ? TREE.poplar : style < 0.72 ? TREE.acacia : TREE.oak;
          const kind = pick < 0.85 ? main : pick < 0.93 ? TREE.oak : TREE.acacia;
          const h = kind === TREE.poplar ? 13 + 6 * tall : 8 + 5 * tall;
          // a broad tree stands as far back from the lane as its crown reaches
          const reach = TREE_REACH[kind] * (0.85 + 0.35 * a) * h;
          const off = (side ? 1 : -1) * Math.max(LANE_HALF_M + reach, ROADSIDE_M + (((h2 >>> 16) & 255) / 255 - 0.5) * 2 * ROADSIDE_SPREAD_M);
          // (left of the line's direction is the side the shader calls 1)
          const x = roads.x0[p] + ux * s - uz * off, z = roads.z0[p] + uz * s + ux * off;
          if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
          if (wetAt(x, z) > SHORE || builtAt(x, z) > TOWN_MIN_PAINT) continue;
          // where two lines meet, or a bridge begins, the trees give way
          if (!roads.clear(x, z, Math.max(ROADSIDE_M - ROADSIDE_SPREAD_M - 1.5, LANE_HALF_M + reach - 0.05), Math.max(RAIL_BED_HALF_M + 6, LANE_HALF_M + reach - 0.05))) continue;
          if (onSite(x, z, 6)) continue;
          tree(batch, kind, x, z, h, (0.85 + 0.35 * a) * widen, b * Math.PI * 2, a, b * 0.9, 0, 0, 0);
        }
      }
    }
  }

  // ---- woods: a jittered grid, kept where the shader paints canopy; thicker where the map says more trees
  const one = { x: 0, z: 0, kind: 0, h: 0, wide: 0, pale: 0, a: 0, b: 0 };
  /** The tree of square (i, j) of a grid of stepM, into `one`; false when none stands there. */
  function woodTree(i, j, stepM) {
    const cx = (i + 0.5) * stepM, cz = (j + 0.5) * stepM;
    const share = map.coverAt(COVER.trees, cx, cz);
    if (share < 0.18) return false;
    const x = cx + (cellHash(i, j, 1) - 0.5) * 0.8 * stepM, z = cz + (cellHash(i, j, 2) - 0.5) * 0.8 * stepM;
    if (forestAt(x, z) < WOOD_MIN_PAINT) return false;
    if (cellHash(i, j, 3) > 0.45 + 0.55 * smoothstep(0.38, 0.72, share)) return false;
    if (wetAt(x, z) > SHORE || keptOut(x, z, 6)) return false;
    if (town && map.coverAt(COVER.built, x, z) > 0.12 && town.occupied(x, z, 1.5)) return false;
    const pick = cellHash(i, j, 4), tall = cellHash(i, j, 5), a = cellHash(i, j, 6);
    const marsh = map.coverAt(COVER.wetland, x, z);
    one.x = x; one.z = z; one.a = a; one.b = cellHash(i, j, 7);
    one.kind = pick < 0.62 ? TREE.oak : pick < 0.92 ? TREE.acacia : TREE.poplar;
    one.h = 10 + 8 * tall; one.wide = 0.95 + 0.35 * a; one.pale = 0;
    if (cellHash(i, j, 8) < marsh * 0.9) {
      // willow and alder by the water: low, broad and grey-green
      one.kind = TREE.oak; one.h = 7 + 5 * tall; one.wide = 1.35 + 0.3 * a; one.pale = 0.5;
    } else if (onLeftBank(x, z) && pick < 0.85) {
      one.kind = TREE.pine; one.h = 12 + 8 * tall; one.wide = 0.9 + 0.3 * a;
    }
    // a road through a wood is a cutting as wide as the lane and the crowns beside it
    return !inLane(x, z, TREE_REACH[one.kind] * one.wide * one.h);
  }
  // ---- A tree with trees in most of the squares round it stands in closed wood (the batch marks it: wood[i]);
  // the other trees of the grid are a wood's ragged edge, or a copse. All of them are trees like any other: the
  // simulation has each one's stem and crown, and the picture draws each one where the helicopter can meet it,
  // whatever the quality.
  const hasTree = new Map(), standing = new Map();
  const squareKey = (i, j) => (i + 524288) * 1048576 + (j + 524288);
  function treeIn(i, j) {
    const key = squareKey(i, j);
    let has = hasTree.get(key);
    if (has === undefined) {
      if (hasTree.size > WOOD_MEMORY) hasTree.clear();
      has = woodTree(i, j, WOOD_STEP_M);
      hasTree.set(key, has);
    }
    return has;
  }
  /** Two squares in five of the wood's grid, spread evenly: the trees in them are the wood seen from far away. */
  const keptFar = (i, j) => { const m = ((i + 2 * j) % 5 + 5) % 5; return m === 0 || m === 2; };
  /** What stands in square (i, j) of the wood grid: 0 nothing; a tree with trees in n of the squares round it, 1 + n. */
  function standsIn(i, j) {
    const key = squareKey(i, j);
    let what = standing.get(key);
    if (what === undefined) {
      if (standing.size > WOOD_MEMORY) standing.clear();
      what = 0;
      if (treeIn(i, j)) {
        let round = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && treeIn(i + di, j + dj)) round++;
        what = 1 + round;
      }
      standing.set(key, what);
    }
    return what;
  }
  /**
   * The trees of the woods in the box. Close up (clump 0) every one of them, on the grid of WOOD_STEP_M: what is
   * drawn is what the helicopter meets, so nothing is left out; of the trees that stand among trees three in
   * five are marked spare (onlySpare: those alone). From far away (clump > 0) a wood is clumps on a grid of stepM.
   */
  function woods(batch, x0, z0, x1, z1, stepM, clump, onlySpare = false) {
    const grid = clump > 0 ? stepM : WOOD_STEP_M;
    const i1 = Math.ceil(x1 / grid), j1 = Math.ceil(z1 / grid);
    for (let j = Math.ceil(z0 / grid); j < j1; j++) {
      for (let i = Math.ceil(x0 / grid); i < i1; i++) {
        let dense = 1, spare = false;
        if (clump === 0) {
          const what = standsIn(i, j);
          if (what === 0) continue;
          dense = what > CLOSED_WOOD ? 1 : 0;
          spare = what > AMONG_TREES && !keptFar(i, j);
          if (onlySpare && !spare) continue;
        }
        if (!woodTree(i, j, grid)) continue;
        const wide = clump > 0 ? clump * stepM / (one.h * TREE_HALF_WIDTH[one.kind]) : one.wide;
        const at = batch.n;
        tree(batch, one.kind, one.x, one.z, one.h, wide, cellHash(i, j, 9) * Math.PI * 2, one.a, one.b, one.pale, dense, 0);
        if (spare && batch.n > at) batch.spare[at] = 1;
      }
    }
  }

  // ---- lone willows out in the reeds of the delta
  function marshTrees(batch, x0, z0, x1, z1, widen) {
    const i1 = Math.ceil(x1 / MARSH_STEP_M), j1 = Math.ceil(z1 / MARSH_STEP_M);
    for (let j = Math.ceil(z0 / MARSH_STEP_M); j < j1; j++) {
      for (let i = Math.ceil(x0 / MARSH_STEP_M); i < i1; i++) {
        if (cellHash(i, j, 41) > 0.30) continue;
        const x = (i + cellHash(i, j, 42)) * MARSH_STEP_M, z = (j + cellHash(i, j, 43)) * MARSH_STEP_M;
        if (map.coverAt(COVER.wetland, x, z) < 0.5 || wetAt(x, z) > SHORE - 0.08 || keptOut(x, z, 6)) continue;
        const a = cellHash(i, j, 44);
        tree(batch, TREE.oak, x, z, 5 + 5 * a, (1.3 + 0.4 * cellHash(i, j, 45)) * widen, a * 6.28, a, 0.3, 0.55, 0, widen);
      }
    }
  }

  // ---- the trees of the towns, laid out on the street grid as the buildings are: fruit trees and walnuts in the
  // yards and gardens of every block, a row along most pavements
  function townTree(batch, turn, u, v, wallM, kind, h, wide, a, b, x0, z0, x1, z1, widen) {
    const x = worldX(turn, u, v), z = worldZ(turn, u, v);
    if (x < x0 || x >= x1 || z < z0 || z >= z1) return;
    if (map.coverAt(COVER.built, x, z) < 0.12 || builtAt(x, z) < TOWN_MIN_PAINT) return;
    if (wetAt(x, z) > SHORE || keptOut(x, z, 6) || town.occupied(x, z, wallM, ROADWAY_HALF_M)) return;
    tree(batch, kind, x, z, h, wide, a * 6.28, a, b * 0.8, 0, 0, widen);
  }
  function yards(batch, x0, z0, x1, z1, every, widen) {
    if (!streets || !town) return;
    // (a tile lies inside one quarter of streets: one grid for all of it)
    const turn = streets.turnAt((x0 + x1) / 2, (z0 + z1) / 2);
    const ua = gridU(turn, x0, z0), ub = gridU(turn, x1, z0), uc = gridU(turn, x0, z1), ud = gridU(turn, x1, z1);
    const va = gridV(turn, x0, z0), vb = gridV(turn, x1, z0), vc = gridV(turn, x0, z1), vd = gridV(turn, x1, z1);
    const cu1 = Math.floor(Math.max(ua, ub, uc, ud) / YARD_M), cv1 = Math.floor(Math.max(va, vb, vc, vd) / YARD_M);
    const salt = turn * 100;
    for (let cv = Math.floor(Math.min(va, vb, vc, vd) / YARD_M); cv <= cv1; cv++) {
      for (let cu = Math.floor(Math.min(ua, ub, uc, ud) / YARD_M); cu <= cu1; cu++) {
        if ((((cu + cv) % every) + every) % every !== 0) continue;
        const roll = cellHash(cu, cv, salt + 11);
        const count = roll < 0.68 ? 0 : roll < 0.94 ? 1 : 2;
        for (let k = 0; k < count; k++) {
          const pick = cellHash(cu, cv, salt + 40 + k), a = cellHash(cu, cv, salt + 50 + k), b = cellHash(cu, cv, salt + 30 + k);
          const kind = pick < 0.10 ? TREE.poplar : pick < 0.42 ? TREE.acacia : TREE.oak;
          const h = kind === TREE.poplar ? 11 + 5 * a : kind === TREE.acacia ? 6 + 4 * a : 4 + 3.5 * a;
          townTree(batch, turn, (cu + 0.1 + 0.8 * cellHash(cu, cv, salt + 20 + k)) * YARD_M, (cv + 0.1 + 0.8 * b) * YARD_M, TREE_OFF_WALL_M, kind, h, (0.95 + 0.3 * b) * widen, a, b, x0, z0, x1, z1, widen);
        }
        // the cells along a block's edge have the pavement: a street's trees are all of one kind, about one a cell
        const inU = ((cu % YARDS_A_BLOCK) + YARDS_A_BLOCK) % YARDS_A_BLOCK, inV = ((cv % YARDS_A_BLOCK) + YARDS_A_BLOCK) % YARDS_A_BLOCK;
        for (let side = 0; side < 4; side++) {
          const alongU = side < 2;                              // sides 0 and 1: the streets that run along u
          if ((alongU ? inV : inU) !== (side & 1 ? YARDS_A_BLOCK - 1 : 0)) continue;
          if (cellHash(cu, cv, salt + 60 + side) > STREET_TREES) continue;
          const edge = ((alongU ? cv : cu) + (side & 1)) * YARD_M + (side & 1 ? -STREET_TREE_M : STREET_TREE_M);
          const spot = ((alongU ? cu : cv) + 0.5 + (cellHash(cu, cv, salt + 64 + side) - 0.5) * 0.4) * YARD_M;
          const street = cellHash(Math.round(edge / BLOCK_M), alongU ? 1 : 2, salt + 70), a = cellHash(cu, cv, salt + 68 + side);
          const kind = street < 0.25 ? TREE.poplar : street < 0.65 ? TREE.acacia : TREE.oak;
          const h = kind === TREE.poplar ? 12 + 4 * a : 7 + 3.5 * a;
          townTree(batch, turn, alongU ? spot : edge, alongU ? edge : spot, STREET_TREE_OFF_WALL_M, kind, h, (0.9 + 0.25 * a) * widen, a, a, x0, z0, x1, z1, widen);
        }
      }
    }
  }

  /**
   * The trees of tile (cx, cz) as they stand: belts, roadsides, woods, yards, marsh. The picture draws every one
   * and the simulation has every one as a stem and a crown. In the batch, wood[i] is 1 for a tree of closed wood
   * and spare[i] for one the far view can do without.
   */
  function nearTrees(cx, cz, batch) {
    batch.n = 0;
    const x0 = cx * TILE_M, z0 = cz * TILE_M;
    belts(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    roadsides(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    woods(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, WOOD_STEP_M, 0);
    yards(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    marshTrees(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1);
    return batch;
  }
  /** The spare trees of the woods in a box of ground (any box: each tree is in one square of the wood's grid). */
  function spareTrees(x0, z0, x1, z1, batch) {
    batch.n = 0;
    woods(batch, x0, z0, x1, z1, WOOD_STEP_M, 0, true);
    return batch;
  }
  /** The same land from far away over `blocks` x `blocks` tiles: every other belt tree, a wood as clumps. */
  function farTrees(cx, cz, blocks, woodStepM, batch) {
    batch.n = 0;
    const x0 = cx * TILE_M, z0 = cz * TILE_M, size = blocks * TILE_M;
    belts(batch, x0, z0, x0 + size, z0 + size, 2, 1.5);
    roadsides(batch, x0, z0, x0 + size, z0 + size, 2, 1.5);
    woods(batch, x0, z0, x0 + size, z0 + size, woodStepM, 0.40);
    yards(batch, x0, z0, x0 + size, z0 + size, 2, 1.4);
    marshTrees(batch, x0, z0, x0 + size, z0 + size, 1.3);
    return batch;
  }
  return { nearTrees, spareTrees, farTrees, keptOut };
}
