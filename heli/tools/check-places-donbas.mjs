#!/usr/bin/env node
// Checks the hand-placed things of the Donbas region (js/regions/donbas/places.js and guards.js) on its baked map
// (data/donbas): that everything of ours and of theirs stands on level, dry, open ground on its own side, clear of houses and
// roads, that lorries can get from the dumps to the launch sites, and that all the distances are those the game is made for. A development tool: run it after moving
// anything or after baking the map anew:  node tools/check-places-donbas.mjs [-v]
// The rules are those of tools/check-places-kharkiv.mjs; new here is that every part of the front has a rearm point near it, and
// that the front runs through the land, so that no place may stand on the wrong side of a bend.
// It has the region's own box, so it does not ask js/model/geo.js; heights and shares are read between the cells just as
// js/model/mapdata.js reads them. It prints every fault, and ends with 1 if there is one.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readPng } from '../tests/unit/map-pictures.mjs';
import { createTownData } from '../js/model/osm-data.js';

// the box and the grid: tools/bake-map-donbas.py
const BOX = { lon0: 34.9, lon1: 38.2, lat0: 47.55, lat1: 49.05 }, W = 244372, H = 166747, GW = 2048, GH = 1024, STEPS = 128;
const CELL_X = W / GW, CELL_Z = H / GH;
export const toXZ = ([lat, lon]) => ({ x: (lon - (BOX.lon0 + BOX.lon1) / 2) / (BOX.lon1 - BOX.lon0) * W, z: -(lat - (BOX.lat0 + BOX.lat1) / 2) / (BOX.lat1 - BOX.lat0) * H });
export const toLatLon = (x, z) => [(BOX.lat0 + BOX.lat1) / 2 - z / H * (BOX.lat1 - BOX.lat0), (BOX.lon0 + BOX.lon1) / 2 + x / W * (BOX.lon1 - BOX.lon0)];

// ---- the rules
export const RULE = {
  LEVEL_M: 250, SLOPE: 0.04,                    // the ground round a place: under 4 percent everywhere this near
  UNIT_LEVEL_M: 60,                             // and round each thing that belongs to it
  HOUSE_M: 150, MAIN_ROAD_M: 40, STREET_M: 20, TREES: 0.3, WET_M: 60,
  FARP_KM: [12, 30], POINT_KM: [6, 9], SITE_KM: [9, 55], BATTERY_REACH_KM: 20,
  ASSET_KM: [25, 110], ASSETS_LEAST: 2,         // how far a drone goes: config.js WORLD.LEAST_KM, MOST_KM
  KM_OFF: 1.5,                                  // `km` in the data is this close to what the map says
  APART_M: 300,                                 // a guard from a pad, and guards from each other
  ENEMY_APART_KM: 3, BASES_APART_KM: 8, EDGE_KM: 2, BRIDGE_M: 400, FRONT_TO_POINT_KM: 35,
};
const KINDS = { launcher: 1, depot: 1, manpads: 1, zu23: 1, strela: 1, tor: 1, pantsir: 1, radar: 1, artillery: 1 };

