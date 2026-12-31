// What the player did since the last step, taken into the war. Plain counts by place, all of them optional:
//
//   { lorries, dumps, launchers, howitzers, radars, vehicles, attacks: what was destroyed or shot at, basesClosed, powerDown, yardsDown: what is out of work now }
//
// Each is a list of { x, z, n (how many, 1 if left out), hours (for what is down: how much longer, if known) } in world metres. Pure.
import { landOf } from './land.js';
import { ARMOUR, GUNS, MEN, SUPPLIES, THEM, TIRED, WAR } from './numbers.js';
import { round } from './state.js';

const KM = 1000;
const listOf = (help, key) => (Array.isArray(help[key]) ? help[key].filter(one => one && Number.isFinite(one.x) && Number.isFinite(one.z)) : []);
const countOf = one => (Number.isFinite(one.n) ? Math.max(0, one.n) : 1);
/** The lanes nearest to a place, as { l, km }, nearest first. */
function lanesNear(front, land, x, z, most, reachKm) {
  const spot = [0, 0];
  return land.list.map((own, l) => { land.lanes.pointAt(own.middle, front.lanes[l].at, spot); return { l, km: Math.hypot(spot[0] - x, spot[1] - z) / KM }; })
    .filter(one => one.km <= reachKm).sort((a, b) => a.km - b.km).slice(0, most);
}
/** A site of ours or theirs near a place stops working for so many hours. */
function shut(front, land, one, kinds, hours, fallbackH) {
  let best = -1, least = 4;
  land.lanes.sites.forEach((site, i) => { const km = Math.hypot(site.x - one.x, site.z - one.z) / KM; if (kinds.includes(site.kind) && km < least) { least = km; best = i; } });
  if (best >= 0) front.sites[best][0] = Math.max(front.sites[best][0], round(hours + (Number.isFinite(one.hours) ? Math.max(0, one.hours) : fallbackH)));
  return best;
}
const luckOf = luck => round(Math.min(WAR.LUCK_MOST[1], Math.max(WAR.LUCK_MOST[0], luck)));
/** An enemy lane loses something; an attack gathering or under way there feels it. */
export function hurtLane(lane, side, what, amount, shock = 0) {
  const row = lane.side[side], { op } = lane;
  row[what] = round(Math.max(0, row[what] - amount));
  if (!op || !shock) return;
  if (op.side !== side) { op.luck = luckOf(op.luck * WAR.BACKED ** shock); return; }
  op.hurt = round(op.hurt + shock);
  op.luck = luckOf(op.luck * WAR.SHOT.LUCK ** shock);
}
/** The player has destroyed a vehicle of a lane, worth so much of its armour: an attack that gathers or goes on there remembers which, and where (at: { x, z, headingDeg }, if it is known). */
export function shotAt(lane, side, slot, armour, at = null) {
  const { op } = lane;
  if (!op || op.side !== side) return;
  (op.shot ||= []).push(slot);
  op.worth = round((op.worth || 0) + armour);
  if (at && slot >= COLUMN) (op.wrecks ||= {})[slot] = [Math.round(at.x), Math.round(at.z), Math.round(at.headingDeg)];
}
export const COLUMN = 10;                      // the vehicles of an attack are its slots from here on (nearby.js)
/**
 * An attack's vehicles, for the map and for what is seen alike: { had, left (still there), shot (those of 0..had-1 that the player
 * destroyed), lost (those the fighting took: the last of the others) }.
 */
export function vehiclesOf(lane) {
  const { op } = lane, gone = op.shot || [], shot = new Set(gone.filter(slot => slot >= COLUMN).map(slot => slot - COLUMN)), lost = new Set();
  const armour = lane.side[op.side][ARMOUR] + (op.worth || 0), had = Math.min(WAR.SEEN, Math.max(op.vehicles, Math.round(armour), gone.length, ...[...shot].map(i => i + 1)));
  const burnt = Math.min(had - Math.min(had, gone.length), Math.max(0, Math.round((op.vehicles || armour) - armour)));
  for (let i = had - 1; i >= 0 && lost.size < burnt; i--) if (!shot.has(i)) lost.add(i);
  return { had, left: Math.max(0, had - gone.length - burnt), shot, lost };
}
export const isCalledOff = lane => (lane.op.shot || []).length > vehiclesOf(lane).had * WAR.CALLED_OFF;
export function takeHelp(war, front, help, hours) {
  if (!help || typeof help !== 'object') return;
  const land = landOf(front.id);
  // a lorry feeds the lanes ahead of it, and first of all one where something gathers
  for (const one of listOf(help, 'lorries')) {
    const near = lanesNear(front, land, one.x, one.z, 4, WAR.LORRY_KM).map(({ l, km }) => ({ lane: front.lanes[l], part: 1 / (4 + km) }));
    for (const own of land.list) {
      const lane = front.lanes[own.index], { op } = lane;
      if (op && op.side === THEM && Math.hypot(own.x - one.x, own.z - one.z) < WAR.LORRY_KM * KM) near.push({ lane, part: 3 / (4 + Math.hypot(own.x - one.x, own.z - one.z) / KM) });
    }
    const sum = near.reduce((total, { part }) => total + part, 0);
    for (const { lane, part } of near) hurtLane(lane, THEM, SUPPLIES, WAR.LORRY * 2 * countOf(one) * part / sum);
  }
  for (const one of listOf(help, 'dumps')) shut(front, land, one, ['dump'], hours, WAR.DUMP_H);
  for (const one of listOf(help, 'launchers')) shut(front, land, one, ['launch'], hours, WAR.SITE_H);
  for (const one of listOf(help, 'radars')) if (shut(front, land, one, ['radar'], hours, WAR.RADAR_H) >= 0) for (const { l } of lanesNear(front, land, one.x, one.z, 4, 60)) front.lanes[l].side[THEM][3] = round(front.lanes[l].side[THEM][3] * 0.6);
  for (const one of listOf(help, 'howitzers')) { shut(front, land, one, ['guns'], hours, WAR.DUMP_H); for (const { l } of lanesNear(front, land, one.x, one.z, 1, 25)) hurtLane(front.lanes[l], THEM, GUNS, countOf(one), 0.5 * countOf(one)); }
  for (const one of listOf(help, 'vehicles')) for (const { l } of lanesNear(front, land, one.x, one.z, 1, 25)) hurtLane(front.lanes[l], THEM, ARMOUR, countOf(one), countOf(one));
  for (const one of listOf(help, 'attacks')) {
    const at = lanesNear(front, land, one.x, one.z, 4, WAR.NEAR_KM).map(({ l }) => front.lanes[l]).find(lane => lane.op && lane.op.side === THEM);
    if (!at) continue;
    const n = countOf(one);
    hurtLane(at, THEM, MEN, WAR.SHOT.MEN * n, n);
    hurtLane(at, THEM, ARMOUR, WAR.SHOT.ARMOUR * n);
    at.side[THEM][TIRED] = round(Math.min(1, at.side[THEM][TIRED] + 0.03 * n));
  }
  for (const one of listOf(help, 'basesClosed')) shut(front, land, one, ['farp', 'point', 'airbase'], hours, WAR.CLOSED_H);
  for (const one of listOf(help, 'powerDown')) shut(front, land, one, ['power'], hours, WAR.CLOSED_H);
  for (const one of listOf(help, 'yardsDown')) shut(front, land, one, ['works', 'port', 'bridge'], hours, WAR.CLOSED_H);
}
