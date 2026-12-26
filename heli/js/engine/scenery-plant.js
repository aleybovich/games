// Where every tree and town building stands: worked out from the map and the same hash table and noise the terrain
// shader paints with, so a tree stands on its painted shelterbelt and a town on its painted ground. Which building
// stands on which spot of which street is the town model's rule (model/town.js, model/streets.js); here it is given
// the ground as the shader paints it, and its answer becomes instances. No drawing here: each function fills a
// batch of plain numbers that scenery.js turns into instances. The same tile always gives the same batch.
import { COVER } from '../model/mapdata.js';
import { TILE_M, SEAM_HALF_M, hashAt, ihash, cellHash, districtAt, districtOf, toU, toV, toX, toZ, beltOnLowU, beltOnLowV } from '../model/pattern.js';
import { ROAD_HALF_M, RAIL_BED_HALF_M, ROADSIDE_M, roadsideStands } from '../model/roads.js';
import { nextRandom, smoothstep, clamp } from '../model/rng.js';
import { lonToX, latToZ } from '../model/geo.js';
import { BLOCK_M, ROADWAY_HALF_M, gridU, gridV, worldX, worldZ } from '../model/streets.js';
import { createTown, KIND, SPEC } from '../model/town.js';
import { TOWNS, ASSETS, LANDMARKS } from '../model/places.js';
import { TREE, TREE_HALF_WIDTH } from './scenery-geo.js';
import { buildingColor, farPartColor, farGridOf } from './scenery-town.js';
import { SINK_STEP, SEED_STEP, SEEDS, GRID_STEP, FAR_FOOT_M } from './scenery-facade.js';

const NOISE_SIZE = 256;               // textures.js: the noise picture's side
const SHORE = 0.40;                   // the shader's water value above which nothing is planted (water starts at 0.5)
const BELT_MIN_CROP = 0.40;           // the shader fades belts out between 0.3 and 0.5 of cropland
const WOOD_MIN_PAINT = 0.60;          // a wood tree needs this much painted canopy under it
const TOWN_MIN_PAINT = 0.50;          // and a yard tree this much painted town
const TREE_OFF_WALL_M = 2.5;          // a yard tree stands this far from any wall
const YARDS_A_BLOCK = 4;              // a block of streets is this many yards a side: a tree or two in each
const YARD_M = BLOCK_M / YARDS_A_BLOCK;
const STREET_TREE_M = 4.8;            // a street's trees stand this far from its middle line: on the pavement
const STREET_TREE_OFF_WALL_M = 0.8;   // and may stand this close to a house front
const STREET_TREES = 0.30;            // the share of the pavement's places that have a tree
const FAR_INSET_M = 0.3;              // a far box is this much smaller all round than the building: no wall of one lies in a wall of the other
const FAR_INSET_MOST = 0.2;           // but a slender one gives up no more than this share of its width
const SALT_ROW = 77;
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
    n: 0, capacity, kind: new Uint8Array(capacity),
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
 * createPlanter(map, noiseBytes, streets) -> { nearTrees, farTrees, buildings, skyline, setKeepOut }.
 * noiseBytes is the terrain's tiling noise (RGBA, 256 a side): with it the ragged edges of woods, towns and water
 * come out here as the shader paints them. streets is the towns' street grid (model/streets.js), the one the
 * ground paints from.
 */
