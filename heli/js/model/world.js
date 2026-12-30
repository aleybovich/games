// What stands where, for anyone who asks: one world made of the map, the painted ground (ground.js), the bases and
// landmarks as laid out (sites.js), the towns (town.js, town-hull.js) and the trees (plants.js). The picture builds
// one to draw from and the simulation another to fly in; both are the same pure rules over the same map, so they
// agree on every wall without sharing anything that either could disturb. A world answers with solids (solids.js):
// near a point, on a line, and the tallest thing in a circle. What has burnt or fallen is the simulation's state
// (state.ruins, state.felled, an asset's hp) and is handed in with each question. Pure.
import { TILE_M } from './pattern.js';
import { createGround } from './ground.js';
import { KIND } from './town.js';
import { createOsmTown, burntAtStart } from './osm-town.js';
import { hullSolids } from './town-hull.js';
import { createPlants, makeBatch, TREE_REACH, TREE_TOP, TREE_CROWN_FOOT, TREE_STEM, TREE_SUNK_M } from './plants.js';
import { layoutBase, layoutAsset, layoutRuins, layoutCrossings } from './sites.js';
import { fieldOf } from './field.js';
import { guardsOf } from './guard-posts.js';
import { roundSolid, lineEnters, before, CROWN, TRUNK } from './solids.js';
import { ASSETS, BASES, LANDMARKS } from './places.js';

export const CELL_M = 64;             // solids are filed under squares of this size
const CHUNK_M = TILE_M;               // and the towns are asked for their buildings a tile at a time
const BUILDING_REACH_M = 170;         // no part of a building is further than this from its middle
const TREE_REACH_M = 12;              // nor of a single tree
const MOST_CHUNKS = 240, MOST_TREE_TILES = 80;
const TOWN_TOP_M = 70;                // nothing in a town but a tall landmark stands higher than this over its ground
export const TALLEST_M = ASSETS.some(a => a.model === 'power-cooling') ? 260 : 200;         // and nothing at all higher than this
const LANDMARK_REACH_M = 400;             // a tall landmark stands within this of where the map says it does
const STEM_LEAST_M = 0.3;             // a stem's radius, however slight the tree
const TREE_BATCH = 6000;
const READY_ROUND_M = 880, READY_LEG_M = 3500;   // before a sortie the ground is worked out this far round the start and along the first leg
const WARM_TREES_M = 30;               // trees are made ready this far round the way ahead
const TREE_EDGE_M = 16;               // a tree may stand this far over the line from the tile that plants it

const cellKey = (i, j) => (i + 32768) * 65536 + (j + 32768);
const lotKey = (x, z) => Math.round(x) + ':' + Math.round(z);
export { lotKey };

/** The layouts of every hand-built place of a map: the same for every world of that map. */
const laidOut = new WeakMap();
function sitesOf(map, bases, assets) {
  const standard = bases === BASES && assets === ASSETS;
  if (standard && laidOut.has(map)) return laidOut.get(map);
  const sites = {
    bases: bases.map(base => layoutBase(map, base)),
    assets: assets.map(asset => layoutAsset(map, asset, false)),
    wrecks: assets.map(() => null),
    ruins: layoutRuins(map),
    crossings: layoutCrossings(map, assets),
    field: [...fieldOf(map), ...guardsOf(map)],
    wreckOf(i) { return this.wrecks[i] || (this.wrecks[i] = layoutAsset(map, assets[i], true)); },
  };
  if (standard) laidOut.set(map, sites);
  return sites;
}

/**
 * createWorld(map, { bases, assets, landmarks }) -> the world. A map without map.towns (data/towns.bin) has no towns.
 */
