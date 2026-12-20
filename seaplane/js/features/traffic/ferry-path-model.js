// The way of a ferry between two docks (docs/ARCHITECTURE.md 4.26): over the water and the low ground, around the
// islands rather than over them. Pure: the terrain comes in as heightAt(x, z) (m, the sea bed negative).
//
// The ground is kept as a grid of cells FERRY.GRID_M a side, each the highest of a few samples in it (the water counts
// as 0), and the swath of a cell the highest of it and the eight round it; a ground grid remembers the cells it has
// looked at, in tiles (the terrain never changes). The way is the cheapest line of cells (A* over the grid) where a
// metre over ground costs GROUND_COST more per metre of its height, so it keeps to the water, never over ground higher
// than GROUND_MAX_M; then pulled straight into legs that go over no higher ground than the cells they replace, each
// flown at the highest ground under it plus CLEARANCE_M.

import { bearingDeg } from './geo-model.js';
import { wayBlocked } from './terrain-model.js';

const TILE = 64;
/** The squares (m) the terrain is remembered in for the ways flown in the planner's head (heightAt of a ground grid). */
const FINE_M = 12;
const TILE_OFFSET = 4096;
const SQRT2 = Math.SQRT2;
const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]];
const SAMPLES = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];

function createStore() {
  return { tiles: new Map(), lastKey: NaN, lastTile: null };
}

/**
 * The ground under the ferries: groundAt(ix, iz) the highest ground in cell (ix, iz) (covering x from ix * cellM),
 * swathAt(ix, iz) the highest in it and the eight round it, and the same at a point (groundAtPoint, swathAtPoint);
 * heightAt(x, z) the terrain at the middle of the FINE_M square (x, z) is in. Remembers every cell it has looked at.
 */
export function createGroundGrid(heightAt, cellM) {
  const ground = createStore();
  const swath = createStore();
  /** The tile of a store (`tiles` by key, the last one looked at kept at hand) that holds cell (ix, iz). */
  function tileOf(store, ix, iz) {
    const tx = Math.floor(ix / TILE);
    const tz = Math.floor(iz / TILE);
    const key = (tx + TILE_OFFSET) * TILE_OFFSET * 2 + tz + TILE_OFFSET;
    if (key === store.lastKey) return store.lastTile;
    let tile = store.tiles.get(key);
    if (!tile) {
      tile = new Float32Array(TILE * TILE).fill(NaN);
      store.tiles.set(key, tile);
    }
    store.lastKey = key;
    store.lastTile = tile;
    return tile;
  }
  function groundAt(ix, iz) {
    const tile = tileOf(ground, ix, iz);
    const i = (iz - Math.floor(iz / TILE) * TILE) * TILE + ix - Math.floor(ix / TILE) * TILE;
    let g = tile[i];
    if (g !== g) {
      g = 0;
      for (const [a, b] of SAMPLES) g = Math.max(g, heightAt((ix + a) * cellM, (iz + b) * cellM));
      tile[i] = g;
    }
    return g;
  }
  function swathAt(ix, iz) {
    const tile = tileOf(swath, ix, iz);
    const i = (iz - Math.floor(iz / TILE) * TILE) * TILE + ix - Math.floor(ix / TILE) * TILE;
    let g = tile[i];
    if (g !== g) {
      g = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) g = Math.max(g, groundAt(ix + dx, iz + dz));
      tile[i] = g;
    }
    return g;
  }
  /** The terrain at (x, z) as it is at the middle of its FINE_M square (remembered: the ways flown in the planner's
   *  head look at the same ground again and again). */
  const fine = createStore();
  function fineAt(x, z) {
    const ix = Math.floor(x / FINE_M);
    const iz = Math.floor(z / FINE_M);
    const tile = tileOf(fine, ix, iz);
    const i = (iz - Math.floor(iz / TILE) * TILE) * TILE + ix - Math.floor(ix / TILE) * TILE;
    let h = tile[i];
    if (h !== h) {
      h = heightAt((ix + 0.5) * FINE_M, (iz + 0.5) * FINE_M);
      tile[i] = h;
    }
    return h;
  }
  return {
    cellM, heightAt: fineAt, groundAt, swathAt,
    groundAtPoint: (x, z) => groundAt(Math.floor(x / cellM), Math.floor(z / cellM)),
    swathAtPoint: (x, z) => swathAt(Math.floor(x / cellM), Math.floor(z / cellM)),
  };
}

