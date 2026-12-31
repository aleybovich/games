// What happens in the war, told as data: { type, side, regionId, laneId, place, at, ... }. No sentences: whoever fetches it words it. Pure.
//
//   type            side          what
//   gathering       who gathers   men and vehicles come together behind the line of a lane; from the air one can see it. goal: what lies ahead
//   attack          who attacks   it has begun. crossing: over a wide water, in boats
//   stopped         who attacked  it is over without ground worth the name. steps, km: what there was of it; byPlayer: the player did a good part of it
//   gained          who attacked  it is over and has won ground: km
//   breakthrough    who attacks   it goes on fast, and deep
//   raid            who came      over the water and back again
//   bridgehead      who crossed   a strip on the far bank; bridgeheadLost: it is gone again
//   fellBack        who went      without supplies for too long, ground is given up
//   villageLost     'them'        a village (or town: size) of ours is theirs now; villageTaken, 'us': the other way
//   reservesSent    whose         squads, vehicles
//   baseThreatened, baseLost, baseBack            a base, plant, yard or bridge of ours: site, kind; backInH: hours from the line's going away again to work
//   siteThreatened, siteOverrun, siteBack         the same for a launch site, dump, radar or battery of theirs
//   wornOut         whose         an army has little left on this front. by: how much of it is gone, 50 or 80 of 100
//   frontOver, warOver            who won it: end.js
//
// place: { name, x, z, km, size }, the village or town nearest to the middle of it and how far off it is; at: the hour of the war.
import { landOf } from './land.js';
import { drawnLine } from './line.js';
import { SIDES, WAR } from './numbers.js';

const KM = 1000;
const roundKm = m => Math.round(m / 100) / 10;
/** The village nearest to a point, as [its number, kilometres to it]; a town counts as nearer than it is. */
function nearestPlace(land, x, z) {
  let best = -1, far = 0, least = Infinity;
  land.lanes.villages.forEach(([, vx, vz, size], index) => {
    const m = Math.hypot(vx - x, vz - z), felt = m / (size >= 3 ? 1.6 : 1);
    if (felt < least) { least = felt; best = index; far = m; }
  });
  return [best, roundKm(far)];
}
/** The same by its name, for whoever words it: { name, km }. */
export function placeAt(land, x, z) {
  const [index, km] = nearestPlace(land, x, z);
  return { name: index < 0 ? 'the front' : land.lanes.villages[index][0], km };
}
const spot = [0, 0];
/** Where the line is on a lane now, into out [x, z]. */
export function lanePoint(front, l, out = spot) {
  const land = landOf(front.id);
  return land.lanes.pointAt(land.list[l].middle, front.lanes[l].at, out);
}
/**
 * Notes that something has happened. In the state it is a short row, [type, side, region, lane, hour, number of the village, km to it, the rest];
 * newsOf (index.js) opens it. at: { village } or { site } where it is about one of those, otherwise the middle of the lane counts.
 */
export function tell(war, front, type, side, l, more = null, at = null) {
  const land = landOf(front.id);
  let place = [-1, 0];
  if (at) place = 'village' in at ? [at.village, 0] : [-1 - at.site - 1, 0];
  else if (l >= 0) { const [x, z] = lanePoint(front, l); place = nearestPlace(land, x, z); }
  war.news.push([type, side, front.id, l, Math.round(war.ticks * WAR.TICK_H * 100) / 100, ...place, more && Object.keys(more).length ? more : 0]);
  if (war.news.length <= WAR.NEWS) return;
  // nobody fetched them: the least of them go first
  const least = war.news.findIndex(([kind]) => kind === 'gathering' || kind === 'raid' || kind === 'reservesSent');
  war.news.splice(least >= 0 ? least : 0, 1);
}
/** One of those rows as it is handed out. */
export function openNews([type, side, regionId, laneId, at, number, km, more]) {
  const { lanes } = landOf(regionId), out = { type, side: SIDES[side], regionId, laneId, place: null, at, ...(more || {}) };
  if (number >= 0 && lanes.villages[number]) { const [name, x, z, size] = lanes.villages[number]; out.place = { name, x, z, km, size }; }
  if (number < -1 && lanes.sites[-number - 2]) { const { id, kind, x, z } = lanes.sites[-number - 2]; Object.assign(out, { site: id, kind, place: { name: null, x, z, km: 0, size: 0 } }); }
  return out;
}
export const isNews = row => Array.isArray(row) && row.length === 8 && typeof row[0] === 'string' && (row[1] === 0 || row[1] === 1) && [row[3], row[4], row[5], row[6]].every(Number.isFinite) && (row[7] === 0 || (row[7] && typeof row[7] === 'object'));

