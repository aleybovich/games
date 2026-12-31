// How a front ends, and with it the war. An army does not break because of one village: it wears out. Every front has a balance from -100
// (ours can do no more) to +100 (theirs cannot), which moves by what the war itself looks like: the ground either side has lost, the
// places of either that are out of work, and how the attacks went. At either end the front breaks, for good: the line stays where it is
// and the men who fought there go to the other fronts. Who has won two fronts of three has won the war. Pure.
//
//   front.balance  the number
//   front.told     the mark last told of (END.TOLD), with the balance's sign, or 0
//   front.over     [who won it, the hour], once it is over
//   war.over       the same for the war
import { FRONT_IDS } from './fronts.js';
import { goneKm, landOf } from './land.js';
import { isOurs, tell } from './news.js';
import { round } from './state.js';
import { SIDES, THEM, US, WAR } from './numbers.js';

const { END } = WAR;
/** How many kilometres a front has moved toward us since its first day, over all its lanes that can move. */
export function lostKm(front) {
  const land = landOf(front.id);
  let km = 0, n = 0;
  for (const own of land.list) { if (own.barred) continue; km += goneKm(own, THEM, front.lanes[own.index].at); n += 1; }
  return n ? km / n : 0;
}
/** The places of each side that are out of work or lost, and how many it has: [ours, theirs], each [n, of]. */
function placesOut(front, hours) {
  const count = [[0, 0], [0, 0]];
  landOf(front.id).lanes.sites.forEach((site, i) => { const row = count[isOurs(site.kind) ? US : THEM]; row[1] += 1; if (front.sites[i][0] > hours || front.sites[i][1] === 2) row[0] += 1; });
  return count;
}
const share = ([n, of]) => (of ? n / of : 0);
/** What moves the balance of a front in a day as it stands: { ground, places }, and over 0 is good for us. */
function drift(front, hours) {
  const out = placesOut(front, hours);
  return { ground: -END.GROUND * lostKm(front), places: END.PLACES * (share(out[THEM]) - share(out[US])) };
}
export function weigh(front, amount) { front.balance = round(Math.min(100, Math.max(-100, front.balance + amount))); }
/** The part of its help a side that has lost ground still gets: a worn out army has nothing left to send. */
export const holdsOn = (front, side) => 1 - Math.max(0, side === US ? -front.balance : front.balance) / 100;
const majority = Math.floor(FRONT_IDS.length / 2) + 1;
const wonBy = (war, side) => war.fronts.filter(front => front.over && front.over[0] === side).length;
/** Once a tick for a front that is not over. here: whether the player is on it: without them it wears down more slowly. */
export function wear(war, front, hours, here) {
  const { ground, places } = drift(front, hours);
  weigh(front, (ground + places) * WAR.TICK_H / 24 * (here ? 1 : END.AWAY));
  const now = front.balance;
  const mark = Math.sign(now) * END.TOLD.reduce((most, one) => (Math.abs(now) >= one ? one : most), 0);
  if (mark && (mark * front.told <= 0 || Math.abs(mark) > Math.abs(front.told))) { front.told = mark; tell(war, front, 'wornOut', mark < 0 ? US : THEM, -1, { by: Math.abs(mark) }); }
  // (it is told again only after it has been clearly better)
  else if (Math.abs(now) < Math.abs(front.told) - END.TOLD_AGAIN || now * front.told < 0) front.told = mark;
  if (Math.abs(now) < 100) return;
  const winner = now > 0 ? US : THEM;
  front.over = [winner, round(hours)];
  for (const lane of front.lanes) { delete lane.op; delete lane.dry; }
  tell(war, front, 'frontOver', winner, -1);
  if (wonBy(war, winner) < majority) return;
  war.over = [winner, round(hours)];
  tell(war, front, 'warOver', winner, -1);
}
const endOf = one => (one.over ? { side: SIDES[one.over[0]], at: one.over[1] } : null);
/**
 * How it stands, for the screens: { over: null or { side: who won, at }, fronts: [{ id, balance, over, lostKm (less than nothing: won),
 * ours: [places out of work, of how many], theirs }] }.
 */
export function statusOf(war) {
  return {
    over: endOf(war),
    fronts: war.fronts.map(front => {
      const [ours, theirs] = placesOut(front, war.hours);
      return { id: front.id, balance: front.balance, over: endOf(front), lostKm: Math.round(lostKm(front) * 10) / 10, ours, theirs };
    }),
  };
}
