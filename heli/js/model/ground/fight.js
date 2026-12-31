// What happens on a lane in a quarter of an hour: supplies come and are used up, losses are made good, an attack gathers, goes
// forward and ends. Pure.
//
// The order of things when supplies fail: under LEAST_TO_ATTACK a side plans no attack (staff.js), under SPENT one under way ends and men
// are lost, and after DRY_H hours without any, ground.
import { forward, goneKm, holdAt, other, stepMAt, waterAt } from './land.js';
import { round } from './state.js';
import { nextRandom } from '../rng.js';
import { between } from './state.js';
import { ARMOUR, DRONES, DUG, GUNS, MEN, SUPPLIES, THEM, TIRED, US, WAR } from './numbers.js';
import { isCalledOff } from './help.js';
import { weigh } from './end.js';
import { tell } from './news.js';

const KM = 1000, T = WAR.TICK_H, SLOW = WAR.SLOW_TICKS, SLOW_H = SLOW * T;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** The share of a gap that is closed in one of the slow ticks when two thirds of it are in `hours`. */
const closing = hours => 1 - Math.exp(-SLOW_H / hours);

// ---- supplies ---------------------------------------------------------------------------------------------------

const works = (front, index, hours) => front.sites[index][0] <= hours;
/** How much of what a side wants comes to a lane, 0 to a little over 1: as its dumps, launch sites, yards, plants and bases stand. */
export function sourcesOf(front, land, own, side, hours) {
  const share = list => (list.length ? list.reduce((sum, index) => sum + (works(front, index, hours) ? 1 : 0), 0) / list.length : 1);
  if (side === THEM) return 0.15 + 0.6 * (!own.dump || works(front, own.dump.index, hours) ? 1 : 0) + 0.25 * (!own.launch || works(front, own.launch.index, hours) ? 1 : 0);
  return 0.35 + 0.35 * share(land.gates) + 0.1 * share(land.power) + 0.2 * (!own.base || works(front, own.base.index, hours) ? 1 : 0);
}
function supply(front, land, own, lane, side, hours, behind) {
  const row = lane.side[side], { op } = lane, gone = goneKm(own, side, lane.at);
  let come = WAR.COME * sourcesOf(front, land, own, side, hours) / (1 + Math.max(0, gone) / WAR.FAR_KM) * (1 + 0.5 * behind[side]);
  if (lane.head && lane.head[0] === side) come *= WAR.HEAD_SUPPLY;
  let use = WAR.USE;
  if (op) use += op.phase ? (op.side === side ? WAR.USE_ATTACK : WAR.USE_DEFEND) : op.side === side ? WAR.USE_GATHER : 0;
  row[SUPPLIES] = clamp(row[SUPPLIES] + (come * (1.05 - row[SUPPLIES]) * 1.6 - use) * T, 0, 1);
  if (row[SUPPLIES] < WAR.SPENT) { lane.dry ||= [0, 0]; lane.dry[side] += T; }
  else if (lane.dry) { lane.dry[side] = Math.max(0, lane.dry[side] - 3 * T); if (!lane.dry[0] && !lane.dry[1]) delete lane.dry; }
  if (row[SUPPLIES] < WAR.SPENT) row[MEN] *= 1 - WAR.DRY_LOSS * T;
}

// ---- rest, repair and the reserves ------------------------------------------------------------------------------

/** Losses are made good from the reserves, as far as these go; what a lane has too much of goes back to them. */
function refill(war, own, lane, side) {
  const row = lane.side[side], norm = WAR.NORM[side], pool = war.pool[side], { op } = lane, busy = op && op.side === side;
  const flow = closing(WAR.FILL_H) * (row[SUPPLIES] < WAR.SPENT ? 0.2 : 1);
  for (const what of [MEN, ARMOUR]) {
    // (on a lane behind wide water fewer are needed)
    const wanted = norm[what] * (own.barred ? 0.6 : 1), gap = wanted - row[what];
    if (busy && gap < 0) continue;
    const step = gap > 0 ? Math.min(gap * flow, pool[what]) : gap * flow;
    row[what] += step;
    pool[what] -= step;
  }
  row[GUNS] = Math.min(norm[GUNS], row[GUNS] + WAR.GUNS_DAY * SLOW_H / 24);
  row[DRONES] = Math.min(norm[DRONES] * (0.4 + 0.6 * row[SUPPLIES]) + 1, row[DRONES] + WAR.DRONES_DAY * SLOW_H / 24);
  row[TIRED] -= row[TIRED] * closing(WAR.REST_H * (row[SUPPLIES] < WAR.SPENT ? 3 : 1));
  if (!(op && op.phase)) row[DUG] += (1 - row[DUG]) * closing(WAR.DIG_H);
}