export function createPlanter(map, noise, streets) {
  const seed = { seed: 1 };
  const colour = [0, 0, 0];
  const district = {}, here = {}, districts = [], pieces = [];
  const roads = map.roads;
  let keepOut = [];

  function noiseAt(x, z, periodM, c) {
    const u = x / periodM * NOISE_SIZE - 0.5, v = z / periodM * NOISE_SIZE - 0.5;
    const u0 = Math.floor(u), v0 = Math.floor(v);
    const tu = u - u0, tv = v - v0;
    const ua = u0 & 255, ub = (u0 + 1) & 255, va = (v0 & 255) * NOISE_SIZE, vb = ((v0 + 1) & 255) * NOISE_SIZE;
    const top = noise[(va + ua) * 4 + c] * (1 - tu) + noise[(va + ub) * 4 + c] * tu;
    const bottom = noise[(vb + ua) * 4 + c] * (1 - tu) + noise[(vb + ub) * 4 + c] * tu;
    return (top * (1 - tv) + bottom * tv) / 255;
  }
  // the three masks below repeat terrain.js line for line
  function forestAt(x, z) {
    return smoothstep(0.30, 0.52, map.coverAt(COVER.trees, x, z) + (noiseAt(x, z, 260, 1) - 0.5) * 0.45);
  }
  function builtAt(x, z) {
    return smoothstep(0.22, 0.50, map.coverAt(COVER.built, x, z) + (noiseAt(x, z, 260, 2) - 0.5) * 0.2);
  }
  function wetAt(x, z) {
    const share = map.coverAt(COVER.water, x, z);
    if (share < 0.02) return 0;
    const doubt = 1 - Math.abs(share - 0.5) * 2;
    return share + (noiseAt(x, z, 260, 0) - 0.5) * 0.26 * doubt + (noiseAt(x, z, 31, 3) - 0.5) * 0.07 * doubt;
  }
  function keptOut(x, z, marginM) {
    // nothing stands on a road or a railway, or hard against one
    if (!roads.clear(x, z, ROAD_HALF_M + marginM * ROAD_AIR, RAIL_BED_HALF_M + marginM * ROAD_AIR)) return true;
    return onSite(x, z, marginM);
  }
  /** True inside the circles the bases and landmarks keep clear. */
  function onSite(x, z, marginM) {
    for (let i = 0; i < keepOut.length; i++) {
      const k = keepOut[i];
      const dx = x - k.x, dz = z - k.z, r = k.r + marginM;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }
  // the town model is given the ground as it is painted: a building keeps off the sites as a whole, and off the
  // roads and railways along its length (the model asks that itself, with the width it needs)
  const town = createTown({
    map, streets, towns: TOWNS, assets: ASSETS, landmarks: LANDMARKS,
    ground: { built: builtAt, wet: wetAt, forest: forestAt, keptOut: onSite, roadClear: (x, z, roadM, railM) => roads.clear(x, z, roadM, railM) },
  });

  /** One thing into the batch. wide scales it along its own x and, unless `deep` is given, along its z too. */
  function put(batch, kind, x, y, z, h, wide, turn, r, g, b, deep = wide) {
    const i = batch.n;
    if (i >= batch.capacity) return;
    batch.kind[i] = kind; batch.x[i] = x; batch.y[i] = y; batch.z[i] = z;
    batch.h[i] = h; batch.wide[i] = wide; batch.deep[i] = deep; batch.turn[i] = turn;
    batch.r[i] = r; batch.g[i] = g; batch.b[i] = b;
    batch.n = i + 1;
  }
  /** One tree. `a` and `b` are two random numbers that pick its shade: most a little off the mean, a few gone yellow. */
  function tree(batch, kind, x, z, h, wide, turn, a, b, pale) {
    const bright = 0.80 + 0.40 * a;
    const dry = b > 0.88 ? 1 : 0;
    const r = bright * (0.92 + 0.22 * b + 0.30 * dry + 0.45 * pale);
    const g = bright * (1 + 0.06 * dry + 0.10 * pale);
    const blue = bright * (1.10 - 0.25 * b - 0.35 * dry + 1.1 * pale);
    put(batch, kind, x, map.heightAt(x, z) - 0.2, z, h, wide, turn, r, g, blue);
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
      tree(batch, kind, x, z, h, (0.85 + 0.35 * a) * widen, turn, a, b, 0);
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
          const off = (side ? 1 : -1) * (ROADSIDE_M + (((h2 >>> 16) & 255) / 255 - 0.5) * 2 * ROADSIDE_SPREAD_M);
          // (left of the line's direction is the side the shader calls 1)
          const x = roads.x0[p] + ux * s - uz * off, z = roads.z0[p] + uz * s + ux * off;
          if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
          if (wetAt(x, z) > SHORE || builtAt(x, z) > TOWN_MIN_PAINT) continue;
          // where two lines meet, or a bridge begins, the trees give way
          if (!roads.clear(x, z, ROADSIDE_M - ROADSIDE_SPREAD_M - 1.5, RAIL_BED_HALF_M + 6)) continue;
          if (onSite(x, z, 6)) continue;
          // the stretch's own kind of tree: poplars in a row, acacias, or walnuts and oaks
          const style = (ihash(line * 2 + side + 2001, Math.floor(along / 260)) & 255) / 255;
          const main = style < 0.36 ? TREE.poplar : style < 0.72 ? TREE.acacia : TREE.oak;
          const kind = pick < 0.85 ? main : pick < 0.93 ? TREE.oak : TREE.acacia;
          const h = kind === TREE.poplar ? 13 + 6 * tall : 8 + 5 * tall;
          tree(batch, kind, x, z, h, (0.85 + 0.35 * a) * widen, b * Math.PI * 2, a, b * 0.9, 0);
        }
      }
    }
  }

  // ---- woods: a jittered grid, kept where the shader paints canopy; thicker where the map says more trees
  function woods(batch, x0, z0, x1, z1, stepM, clump) {
    const i1 = Math.ceil(x1 / stepM), j1 = Math.ceil(z1 / stepM);
    for (let j = Math.ceil(z0 / stepM); j < j1; j++) {
      for (let i = Math.ceil(x0 / stepM); i < i1; i++) {
        const cx = (i + 0.5) * stepM, cz = (j + 0.5) * stepM;
        const share = map.coverAt(COVER.trees, cx, cz);
        if (share < 0.18) continue;
        const x = cx + (cellHash(i, j, 1) - 0.5) * 0.8 * stepM, z = cz + (cellHash(i, j, 2) - 0.5) * 0.8 * stepM;
        if (forestAt(x, z) < WOOD_MIN_PAINT) continue;
        if (cellHash(i, j, 3) > 0.45 + 0.55 * smoothstep(0.38, 0.72, share)) continue;
        if (wetAt(x, z) > SHORE || keptOut(x, z, 6)) continue;
        if (map.coverAt(COVER.built, x, z) > 0.12 && town.occupied(x, z, 1.5)) continue;
        const pick = cellHash(i, j, 4), tall = cellHash(i, j, 5), a = cellHash(i, j, 6), b = cellHash(i, j, 7);
        const marsh = map.coverAt(COVER.wetland, x, z);
        let kind = pick < 0.62 ? TREE.oak : pick < 0.92 ? TREE.acacia : TREE.poplar;
        let h = 10 + 8 * tall, wide = 0.95 + 0.35 * a, pale = 0;
        if (cellHash(i, j, 8) < marsh * 0.9) {
          // willow and alder by the water: low, broad and grey-green
          kind = TREE.oak; h = 7 + 5 * tall; wide = 1.35 + 0.3 * a; pale = 0.5;
        } else if (onLeftBank(x, z) && pick < 0.85) {
          kind = TREE.pine; h = 12 + 8 * tall; wide = 0.9 + 0.3 * a;
        }
        if (clump > 0) wide = clump * stepM / (h * TREE_HALF_WIDTH[kind]);
        tree(batch, kind, x, z, h, wide, cellHash(i, j, 9) * Math.PI * 2, a, b, pale);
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
        tree(batch, TREE.oak, x, z, 5 + 5 * a, (1.3 + 0.4 * cellHash(i, j, 45)) * widen, a * 6.28, a, 0.3, 0.55);
      }
    }
  }

  // ---- towns: the model says what stands where; here each building gets its colour and its place in the batch
  let filling = null;
  /** A building's own number, 0..SEEDS-1, from where it stands: its near shape and its far box get the same one. */
  function seedAt(x, z) {
    const s = x * 0.0731 + z * 0.1173;
    return Math.floor((s - Math.floor(s)) * SEEDS);
  }
  const inset = half => Math.max(half - FAR_INSET_M, half * (1 - FAR_INSET_MOST));
  function addBuilding(rec, i) {
    const kind = rec.kind[i], sunk = rec.sink[i];
    buildingColor(kind, rec.roll[i], colour);
    // fewer storeys: the same shape stood lower, and the shader told by how many (scenery-facade.js); the
    // building's number rides in the green
    put(filling, kind, rec.x_[i], rec.y[i] - sunk * SPEC[kind].storeyM, rec.z_[i], 1, rec.long[i], rec.yaw[i],
      colour[0] + SINK_STEP * sunk, colour[1] + SEED_STEP * seedAt(rec.x_[i], rec.z_[i]), colour[2], 1);
  }
  /** Every building whose middle lies in the box (one tile). In the batch: wide stretches its length. */
  function buildings(x0, z0, x1, z1, batch) {
    batch.n = 0;
    filling = batch;
    town.buildingsIn(x0, z0, x1, z1, addBuilding);
    return batch;
  }
  function addFarBox(rec, i, x, z, yaw, halfX, halfZ, top, part) {
    let y = 0, seed = 0, grid = 0;
    if (i < 0) {
      // a street's row of old houses as one box, in a colour of its own
      buildingColor(KIND.oldRow, cellHash(rec.bu * 4 + part, rec.bv, SALT_ROW), colour);
      y = map.heightAt(x, z);
      seed = seedAt(x, z);
    } else {
      if (part === 0 || rec.kind[i] === KIND.elevator || rec.kind[i] === KIND.tower || rec.kind[i] === KIND.mast) buildingColor(rec.kind[i], rec.roll[i], colour);
      else farPartColor(rec.kind[i], colour);
      y = rec.y[i];
      // the building's own number, and for a block of flats its own windows: the box shows what the building shows
      seed = seedAt(rec.x_[i], rec.z_[i]);
      if (part === 0) grid = farGridOf(rec.kind[i]);
    }
    put(filling, 0, x, y - FAR_FOOT_M, z, top - FAR_INSET_M + FAR_FOOT_M, inset(halfX), yaw,
      colour[0], colour[1] + SEED_STEP * seed, colour[2] + GRID_STEP * grid, inset(halfZ));
  }
  /** The far view of the same towns: a box for each tall building in the box of ground (one quarter of streets). */
  function skyline(x0, z0, x1, z1, batch) {
    batch.n = 0;
    filling = batch;
    town.skylineIn(x0, z0, x1, z1, addFarBox);
    return batch;
  }

  // ---- the trees of the towns, laid out on the street grid as the buildings are: fruit trees and walnuts in the
  // yards and gardens of every block, a row along most pavements
  function townTree(batch, turn, u, v, wallM, kind, h, wide, a, b, x0, z0, x1, z1) {
    const x = worldX(turn, u, v), z = worldZ(turn, u, v);
    if (x < x0 || x >= x1 || z < z0 || z >= z1) return;
    if (map.coverAt(COVER.built, x, z) < 0.12 || builtAt(x, z) < TOWN_MIN_PAINT) return;
    if (wetAt(x, z) > SHORE || keptOut(x, z, 6) || town.occupied(x, z, wallM, ROADWAY_HALF_M)) return;
    tree(batch, kind, x, z, h, wide, a * 6.28, a, b * 0.8, 0);
  }
  function yards(batch, x0, z0, x1, z1, every, widen) {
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
          townTree(batch, turn, (cu + 0.1 + 0.8 * cellHash(cu, cv, salt + 20 + k)) * YARD_M, (cv + 0.1 + 0.8 * b) * YARD_M, TREE_OFF_WALL_M, kind, h, (0.95 + 0.3 * b) * widen, a, b, x0, z0, x1, z1);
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
          townTree(batch, turn, alongU ? spot : edge, alongU ? edge : spot, STREET_TREE_OFF_WALL_M, kind, h, (0.9 + 0.25 * a) * widen, a, a, x0, z0, x1, z1);
        }
      }
    }
  }

  /** The trees of tile (cx, cz) as they stand: belts, woods, yards, marsh. */
  function nearTrees(cx, cz, woodStepM, batch) {
    batch.n = 0;
    const x0 = cx * TILE_M, z0 = cz * TILE_M;
    belts(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    roadsides(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    woods(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, woodStepM, 0);
    yards(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1, 1);
    marshTrees(batch, x0, z0, x0 + TILE_M, z0 + TILE_M, 1);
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
  function setKeepOut(circles) {
    keepOut = circles;
    town.reset();
  }
  return { nearTrees, farTrees, buildings, skyline, setKeepOut, forestAt, builtAt, wetAt, town, streets };
}
