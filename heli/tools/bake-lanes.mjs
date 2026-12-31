#!/usr/bin/env node
// Bakes the ground war's lanes (js/regions/<region>/lanes.js) from the region's own map: the land, the towns and today's
// line, which are real; nothing military is in it but the places the game made up (places.js). A development tool: run it
// after baking the map anew, or after moving a place:
//   node tools/bake-lanes.mjs <region> [picture.png]
//
// How. The line on the map (aux.png) is rounded off a little. From it a field is worked out on either side: how long a walk
// it is from the line, over this ground (roads and open fields are quick, woods, marsh and houses slow). A path straight up that
// field is a way one could really advance, and two such paths never cross. So paths are laid every kilometre along the line: the columns.
// What lies equally far on neighbouring columns is a step; the line of any day joins one point on each column, so it can neither
// cross itself nor leave an island, however it moves. A lane is seven or so columns side by side. (docs/ground/REPORT.md)
//
// Village names: tools/villages/<region>.json (tools/pick-villages.py). Without that file the places have no names.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chooseOnce } from '../js/model/region.js';

const id = process.argv[2], picture = process.argv[3];
if (!id) { console.error('node tools/bake-lanes.mjs <region> [picture.png]'); process.exit(1); }
const region = (await import(`../js/regions/${id}/index.js`))[id];
chooseOnce(region);
const { realMap } = await import('../tests/unit/real-map.mjs');
const { COVER } = await import('../js/model/mapdata.js');
const { CELL_X_M, CELL_Z_M, GRID_H, GRID_W, HALF_H_M, HALF_W_M } = await import('../js/model/geo.js');
const { ASSETS, BASES, BATTERIES, DUMPS, LAUNCH_SITES, RADARS, TOWNS } = await import('../js/model/places.js');
const { LEVELS, STEP_M, STEPS, packGround, packMesh, readLanes } = await import('../js/model/ground/lanes.js');
const { writePng } = await import('./png.mjs');
const map = await realMap();

/** Where the fight ends and the held coast begins, on the line's way round: [x, z] by the map's latitude and longitude. */
const COAST_FROM = { south: [46.553, 31.503] };
const COLUMN_M = 850, LANE_COLUMNS = 7, MOST_LANES = 48;
const SMOOTH_M = 380;                         // the line on the map is rounded off by about this much
/** Tongues of either side narrower than twice this are cut off, where the line of the day has some that no lane could go through. */
const TONGUES_M = { donbas: 1300 };
const RIM_M = 1500;                           // so near the map's edge the line goes straight out
const WIDEST_M = 5000;                        // two neighbouring columns are never farther apart than this
const REACH_M = 3000;                         // over so much of the way the field forgets (its lambda): smaller follows the line's bends farther out
const NEAR_VILLAGE = 34;                      // villages farther than so many steps from today's line are left out