export function createWorld(map, { bases = BASES, assets = ASSETS, landmarks = LANDMARKS } = {}) {
  const ground = createGround(map);
  const roads = map.roads || null;
  const streets = map.streets || null;
  const sites = sitesOf(map, bases, assets);
  const keepOut = [];
  for (const list of [sites.bases, sites.assets, sites.ruins, sites.crossings, sites.field]) {
    for (const site of list) if (site) keepOut.push(...site.keepOut);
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
  const town = streets ? createOsmTown({
    map, data: map.towns, streets, landmarks,
    land: { built: ground.builtAt, wet: ground.wetAt, forest: ground.forestAt, keptOut: onSite, roadClear: (x, z, roadM, railM) => !roads || roads.clear(x, z, roadM, railM) },
  }) : null;

  // ---- what the simulation's state has changed: lots burnt out, trees felled, landmarks destroyed
  let ruinsMark = 0, felledMark = 0, assetsMark = 0;
  const ruined = new Set(), felled = new Set();
  const gone = (x, z) => felled.size > 0 && felled.has(lotKey(x, z));
  const plants = createPlants({ map, ground, town, onSite, gone });

  // ---- the hand-built places: filed once, each solid under every square it reaches into
  const fixed = new Map();
  function file(grid, solid) {
    const i1 = Math.floor((solid.x + solid.r) / CELL_M), j1 = Math.floor((solid.z + solid.r) / CELL_M);
    for (let j = Math.floor((solid.z - solid.r) / CELL_M); j <= j1; j++) {
      for (let i = Math.floor((solid.x - solid.r) / CELL_M); i <= i1; i++) {
        const key = cellKey(i, j);
        const list = grid.get(key);
        if (list) list.push(solid); else grid.set(key, [solid]);
      }
    }
  }
  function fileFixed() {
    fixed.clear();
    for (const list of [sites.bases, sites.ruins, sites.crossings]) {
      for (const site of list) for (const solid of site.solids) file(fixed, solid);
    }
    for (const at of sites.field) for (const solid of ruined.has(at.lot) ? at.burnt : at.solids) file(fixed, solid);
    sites.assets.forEach((site, i) => {
      if (!site) return;
      const wrecked = ((assetsMark >> i) & 1) === 1;
      for (const solid of (wrecked ? sites.wreckOf(i) : site).solids) file(fixed, solid);
    });
  }
  fileFixed();
  let fieldGone = '';                   // which of the enemy's field buildings had burnt out when that was done

  // ---- towns and trees: worked out a piece of ground at a time, kept while there is room
  // (builtChunks and grownTiles: which pieces are worked out, each with the stamp of the question that last
  // needed it, so that when there is no more room the ones longest unasked go)
  const built = new Map(), builtChunks = new Map();
  const grown = new Map(), grownTiles = new Map();
  const batch = makeBatch(TREE_BATCH);
  let chunkRuins = false;
  function addBuilding(rec, i) {
    const key = lotKey(rec.x_[i], rec.z_[i]);
    const from = scratch.length = 0;
    hullSolids(rec, i, scratch, chunkRuins && ruined.has(key), null);
    const own = { lot: key, x: rec.x_[i], y: rec.y[i], z: rec.z_[i], kind: rec.kind[i] };
    if (burntAtStart(rec, i)) own.burnt = true;
    for (let k = from; k < scratch.length; k++) { scratch[k].own = own; scratch[k].piece = piece; file(built, scratch[k]); }
  }
  const scratch = [];
  let piece = 0;      // the chunk or tile being worked out: its solids carry it, so that it alone can be taken out again
  /** Takes one worked-out piece of ground (a chunk of buildings, a tile of trees) out again, to be worked out afresh. */
  function drop(grid, done, ci, cj, sizeM, reachM) {
    const key = cellKey(ci, cj);
    if (!done.delete(key)) return;
    const i1 = Math.floor(((ci + 1) * sizeM + reachM) / CELL_M), j1 = Math.floor(((cj + 1) * sizeM + reachM) / CELL_M);
    for (let j = Math.floor((cj * sizeM - reachM) / CELL_M); j <= j1; j++) {
      for (let i = Math.floor((ci * sizeM - reachM) / CELL_M); i <= i1; i++) {
        const list = grid.get(cellKey(i, j));
        if (!list) continue;
        let n = 0;
        for (let k = 0; k < list.length; k++) if (list[k].piece !== key) list[n++] = list[k];
        list.length = n;
      }
    }
  }
  /**
   * Makes room when as many pieces are worked out as are kept: the ones no question has needed for longest go, a
   * few at a time. Never the lot at once: that was a whole town to work out again in the middle of a flight.
   */
  function makeRoom(grid, done, most, sizeM, reachM) {
    if (done.size < most) return;
    oldest.length = 0;
    for (const [key, asked] of done) oldest.push(asked, key);
    const count = Math.max(4, most >> 3);
    for (let n = 0; n < count; n++) {
      // (the least of what is left, and of two asked for at once the lower key: a few passes over a short list,
      // and only when the cache is full)
      let least = -1;
      for (let i = 0; i < oldest.length; i += 2) {
        if (oldest[i] < 0) continue;
        if (least < 0 || oldest[i] < oldest[least] || (oldest[i] === oldest[least] && oldest[i + 1] < oldest[least + 1])) least = i;
      }
      if (least < 0) break;
      const key = oldest[least + 1];
      oldest[least] = -1;
      drop(grid, done, Math.floor(key / 65536) - 32768, key % 65536 - 32768, sizeM, reachM);
    }
  }
  const oldest = [];
  /**
   * Brings a set of keys (lotKey: a whole-metre place) to what a state's list now holds, and drops the pieces of
   * ground in which anything came or went. A place within edgeM of a border counts for both sides of it.
   */
  function bring(set, list, keyOf, grid, done, sizeM, reachM, edgeM) {
    const changed = [];
    const now = new Set();
    if (list) for (let i = 0; i < list.length; i++) now.add(list[i][keyOf]);
    for (const key of now) if (!set.has(key)) changed.push(key);
    for (const key of set) if (!now.has(key)) changed.push(key);
    set.clear();
    for (const key of now) set.add(key);
    for (let i = 0; i < changed.length; i++) {
      const at = changed[i].indexOf(':'), x = Number(changed[i].slice(0, at)), z = Number(changed[i].slice(at + 1));
      for (let k = 0; k < 4; k++) {
        drop(grid, done, Math.floor((x + (k & 1 ? edgeM : -edgeM)) / sizeM), Math.floor((z + (k & 2 ? edgeM : -edgeM)) / sizeM), sizeM, reachM);
      }
    }
  }
  function needChunk(ci, cj) {
    const key = cellKey(ci, cj);
    const asked = builtChunks.get(key);
    if (asked !== undefined) { if (asked !== stamp) builtChunks.set(key, stamp); return; }
    builtChunks.set(key, stamp);
    piece = key;
    chunkRuins = ruined.size > 0;
    town.buildingsIn(ci * CHUNK_M, cj * CHUNK_M, (ci + 1) * CHUNK_M, (cj + 1) * CHUNK_M, addBuilding);
  }
  /** Has the buildings that could reach into the box worked out. */
  function needBuildings(x0, z0, x1, z1) {
    if (!town) return;
    // (room is made before the asking, never in the middle of it)
    makeRoom(built, builtChunks, MOST_CHUNKS, CHUNK_M, BUILDING_REACH_M);
    const i1 = Math.floor((x1 + BUILDING_REACH_M) / CHUNK_M), j1 = Math.floor((z1 + BUILDING_REACH_M) / CHUNK_M);
    for (let j = Math.floor((z0 - BUILDING_REACH_M) / CHUNK_M); j <= j1; j++) {
      for (let i = Math.floor((x0 - BUILDING_REACH_M) / CHUNK_M); i <= i1; i++) needChunk(i, j);
    }
  }
  function needTile(ci, cj) {
    const key = cellKey(ci, cj);
    const asked = grownTiles.get(key);
    if (asked !== undefined) { if (asked !== stamp) grownTiles.set(key, stamp); return; }
    grownTiles.set(key, stamp);
    plants.nearTrees(ci, cj, batch);
    for (let i = 0; i < batch.n; i++) {
      const kind = batch.kind[i], h = batch.h[i], x = batch.x[i], z = batch.z[i], y = batch.y[i] + TREE_SUNK_M;
      const own = { tree: lotKey(x, z), x, y, z };
      // (a tree of closed wood is "the trees" to the crew and the debrief)
      const what = batch.wood[i] ? 'the trees' : 'a tree';
      const stem = roundSolid(x, z, Math.max(STEM_LEAST_M, TREE_STEM[kind] * h), y - 1, y + TREE_CROWN_FOOT[kind] * h, what, TRUNK);
      const crown = roundSolid(x, z, TREE_REACH[kind] * batch.wide[i] * h, y + TREE_CROWN_FOOT[kind] * h, y + TREE_TOP[kind] * h, what, CROWN);
      stem.own = crown.own = own;
      stem.piece = crown.piece = key;
      file(grown, stem); file(grown, crown);
    }
  }
  function needTrees(x0, z0, x1, z1) {
    makeRoom(grown, grownTiles, MOST_TREE_TILES, TILE_M, TREE_REACH_M);
    const i1 = Math.floor((x1 + TREE_REACH_M) / TILE_M), j1 = Math.floor((z1 + TREE_REACH_M) / TILE_M);
    for (let j = Math.floor((z0 - TREE_REACH_M) / TILE_M); j <= j1; j++) {
      for (let i = Math.floor((x0 - TREE_REACH_M) / TILE_M); i <= i1; i++) needTile(i, j);
    }
  }

  /** Our air defence (guard-posts.js) stands in the endless world only: a mission has none, and no walls of it. */
  function unguarded(state, out) {
    if (!state || state.front) return;
    let n = 0;
    for (const solid of out) if (!solid.guard) out[n++] = solid;
    out.length = n;
  }
  /** Brings the world to the state it is asked about: what has burnt, fallen or been destroyed there. */
  function meet(state) {
    const ruins = state ? state.ruins : null, down = state ? state.felled : null;
    const rm = ruins ? ruins.mark : 0, fm = down ? down.mark : 0;
    // (only the ground where something burnt or fell, or stands again after a rewind, is worked out afresh)
    if (rm !== ruinsMark) {
      ruinsMark = rm;
      bring(ruined, ruins ? ruins.list : null, 'lot', built, builtChunks, CHUNK_M, BUILDING_REACH_M, 1);
      const gone = sites.field.filter(at => ruined.has(at.lot)).map(at => at.lot).join();
      if (gone !== fieldGone) { fieldGone = gone; fileFixed(); }
    }
    if (fm !== felledMark) {
      felledMark = fm;
      bring(felled, down ? down.list : null, 'tree', grown, grownTiles, TILE_M, TREE_REACH_M, TREE_EDGE_M);
    }
    let mark = 0;
    if (state) {
      for (let k = 0; k < state.assets.length; k++) {
        if (state.assets[k].hp > 0) continue;
        for (let i = 0; i < assets.length; i++) if (assets[i].id === state.assets[k].id) mark |= 1 << i;
      }
    }
    if (mark !== assetsMark) { assetsMark = mark; fileFixed(); }
  }

  let stamp = 0;
  function collect(grid, x0, z0, x1, z1, x, z, r, out) {
    const i1 = Math.floor(x1 / CELL_M), j1 = Math.floor(z1 / CELL_M);
    for (let j = Math.floor(z0 / CELL_M); j <= j1; j++) {
      for (let i = Math.floor(x0 / CELL_M); i <= i1; i++) {
        const list = grid.get(cellKey(i, j));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const s = list[k];
          if (s.when === stamp) continue;
          s.when = stamp;
          const dx = s.x - x, dz = s.z - z, reach = s.r + r;
          if (dx * dx + dz * dz <= reach * reach) out.push(s);
        }
      }
    }
  }
  const highMarks = landmarks.filter(l => l.kind === 'mast' || l.kind === 'kharkivTower' || l.kind === 'derzhprom' || l.kind === 'kharkivCathedral');
  /** True where a landmark may rise above TOWN_TOP_M. */
  function tallNear(x, z, r) {
    for (let i = 0; i < highMarks.length; i++) {
      const l = highMarks[i];
      if (Math.abs(l.x - x) < LANDMARK_REACH_M + r && Math.abs(l.z - z) < LANDMARK_REACH_M + r) return true;
    }
    return false;
  }

  /**
   * Every solid that reaches into the circle of radius r about (x, z), into `out` (emptied first), in no order
   * that means anything (it is the order the ground happened to be worked out in: whoever picks one of them, or
   * keeps their order, goes by solids.js: before). trees: single
   * trees too (their stems and crowns, in a wood as anywhere). state: the simulation's, or null for
   * the world as it stood before anything burnt.
   */
  function near(state, x, z, r, out, trees = false) {
    meet(state);
    out.length = 0;
    stamp++;
    collect(fixed, x - r, z - r, x + r, z + r, x, z, r, out);
    unguarded(state, out);
    if (town) {
      needBuildings(x - r, z - r, x + r, z + r);
      collect(built, x - r, z - r, x + r, z + r, x, z, r, out);
    }
    if (trees) {
      needTrees(x - r, z - r, x + r, z + r);
      collect(grown, x - r, z - r, x + r, z + r, x, z, r, out);
    }
    return out;
  }

  /**
   * Works out ahead, one piece of ground a call, what something low at (x, z) on its way to (ax, az) is about to
   * ask for, so that no single step has several pieces to work out. Changes no answer. True when it did some work.
   */
  function warm(x, z, ax, az, trees = false) {
    for (let k = 0; k <= 2; k++) {
      const px = x + (ax - x) * k / 2, pz = z + (az - z) * k / 2;
      for (let c = 0; c < 4; c++) {
        if (town) {
          const ci = Math.floor((px + (c & 1 ? BUILDING_REACH_M : -BUILDING_REACH_M)) / CHUNK_M), cj = Math.floor((pz + (c & 2 ? BUILDING_REACH_M : -BUILDING_REACH_M)) / CHUNK_M);
          if (!builtChunks.has(cellKey(ci, cj))) { makeRoom(built, builtChunks, MOST_CHUNKS, CHUNK_M, BUILDING_REACH_M); needChunk(ci, cj); return true; }
        }
        if (trees) {
          const ci = Math.floor((px + (c & 1 ? WARM_TREES_M : -WARM_TREES_M)) / TILE_M), cj = Math.floor((pz + (c & 2 ? WARM_TREES_M : -WARM_TREES_M)) / TILE_M);
          if (!grownTiles.has(cellKey(ci, cj))) { makeRoom(grown, grownTiles, MOST_TREE_TILES, TILE_M, TREE_REACH_M); needTile(ci, cj); return true; }
        }
      }
    }
    return false;
  }

  /**
   * Before a sortie, while the game is still loading: works out the ground round the start (x, z) and along the
   * first of the way to (ax, az), buildings and trees, so that the first minute of flying finds it ready and the
   * code that works it out has been run. Changes no answer. Returns how many pieces it worked out: at most `most`
   * a call, so that a caller with a frame to keep can do it a little at a time (less than `most`: all is ready).
   */
  function prepare(x, z, ax, az, most = Infinity) {
    const far = Math.hypot(ax - x, az - z), leg = Math.min(far, READY_LEG_M);
    const ux = far > 1 ? (ax - x) / far : 0, uz = far > 1 ? (az - z) / far : 0;
    // (never more than half of what is kept: what is worked out here must not push itself out again)
    const made = [0, 0];
    const cell = (which, grid, done, need, kept, sizeM, reachM, px, pz) => {
      const ci = Math.floor(px / sizeM), cj = Math.floor(pz / sizeM), key = cellKey(ci, cj);
      // (what is there already counts as asked for now, or the room for the rest would be made of it)
      if (done.has(key)) { done.set(key, stamp); return; }
      if (made[which] >= kept >> 1 || made[0] + made[1] >= most) return;
      makeRoom(grid, done, kept, sizeM, reachM);
      need(ci, cj);
      made[which]++;
    };
    stamp++;
    const square = (px, pz, half) => {
      // (a building reaches farther than a tree: one more tile of them all round a square)
      const wide = half > 0 ? half + CHUNK_M : 0;
      if (town) for (let dz = -wide; dz <= wide; dz += CHUNK_M) for (let dx = -wide; dx <= wide; dx += CHUNK_M) cell(0, built, builtChunks, needChunk, MOST_CHUNKS, CHUNK_M, BUILDING_REACH_M, px + dx, pz + dz);
      for (let dz = -half; dz <= half; dz += TILE_M) for (let dx = -half; dx <= half; dx += TILE_M) {
        cell(1, grown, grownTiles, needTile, MOST_TREE_TILES, TILE_M, TREE_REACH_M, px + dx, pz + dz);
      }
    };
    square(x, z, READY_ROUND_M);
    // (along the way: the pieces the line itself crosses and the ones beside it)
    for (let along = READY_ROUND_M; along <= leg; along += TILE_M / 2) {
      for (let side = -1; side <= 1; side += 2) square(x + ux * along - uz * side * TILE_M / 2, z + uz * along + ux * side * TILE_M / 2, 0);
    }
    return made[0] + made[1];
  }

  /** How many pieces of ground are worked out now, and how many are kept at most: { chunks, tiles, mostChunks, mostTiles }. */
  const kept = () => ({ chunks: builtChunks.size, tiles: grownTiles.size, mostChunks: MOST_CHUNKS, mostTiles: MOST_TREE_TILES });

  const over = [];
  /** How high over the ground at (x, z) the leaves above that point reach: 0 where no crown is overhead. */
  function leavesTopAt(state, x, z) {
    near(state, x, z, 0, over, true);
    let top = -Infinity;
    for (let i = 0; i < over.length; i++) if (over[i].soft === CROWN && over[i].y1 > top) top = over[i].y1;
    return top === -Infinity ? 0 : Math.max(0, top - map.heightAt(x, z));
  }

  let tallOnes = null;
  /**
   * Everything that stands higher than a town's roofs (a tall landmark, a tall chimney, a cooling tower), as it
   * stood before anything was destroyed: the solids themselves, found once. For planning a way far ahead.
   */
  function tall() {
    if (tallOnes) return tallOnes;
    tallOnes = [];
    const seen = [];
    const add = s => { if (s.y1 - map.heightAt(s.x, s.z) > TOWN_TOP_M) tallOnes.push(s); };
    for (const list of [sites.bases, sites.assets, sites.ruins, sites.crossings]) {
      for (const site of list) if (site) site.solids.forEach(add);
    }
    for (let i = 0; i < highMarks.length; i++) {
      near(null, highMarks[i].x, highMarks[i].z, LANDMARK_REACH_M, seen);
      seen.forEach(add);
    }
    return tallOnes;
  }

  const found = [];
  /**
   * The top (world metres) of the tallest wall, mast or span that reaches into the circle, or -Infinity when
   * nothing does. aglM: how high over the ground the asker flies: what cannot reach that high is not looked up.
   */
  function topIn(state, x, z, r, aglM = 0) {
    if (aglM > TALLEST_M) return -Infinity;
    meet(state);
    found.length = 0;
    stamp++;
    collect(fixed, x - r, z - r, x + r, z + r, x, z, r, found);
    unguarded(state, found);
    if (town && (aglM < TOWN_TOP_M || tallNear(x, z, r))) {
      needBuildings(x - r, z - r, x + r, z + r);
      collect(built, x - r, z - r, x + r, z + r, x, z, r, found);
    }
    let top = -Infinity;
    for (let i = 0; i < found.length; i++) if (found[i].y1 > top) top = found[i].y1;
    return top;
  }

  const hit = { t: 1, solid: null };
  /**
   * Where the straight line from a to b first meets a wall: { t: the share of the way, solid }, or null when the
   * way is clear. Trees do not count: a bullet goes through leaves, and a seeker sees through them. The line is
   * walked square by square, and the towns are only asked where it runs low enough to meet them.
   */
  function firstHit(state, ax, ay, az, bx, by, bz) {
    meet(state);
    const dx = bx - ax, dz = bz - az, dy = by - ay;
    const length = Math.hypot(dx, dz);
    hit.t = 2; hit.solid = null;
    stamp++;
    let i = Math.floor(ax / CELL_M), j = Math.floor(az / CELL_M);
    const iEnd = Math.floor(bx / CELL_M), jEnd = Math.floor(bz / CELL_M);
    const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
    const ti = Math.abs(dx) > 1e-9 ? CELL_M / Math.abs(dx) : Infinity, tj = Math.abs(dz) > 1e-9 ? CELL_M / Math.abs(dz) : Infinity;
    let nextI = Math.abs(dx) > 1e-9 ? ((i + (dx > 0 ? 1 : 0)) * CELL_M - ax) / dx : Infinity;
    let nextJ = Math.abs(dz) > 1e-9 ? ((j + (dz > 0 ? 1 : 0)) * CELL_M - az) / dz : Infinity;
    let t = 0;
    for (let guard = Math.ceil(length / CELL_M) * 2 + 4; guard > 0; guard--) {
      const tOut = Math.min(nextI, nextJ, 1);
      const key = cellKey(i, j);
      let list = fixed.get(key);
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 1) {
          list = null;
          if (!town) break;
          // the line's lowest point over this square against the ground under its middle
          const low = Math.min(ay + dy * t, ay + dy * tOut);
          const cx = (i + 0.5) * CELL_M, cz = (j + 0.5) * CELL_M;
          const agl = low - map.heightAt(cx, cz);
          if (agl > TALLEST_M || (agl > TOWN_TOP_M && !tallNear(cx, cz, CELL_M))) break;
          needBuildings(i * CELL_M, j * CELL_M, (i + 1) * CELL_M, (j + 1) * CELL_M);
          list = built.get(key);
        }
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const s = list[k];
          if (s.when === stamp || (s.guard && state && !state.front)) continue;
          s.when = stamp;
          const at = lineEnters(s, ax, ay, az, bx, by, bz);
          if (at >= 0 && (at < hit.t || (at === hit.t && hit.solid && before(s, hit.solid)))) { hit.t = at; hit.solid = s; }
        }
      }
      // a hit in this square or an earlier one is the first: later squares only hold later hits
      if (hit.solid && hit.t <= tOut) return hit;
      if (tOut >= 1 || (i === iEnd && j === jEnd)) break;
      t = tOut;
      if (nextI < nextJ) { i += si; nextI += ti; } else { j += sj; nextJ += tj; }
    }
    return hit.solid ? hit : null;
  }

  /** The solids of the building on a lot (its key: lotKey of its middle), for the test that holds the picture to them. */
  function lotSolids(state, x, z, out) {
    near(state, x, z, BUILDING_REACH_M, out);
    const key = lotKey(x, z);
    let n = 0;
    for (let i = 0; i < out.length; i++) if (out[i].own && out[i].own.lot === key) out[n++] = out[i];
    out.length = n;
    return out;
  }

  return { map, ground, streets, town, plants, sites, keepOut, onSite, near, topIn, firstHit, leavesTopAt, lotSolids, warm, prepare, kept, tall, KIND };
}

const worlds = new WeakMap();
/** The simulation's own world of a map: made the first time it is asked for, and never the picture's. */
export function worldOf(map) {
  let world = worlds.get(map);
  if (!world) { world = createWorld(map); worlds.set(map, world); }
  return world;
}