/** A min-heap of numbers by their score. */
function createHeap() {
  const items = [];
  const scores = [];
  return {
    size: () => items.length,
    push(item, score) {
      let i = items.length;
      items.push(item);
      scores.push(score);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (scores[parent] <= score) break;
        items[i] = items[parent];
        scores[i] = scores[parent];
        i = parent;
      }
      items[i] = item;
      scores[i] = score;
    },
    pop() {
      const top = items[0];
      const lastItem = items.pop();
      const lastScore = scores.pop();
      if (items.length) {
        let i = 0;
        const n = items.length;
        for (;;) {
          const l = i * 2 + 1;
          if (l >= n) break;
          const r = l + 1;
          const c = r < n && scores[r] < scores[l] ? r : l;
          if (scores[c] >= lastScore) break;
          items[i] = items[c];
          scores[i] = scores[c];
          i = c;
        }
        items[i] = lastItem;
        scores[i] = lastScore;
      }
      return top;
    },
  };
}

/**
 * The cells of the cheapest way from `from` to `to` ({ x, z }) inside the box round the two GRID_MARGIN_M wide: a
 * metre costs 1 + GROUND_COST per metre of the ground under it (swathAt), and no cell is crossed whose ground is higher
 * than GROUND_MAX_M, nor one whose own ground (groundAt) is less than CLIMB_CLEARANCE_M under the height the aircraft can have reached there (from
 * startHeightM at DEPARTURE.CLIMB_GRADIENT along the way). -> [{ x, z, groundM, reachM (that height) }] (from, the
 * cells' middles, to), or null when there is none.
 */
export function cellWay(grid, from, to, startHeightM, cfg) {
  const F = cfg.FERRY;
  const gradient = cfg.DEPARTURE.CLIMB_GRADIENT;
  const cell = grid.cellM;
  const ax = Math.floor(from.x / cell);
  const az = Math.floor(from.z / cell);
  const bx = Math.floor(to.x / cell);
  const bz = Math.floor(to.z / cell);
  const margin = Math.ceil(F.GRID_MARGIN_M / cell);
  const x0 = Math.min(ax, bx) - margin;
  const z0 = Math.min(az, bz) - margin;
  const w = Math.max(ax, bx) + margin - x0 + 1;
  const h = Math.max(az, bz) + margin - z0 + 1;
  const cost = new Float64Array(w * h).fill(Infinity);
  const along = new Float64Array(w * h);
  const came = new Int32Array(w * h).fill(-1);
  const done = new Uint8Array(w * h);
  const start = (az - z0) * w + (ax - x0);
  const goal = (bz - z0) * w + (bx - x0);
  const heap = createHeap();
  cost[start] = 0;
  heap.push(start, Math.hypot(ax - bx, az - bz));
  while (heap.size()) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    if (c === goal) break;
    const cx = c % w;
    const cz = (c - cx) / w;
    for (let s = 0; s < 8; s++) {
      const nx = cx + STEPS[s][0];
      const nz = cz + STEPS[s][1];
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const next = nz * w + nx;
      if (done[next]) continue;
      const ground = grid.swathAt(nx + x0, nz + z0);
      const length = along[c] + STEPS[s][2] * cell;
      if (ground > F.GROUND_MAX_M || grid.groundAt(nx + x0, nz + z0) + F.CLIMB_CLEARANCE_M > startHeightM + length * gradient) continue;
      const step = cost[c] + STEPS[s][2] * (1 + ground * F.GROUND_COST);
      if (step >= cost[next]) continue;
      cost[next] = step;
      along[next] = length;
      came[next] = c;
      heap.push(next, step + Math.hypot(nx + x0 - bx, nz + z0 - bz));
    }
  }
  if (!done[goal]) return null;
  const cells = [];
  for (let c = came[goal]; c >= 0 && c !== start; c = came[c]) cells.push(c);
  cells.reverse();
  const points = [{ x: from.x, z: from.z, groundM: grid.swathAtPoint(from.x, from.z), reachM: startHeightM }];
  for (const c of cells) {
    const cx = c % w;
    const cz = (c - cx) / w;
    points.push({
      x: (cx + x0 + 0.5) * cell, z: (cz + z0 + 0.5) * cell, groundM: grid.swathAt(cx + x0, cz + z0),
      reachM: startHeightM + along[c] * gradient,
    });
  }
  points.push({ x: to.x, z: to.z, groundM: grid.swathAtPoint(to.x, to.z), reachM: startHeightM + along[goal] * gradient });
  return points;
}