// ---- the line of today ------------------------------------------------------------------------------------------
const N = GRID_W * GRID_H;
/** The biggest connected piece of a 0/1 field; the rest is cleared. */
function mainPiece(field) {
  const mark = new Int32Array(N), queue = new Int32Array(N);
  let best = 0, bestSize = 0, count = 0;
  for (let s = 0; s < N; s++) {
    if (!field[s] || mark[s]) continue;
    count += 1;
    let head = 0, tail = 0;
    queue[tail++] = s; mark[s] = count;
    while (head < tail) {
      const i = queue[head++], c = i % GRID_W;
      for (const [ok, j] of [[c > 0, i - 1], [c < GRID_W - 1, i + 1], [i >= GRID_W, i - GRID_W], [i < N - GRID_W, i + GRID_W]]) {
        if (ok && field[j] && !mark[j]) { mark[j] = count; queue[tail++] = j; }
      }
    }
    if (tail > bestSize) { bestSize = tail; best = count; }
  }
  return field.map((value, i) => (value && mark[i] === best ? 1 : 0));
}
/** A gaussian blur, its width in metres. The edge of the map repeats. */
function blur(field, w, h, sx, sz) {
  const pass = (from, n, lines, step, jump, sigma) => {
    const r = Math.ceil(sigma * 3), weight = [], out = new Float32Array(from.length);
    let sum = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-k * k / (2 * sigma * sigma || 1e-9)); weight.push(v); sum += v; }
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) {
      let total = 0;
      for (let k = -r; k <= r; k++) total += weight[k + r] * from[l * jump + Math.min(n - 1, Math.max(0, i + k)) * step];
      out[l * jump + i * step] = total / sum;
    }
    return out;
  };
  return pass(pass(field, w, h, 1, w, sx), h, w, w, 1, sz);
}
const held8 = map.layers[COVER.occupied], water8 = map.layers[COVER.water];
let held = mainPiece(Uint8Array.from(held8, v => (v > 127 ? 1 : 0)));
held = mainPiece(held.map(v => 1 - v)).map(v => 1 - v);      // (pockets inside their ground go to them)
/** Metres from every cell to the nearest one of the field, near enough (a chamfer of two passes). */
function farFrom(field) {
  const out = Float32Array.from(field, v => (v ? 0 : 1e9)), slant = Math.hypot(CELL_X_M, CELL_Z_M);
  const look = (i, c, r, dc, dr, m) => { const c1 = c + dc, r1 = r + dr; if (c1 >= 0 && c1 < GRID_W && r1 >= 0 && r1 < GRID_H) out[i] = Math.min(out[i], out[r1 * GRID_W + c1] + m); };
  for (const go of [-1, 1]) for (let n = 0; n < N; n++) {
    const i = go < 0 ? n : N - 1 - n, c = i % GRID_W, r = (i - c) / GRID_W;
    look(i, c, r, go, 0, CELL_X_M); look(i, c, r, 0, go, CELL_Z_M); look(i, c, r, go, go, slant); look(i, c, r, -go, go, slant);
  }
  return out;
}
const invert = field => field.map(v => 1 - v), shrunk = (field, m) => Uint8Array.from(farFrom(invert(field)), v => (v > m ? 1 : 0)), grown = (field, m) => Uint8Array.from(farFrom(field), v => (v <= m ? 1 : 0));
if (TONGUES_M[id]) {
  const m = TONGUES_M[id];
  held = mainPiece(grown(shrunk(held, m), m));
  held = invert(mainPiece(invert(shrunk(grown(held, m), m))));
}
const soft = blur(Float32Array.from(held), GRID_W, GRID_H, SMOOTH_M / CELL_X_M, SMOOTH_M / CELL_Z_M);
const cellX = c => (c + 0.5) * CELL_X_M - HALF_W_M, cellZ = r => (r + 0.5) * CELL_Z_M - HALF_H_M;

/** The contour of a field at a half, as polylines in metres. */
function contour(field, w, h, x, z) {
  const links = new Map(), at = (c, r) => field[r * w + c] - 0.5;
  const put = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) { if (!links.has(p.key)) links.set(p.key, { p, to: [] }); links.get(p.key).to.push(q.key); } };
  const cut = (c0, r0, c1, r1) => {
    const a = at(c0, r0), b = at(c1, r1), t = a / (a - b);
    return { key: `${c0},${r0},${c1},${r1}`, x: x(c0) + (x(c1) - x(c0)) * t, z: z(r0) + (z(r1) - z(r0)) * t };
  };
  for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
    const bits = (at(c, r) > 0) | (at(c + 1, r) > 0) << 1 | (at(c + 1, r + 1) > 0) << 2 | (at(c, r + 1) > 0) << 3;
    if (!bits || bits === 15) continue;
    const top = () => cut(c, r, c + 1, r), right = () => cut(c + 1, r, c + 1, r + 1), low = () => cut(c, r + 1, c + 1, r + 1), left = () => cut(c, r, c, r + 1);
    if ((bits & 1) !== (bits >> 1 & 1) && (bits & 1) !== (bits >> 3 & 1) && (bits >> 2 & 1) === (bits & 1)) { put(left(), top()); put(right(), low()); continue; }
    const ends = [];
    if ((bits & 1) !== (bits >> 1 & 1)) ends.push(top());
    if ((bits >> 1 & 1) !== (bits >> 2 & 1)) ends.push(right());
    if ((bits >> 2 & 1) !== (bits >> 3 & 1)) ends.push(low());
    if ((bits >> 3 & 1) !== (bits & 1)) ends.push(left());
    put(ends[0], ends[1]);
  }
  const lines = [], seen = new Set();
  const walk = start => {
    const line = [];
    for (let key = start; key;) {
      seen.add(key);
      const node = links.get(key);
      line.push([node.p.x, node.p.z]);
      key = node.to.find(next => !seen.has(next));
    }
    lines.push(line);
  };
  for (const [key, node] of links) if (node.to.length === 1 && !seen.has(key)) walk(key);
  for (const key of links.keys()) if (!seen.has(key)) walk(key);
  return lines;
}
const lengthOf = line => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
let line = contour(soft, GRID_W, GRID_H, cellX, cellZ).sort((a, b) => lengthOf(b) - lengthOf(a))[0];
// (the contour ends half a cell short of the map's edge)
const toEdge = p => { const dx = HALF_W_M - Math.abs(p[0]), dz = HALF_H_M - Math.abs(p[1]); return dx < dz ? [Math.sign(p[0]) * HALF_W_M, p[1]] : [p[0], Math.sign(p[1]) * HALF_H_M]; };
// (and is taken straight out where it runs along the edge for its last stretch: nobody could go round it there)
const rimOf = p => Math.min(HALF_W_M - Math.abs(p[0]), HALF_H_M - Math.abs(p[1]));
for (const turn of [0, 1]) {
  line.reverse();
  let cutAt = 0;
  for (let i = 0; i < line.length && rimOf(line[i]) < 6000; i++) if (rimOf(line[i]) < RIM_M) cutAt = i;
  line = line.slice(cutAt);
}
line = [toEdge(line[0]), ...line, toEdge(line[line.length - 1])];
const alongOf = points => { const out = [0]; for (let i = 1; i < points.length; i++) out.push(out[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])); return out; };
let along = alongOf(line), frontM = along[along.length - 1];
let coast = null;
if (COAST_FROM[id]) {
  const { place } = await import('../js/model/geo.js'), tip = place(...COAST_FROM[id]);
  const nearest = () => line.reduce((best, p, i) => (Math.hypot(p[0] - tip.x, p[1] - tip.z) < Math.hypot(line[best][0] - tip.x, line[best][1] - tip.z) ? i : best), 0);
  // the front comes first, the coast after it
  if (line[0][1] > line[line.length - 1][1]) line.reverse();
  along = alongOf(line);
  const k = nearest();
  frontM = along[k];
  coast = line.slice(k);
}
console.log(`${id}: the line is ${(along[along.length - 1] / 1000).toFixed(0)} km, the front ${(frontM / 1000).toFixed(0)} km`);
function pointAt(s) {
  let i = 1;
  while (i < along.length - 1 && along[i] < s) i += 1;
  const t = Math.min(1, Math.max(0, (s - along[i - 1]) / (along[i] - along[i - 1] || 1)));
  return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
}

