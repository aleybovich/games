#!/usr/bin/env node
// tools/bake-supply.mjs for a region of one's choice: it bakes js/regions/<id>/supply-roads.js, the ways the enemy's supply
// lorries drive from each ammunition dump (places.js: DUMPS) to the sites it feeds. A development tool: run it after moving a
// dump or a launch site, or after baking the map anew:  node tools/bake-supply-region.mjs donbas
// It needs the game that can hold several regions (js/model/region.js). A region without the file yet needs an empty one first.
// The way is the cheapest over the map's grid: a real road (data/lines.json) costs least, open ground more, woods and
// villages much more, water cannot be crossed except where a road does. Where it follows a road it is laid on it.
import { writeFileSync } from 'node:fs';
import { chooseOnce } from '../js/model/region.js';

const ID = process.argv[2];
chooseOnce((await import(`../js/regions/${ID}/index.js`))[ID]);        // before anything that asks which region it is
const { realMap } = await import('../tests/unit/real-map.mjs');
const { COVER } = await import('../js/model/mapdata.js');
const { CELL_X_M, CELL_Z_M, GRID_H, GRID_W, HALF_H_M, HALF_W_M } = await import('../js/model/geo.js');
const { ASSETS, DUMPS, LAUNCH_SITES } = await import('../js/model/places.js');
const { layoutCrossings } = await import('../js/model/sites.js');
const { worldOf } = await import('../js/model/world.js');

const OPEN = 2.4, WOOD = 6, BUILT = 5;        // what a metre costs, a metre of road being 1
const ROAD_M = 80;                            // a cell this near a road's middle counts as road
const SNAP_M = 130, FINE_M = 12, ROAD_LOOSE_M = 0.8, OPEN_LOOSE_M = 14, CLEAR_M = 7;
const PUSH = 25, WADE = 1000;                 // what a step through a tree or a house costs, and one through water, a clear step being 1
const STOP_SHORT_M = 260;                     // it ends this far from the middle of the site