// ---- odds -------------------------------------------------------------------------------------------------------

/** What a side brings to an attack, and what one holds out with. */
export function strikeOf(row) {
  return ((row[MEN] + 2.3 * row[ARMOUR]) * (1 - 0.55 * row[TIRED]) + 1.2 * row[GUNS] + 0.22 * row[DRONES]) * (0.3 + 0.7 * Math.min(1, row[SUPPLIES] * 2.5));
}
export function holdOut(row, hold, behind) {
  const ground = 1 + WAR.WORTH * Math.log2(Math.max(1, hold));
  return ((row[MEN] + 1.3 * row[ARMOUR]) * (1 - 0.4 * row[TIRED]) * (1 + 0.65 * row[DUG]) * ground + 0.9 * row[GUNS] + 0.3 * row[DRONES]) * (0.35 + 0.65 * Math.min(1, row[SUPPLIES] * 3)) * (1 + behind);
}
/** How many steps a lane is ahead of its neighbours, the way a side goes. */
export function aheadOf(front, l, side) {
  const { lanes } = front, near = [lanes[l - 1], lanes[l + 1]].filter(Boolean);
  return near.reduce((least, lane) => Math.min(least, (lanes[l].at - lane.at) * forward(side)), Infinity) * 0.5 + near.reduce((sum, lane) => sum + (lanes[l].at - lane.at) * forward(side), 0) / near.length * 0.5;
}

// ---- an attack --------------------------------------------------------------------------------------------------