// ---- the field: how long a walk from the line -------------------------------------------------------------------
const W = GRID_W / 2, H = GRID_H / 2, DX = CELL_X_M * 2, DZ = CELL_Z_M * 2, n = W * H;
const halfX = c => (c + 0.5) * DX - HALF_W_M, halfZ = r => (r + 0.5) * DZ - HALF_H_M;
const shrink = layer => { const out = new Float32Array(n); for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const i = r * 2 * GRID_W + c * 2; out[r * W + c] = (layer[i] + layer[i + 1] + layer[i + GRID_W] + layer[i + GRID_W + 1]) / 4; } return out; };
const g = shrink(soft), cover = {};
for (const name of ['water', 'trees', 'built', 'wetland', 'road']) cover[name] = shrink(map.layers[COVER[name]]).map(v => v / 255);
let pace = new Float32Array(n);
for (let i = 0; i < n; i++) pace[i] = 1 + 0.45 * cover.road[i] - 0.3 * cover.trees[i] - 0.3 * cover.wetland[i] - 0.2 * cover.built[i] - 0.2 * cover.water[i];
pace = blur(pace, W, H, 700 / DX, 700 / DZ);

// which stretch of the line is nearest: beyond the end of the front the field knows no line
const posts = [];
for (let s = 0; s < along[along.length - 1]; s += 400) posts.push([...pointAt(s), s <= frontM]);
function facesFront(x, z) {
  if (!coast) return true;
  let best = Infinity, front = true;
  for (const post of posts) { const d = (post[0] - x) ** 2 + (post[1] - z) ** 2; if (d < best) { best = d; front = post[2]; } }
  return front;
}
const inside = new Uint8Array(n);              // 0: not in the field, 1: theirs, 2: ours
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const i = r * W + c; inside[i] = g[i] > 0.5 ? 1 : facesFront(halfX(c), halfZ(r)) ? 2 : 0; }
const value = new Float64Array(n), links = [[1, 0, 1 / DX ** 2], [-1, 0, 1 / DX ** 2], [0, 1, 1 / DZ ** 2], [0, -1, 1 / DZ ** 2]];
const rows = [];
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
  const i = r * W + c;
  if (!inside[i]) continue;
  let sum = 1 / (REACH_M * pace[i]) ** 2, fixed = 0;
  const to = [];
  for (const [dc, dr, w] of links) {
    const c1 = c + dc, r1 = r + dr, j = r1 * W + c1;
    if (c1 < 0 || c1 >= W || r1 < 0 || r1 >= H) continue;
    if (inside[j] === inside[i]) { to.push(j, w); sum += w; continue; }
    if (!inside[j]) continue;
    // the line lies between the two: it is there that the walk begins
    const t = Math.max(0.12, (g[i] - 0.5) / (g[i] - g[j])), x = halfX(c) + dc * DX * t, z = halfZ(r) + dr * DZ * t;
    if (coast && !facesFront(x, z)) continue;
    fixed += w / t; sum += w / t;
  }
  rows.push({ i, to, sum, fixed });
}
for (let pass = 0, change = 1; pass < 3000 && change > 1e-8; pass++) {
  change = 0;
  for (const row of rows) {
    const { to } = row;
    let sum = row.fixed;
    for (let m = 0; m < to.length; m += 2) sum += value[to[m]] * to[m + 1];
    const next = value[row.i] + 1.9 * (sum / row.sum - value[row.i]);
    change = Math.max(change, Math.abs(next - value[row.i]));
    value[row.i] = next;
  }
}
/** Metres of walk over good ground: + on our side, - on theirs. */
let walk = new Float64Array(n);
for (let i = 0; i < n; i++) walk[i] = inside[i] ? -REACH_M * Math.log(Math.max(1e-12, value[i])) * (inside[i] === 2 ? 1 : -1) : NaN;
for (let pass = 0; pass < 40; pass++) {           // outside the field it goes on level, for the edges' sake
  const next = walk.slice();
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c;
    if (!Number.isNaN(walk[i])) continue;
    let sum = 0, k = 0;
    for (const [dc, dr] of links) { const c1 = c + dc, r1 = r + dr; if (c1 >= 0 && c1 < W && r1 >= 0 && r1 < H && !Number.isNaN(walk[r1 * W + c1])) { sum += walk[r1 * W + c1]; k += 1; } }
    if (k) next[i] = sum / k;
  }
  walk = next;
}
for (let i = 0; i < n; i++) if (Number.isNaN(walk[i])) walk[i] = 0;
function walkAt(x, z) {
  const fc = Math.min(W - 1.001, Math.max(0, (x + HALF_W_M) / DX - 0.5)), fr = Math.min(H - 1.001, Math.max(0, (z + HALF_H_M) / DZ - 0.5));
  const c = Math.floor(fc), r = Math.floor(fr), tc = fc - c, tr = fr - r, i = r * W + c;
  return (walk[i] * (1 - tc) + walk[i + 1] * tc) * (1 - tr) + (walk[i + W] * (1 - tc) + walk[i + W + 1] * tc) * tr;
}

