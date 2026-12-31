// The state of the war: what is kept of it. Plain data, so that it can be saved and rewound; numbers are kept to three
// places, which keeps a save small and makes one that is read back the very same war. Pure.
//
//   war      v, seed, hours (since the first morning), ticks (how many times the rules were worked out), pool: for each side
//            [squads, vehicles] in reserve for all fronts, news: what has happened and not been fetched (news.js: tell), fronts
//   front    id, seed (its own run of chance), version (goes up when its line moves), lanes, plan: for each side the hour it looks for a
//            place to attack, focus: [lane, until]: where the player has just broken up an attack, and ours look for a way back, moves: [version, x0, z0, x1, z1] in cells of the held layer, taken: villages that are not whose they were
//            on the first day, sites: for each of the region's sites [the hour it works again, 0 clear 1 threatened 2 lost], hits: { id: [damage, hour] }
//   lane     at (the step the line stands at), side: [ours, theirs], each a row of numbers (numbers.js: MEN and so on), rest: for each side the hour
//            from which it can attack again; and only while there is something to say (so that a save stays small): shown (where the line is
//            drawn, when that is not where it stands), op: the attack under way, dry: hours each side has been without supplies,
//            head: [side, the step it came from]: that side is over a wide water there
//   op       side, phase 0 gathering 1 attacking, left (hours of it), whole (hours it was given), luck, from (the step it began at), men (squads it
//            began with), vehicles, hurt (how much the player did to it), shot and worth (once there is any: the vehicles the player destroyed, by their slots, and the armour they were worth), wrecks (where they burn: { slot: [x, z, heading in degrees] }), crossing (it has wide water before it), broke (its breakthrough was told), begun (the hour)
import { nextRandom } from '../rng.js';
import { FRONT_IDS } from './fronts.js';
import { landOf } from './land.js';
import { WAR } from './numbers.js';
import { isNews } from './news.js';

export const round = v => Math.round(v * 1000) / 1000;
export const between = (holder, a, b) => a + (b - a) * nextRandom(holder);
/** The end of the war as its fronts have it, [who won, the hour], or null: who has won most of them, at the hour of the one that decided it. */
export function warEnd(fronts) {
  const most = Math.floor(FRONT_IDS.length / 2) + 1;
  for (const side of [0, 1]) {
    const at = fronts.filter(front => front.over && front.over[0] === side).map(front => front.over[1]).sort((a, b) => a - b);
    if (at.length >= most) return [side, at[most - 1]];
  }
  return null;
}
/** What a save says of an end (end.js), [who won, the hour]: whole, or null. */
const mendOver = over => (Array.isArray(over) && (over[0] === 0 || over[0] === 1) && Number.isFinite(over[1]) ? [over[0], Math.max(0, over[1])] : null);
/** The lanes a side's reserves are counted by: a front that was lost has none left to give, one that was won sends its men to the others. */
export const lanesFor = (war, side) => war.fronts.reduce((sum, front) => sum + (front.over && front.over[0] !== side ? 0 : landOf(front.id).movable), 0);
/** The lanes of all fronts that can move. */
export const movableLanes = () => FRONT_IDS.reduce((sum, id) => sum + landOf(id).movable, 0);

function newLane(front) {
  const vary = () => between(front, 0.8, 1.2);
  const row = norm => [...norm.map(v => round(v * vary())), round(between(front, 0.7, 1)), round(between(front, 0.6, 1)), round(between(front, 0, 0.2))];
  return { at: 0, side: [row(WAR.NORM[0]), row(WAR.NORM[1])], rest: [0, 0] };
}
export function newFront(id, seed) {
  const front = { id, seed: seed | 0, version: 1, lanes: [], plan: [0, 0], focus: [-1, 0], moves: [], taken: [], sites: [], hits: {}, balance: 0, told: 0 };
  const { list, lanes } = landOf(id);
  front.lanes = list.map(() => newLane(front));
  front.sites = lanes.sites.map(() => [0, 0]);
  front.plan = [round(between(front, 6, 30)), round(between(front, 0.5, 5))];
  return front;
}
const seedOf = (seed, id) => { let hash = seed | 0; for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619); return hash | 0; };
export function newWar(seed = 1) {
  const lanes = movableLanes();
  return { v: WAR.VERSION, seed: seed | 0, hours: 0, ticks: 0, pool: WAR.POOL.map(row => row.map(v => round(v * lanes))), news: [], fronts: FRONT_IDS.map(id => newFront(id, seedOf(seed, id))) };
}

// ---- reading a save ---------------------------------------------------------------------------------------------