const map = await realMap(), { roads } = map, world = worldOf(map);
const middle = cell => ({ x: (cell % GRID_W + 0.5) * CELL_X_M - HALF_W_M, z: (Math.floor(cell / GRID_W) + 0.5) * CELL_Z_M - HALF_H_M });
const cellAt = p => Math.floor((p.z + HALF_H_M) / CELL_Z_M) * GRID_W + Math.floor((p.x + HALF_W_M) / CELL_X_M);
function onRoad(x, z, most) {
  let best = most, at = null;
  for (const p of roads.piecesIn(x - most, z - most, x + most, z + most, [])) {
    if (roads.rail[p]) continue;
    const dx = roads.x1[p] - roads.x0[p], dz = roads.z1[p] - roads.z0[p];
    const t = Math.min(1, Math.max(0, ((x - roads.x0[p]) * dx + (z - roads.z0[p]) * dz) / (dx * dx + dz * dz)));
    const px = roads.x0[p] + dx * t, pz = roads.z0[p] + dz * t, d = Math.hypot(px - x, pz - z);
    if (d < best) { best = d; at = { x: px, z: pz, road: true }; }
  }
  return at;
}
const WET_AT = [-0.5, -0.25, 0, 0.25, 0.5].flatMap(i => [-0.5, -0.25, 0, 0.25, 0.5].map(j => [i, j]));      // looked at in every cell, in cells
const prices = new Float32Array(GRID_W * GRID_H);
function price(cell) {
  if (prices[cell]) return prices[cell];
  const { x, z } = middle(cell);
  let cost = OPEN + map.coverAt(COVER.trees, x, z) * WOOD + map.coverAt(COVER.built, x, z) * BUILT;
  if (onRoad(x, z, ROAD_M)) cost = 1;
  else if (WET_AT.some(([i, j]) => map.isWater(x + i * CELL_X_M, z + j * CELL_Z_M)) || !map.isOccupied(x, z)) cost = Infinity;
  return (prices[cell] = cost);
}
/** Whether the step from one cell to the next goes through water beside a road's bridge. */
function wades(a, b) {
  const p = middle(a), q = middle(b);
  if (price(a) === 1 && price(b) === 1) {
    // from road to road: only along one that crosses there, never from the road on this bank to the one on the other
    const u = onRoad(p.x, p.z, ROAD_M), v = onRoad(q.x, q.z, ROAD_M);
    return [0.1, 0.3, 0.5, 0.7, 0.9].some(t => { const x = u.x + (v.x - u.x) * t, z = u.z + (v.z - u.z) * t; return map.isWater(x, z) && !onRoad(x, z, 15); });
  }
  return [0, 0.2, 0.4, 0.6, 0.8, 1].some(t => map.isWater(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t));
}
/** The cheapest way from `start` to `end`: next(cell, visit) calls visit(neighbour, cost); least(cell): never more than the way left costs. */
function cheapest(start, end, next, least) {
  const spent = new Map([[start, 0]]), came = new Map(), heap = [[0, start]], done = new Set();
  const put = item => { let i = heap.push(item) - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { const up = (i - 1) >> 1; [heap[i], heap[up]] = [heap[up], heap[i]]; i = up; } };
  const take = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; for (let i = 0; ;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= heap[i][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } }
    return top;
  };
  while (heap.length) {
    const [, cell] = take();
    if (done.has(cell)) continue;
    done.add(cell);
    if (cell === end) break;
    next(cell, (to, step) => {
      const cost = spent.get(cell) + step;
      if (done.has(to) || !(cost < (spent.get(to) ?? Infinity))) return;
      spent.set(to, cost);
      came.set(to, cell);
      put([cost + least(to), to]);
    });
  }
  if (!done.has(end)) return null;
  const cells = [end];
  while (cells[0] !== start) cells.unshift(came.get(cells[0]));
  return cells;
}
function wayOver(from, to) {
  const goal = middle(cellAt(to));
  return cheapest(cellAt(from), cellAt(to), (cell, visit) => {
    const col = cell % GRID_W;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const near = cell + j * GRID_W + i;
      if ((i || j) && col + i >= 0 && col + i < GRID_W && near >= 0 && near < prices.length && !wades(cell, near)) visit(near, Math.hypot(i * CELL_X_M, j * CELL_Z_M) * (price(cell) + price(near)) / 2);
    }
  }, cell => { const m = middle(cell); return Math.hypot(m.x - goal.x, m.z - goal.z); });
}
/** Off the road, round single trees and houses: every stretch that is blocked is looked for again over a grid of a few metres. */
function roundThings(way) {
  const out = way.slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i].road || !blocked(out[i])) continue;
    let from = i, to = i;
    while (from > 0 && i - from < 14 && !out[from].road) from--;
    for (let clear = 0; to < out.length - 1 && clear < 10 && !out[to].road; to++) clear = blocked(out[to]) ? 0 : clear + 1;
    const a = out[from], b = out[to], S = 9, N = 4096, half = N / 2, n = Math.round((b.x - a.x) / S), m = Math.round((b.z - a.z) / S);
    const id = (u, v) => (v + half) * N + u + half, at = cell => ({ x: a.x + (cell % N - half) * S, z: a.z + (Math.floor(cell / N) - half) * S });
    const shut = new Map(), closed = cell => { if (!shut.has(cell)) { const p = at(cell); shut.set(cell, map.isWater(p.x, p.z) ? WADE : blocked(p) ? PUSH : 1); } return shut.get(cell); };
    // (looked for no farther out than the stretch is long, and a little)
    const reach = Math.hypot(n, m) + 80, within = cell => Math.hypot(cell % N - half - n / 2, Math.floor(cell / N) - half - m / 2) < reach;
    const cells = cheapest(id(0, 0), id(n, m), (cell, visit) => {
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if ((u || v) && within(cell + v * N + u)) { const near = cell + v * N + u; visit(near, Math.hypot(u, v) * closed(near)); }
    }, cell => { const p = at(cell); return Math.hypot(p.x - b.x, p.z - b.z) / S; });
    if (!cells) continue;
    const round = cells.slice(1, -1).map(cell => ({ ...at(cell), held: true }));
    out.splice(from + 1, to - from - 1, ...round);
    i = from + round.length + 1;
  }
  return out;
}
const finely = points => points.flatMap((p, i) => {
  const q = points[i + 1];
  if (!q) return [p];
  const n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / FINE_M));
  return Array.from({ length: n }, (_, k) => ({ x: p.x + (q.x - p.x) * k / n, z: p.z + (q.z - p.z) * k / n }));
});
/** Leaves out the points that lie within `loose` metres of the line between their neighbours (Douglas and Peucker). */
function thinned(points) {
  if (points.length < 3) return points;
  const a = points[0], b = points[points.length - 1], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  let worst = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], off = Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / length / (p.road ? ROAD_LOOSE_M : p.held ? 4 : OPEN_LOOSE_M);
    if (off > worst) { worst = off; at = i; }
  }
  return worst <= 1 ? [a, b] : [...thinned(points.slice(0, at + 1)).slice(0, -1), ...thinned(points.slice(at))];
}
/** Off the road, takes out what is left of the grid's steps. */
function eased(points) {
  const out = points.slice();
  for (let i = 1; i < out.length - 1; i++) {
    const a = out[i - 1], p = out[i], b = out[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (!p.held || Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / length > 5) continue;
    out.splice(i, 1);
    i = Math.max(0, i - 2);
  }
  return out;
}
const walls = [], bridges = layoutCrossings(map, ASSETS).filter(site => !site.rail);
/** The height of the bridge a point of the way is on, or nothing. */
function deckAt(x, z) {
  for (const site of bridges) {
    const dx = x - site.x, dz = z - site.z, cos = Math.cos(site.yaw), sin = Math.sin(site.yaw), s = dx * cos - dz * sin, off = dx * sin + dz * cos;
    const span = site.spans.find(one => s >= one.s0 && s <= one.s1);
    if (span && Math.abs(off) < site.halfWidth) return Math.round((site.y + span.y0 + (span.y1 - span.y0) * (s - span.s0) / (span.s1 - span.s0)) * 10) / 10;
  }
  return null;
}
/** Over a bridge the way has a point every few metres, with the height of the deck. */
const bridged = way => finely(way).map(p => ({ ...p, deck: p.road || onRoad(p.x, p.z, 4) ? deckAt(p.x, p.z) : null }))
  .filter((p, i, all) => p.deck !== null || way.some(q => q.x === p.x && q.z === p.z) || (all[i + 1] && all[i + 1].deck !== null) || (all[i - 1] && all[i - 1].deck !== null));
const blocked = p => { world.near(null, p.x, p.z, p.road ? 3 : CLEAR_M, walls, true); return walls.length > 0 || map.isWater(p.x, p.z); };

const out = [], length = way => way.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) : 0), 0);
for (const dump of DUMPS) for (const id of dump.feeds) {
  const site = LAUNCH_SITES.find(place => place.id === id);
  let way = finely(wayOver(dump, site).map(middle)).map(p => onRoad(p.x, p.z, SNAP_M) || p);
  // (laid on the road, neighbours may fall on one point)
  way = way.filter((p, i) => i === 0 || Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) > 2);
  while (way.length > 2 && Math.hypot(way[way.length - 1].x - site.x, way[way.length - 1].z - site.z) < STOP_SHORT_M) way.pop();
  way = thinned(finely(way).map(p => (onRoad(p.x, p.z, 1) ? { ...p, road: true } : p)));
  way = eased(thinned(roundThings(finely(way).map(p => (onRoad(p.x, p.z, 1) ? { ...p, road: true } : p)))));
  way = bridged(way);
  const bad = finely(way).map(p => ({ ...p, road: Boolean(onRoad(p.x, p.z, 6)) })).filter(blocked).length * FINE_M, wet = finely(way).filter(p => map.isWater(p.x, p.z)).length * FINE_M;
  const road = finely(way).filter(p => onRoad(p.x, p.z, 6)).length * FINE_M;
  console.log(`${dump.id} -> ${id}: ${(length(way) / 1000).toFixed(1)} km, ${(road / 1000).toFixed(1)} of it road, ${way.length} points, ${bad} m through trees or walls, ${wet} m of water, ${way.filter(p => p.deck !== null).length} points on bridges`);
  out.push(`  // ${dump.name} to ${site.name}\n  ${JSON.stringify(id)}: ${JSON.stringify(way.map(p => [Math.round(p.x), Math.round(p.z), ...(p.deck === null ? [] : [p.deck])]))},`);
}
writeFileSync(new URL(`../js/regions/${ID}/supply-roads.js`, import.meta.url), `// The ways of the enemy's supply lorries, from the ammunition dump to each launch site, by the site's id: points [x, z] in
// world metres, on a bridge [x, z, the deck's height]. Made by tools/bake-supply-region.mjs; do not edit. Pure data.
export const SUPPLY_ROADS = {\n${out.join('\n').replace(/"([a-z-]+)":/g, "'$1':")}\n};\n`);