// ---- the columns ------------------------------------------------------------------------------------------------
const clampX = x => Math.min(HALF_W_M, Math.max(-HALF_W_M, x)), clampZ = z => Math.min(HALF_H_M, Math.max(-HALF_H_M, z));
/** The way straight up (or down) the field from a point of the line: where it is at each level. Ends early where there is no farther. */
function climb(from, normal, sign) {
  const out = [], goals = (sign > 0 ? LEVELS.filter(k => k > 0) : LEVELS.filter(k => k < 0).reverse()).map(k => k * STEP_M);
  let [x, z] = from, now = 0;
  const E = 240, H_M = 90, OUT_M = 1000;
  const slope = (px, pz) => {
    const gx = (walkAt(px + E, pz) - walkAt(px - E, pz)) / (Math.min(HALF_W_M, px + E) - Math.max(-HALF_W_M, px - E));
    const gz = (walkAt(px, pz + E) - walkAt(px, pz - E)) / (Math.min(HALF_H_M, pz + E) - Math.max(-HALF_H_M, pz - E));
    const l = Math.hypot(gx, gz);
    return l < 0.015 ? null : [gx / l * sign, gz / l * sign];
  };
  for (let i = 0; i < 900 && goals.length; i++) {
    const a = slope(x, z);
    let b = a && slope(clampX(x + a[0] * H_M / 2), clampZ(z + a[1] * H_M / 2));
    // (in a sharp bend of the line the field is flat at first: there it sets out square to the line)
    const early = Math.max(0, 1 - i * H_M / OUT_M);
    if (early > 0) { const [gx, gz] = b || [0, 0], nx = normal[0] * sign * early + gx * (1 - early), nz = normal[1] * sign * early + gz * (1 - early), l = Math.hypot(nx, nz) || 1; b = [nx / l, nz / l]; }
    if (!b) break;
    const x1 = clampX(x + b[0] * H_M), z1 = clampZ(z + b[1] * H_M);
    // (a cell the line cuts through can read far too much: no step is shorter than half of what it should be)
    const next = sign * Math.min(walkAt(x1, z1) * sign, (i + 1) * H_M * 2);
    if (early <= 0 && (next - now) * sign <= 0.2) break;
    while (goals.length && (goals[0] - next) * sign <= 0) {
      const t = (goals[0] - now) / (next - now);
      out.push([x + (x1 - x) * t, z + (z1 - z) * t]);
      goals.shift();
    }
    x = x1; z = z1; now = next;
  }
  return out;
}
const columnsN = Math.min(MOST_LANES * LANE_COLUMNS, Math.round(frontM / COLUMN_M / LANE_COLUMNS) * LANE_COLUMNS) + 1;
const columns = [], ZERO = LEVELS.indexOf(0);
for (let c = 0; c < columnsN; c++) {
  const s = frontM * c / (columnsN - 1), start = pointAt(s), a = pointAt(Math.max(0, s - 900)), b = pointAt(Math.min(frontM, s + 900));
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, out = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  // (which of the two sides of the line is ours)
  const ours = walkAt(start[0] + out[0] * 700, start[1] + out[1] * 700) > walkAt(start[0] - out[0] * 700, start[1] - out[1] * 700) ? 1 : -1, normal = out.map(v => v * ours);
  const down = climb(start, normal, -1), up = climb(start, normal, 1);
  // (one that turned round and round on a spot has gone nowhere)
  for (const [way, sign] of [[down, -1], [up, 1]]) {
    const stuck = way.findIndex((p, k) => Math.hypot(p[0] - start[0], p[1] - start[1]) < 0.35 * STEP_M * Math.abs(LEVELS[ZERO + sign * (k + 1)]) && k < 3);
    if (stuck >= 0) way.length = stuck;
  }
  const lo = ZERO - down.length, hi = ZERO + up.length, points = [...down.reverse(), start, ...up];
  while (points.length < hi + 1 && points.length) points.push(points[points.length - 1]);
  columns.push({ points: LEVELS.map((level, k) => points[Math.min(points.length - 1, Math.max(0, k - lo))]), lo, hi });
}
// the first and the last column run along the map's edge, so that the line always ends on it
for (const c of coast ? [0] : [0, columnsN - 1]) columns[c].points = columns[c].points.map(toEdge);
// a way that ran dry in a narrow tongue of the line is laid between its neighbours' that did not
for (let k = 0; k < LEVELS.length; k++) for (let c = 0; c < columnsN; c++) {
  const dead = one => k < one.lo || k > one.hi;
  if (!dead(columns[c])) continue;
  let a = c, b = c;
  while (a >= 0 && dead(columns[a])) a -= 1;
  while (b < columnsN && dead(columns[b])) b += 1;
  if (a < 0 || b >= columnsN || b - a > 26) continue;
  const p = columns[a].points[k], q = columns[b].points[k], t = (c - a) / (b - a);
  (columns[c].fill ||= []).push([k, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]]);
}
for (const one of columns) for (const [k, p] of one.fill || []) one.points[k] = p;
for (const one of columns) if (one.fill) {
  const has = new Set(one.fill.map(([k]) => k));
  while (one.lo > 0 && has.has(one.lo - 1)) one.lo -= 1;
  while (one.hi < LEVELS.length - 1 && has.has(one.hi + 1)) one.hi += 1;
}
// Neighbouring columns are evened out: a point moves toward the middle of its two neighbours on the same level as long as no
// field between columns and levels turns over or grows thinner than it was. (Today's line stays where it is.)
const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
let way = 0;
for (let c = 0; c + 1 < columnsN; c++) way += Math.sign(area(columns[c].points[ZERO], columns[c + 1].points[ZERO], columns[c].points[ZERO + 1]));
way = Math.sign(way);
/** How good the field between two columns and two levels is: its thinnest corner, as a sine; under 0 it is turned over. */
function fieldAt(c, k) {
  const p = columns[c].points[k], q = columns[c + 1].points[k], r = columns[c + 1].points[k + 1], s = columns[c].points[k + 1];
  let least = 1;
  for (const [u, v, w] of [[p, q, s], [q, r, p], [r, s, q], [s, p, r]]) {
    const l = Math.hypot(v[0] - u[0], v[1] - u[1]) * Math.hypot(w[0] - u[0], w[1] - u[1]);
    least = Math.min(least, area(u, v, w) * way / Math.max(l, 10000));
  }
  return least;
}
const GOOD = 0.25;
/** How good the four fields round a point are together: each counts no more than good, so that none is spoilt to better another. */
const roundIt = (c, k) => {
  let sum = 0;
  for (const c1 of [c - 1, c]) for (const k1 of [k - 1, k]) if (c1 >= 0 && c1 + 1 < columnsN && k1 >= 0 && k1 + 1 < LEVELS.length) { const good = fieldAt(c1, k1); sum += good < 0 ? good * 4 : Math.min(good, GOOD); }
  // (and a step that has no length is as bad as one turned over)
  for (const k1 of [k - 1, k]) if (k1 >= 0 && k1 + 1 < LEVELS.length) {
    const p = columns[c].points[k1], q = columns[c].points[k1 + 1];
    sum -= 6 * Math.max(0, 1 - Math.hypot(p[0] - q[0], p[1] - q[1]) / (0.45 * STEP_M * (LEVELS[k1 + 1] - LEVELS[k1])));
  }
  for (const c1 of [c - 1, c]) if (c1 >= 0 && c1 + 1 < columnsN) {
    const p = columns[c1].points[k], q = columns[c1 + 1].points[k];
    sum -= 3 * Math.max(0, 1 - Math.hypot(p[0] - q[0], p[1] - q[1]) / 90);
  }
  return sum;
};
for (let pass = 0; pass < 160; pass++) for (let k = 0; k < LEVELS.length; k++) {
  if (k === ZERO) continue;
  for (let c = 1; c + 1 < columnsN; c++) {
    const own = columns[c], a = columns[c - 1], b = columns[c + 1];
    if ([own, a, b].some(one => k < one.lo || k > one.hi)) continue;
    const was = own.points[k], before = roundIt(c, k);
    const share = 0.25, mid = [(a.points[k][0] + b.points[k][0]) / 2, (a.points[k][1] + b.points[k][1]) / 2];
    own.points[k] = [was[0] + (mid[0] - was[0]) * share, was[1] + (mid[1] - was[1]) * share];
    if (roundIt(c, k) < before - 1e-9) own.points[k] = was;
  }
}
// what is still turned over near the line is tried a little to every side
for (let pass = 0; pass < 60; pass++) for (let k = 0; k < LEVELS.length; k++) for (let c = 1; c + 1 < columnsN; c++) {
  const own = columns[c];
  if (k === ZERO || k < own.lo || k > own.hi || ![[c - 1, k - 1], [c, k - 1], [c - 1, k], [c, k]].some(([c1, k1]) => c1 >= 0 && c1 + 1 < columnsN && k1 >= 0 && k1 + 1 < LEVELS.length && fieldAt(c1, k1) < 0.08)) continue;
  const was = own.points[k], ways = 8;
  let best = roundIt(c, k), at = was;
  for (let w = 0; w < ways; w++) for (const m of [60, 200, 500, 1200]) {
    own.points[k] = [clampX(was[0] + Math.cos(w / ways * 2 * Math.PI) * m), clampZ(was[1] + Math.sin(w / ways * 2 * Math.PI) * m)];
    const now = roundIt(c, k);
    if (now > best + 1e-6) { best = now; at = own.points[k]; }
  }
  own.points[k] = at;
}
// where they still run together, turn over or come far apart, the lane ends
for (const one of columns) one.points = one.points.map(p => p.map(v => Math.round(v / 10) * 10));
const wide = (c, k) => Math.hypot(columns[c].points[k][0] - columns[c + 1].points[k][0], columns[c].points[k][1] - columns[c + 1].points[k][1]) > WIDEST_M;
const bad = (c, k) => fieldAt(c, k) < 0.01 || wide(c, k) || wide(c, k + 1);
for (let c = 0; c + 1 < columnsN; c++) for (const side of [columns[c], columns[c + 1]]) {
  for (let k = ZERO; k < Math.min(side.hi, LEVELS.length - 1); k++) if (bad(c, k)) side.hi = k;
  for (let k = ZERO - 1; k >= Math.max(0, side.lo); k--) if (bad(c, k)) side.lo = k + 1;
}