// ---- villages ---------------------------------------------------------------------------------------------------

const EDGE = 0.12;                            // steps past a village's middle before it has changed hands
/** Which villages of a front have changed hands since the last look. */
export function lookAtVillages(war, front) {
  const land = landOf(front.id), { steps } = drawnLine(front), taken = new Set(front.taken);
  land.lanes.villages.forEach(([,,,, column, step], index) => {
    const c = Math.min(steps.length - 2, Math.max(0, Math.floor(column))), line = steps[c] + (steps[c + 1] - steps[c]) * (column - c);
    const oursFirst = step > 0, oursNow = oursFirst !== taken.has(index);
    if (oursNow ? line < step + EDGE : line > step - EDGE) return;
    if (oursNow === oursFirst) taken.add(index); else taken.delete(index);
    tell(war, front, oursNow ? 'villageLost' : 'villageTaken', oursNow ? 1 : 0, Math.min(land.list.length - 1, Math.floor(column / land.lanes.perLane)), { first: oursNow === oursFirst }, { village: index });
  });
  if (taken.size !== front.taken.length || front.taken.some(index => !taken.has(index))) front.taken = [...taken].sort((a, b) => a - b);
}

// ---- the places of either side ----------------------------------------------------------------------------------

const OURS = new Set(['point', 'farp', 'airbase', 'power', 'works', 'port', 'bridge']);
export const isOurs = kind => OURS.has(kind);
/** How far the line is from a site, in metres; less than nothing once it has gone past. Far off, it is only known to be far. */
function lineFrom(line, land, site, columns) {
  if (!columns) return Infinity;
  const { points } = line, { x, z } = site;
  let best = Infinity, side = 1;
  for (let i = columns[0]; i < columns[1]; i++) {
    const ax = points[i * 2], az = points[i * 2 + 1], dx = points[i * 2 + 2] - ax, dz = points[i * 2 + 3] - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const mx = ax + dx * t - x, mz = az + dz * t - z, m2 = mx * mx + mz * mz;
    if (m2 < best) { best = m2; side = dx * (z - az) - dz * (x - ax); }
  }
  return Math.sqrt(best) * (side * land.lanes.theirs > 0 === isOurs(site.kind) ? 1 : -1);
}
/** Which bases and sites the line has come near to, gone over, or left again. quiet: on the first day nothing is news. */
export function lookAtSites(war, front, hours, quiet = false) {
  const land = landOf(front.id), line = drawnLine(front);
  land.lanes.sites.forEach((site, i) => {
    const row = front.sites[i], [near, lost, back, backH] = WAR.SITE[site.kind], km = lineFrom(line, land, site, land.reach[i]) / KM, ours = isOurs(site.kind), was = row[1];
    let now = was;
    if (km < lost) now = 2;
    else if (was === 2) now = km > back ? (km < near ? 1 : 0) : 2;
    else if (km < near) now = 1;
    else if (km > near + 0.6) now = 0;
    if (now === 2) row[0] = Math.max(row[0], hours + backH);
    if (now === was) return;
    row[1] = now;
    if (quiet) return;
    const l = laneNear(land, site.x, site.z), more = { km: Math.max(0, Math.round(km * 10) / 10) }, at = { site: i };
    if (now === 2) tell(war, front, ours ? 'baseLost' : 'siteOverrun', ours ? 1 : 0, l, { ...more, backInH: backH }, at);
    else if (was === 2) tell(war, front, ours ? 'baseBack' : 'siteBack', ours ? 0 : 1, l, { ...more, backInH: backH }, at);
    else if (now === 1) tell(war, front, ours ? 'baseThreatened' : 'siteThreatened', ours ? 1 : 0, l, more, at);
  });
}
/** The lane whose middle on the first day's line is nearest to a point. */
export function laneNear(land, x, z) {
  let best = 0, least = Infinity;
  for (const own of land.list) { const d = Math.hypot(own.x - x, own.z - z); if (d < least) { least = d; best = own.index; } }
  return best;
}