/** The baked map: heightAt, share(layer, x, z), wet, theirs, house(x, z, reach), road(x, z, reach), line(x, z). */
export function loadLand() {
  const at = name => new URL('../data/donbas/' + name, import.meta.url);
  const pic = name => readPng(at(name + '.png'));
  const height = pic('height'), c1 = pic('cover1'), aux = pic('aux'), n = GW * GH;
  const h = new Float32Array(n), water = new Uint8Array(n), trees = new Uint8Array(n), ru = new Uint8Array(n);
  for (let i = 0; i < n; i++) { h[i] = (height[i * 4] * 256 + height[i * 4 + 1]) / STEPS - 32; water[i] = c1[i * 4]; trees[i] = c1[i * 4 + 1]; ru[i] = aux[i * 4 + 2]; }
  const between = (field, x, z) => {
    const fx = Math.min(GW - 1, Math.max(0, (x / W + 0.5) * GW - 0.5)), fz = Math.min(GH - 1, Math.max(0, (z / H + 0.5) * GH - 0.5));
    const i = Math.floor(fx), j = Math.floor(fz), i1 = Math.min(GW - 1, i + 1), j1 = Math.min(GH - 1, j + 1), tx = fx - i, tz = fz - j;
    return (field[j * GW + i] * (1 - tx) + field[j * GW + i1] * tx) * (1 - tz) + (field[j1 * GW + i] * (1 - tx) + field[j1 * GW + i1] * tx) * tz;
  };
  const heightAt = (x, z) => between(h, x, z), wet = (x, z) => between(water, x, z) > 127.5, wood = (x, z) => between(trees, x, z) / 255;
  const theirs = (x, z) => between(ru, x, z) > 127.5;

  const file = readFileSync(at('towns.bin')), towns = createTownData(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), T = towns.tileM;
  const one = {};
  /** Metres to the nearest wall of a house, or Infinity with none within reach. */
  function house(x, z, reach) {
    let best = Infinity;
    const r = reach + 130;
    for (let col = Math.floor((x - r) / T); col <= (x + r) / T; col++) for (let row = Math.floor((z - r) / T); row <= (z + r) / T; row++) {
      const slot = towns.slotAt(col, row);
      if (slot < 0) continue;
      for (let k = 0, m = towns.buildingsOf(slot); k < m; k++) {
        const b = towns.building(slot, k, one), dx = x - b.x, dz = z - b.z;
        if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
        const cos = Math.cos(b.turn), sin = Math.sin(b.turn);
        const ax = Math.max(0, Math.abs(dx * cos - dz * sin) - b.wide / 2), az = Math.max(0, Math.abs(dx * sin + dz * cos) - b.deep / 2);
        best = Math.min(best, Math.hypot(ax, az));
      }
    }
    return best <= reach ? best : Infinity;
  }
  // every piece of street, main road and railway, by squares of 500 m
  const S = 500, squares = new Map(), lines = JSON.parse(readFileSync(at('lines.json'), 'utf8'));
  const file2 = (a, b, main) => {
    for (let i = Math.floor(Math.min(a.x, b.x) / S - 0.8); i <= Math.max(a.x, b.x) / S + 0.8; i++) for (let j = Math.floor(Math.min(a.z, b.z) / S - 0.8); j <= Math.max(a.z, b.z) / S + 0.8; j++) {
      const key = i * 4096 + j; if (!squares.has(key)) squares.set(key, []); squares.get(key).push([a.x, a.z, b.x, b.z, main]);
    }
  };
  for (const line of [...lines.roads, ...lines.rails]) for (let i = 1; i < line.length; i++) file2(toXZ([line[i - 1][1], line[i - 1][0]]), toXZ([line[i][1], line[i][0]]), 1);
  for (let slot = 0; slot < towns.tiles; slot++) {
    let last = null;
    for (let k = 0, m = towns.cornersOf(slot); k < m; k++) { const c = towns.corner(slot, k, {}); if (c.cls === 0 && last) file2(last, c, 0); last = c; }
  }
  /** Metres to the middle line of the nearest [street, main road or railway]; Infinity when none is within 400 m. */
  function road(x, z) {
    const best = [Infinity, Infinity];
    for (const [ax, az, bx, bz, main] of squares.get(Math.floor(x / S) * 4096 + Math.floor(z / S)) || []) {
      const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best[main] = Math.min(best[main], Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  }
  // the line between the two sides: the middles of cells that have the other side beside them
  const edge = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const own = ru[j * GW + i] > 127;
    if ((i + 1 < GW && (ru[j * GW + i + 1] > 127) !== own) || (j + 1 < GH && (ru[(j + 1) * GW + i] > 127) !== own)) edge.push((i + 1) * CELL_X - W / 2, (j + 1) * CELL_Z - H / 2);
  }
  /** Metres to the nearest point of the line. */
  const line = (x, z) => { let best = Infinity; for (let k = 0; k < edge.length; k += 2) best = Math.min(best, (edge[k] - x) ** 2 + (edge[k + 1] - z) ** 2); return Math.sqrt(best); };
  /** The steepest ground within r of a point, looked at every 50 m, over 50 m. */
  function steepest(x, z, r) {
    let most = 0;
    for (let dx = -r; dx <= r; dx += 50) for (let dz = -r; dz <= r; dz += 50) {
      if (dx * dx + dz * dz > r * r) continue;
      const px = x + dx, pz = z + dz;
      most = Math.max(most, Math.hypot(heightAt(px + 25, pz) - heightAt(px - 25, pz), heightAt(px, pz + 25) - heightAt(px, pz - 25)) / 50);
    }
    return most;
  }
  /** What is wrong with the ground at a point for something that stands there; '' when nothing is. */
  function ground(x, z, levelM, side) {
    if (Math.abs(x) > W / 2 - RULE.EDGE_KM * 1000 || Math.abs(z) > H / 2 - RULE.EDGE_KM * 1000) return 'too near the edge of the map';
    if (theirs(x, z) !== (side === 'ru')) return 'on the wrong side of the line';
    for (let i = 0; i < 12; i++) if (wet(x + Math.cos(i * Math.PI / 6) * RULE.WET_M, z + Math.sin(i * Math.PI / 6) * RULE.WET_M) || wet(x, z)) return 'wet';
    if (wood(x, z) > RULE.TREES) return 'in a wood';
    const slope = steepest(x, z, levelM);
    if (slope >= RULE.SLOPE) return 'steep: ' + (slope * 100).toFixed(1) + '%';
    const [street, main] = road(x, z);
    if (main < RULE.MAIN_ROAD_M) return 'on a main road or a railway';
    if (street < RULE.STREET_M) return 'on a street';
    const wall = house(x, z, RULE.HOUSE_M);
    return wall < RULE.HOUSE_M ? 'a house ' + Math.round(wall) + ' m away' : '';
  }
  /** Which part of their land each cell is in: cells a lorry can drive between, over dry ground of theirs or along a main road. */
  function parts() {
    const open = new Uint8Array(n), part = new Int32Array(n);
    for (let i = 0; i < n; i++) if (ru[i] > 127 && water[i] <= 127) open[i] = 1;
    for (const line of lines.roads) for (let k = 1; k < line.length; k++) {
      const a = toXZ([line[k - 1][1], line[k - 1][0]]), b = toXZ([line[k][1], line[k][0]]), steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 40);
      for (let q = 0; q <= steps; q++) { const i = Math.floor((a.x + (b.x - a.x) * q / steps + W / 2) / CELL_X), j = Math.floor((a.z + (b.z - a.z) * q / steps + H / 2) / CELL_Z); if (i >= 0 && j >= 0 && i < GW && j < GH && ru[j * GW + i] > 127) open[j * GW + i] = 1; }
    }
    let count = 0;
    for (let c = 0; c < n; c++) {
      if (!open[c] || part[c]) continue;
      part[c] = ++count;
      for (const todo = [c]; todo.length;) { const a = todo.pop(), col = a % GW; for (const d of [-1, 1, -GW, GW]) { const b = a + d; if (b < 0 || b >= n || Math.abs(b % GW - col) > 1 || !open[b] || part[b]) continue; part[b] = count; todo.push(b); } }
    }
    return (x, z) => part[Math.floor((z + H / 2) / CELL_Z) * GW + Math.floor((x + W / 2) / CELL_X)];
  }
  return { heightAt, wet, theirs, wood, house, road, line, edge, steepest, ground, parts, towns, lines };
}

