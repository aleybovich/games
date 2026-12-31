// Where the two sides attack next, and what they send there. Pure.
//
// Every few hours a side looks over its lanes of a region and picks one: where the odds are good, where a village or a road is to be had, where its
// own line lags behind, and rather not the same place twice running. It sends men and vehicles there from the reserves that all fronts
// share; the other side, which sees that something gathers, sends some too.
import { nextRandom } from '../rng.js';
import { forward, holdAt, other, waterAt } from './land.js';
import { aheadOf, holdOut, limitOf, newOp, strikeOf } from './fight.js';
import { between, round } from './state.js';
import { ARMOUR, MEN, SUPPLIES, THEM, TIRED, US, WAR } from './numbers.js';
import { tell } from './news.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Takes up to so many squads and vehicles from the reserves to a lane. A side gives no front more than a share of what is left. */
function send(war, lane, side, [men, vehicles]) {
  const pool = war.pool[side], sent = [Math.min(men, pool[MEN] * 0.3), Math.min(vehicles, pool[ARMOUR] * 0.3)];
  for (const what of [MEN, ARMOUR]) { lane.side[side][what] = round(lane.side[side][what] + sent[what]); pool[what] = round(pool[what] - sent[what]); }
  return sent;
}
/** How much a side wants to attack on a lane; 0 not at all. */
function wish(war, front, own, l, side, hours, behind) {
  const lane = front.lanes[l], row = lane.side[side], foeSide = other(side), foe = lane.side[foeSide], go = forward(side);
  if (lane.op || lane.rest[side] > hours || row[SUPPLIES] < WAR.LEAST_TO_ATTACK || row[TIRED] > 0.5 || row[MEN] < WAR.NORM[side][MEN] * (own.barred ? 0.35 : 0.55)) return 0;
  const crossing = Boolean(waterAt(own, side, lane.at)) && !(lane.head);
  if (crossing) return own.barred ? 0.35 : 0;
  // (a strip on our bank is worth clearing down to its last few hundred metres; elsewhere there has to be room)
  if ((limitOf(own, lane, side) - lane.at) * go < (lane.head && lane.head[0] !== side ? 0.1 : 1)) return 0;
  let ground = 0;
  for (let k = 0; k < 4; k++) ground += holdAt(own, lane.at + go * (k + 0.5)) / 4;
  // (what will be there once it has gathered)
  const with_ = [...row];
  with_[MEN] += WAR.SEND[side][MEN]; with_[ARMOUR] += WAR.SEND[side][ARMOUR];
  const odds = strikeOf(with_) / holdOut(foe, ground, behind[foeSide]);
  let score = clamp(odds - 0.45, 0.02, 2) ** 2;
  // a village a little way ahead draws them; so does a bridgehead that has to go
  const ahead = own.villages.find(one => (one.step - lane.at) * go > 0 && (one.step - lane.at) * go < 5);
  if (ahead) score *= 1 + 0.25 * ahead.size;
  if (lane.head) score *= lane.head[0] === side ? 0.6 : 6;
  score *= clamp(1 - aheadOf(front, l, side) * 0.16, 0.05, 2.2);
  // ground of ours that they took is what we want back; ours beyond the first day's line we want less and less
  const over = lane.at * go;
  if (side === US && own.villages.some(one => front.taken.includes(one.index) && one.step > 0 && (one.step - lane.at) * go > 0)) score *= WAR.TAKEN;
  if (side === US && front.focus[1] > hours && Math.abs(front.focus[0] - l) <= 1) score *= WAR.FOCUS;
  if (side === US) score *= over < 0 ? 1 + WAR.WANT_BACK * Math.min(6, -over) : Math.max(0.04, 0.8 - WAR.OVER_THE_LINE * over);
  return score;
}
function pick(front, scores) {
  const sum = scores.reduce((total, score) => total + score, 0);
  if (!(sum > 0)) return -1;
  let left = nextRandom(front) * sum;
  for (let l = 0; l < scores.length; l++) { left -= scores[l]; if (left <= 0 && scores[l] > 0) return l; }
  return -1;
}
/** Both sides' plans in a region, once a tick. */
export function plan(war, front, land, hours, behind) {
  for (const side of [THEM, US]) {
    if (front.plan[side] > hours) continue;
    const [quick, slow] = WAR.EVERY_H[side], under = front.lanes.filter(lane => lane.op && lane.op.side === side).length;
    // the side that is behind looks more often
    front.plan[side] = round(hours + between(front, quick, slow) / (1 + 1.6 * behind[side]));
    if (under >= WAR.HOT[side]) continue;
    const l = pick(front, land.list.map((own, i) => wish(war, front, own, i, side, hours, behind)));
    if (l < 0) continue;
    const lane = front.lanes[l], own = land.list[l], crossing = Boolean(waterAt(own, side, lane.at)) && !lane.head;
    lane.op = newOp(front, side, crossing, hours);
    tell(war, front, 'gathering', side, l, crossing ? { crossing } : null);
    if (crossing) continue;
    const sent = send(war, lane, side, WAR.SEND[side]), aid = send(war, lane, other(side), WAR.AID);
    if (sent[MEN] + sent[ARMOUR] >= 8) tell(war, front, 'reservesSent', side, l, { squads: Math.round(sent[MEN]), vehicles: Math.round(sent[ARMOUR]) });
    if (aid[MEN] + aid[ARMOUR] >= 5) tell(war, front, 'reservesSent', other(side), l, { squads: Math.round(aid[MEN]), vehicles: Math.round(aid[ARMOUR]) });
  }
}