const number = (value, lo, hi, fallback) => (Number.isFinite(value) ? round(Math.min(hi, Math.max(lo, value))) : fallback);
const pair = (value, lo, hi, fallback) => (Array.isArray(value) ? [number(value[0], lo, hi, fallback[0]), number(value[1], lo, hi, fallback[1])] : fallback);
const MOST = [60, 40, 20, 60, 1, 1, 1];
function mendOp(op, hours) {
  if (!op || typeof op !== 'object' || (op.side !== 0 && op.side !== 1)) return undefined;
  const mended = {
    side: op.side, phase: op.phase === 1 ? 1 : 0, left: number(op.left, 0, 48, 1), whole: number(op.whole, 0.25, 48, 8), luck: number(op.luck, ...WAR.LUCK_MOST, 1), from: number(op.from, -50, 50, 0),
    men: number(op.men, 0, 60, 15), vehicles: number(op.vehicles, 0, 40, 4), hurt: number(op.hurt, 0, 1e4, 0), crossing: op.crossing === true, broke: op.broke === true, begun: number(op.begun, 0, 1e7, hours),
  };
  if (Array.isArray(op.shot)) { mended.shot = op.shot.filter(slot => Number.isInteger(slot) && slot >= 0 && slot < 40).slice(0, 40); mended.worth = number(op.worth, 0, 60, 0); }
  if (mended.shot && op.wrecks && typeof op.wrecks === 'object') mended.wrecks = Object.fromEntries(Object.entries(op.wrecks).filter(([slot, place]) => mended.shot.includes(Number(slot)) && Array.isArray(place) && place.length === 3 && place.every(Number.isFinite)));
  return mended;
}
function mendLane(was, own, fresh, hours) {
  if (!was || typeof was !== 'object' || !Array.isArray(was.side)) return fresh;
  const at = number(was.at, own.ends[0], own.ends[1], 0);
  const lane = { at, side: [0, 1].map(s => MOST.map((most, k) => number(was.side[s] && was.side[s][k], 0, most, fresh.side[s][k]))), rest: pair(was.rest, 0, 1e7, [0, 0]) };
  if (Number.isFinite(was.shown)) lane.shown = number(was.shown, own.ends[0], own.ends[1], at);
  if (Array.isArray(was.dry)) lane.dry = pair(was.dry, 0, 1e5, [0, 0]);
  if (was.op) lane.op = mendOp(was.op, hours);
  if (Array.isArray(was.head) && (was.head[0] === 0 || was.head[0] === 1)) lane.head = [was.head[0], number(was.head[1], -50, 50, 0)];
  return lane;
}
function mendFront(was, id, seed, hours) {
  const fresh = newFront(id, seed), { list, lanes } = landOf(id);
  // (lanes that were baked anew are others: that front begins again, the rest of the war goes on)
  if (!was || !Array.isArray(was.lanes) || was.lanes.length !== list.length) { fresh.plan = fresh.plan.map(v => round(v + hours)); return fresh; }
  const front = {
    id, seed: Number.isFinite(was.seed) ? was.seed | 0 : fresh.seed, version: Math.max(1, Math.round(number(was.version, 1, 1e9, 1))), lanes: list.map((own, l) => mendLane(was.lanes[l], own, fresh.lanes[l], hours)),
    plan: pair(was.plan, 0, 1e7, fresh.plan.map(v => round(v + hours))),
    focus: pair(was.focus, -1, 1e7, [-1, 0]),
    moves: Array.isArray(was.moves) ? was.moves.filter(row => Array.isArray(row) && row.length === 5 && row.every(Number.isFinite)).slice(-WAR.MOVES) : [],
    taken: Array.isArray(was.taken) ? [...new Set(was.taken.filter(index => Number.isInteger(index) && index >= 0 && index < lanes.villages.length))] : [],
    sites: lanes.sites.map((site, i) => { const row = Array.isArray(was.sites) && was.sites.length === lanes.sites.length ? was.sites[i] : null; return row ? [number(row[0], 0, 1e7, 0), [0, 1, 2].includes(row[1]) ? row[1] : 0] : [0, 0]; }),
    hits: {}, balance: number(was.balance, -100, 100, 0), told: Number.isFinite(was.told) && WAR.END.TOLD.includes(Math.abs(was.told)) ? was.told : 0,
  };
  for (const [key, row] of Object.entries(was.hits && typeof was.hits === 'object' ? was.hits : {}).slice(-WAR.HITS)) if (Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1])) front.hits[key] = [row[0], row[1]];
  if (mendOver(was.over)) front.over = mendOver(was.over);
  return front;
}
/**
 * A war that was saved, by this version of the game or another, made whole; null when it cannot be. A region it did not know
 * starts from its first day, one there is no more is dropped, a number that makes no sense is taken from a new war.
 */
export function mendWar(saved) {
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.fronts) || !Number.isFinite(saved.hours) || saved.hours < 0 || !Number.isFinite(saved.v) || saved.v < 1) return null;
  const fresh = newWar(Number.isFinite(saved.seed) ? saved.seed : 1), hours = saved.hours;
  const war = {
    v: WAR.VERSION, seed: fresh.seed, hours, ticks: Number.isInteger(saved.ticks) && Math.abs(saved.ticks * WAR.TICK_H - hours) <= WAR.TICK_H * 1.01 ? saved.ticks : Math.floor(hours / WAR.TICK_H + 1e-6),
    pool: Array.isArray(saved.pool) ? saved.pool.slice(0, 2).map((row, s) => pair(row, 0, 1e5, fresh.pool[s])) : fresh.pool, news: [], fronts: [],
  };
  if (war.pool.length !== 2) war.pool = fresh.pool;
  if (Array.isArray(saved.news)) war.news = saved.news.filter(row => isNews(row) && FRONT_IDS.includes(row[2]) && row[3] < landOf(row[2]).list.length).slice(-WAR.NEWS);
  war.fronts = FRONT_IDS.map(id => mendFront(saved.fronts.find(one => one && one.id === id), id, seedOf(fresh.seed, id), hours));
  const over = warEnd(war.fronts);
  if (over) war.over = over;
  return war;
}