export function newOp(front, side, crossing, hours) {
  const whole = round(between(front, ...WAR.GATHER_H));
  return { side, phase: 0, left: whole, whole, luck: round(between(front, ...WAR.LUCK)), from: 0, men: 0, vehicles: 0, hurt: 0, crossing, broke: false, begun: hours };
}
function begin(war, front, l, lane) {
  const { op } = lane;
  op.phase = 1;
  op.whole = op.left = round(between(front, ...(op.crossing ? WAR.RAID_H : WAR.ATTACK_H)));
  op.from = lane.at;
  op.men = round(lane.side[op.side][MEN]);
  op.vehicles = Math.round(lane.side[op.side][ARMOUR] + (op.worth || 0));
  tell(war, front, 'attack', op.side, l, op.crossing ? { crossing: true } : null);
}
/** It is over: won, stopped, or a crossing that held or did not. */
function settle(war, front, l, own, lane, hours, counts) {
  const { op } = lane, row = lane.side[op.side], foe = lane.side[other(op.side)], steps = (lane.at - op.from) * forward(op.side), km = Math.round(steps * stepMAt(own, lane.at) / 100) / 10;
  delete lane.op;
  lane.rest[op.side] = round(hours + between(front, ...WAR.REST_LANE_H) * (op.crossing ? 0.7 : 1));
  row[TIRED] = clamp(row[TIRED] + (op.crossing ? 0.2 : 0.55), 0, 1);
  foe[TIRED] = clamp(foe[TIRED] + (op.crossing ? 0.05 : 0.22), 0, 1);
  const byPlayer = op.hurt >= 3;
  if (op.crossing) { crossOver(war, front, l, own, lane, op); return; }
  // whoever has just thrown an attack back looks at once whether there is something to be had
  if (steps < WAR.WON && (byPlayer || nextRandom(front) < WAR.ANSWER)) front.plan[other(op.side)] = Math.min(front.plan[other(op.side)], round(hours + between(front, ...WAR.ANSWER_H)));
  if (byPlayer && op.side === THEM) front.focus = [l, round(hours + WAR.FOCUS_H)];
  if (steps >= WAR.WON) row[DUG] = Math.min(row[DUG], 0.25);
  if (steps >= WAR.WON) weigh(front, (op.side === US ? WAR.END.WON : -WAR.END.WON) * counts); else if (byPlayer && op.side === THEM) weigh(front, WAR.END.BROKEN * counts);
  tell(war, front, steps >= WAR.WON ? 'gained' : 'stopped', op.side, l, { steps: Math.round(steps * 10) / 10, km, byPlayer });
}
/** Boats over a wide water: mostly a raid and back; once in a while a strip on the far bank is held. */
function crossOver(war, front, l, own, lane, op) {
  const water = waterAt(own, op.side, lane.at), go = forward(op.side), foe = lane.side[other(op.side)];
  const wide = water ? Math.abs(water.far - water.near) : 0;
  const chance = water && wide <= WAR.CROSS_STEPS ? WAR.CROSS * op.luck * (op.hurt >= 2 ? 0.2 : 1) * (foe[SUPPLIES] < 0.3 ? 3 : 1) : 0;
  const goal = water ? water.far + go * 1.5 : 0;
  if (nextRandom(front) >= chance || goal < own.ends[0] || goal > own.ends[1] || lane.head) { tell(war, front, 'raid', op.side, l, { byPlayer: op.hurt >= 2 }); return; }
  lane.head = [op.side, lane.at];
  // (the line of the first day can lie on the far bank already: the strip is measured from there)
  lane.at = round(go > 0 ? Math.max(lane.at + 1.5, goal) : Math.min(lane.at - 1.5, goal));
  tell(war, front, 'bridgehead', op.side, l);
}
/** A bridgehead driven back to the water is gone, and the line is where it was. */
function lookAtHead(war, front, l, own, lane) {
  if (!lane.head) return;
  const [side, home] = lane.head, go = forward(side), water = waterAt(own, side, lane.at - go * 0.5), bank = water ? water.far : home;
  if ((lane.at - (go > 0 ? Math.max(bank, home) : Math.min(bank, home))) * go > 0.35) return;
  lane.at = home;
  delete lane.head;
  delete lane.op;
  tell(war, front, 'bridgeheadLost', side, l);
}
/** How far a side may go on a lane: to the lane's end, to a wide water, and in a bridgehead not far from it. */
export function limitOf(own, lane, side) {
  const go = forward(side);
  let limit = go > 0 ? own.ends[1] - 1 : own.ends[0] + 1;
  if (lane.head && lane.head[0] === side) {
    const home = lane.head[1], water = waterAt(own, side, home), bank = water ? (go > 0 ? Math.max(water.far, home) : Math.min(water.far, home)) : home;
    return bank + go * WAR.HEAD_STEPS;
  }
  for (const [a, b] of own.waters) { const near = go > 0 ? a : b; if ((near - lane.at) * go > -1.2 && (limit - near) * go > 0) limit = near; }
  return limit;
}
function fight(war, front, l, own, lane, hours, behind, counts) {
  const { op } = lane, side = op.side, foeSide = other(side), go = forward(side), row = lane.side[side], foe = lane.side[foeSide];
  op.left = round(op.left - T);
  if (!op.phase) {
    // (no supplies, or the player has destroyed most of what stood there)
    if (row[SUPPLIES] < WAR.SPENT * 1.5 || isCalledOff(lane)) {
      if (op.hurt >= 3 && side === THEM) weigh(front, WAR.END.BROKEN * counts);
      delete lane.op; lane.rest[side] = round(hours + 24); tell(war, front, 'stopped', side, l, { steps: 0, km: 0, byPlayer: op.hurt >= 3, before: true }); return; }
    if (op.left <= 0) begin(war, front, l, lane);
    return;
  }
  // (a village or a wood is worth to whoever holds it what he has had the time to make of it)
  const hold = 1 + (holdAt(own, lane.at + go * 0.3 - (go < 0 ? 0.001 : 0)) - 1) * (WAR.RAW + (1 - WAR.RAW) * foe[DUG]), noise = 0.85 + 0.3 * nextRandom(front);
  const odds = strikeOf(row) * op.luck * noise / holdOut(foe, hold, behind[foeSide]);
  const lost = Math.min(WAR.LOSS_MOST, WAR.LOSS_ATTACK / Math.max(0.35, odds)) * T, foeLost = Math.min(WAR.LOSS_MOST, WAR.LOSS_DEFEND * odds) * T * (op.crossing ? 0.4 : 1);
  row[MEN] *= 1 - lost;
  row[ARMOUR] *= 1 - 1.7 * lost;
  row[DRONES] = Math.max(0, row[DRONES] - 0.5 * T);
  foe[MEN] *= 1 - foeLost;
  foe[ARMOUR] *= 1 - foeLost;
  foe[GUNS] *= 1 - 0.4 * foeLost;
  foe[DRONES] = Math.max(0, foe[DRONES] - 0.6 * T);
  if (!op.crossing) {
    const flank = clamp((WAR.FLANK_MOST - aheadOf(front, l, side)) / (WAR.FLANK_MOST - WAR.FLANK_FREE), 0, 1), fast = op.broke ? 1.6 : 1;
    // (from here on it is metres: a lane's steps are not all as long)
    const step = Math.min(WAR.FASTEST * fast, WAR.PACE * Math.max(0, odds - WAR.STALL) * fast) / hold * flank * T * 500 / stepMAt(own, lane.at), limit = limitOf(own, lane, side);
    const next = lane.at + go * step;
    lane.at = (limit - next) * go > 0 ? next : (limit - lane.at) * go > 0 ? limit : lane.at;
    foe[DUG] = Math.max(0.15, foe[DUG] - step * 0.28);
    row[DUG] = Math.max(0.1, row[DUG] - 0.03 * T);
    if (!op.broke && odds > WAR.BREAK_ODDS && hold < 3 && (lane.at - op.from) * go > 2) { op.broke = true; op.left += 4; op.whole += 4; tell(war, front, 'breakthrough', side, l); }
  }
  const spent = row[MEN] < op.men * WAR.BROKEN || row[SUPPLIES] < WAR.SPENT, deep = (lane.at - op.from) * go >= (op.broke ? 2 : 1) * WAR.BREAK_STEPS;
  if (op.left <= 0 || spent || deep) settle(war, front, l, own, lane, hours, counts);
}
/** Ground given up without a fight: by a side long out of supplies, or that stands far out with nobody beside it. */
function giveUp(war, front, l, own, lane) {
  for (const side of [US, THEM]) {
    const foe = other(side), go = forward(foe), limit = limitOf(own, lane, foe);
    let back = 0;
    if (lane.dry && lane.dry[side] > WAR.DRY_H && lane.dry[foe] < WAR.DRY_H && !(lane.op && lane.op.side === side)) {
      back = WAR.DRY_BACK * T / Math.sqrt(holdAt(own, lane.at));
      if (lane.dry[side] - T <= WAR.DRY_H) tell(war, front, 'fellBack', side, l);
    }
    if (!lane.op && !lane.head && aheadOf(front, l, side) > WAR.FLANK_MOST) back = Math.max(back, WAR.FLANK_BACK * T);
    if (back > 0 && (limit - lane.at) * go > back && (!own.barred || lane.head)) lane.at += go * back;
  }
}
/** One tick of one lane. behind: how much each side is helped for the ground it has lost; counts: how much an attack's end counts (end.js). */
export function tickLane(war, front, land, l, hours, behind, counts) {
  const own = land.list[l], lane = front.lanes[l], was = lane.at;
  for (const side of [US, THEM]) { supply(front, land, own, lane, side, hours, behind); if ((war.ticks + l) % SLOW === 0) refill(war, own, lane, side); }
  if (lane.op) fight(war, front, l, own, lane, hours, behind, counts);
  giveUp(war, front, l, own, lane);
  lookAtHead(war, front, l, own, lane);
  for (const row of lane.side) for (let k = 0; k < row.length; k++) row[k] = round(row[k]);
  lane.at = round(lane.at);
  // (line.js draws the line anew only when it has moved far enough: until then it is drawn where it was)
  if (lane.at !== was) lane.shown ??= was;
}
