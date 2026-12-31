// The war goes on: the clock, and what is worked out at each of its ticks, for every front alike. Pure.
//
// The rules run in ticks of a quarter of an hour that stand fast on the war's clock. So an hour that comes in one step or in sixty
// goes through the very same ticks, and the war that comes of it is the same to the last number.
import { landOf } from './land.js';
import { redraw } from './line.js';
import { tickLane } from './fight.js';
import { countsFor, holdsOn, lostKm, wear } from './end.js';
import { plan } from './staff.js';
import { lookAtSites, lookAtVillages } from './news.js';
import { takeHelp } from './help.js';
import { forgetHits } from './nearby.js';
import { lanesFor, round } from './state.js';
import { THEM, US, WAR } from './numbers.js';

/** How much each side is helped for being behind in a region, 0 to BEHIND_MOST: by the ground its lanes have lost, on the whole. */
export function behindIn(front) {
  const lost = lostKm(front), most = v => Math.min(WAR.BEHIND_MOST, Math.max(0, v) * WAR.BEHIND);
  const out = [0, 0];
  out[US] = most(lost) * holdsOn(front, US);
  out[THEM] = most(-lost) * holdsOn(front, THEM);
  return out;
}
function tick(war, regionId) {
  war.ticks += 1;
  const hours = war.ticks * WAR.TICK_H;
  if (war.over) return;
  for (const side of [US, THEM]) { const lanes = lanesFor(war, side); war.pool[side].forEach((v, what) => { war.pool[side][what] = round(Math.min(WAR.POOL_MOST[side][what] * lanes, v + WAR.POOL_DAY[side][what] * lanes * WAR.TICK_H / 24)); }); }
  for (const front of war.fronts) {
    if (front.over) continue;
    const land = landOf(front.id), behind = behindIn(front), counts = countsFor(front, regionId);
    plan(war, front, land, hours, behind);
    for (let l = 0; l < front.lanes.length; l++) tickLane(war, front, land, l, hours, behind, counts);
    if (redraw(front)) { lookAtVillages(war, front); lookAtSites(war, front, hours); }
    // (what a lost base or site is worth goes on being lost while the line is there)
    else if (front.sites.some(row => row[1] === 2)) lookAtSites(war, front, hours);
    wear(war, front, hours, counts);
    if (war.over) return;
  }
  if (war.ticks % 4 === 0) for (const front of war.fronts) forgetHits(front, hours);
  for (const side of [US, THEM]) war.pool[side] = war.pool[side].map(round);
}
export function step(war, hours, regionId, help) {
  if (help) { const front = war.fronts.find(one => one.id === regionId); if (front && !front.over && !war.over) takeHelp(war, front, help, war.hours); }
  if (!(hours > 0)) return war;
  war.hours += hours;
  while ((war.ticks + 1) * WAR.TICK_H <= war.hours + 1e-6) tick(war, regionId);
  return war;
}