// ---- the checks

export async function check(land, say = () => {}) {
  const P = await import('../js/regions/donbas/places.js'), { GUARDS } = await import('../js/regions/donbas/guards.js');
  const faults = [], bad = (what, why) => faults.push(what + ': ' + why);
  const xz = place => toXZ(place.at), km = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) / 1000;
  const within = (v, [lo, hi]) => v >= lo && v <= hi;
  const { TOWNS, LANDMARKS, ASSETS, BASES, LAUNCH_SITES, RADARS, DUMPS, BATTERIES, ENTRIES } = P;
  const farps = BASES.filter(b => b.kind === 'farp' && !b.id.startsWith('point-')), points = BASES.filter(b => b.id.startsWith('point-')), airbases = BASES.filter(b => b.kind === 'airbase');
  const count = (name, list, lo, hi) => { if (list.length < lo || list.length > hi) bad(name, list.length + ' of them, ' + lo + ' to ' + hi + ' wanted'); };
  count('TOWNS', TOWNS, 25, 35); count('ASSETS', ASSETS, 9, 11); count('airbases', airbases, 2, 3); count('farps', farps, 6, 6); count('rearm points', points, 5, 5);
  count('LAUNCH_SITES', LAUNCH_SITES, 8, 8); count('RADARS', RADARS, 3, 3); count('DUMPS', DUMPS, 3, 3); count('BATTERIES', BATTERIES, 3, 4); count('ENTRIES', Object.keys(ENTRIES), 4, 5); count('GUARDS', GUARDS, 23, 27);

  // names and ids
  const ids = [...ASSETS, ...BASES, ...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES].map(p => p.id);
  for (const list of [ids, GUARDS.map(g => g.id)]) for (const id of list) { if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad(id, 'not lower case with hyphens'); if (list.indexOf(id) !== list.lastIndexOf(id)) bad(id, 'used twice'); }
  for (const p of [...TOWNS, ...LANDMARKS, ...ASSETS, ...BASES, ...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES, ...GUARDS]) if (!/^[A-Za-z0-9 .'-]{2,34}$/.test(p.name)) bad(p.name, 'the name is not short and Latin');

  // towns: on the side they are said to be on, and where the map has houses
  for (const t of TOWNS) {
    const p = xz(t);
    if (land.theirs(p.x, p.z) !== (t.held === 'ru')) bad(t.name, 'held by the other side on the map');
    if (land.house(p.x, p.z, 700) > 700) bad(t.name, 'no house within 700 m');
    if (![1, 2, 3].includes(t.size)) bad(t.name, 'size');
  }
  // (a dam and a square are no buildings)
  for (const l of LANDMARKS) { const p = xz(l); if (!['dam', 'square', 'mineHeadframe'].includes(l.kind) && land.house(p.x, p.z, 90) > 90) bad(l.name, 'no building there'); }

  // what we defend
  for (const a of ASSETS) {
    const p = xz(a);
    if (!['power', 'bridge', 'works'].includes(a.kind)) bad(a.id, 'kind ' + a.kind);
    if (land.theirs(p.x, p.z)) bad(a.id, 'on their side');
    if (a.kind === 'bridge') {
      let least = Infinity;                      // a main road over water, near by
      for (const line of land.lines.roads) for (let i = 1; i < line.length; i++) { const u = toXZ([line[i - 1][1], line[i - 1][0]]), v = toXZ([line[i][1], line[i][0]]); if (Math.min(km(u, p), km(v, p)) > 3) continue; const n = Math.ceil(km(u, v) * 100); for (let k = 0; k <= n; k++) { const x = u.x + (v.x - u.x) * k / n, z = u.z + (v.z - u.z) * k / n; if (land.wet(x, z)) least = Math.min(least, Math.hypot(x - p.x, z - p.z)); } }
      if (least > RULE.BRIDGE_M) bad(a.id, 'no main road crosses water within ' + RULE.BRIDGE_M + ' m');
      say(a.id.padEnd(22), 'road over water', Math.round(least), 'm away');
    } else if (land.house(p.x, p.z, 400) > 400) bad(a.id, 'nothing built there');
  }
  for (const city of TOWNS.filter(t => t.size === 3 && t.held === 'ua')) { const n = ASSETS.filter(a => km(xz(a), xz(city)) < 14).length; if (n > ASSETS.length / 2) bad('ASSETS', n + ' of ' + ASSETS.length + ' are in ' + city.name); }

  // our bases
  for (const b of BASES) {
    const p = xz(b), d = land.line(p.x, p.z) / 1000, why = land.ground(p.x, p.z, RULE.LEVEL_M, 'ua');
    if (why) bad(b.id, why);
    const range = b.kind === 'airbase' ? [12, 200] : b.id.startsWith('point-') ? RULE.POINT_KM : RULE.FARP_KM;
    if (!within(d, range)) bad(b.id, d.toFixed(1) + ' km from the line, ' + range.join(' to ') + ' wanted');
    if (!(b.headingDeg >= 0 && b.headingDeg < 360)) bad(b.id, 'heading');
    for (const o of BASES) if (o !== b && km(p, xz(o)) < RULE.BASES_APART_KM) bad(b.id, 'only ' + km(p, xz(o)).toFixed(1) + ' km from ' + o.id);
    say(b.id.padEnd(22), d.toFixed(1), 'km from the line, slope', (land.steepest(p.x, p.z, RULE.LEVEL_M) * 100).toFixed(1) + '%');
  }

  // the front: how far each piece of it is from the nearest rearm point
  let worst = 0, at = null;
  for (let k = 0; k < land.edge.length; k += 2) { const q = { x: land.edge[k], z: land.edge[k + 1] }, d = Math.min(...points.map(b => km(q, xz(b)))); if (d > worst) { worst = d; at = q; } }
  if (worst > RULE.FRONT_TO_POINT_KM) bad('rearm points', 'the front at ' + toLatLon(at.x, at.z).map(v => v.toFixed(2)) + ' is ' + worst.toFixed(1) + ' km from the nearest');
  say('the front'.padEnd(22), 'nowhere more than', worst.toFixed(1), 'km from a rearm point');

  // theirs: the middle of each place, and everything that stands there
  const theirs = [...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES];
  const mines = LANDMARKS.filter(l => l.kind === 'mineHeadframe');
  const heaps = JSON.parse(readFileSync(new URL('../data/donbas/heaps.json', import.meta.url)));
  count('mines', mines, 6, 10);
  let ours = 0;
  for (const mine of mines) {
    const p = xz(mine), { x, z } = p, ru = land.theirs(x, z);
    if (!ru) ours++;
    const why = land.ground(x, z, 100, ru ? 'ru' : 'ua');
    if (why) bad(mine.name, why);
    if (!(mine.headingDeg >= 0 && mine.headingDeg < 360)) bad(mine.name, 'heading');
    const nearest = TOWNS.slice().sort((a, b) => km(p, xz(a)) - km(p, xz(b)))[0];
    if (mine.name !== 'Mine ' + nearest.name) bad(mine.name, 'nearest town is ' + nearest.name);
    if (!heaps.some(h => h.h >= 50 && km(p, xz(h)) * 1000 <= h.r + 900)) bad(mine.name, 'no large heap nearby');
    if (Math.min(...land.road(x, z), land.house(x, z, RULE.APART_M)) < RULE.APART_M) bad(mine.name, 'near a road, railway or house');
    for (const q of [...BASES.map(xz), ...GUARDS, ...theirs.map(xz)]) if (km(p, q) * 1000 < RULE.APART_M) bad(mine.name, 'near a post');
    for (const s of theirs) for (const [kind, dx, dz] of [...s.units, ...(s.built || [])]) {
      if (Math.hypot(x - xz(s).x - dx, z - xz(s).z - dz) < RULE.APART_M) bad(mine.name, 'near ' + kind);
    }
  }
  if (ours < 3 || ours * 2 >= mines.length) bad('mines', ours + ' on our side');

  for (const s of theirs) {
    const p = xz(s), d = land.line(p.x, p.z) / 1000, why = land.ground(p.x, p.z, RULE.LEVEL_M, 'ru');
    if (why) bad(s.id, why);
    if (Math.abs(d - s.km) > RULE.KM_OFF) bad(s.id, 'km says ' + s.km + ', the map ' + d.toFixed(1));
    for (const [kind, dx, dz] of [...s.units, ...(s.built || [])]) {
      if (s.units.some(u => u[0] === kind) && !KINDS[kind]) bad(s.id, 'unknown unit ' + kind);
      const w = land.ground(p.x + dx, p.z + dz, RULE.UNIT_LEVEL_M, 'ru');
      if (w) bad(s.id + ' ' + kind + ' ' + dx + ',' + dz, w);
    }
    for (const o of theirs) if (o !== s && km(p, xz(o)) < RULE.ENEMY_APART_KM) bad(s.id, 'only ' + km(p, xz(o)).toFixed(1) + ' km from ' + o.id);
    say(s.id.padEnd(22), d.toFixed(1), 'km behind the line, slope', (land.steepest(p.x, p.z, RULE.LEVEL_M) * 100).toFixed(1) + '%');
  }
  for (const s of LAUNCH_SITES) {
    const p = xz(s);
    if (!within(s.km, RULE.SITE_KM)) bad(s.id, s.km + ' km behind the line');
    const near = ASSETS.filter(a => within(km(p, xz(a)), RULE.ASSET_KM)).length;
    if (near < RULE.ASSETS_LEAST) bad(s.id, 'only ' + near + ' assets in reach');
    const fed = DUMPS.filter(d => d.feeds.includes(s.id)).length, covered = RADARS.filter(r => r.covers.includes(s.id)).length;
    if (fed !== 1) bad(s.id, 'fed by ' + fed + ' dumps'); if (covered !== 1) bad(s.id, 'covered by ' + covered + ' radars');
    const launchers = s.units.filter(u => u[0] === 'launcher').length;
    if (launchers < 2 || launchers > 3) bad(s.id, launchers + ' launchers');
    say(s.id.padEnd(22), near, 'assets in reach');
  }
  for (const a of ASSETS) if (![...LAUNCH_SITES.map(xz), ...Object.values(ENTRIES).map(toXZ)].some(p => within(km(p, xz(a)), RULE.ASSET_KM))) bad(a.id, 'no launch site and no way in is near enough');
  for (const d of DUMPS) { if (RADARS.filter(r => r.covers.includes(d.id)).length !== 1) bad(d.id, 'not covered by exactly one radar'); for (const id of d.feeds) if (!LAUNCH_SITES.some(s => s.id === id)) bad(d.id, 'feeds nobody called ' + id); }
  // the lorries: the rivers here have no break in them, so a dump and its sites must be on one side, or have a bridge
  const part = land.parts();
  for (const d of DUMPS) for (const s of LAUNCH_SITES.filter(one => d.feeds.includes(one.id))) { const a = xz(d), b = xz(s); if (part(a.x, a.z) !== part(b.x, b.z)) bad(d.id, 'no way for a lorry to ' + s.id); }
  for (const r of RADARS) for (const id of r.covers) if (![...LAUNCH_SITES, ...DUMPS].some(s => s.id === id)) bad(r.id, 'covers nobody called ' + id);
  for (const b of BATTERIES) {
    const base = farps.find(f => f.id === b.shells);
    if (!base) { bad(b.id, 'shells no farp called ' + b.shells); continue; }
    const d = km(xz(b), xz(base));
    if (d > RULE.BATTERY_REACH_KM) bad(b.id, d.toFixed(1) + ' km from ' + base.id);
    say(b.id.padEnd(22), 'shells', base.id, 'from', d.toFixed(1), 'km');
  }
  if (new Set(BATTERIES.map(b => b.shells)).size !== BATTERIES.length) bad('BATTERIES', 'two shell one farp');
  for (const [name, e] of Object.entries(ENTRIES)) { const p = toXZ(e), south = H / 2 - p.z, east = W / 2 - p.x; if (Math.min(south, east) > 6000 || south < 0 || east < 0) bad('entry ' + name, 'not at the south or east edge'); if (!land.theirs(p.x, p.z)) bad('entry ' + name, 'not over their ground'); }

  // our air defence
  for (const g of GUARDS) {
    const why = land.ground(g.x, g.z, RULE.LEVEL_M, 'ua'), d = land.line(g.x, g.z) / 1000;
    if (why) bad(g.id, why);
    if (!['truck', 'gepard', 'battery', 'team', 'jammer'].includes(g.kind) || !g.id.startsWith(g.kind + '-')) bad(g.id, 'kind');
    if (!(g.headingDeg >= 0 && g.headingDeg < 360)) bad(g.id, 'heading');
    for (const b of BASES) if (km(g, xz(b)) * 1000 < RULE.APART_M) bad(g.id, 'too near ' + b.id);
    for (const o of GUARDS) if (o !== g && km(g, o) * 1000 < RULE.APART_M) bad(g.id, 'too near ' + o.id);
    const nearest = ASSETS.map(a => [km(g, xz(a)), a.id]).sort((a, b) => a[0] - b[0])[0];
    say(g.id.padEnd(22), d.toFixed(1), 'km from the line;', nearest[0].toFixed(1), 'km from', nearest[1]);
  }
  return { faults, counted: theirs.reduce((n, s) => n + 1 + s.units.length + (s.built || []).length, 0) + BASES.length + GUARDS.length + mines.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { faults, counted } = await check(loadLand(), process.argv.includes('-v') ? (...words) => console.log('  ' + words.join(' ')) : undefined);
  for (const fault of faults) console.log('FAULT  ' + fault);
  console.log(faults.length ? faults.length + ' faults' : 'all good: ' + counted + ' things stand on level, dry, open ground, and every distance is right');
  process.exitCode = faults.length ? 1 : 0;
}