// on a spit no lane goes on where it would be over the sea: the line must never meet the coast it ends on
if (coast) {
  const dry = (x, z) => soft[Math.min(GRID_H - 1, Math.max(0, Math.floor((z + HALF_H_M) / CELL_Z_M))) * GRID_W + Math.min(GRID_W - 1, Math.max(0, Math.floor((x + HALF_W_M) / CELL_X_M)))] > 0.5;
  for (let c = 0; c + 2 < columnsN; c++) for (const side of [columns[c], columns[c + 1]]) for (let k = ZERO - 1; k >= side.lo; k--) {
    const [p, q, r, s] = [columns[c].points[k], columns[c + 1].points[k], columns[c + 1].points[k + 1], columns[c].points[k + 1]];
    let wet = false;
    for (let u = 0; u <= 1; u += 0.2) for (let v = 0; v <= (k === ZERO - 1 ? 0.6 : 1); v += 0.2) wet ||= !dry(...[0, 1].map(a => (p[a] * (1 - u) + q[a] * u) * (1 - v) + (s[a] * (1 - u) + r[a] * u) * v));
    if (wet) side.lo = k + 1;
  }
}

// ---- the lanes and their ground ---------------------------------------------------------------------------------
const lanesN = (columnsN - 1) / LANE_COLUMNS, ends = [];
for (let l = 0; l < lanesN; l++) {
  const own = columns.slice(l * LANE_COLUMNS, (l + 1) * LANE_COLUMNS + 1);
  ends.push([LEVELS[Math.max(...own.map(one => one.lo))], LEVELS[Math.min(...own.map(one => one.hi))]]);
}
const data = { v: 1, id, worldWM: region.worldWM, worldHM: region.worldHM, gridW: GRID_W, gridH: GRID_H, laneColumns: LANE_COLUMNS, theirs: way > 0 ? 1 : -1,
  mesh: packMesh(columns.map(one => one.points)), ends, ground: [], coast: [], villages: [], sites: [] };
