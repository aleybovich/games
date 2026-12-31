// What a front's ground means for the war: how long each step takes, where wide water bars the way, what lies on a lane, and
// where its supplies come from. Worked out once from the baked lanes; the state of the war is not in here. Pure.
import { STEPS } from './lanes.js';
import { lanesOf } from './fronts.js';
import { THEM, US, WAR } from './numbers.js';

const KM = 1000, REACH_KM = 12;
const kept = new Map();
/** The wide waters across a lane, as [first step, last step], from what is under water on each step. */
function watersOf(ground) {
  const out = [];
  let from = -1, wet = 0, gap = 0;
  for (let i = 0; i <= ground.length; i++) {
    const water = i < ground.length ? ground[i].water : 0;
    if (water >= WAR.WIDE) { if (from < 0) { from = i; wet = 0; } wet += water; gap = 0; continue; }
    if (from < 0) continue;
    gap += 1;
    if (gap <= WAR.GAP_STEPS && i < ground.length) continue;
    if (wet >= WAR.WIDE_STEPS) out.push([from - STEPS, i - gap + 1 - STEPS]);
    from = -1;
  }
  return out;
}
/** How many times longer than open ground each step takes, whoever comes over it. */
function holdOf(lanes, l) {
  const { HOLD } = WAR, own = lanes.villages.filter(village => Math.floor(village[4] / lanes.perLane) === l);
  return lanes.ground[l].map((one, i) => {
    let hold = 1 + HOLD.WOOD * one.wood + HOLD.HEIGHT * Math.max(0, one.height) + HOLD.BUILT * one.built + HOLD.RIVER * one.crossing * (one.water < WAR.WIDE ? 1 : 0) - HOLD.ROAD * one.road;
    for (const [, , , size, , step] of own) hold += HOLD.VILLAGE[size] * Math.max(0, 1 - Math.abs(step - (i + 0.5 - STEPS)) / 1.5);
    return hold;
  });
}
const kindIs = (...kinds) => site => kinds.includes(site.kind);
/** The nearest site of a kind to a point: { index, km }. */
function nearest(lanes, test, x, z) {
  let best = null;
  lanes.sites.forEach((site, index) => {
    const km = Math.hypot(site.x - x, site.z - z) / KM;
    if (test(site) && (!best || km < best.km)) best = { index, km };
  });
  return best;
}
export function landOf(id) {
  if (kept.has(id)) return kept.get(id);
  const lanes = lanesOf(id), point = [0, 0], list = [];
  for (let l = 0; l < lanes.count; l++) {
    const middle = (l + 0.5) * lanes.perLane;
    lanes.pointAt(middle, 0, point);
    const [x, z] = point, waters = watersOf(lanes.ground[l]), hold = holdOf(lanes, l);
    const villages = lanes.villages.map((village, index) => ({ index, step: village[5], size: village[3], column: village[4] })).filter(one => Math.floor(one.column / lanes.perLane) === l).sort((a, b) => a.step - b.step);
    // on a lane whose line lies on wide water there is no land war, only raids over it
    const barred = waters.some(([a, b]) => a <= 3 && b >= -3);
    list.push({
      index: l, middle, x, z, waters, hold, villages, barred, ends: lanes.ends[l], stepM: lanes.stepM[l],
      dump: nearest(lanes, kindIs('dump'), x, z), launch: nearest(lanes, kindIs('launch'), x, z), base: nearest(lanes, kindIs('farp', 'point'), x, z),
    });
  }
  // the columns that can bring the line near a site: only those are asked about it
  const reach = lanes.sites.map(site => {
    let first = -1, last = -1;
    for (let c = 0; c < lanes.columns; c++) for (let s = -STEPS; s <= STEPS; s += 2) {
      lanes.onColumn(c, s, point);
      if (Math.hypot(point[0] - site.x, point[1] - site.z) < REACH_KM * KM) { if (first < 0) first = c; last = c; break; }
    }
    return first < 0 ? null : [Math.max(0, first - 1), Math.min(lanes.columns - 1, last + 1)];
  });
  const counted = kind => lanes.sites.map((site, index) => index).filter(index => kind(lanes.sites[index]));
  const land = { id, lanes, list, reach, gates: counted(kindIs('works', 'port')), power: counted(kindIs('power')), movable: list.filter(one => !one.barred).length };
  kept.set(id, land);
  return land;
}
export const holdAt = (own, step) => own.hold[Math.min(own.hold.length - 1, Math.max(0, Math.floor(step) + STEPS))];
export const stepMAt = (own, step) => own.stepM[Math.min(own.stepM.length - 1, Math.max(0, Math.floor(step) + STEPS))];
/** Which way a side goes forward: the enemy to greater steps, we to smaller ones. */
export const forward = side => (side === THEM ? 1 : -1);
export const other = side => (side === THEM ? US : THEM);
/**
 * The wide water between a side and the ground it wants, at a step: { near, far } as that side comes to them, or null. The line can
 * lie on either bank (or past the far one: on the first day it follows the enemy's bank): who has not crossed yet is on the near side.
 */
export function waterAt(own, side, at) {
  const go = forward(side);
  for (const [a, b] of own.waters) {
    const near = go > 0 ? a : b, far = go > 0 ? b : a;
    if ((near - at) * go <= 1.2 && (at - far) * go <= WAR.HEAD_STEPS + 1) return { near, far };
  }
  return null;
}
/** How far (kilometres) a side has gone beyond the first day's line on a lane; less than nothing when it has lost ground. */
export const goneKm = (own, side, at) => at * forward(side) * stepMAt(own, at / 2) / KM;