/** The highest ground (swathAt) under a leg from a to b, looked at every half cell. */
export function groundUnder(grid, a, b) {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(length / (grid.cellM / 2)));
  let highest = 0;
  for (let k = 0; k <= steps; k++) {
    highest = Math.max(highest, grid.swathAtPoint(a.x + (b.x - a.x) * k / steps, a.z + (b.z - a.z) * k / steps));
  }
  return highest;
}

/** The height a leg is flown at: the highest ground under it plus CLEARANCE_M, at least CRUISE_MIN_M. */
export function legHeightM(groundM, cfg) {
  return Math.max(cfg.FERRY.CRUISE_MIN_M, groundM + cfg.FERRY.CLEARANCE_M);
}

/**
 * The cells of a way pulled straight into legs: from each point the farthest one on (at most LEG_MAX_M) whose leg goes
 * over no higher ground than the cells between, and whose way its pilot would not find blocked (terrain-model.js
 * wayBlocked, at the leg's height or the height it can have climbed to there, the lower). -> [{ x, z, heightM (the
 * leg's to it; the first none), groundHeightM (the same, for the ground under that leg alone) }].
 */
export function straightLegs(grid, points, cfg) {
  const out = [{ x: points[0].x, z: points[0].z }];
  let i = 0;
  while (i < points.length - 1) {
    let j = i + 1;
    let jGround = Math.max(points[i].groundM, points[j].groundM);
    let between = jGround;
    for (let k = i + 2; k < points.length; k++) {
      const p = points[k];
      between = Math.max(between, p.groundM);
      if (Math.hypot(p.x - points[i].x, p.z - points[i].z) > cfg.FERRY.LEG_MAX_M) break;
      const ground = groundUnder(grid, points[i], p);
      if (ground > between + cfg.FERRY.LEG_GROUND_SLACK_M) break;
      const heightM = Math.min(legHeightM(ground, cfg), points[i].reachM);
      const length = Math.hypot(p.x - points[i].x, p.z - points[i].z);
      if (wayBlocked(grid.heightAt, points[i].x, points[i].z, bearingDeg(p.x - points[i].x, p.z - points[i].z), heightM, length, cfg.TERRAIN)) break;
      j = k;
      jGround = ground;
    }
    const heightM = legHeightM(Math.max(jGround, groundUnder(grid, points[i], points[j])), cfg);
    out.push({ x: points[j].x, z: points[j].z, heightM, groundHeightM: heightM });
    i = j;
  }
  return out;
}

/**
 * The legs' heights raised so that each is reached before its leg begins: a leg before a higher one climbs to it, and
 * the one before that far enough that the climb (at CLIMB_AHEAD_GRADIENT along the leg) gets there in time.
 */
export function climbAhead(legs, cfg) {
  const gradient = cfg.FERRY.CLIMB_AHEAD_GRADIENT;
  let needStart = 0;
  for (let i = legs.length - 1; i >= 1; i--) {
    const leg = legs[i];
    const length = Math.hypot(leg.x - legs[i - 1].x, leg.z - legs[i - 1].z);
    leg.heightM = Math.max(leg.heightM, needStart);
    needStart = Math.max(leg.groundHeightM, leg.heightM - gradient * length);
  }
  return legs;
}

/** The way from `from` (at startHeightM) to `to` as legs (straightLegs, climbAhead), or null when there is none. */
export function lowWay(grid, from, to, startHeightM, cfg) {
  const cells = cellWay(grid, from, to, startHeightM, cfg);
  return cells ? climbAhead(straightLegs(grid, cells, cfg), cfg) : null;
}

/** The highest ground (m) within radiusM of (x, z), from the grid's cells (a cell's width apart). */
export function groundWithin(grid, x, z, radiusM) {
  const step = grid.cellM;
  let highest = 0;
  for (let dx = -radiusM; dx <= radiusM; dx += step) {
    for (let dz = -radiusM; dz <= radiusM; dz += step) {
      if (dx * dx + dz * dz <= radiusM * radiusM) highest = Math.max(highest, grid.groundAtPoint(x + dx, z + dz));
    }
  }
  return highest;
}