if (coast) {
  // thinned, but never by more than 60 m
  const thin = points => {
    if (points.length < 3) return points;
    const [a, b] = [points[0], points[points.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let worst = 0, at = 0;
    points.forEach((p, i) => { const d = Math.abs(area(a, b, p)) / l; if (i && i < points.length - 1 && d > worst) { worst = d; at = i; } });
    return worst < 60 ? [a, b] : [...thin(points.slice(0, at + 1)).slice(0, -1), ...thin(points.slice(at))];
  };
  data.coast = thin(coast).map(p => p.map(v => Math.round(v / 10) * 10));
}
const lanes = readLanes(data);                    // (read as the game reads it, so that ground and mesh cannot disagree)
const share = (layer, x, z) => map.coverAt(layer, x, z), point = [0, 0];
const heightRound = blur(map.h, GRID_W, GRID_H, 1800 / CELL_X_M, 1800 / CELL_Z_M);
const roundAt = (x, z) => heightRound[Math.min(GRID_H - 1, Math.max(0, Math.floor((z + HALF_H_M) / CELL_Z_M))) * GRID_W + Math.min(GRID_W - 1, Math.max(0, Math.floor((x + HALF_W_M) / CELL_X_M)))];
for (let l = 0; l < lanesN; l++) {
  const steps = [];
  for (let k = -STEPS; k < STEPS; k++) {
    let water = 0, crossings = 0, wood = 0, built = 0, road = 0, height = 0, count = 0, ways = 0;
    for (let c = l * LANE_COLUMNS; c <= (l + 1) * LANE_COLUMNS; c += 0.5) {
      let wet = false, met = false;
      ways += 1;
      for (let t = 0; t < 1; t += 1 / 6) {
        lanes.pointAt(c, k + t, point);
        const [x, z] = point, w = share(COVER.water, x, z) > 0.45;
        if (w && !wet) met = true;
        wet = w;
        water += w ? 1 : 0;
        wood += share(COVER.trees, x, z) + share(COVER.wetland, x, z) * 0.6;
        built += share(COVER.built, x, z);
        road += share(COVER.road, x, z);
        height += map.heightAt(x, z) - roundAt(x, z);
        count += 1;
      }
      if (met) crossings += 1;
    }
    steps.push({ water: water / count, crossing: crossings / ways, wood: wood / count, built: built / count, road: road / count, height: height / count });
  }
  data.ground.push(packGround(steps));
}

// ---- villages and sites -----------------------------------------------------------------------------------------
const names = new URL(`./villages/${id}.json`, import.meta.url);
const known = existsSync(names) ? JSON.parse(readFileSync(names, 'utf8')) : TOWNS.map(town => [town.name, Math.round(town.x), Math.round(town.z), town.size + 1]);
for (const [name, x, z, size] of known) {
  if (size < 2) continue;                       // (a hamlet is not news)
  const at = lanes.locate(x, z);
  // one that lies right on the line is a hair to the side of it that the map says
  if (!at || Math.abs(at.step) > NEAR_VILLAGE) continue;
  // the game's own spelling, where its map has a label
  const label = TOWNS.find(town => Math.hypot(town.x - x, town.z - z) < 2500 && town.name.slice(0, 3) === name.slice(0, 3));
  data.villages.push([label ? label.name : name, x, z, size, Math.round(at.column * 10) / 10, Math.round(at.step * 10) / 10]);
}
const site = (kind, list) => list.forEach(one => data.sites.push({ id: one.id, kind, x: Math.round(one.x), z: Math.round(one.z) }));
site('dump', DUMPS); site('launch', LAUNCH_SITES); site('radar', RADARS); site('guns', BATTERIES);
for (const base of BASES) site(base.kind === 'farp' ? (base.id.startsWith('point-') ? 'point' : 'farp') : 'airbase', [base]);
for (const asset of ASSETS) site(asset.kind, [asset]);

const text = `// The lanes of the ground war (js/model/ground/): the ways across the line of ${region.label}, the ground on them, the villages and the
// places that count. Made by tools/bake-lanes.mjs from the region's own map; do not edit. Villages: (c) OpenStreetMap contributors. Pure data.
export const LANES = {
  v: 1, id: '${id}', worldWM: ${data.worldWM}, worldHM: ${data.worldHM}, gridW: ${GRID_W}, gridH: ${GRID_H}, laneColumns: ${LANE_COLUMNS}, theirs: ${data.theirs},
  // the first and the last step of each lane
  ends: ${JSON.stringify(data.ends)},
  // where each column is at each level: ground/lanes.js, packMesh
  mesh: [\n${data.mesh.map(row => `    '${row}',`).join('\n')}\n  ],
  // what lies on each step of each lane: ground/lanes.js, packGround
  ground: [\n${data.ground.map(row => `    '${row}',`).join('\n')}\n  ],
  // the rest of the line, where it is only the coast they hold
  coast: ${JSON.stringify(data.coast)},
  // [name, x, z, size (4 city, 3 town, 2 village), column, step]
  villages: [\n${data.villages.map(row => '    ' + JSON.stringify(row).replaceAll('"', "'") + ',').join('\n')}\n  ],
  sites: [\n${data.sites.map(one => `    { id: '${one.id}', kind: '${one.kind}', x: ${one.x}, z: ${one.z} },`).join('\n')}\n  ],
};
`;
writeFileSync(new URL(`../js/regions/${id}/lanes.js`, import.meta.url), text);

// ---- what came of it --------------------------------------------------------------------------------------------
const drawn = columns.map(one => one.points[ZERO]);
let off = 0, offMost = 0, offN = 0;
for (let s = 0; s < frontM; s += 100) {
  const p = pointAt(s);
  let best = Infinity;
  for (let i = 1; i < drawn.length; i++) {
    const [a, b] = [drawn[i - 1], drawn[i]], l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2));
    best = Math.min(best, Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]));
  }
  off += best; offN += 1; offMost = Math.max(offMost, best);
}
const stepsM = lanes.stepM.flat().filter(v => v > 0).sort((a, b) => a - b), share10 = q => Math.round(stepsM[Math.floor(q * (stepsM.length - 1))]);
console.log(`${lanesN} lanes of ${(frontM / lanesN / 1000).toFixed(1)} km, ${columnsN} columns, ${data.villages.length} villages, ${(text.length / 1024).toFixed(1)} KB`);
console.log(`the line drawn is ${Math.round(off / offN)} m off the map's on average, ${Math.round(offMost)} m at most`);
console.log(`steps: ${share10(0)} m at least, ${share10(0.1)} / ${share10(0.5)} / ${share10(0.9)} m (a tenth, half, nine tenths), ${share10(1)} m at most`);
console.log(`lanes end after (steps, theirs then ours): ${data.ends.map(one => one.join('/')).join(' ')}`);
if (picture) {
  const rgb = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    const base = held8[i] > 127 ? [240, 215, 205] : [228, 228, 224], t = map.layers[COVER.trees][i] / 255, b = map.layers[COVER.built][i] / 255;
    const color = water8[i] > 127 ? [130, 170, 220] : base.map((v, k) => v * (1 - 0.35 * t) + [120, 170, 100][k] * 0.35 * t - 90 * b - (map.layers[COVER.road][i] > 128 ? 40 : 0));
    rgb.set(color, i * 3);
  }
  const dot = (x, z, color) => { const c = Math.floor((x + HALF_W_M) / CELL_X_M), r = Math.floor((z + HALF_H_M) / CELL_Z_M); if (c >= 0 && c < GRID_W && r >= 0 && r < GRID_H) rgb.set(color, (r * GRID_W + c) * 3); };
  const stroke = (a, b, color) => { const l = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]) / 60); for (let i = 0; i <= l; i++) dot(a[0] + (b[0] - a[0]) * i / l, a[1] + (b[1] - a[1]) * i / l, color); };
  columns.forEach((one, c) => { const l = Math.min(lanesN - 1, Math.floor(c / LANE_COLUMNS)), lead = c % LANE_COLUMNS === 0; for (let k = 1; k < LEVELS.length; k++) if (LEVELS[k - 1] >= ends[l][0] && LEVELS[k] <= ends[l][1]) stroke(one.points[k - 1], one.points[k], lead ? [60, 60, 200] : [170, 170, 235]); });
  for (let k = 0; k < LEVELS.length; k++) for (let c = 1; c < columnsN; c++) { const l = Math.floor((c - 1) / LANE_COLUMNS); if (LEVELS[k] >= ends[l][0] && LEVELS[k] <= ends[l][1]) stroke(columns[c - 1].points[k], columns[c].points[k], k === ZERO ? [220, 0, 0] : [190, 150, 190]); }
  for (let i = 1; i < data.coast.length; i++) stroke(data.coast[i - 1], data.coast[i], [220, 120, 0]);
  writePng(picture, GRID_W, GRID_H, rgb);
}
