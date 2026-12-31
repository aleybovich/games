// The ground war's front door: everything the rest of the game may ask of it. All fronts are one war, in one plain state; the two the player
// is not at go on as the third does, without their maps. docs/ground/REPORT.md has an example of use and what to know before
// connecting it. Pure.
import { lanesOf, FRONT_IDS } from './fronts.js';
import { hitThing, thingsNear } from './nearby.js';
import { drawnLine, heldAt, paint } from './line.js';
import { lookAtSites, openNews, placeAt } from './news.js';
import { landOf } from './land.js';
import { vehiclesOf } from './help.js';
import { mendWar as mend, newWar as begin } from './state.js';
import { step } from './step.js';
export { statusOf } from './end.js';

const frontOf = (war, regionId) => {
  const front = war.fronts.find(one => one.id === regionId);
  if (!front) throw new Error('the war has no front ' + regionId);
  return front;
};
/** Whether the war knows a region: one without lanes has none. */
export const hasFront = regionId => FRONT_IDS.includes(regionId);

/** The state of all fronts on the first morning: plain data, JSON-safe. */
export function newWar(seed = 1) {
  const war = begin(seed);
  for (const front of war.fronts) lookAtSites(war, front, 0, true);
  return war;
}
/** A saved state made whole, or null when it cannot be. */
export const mendWar = saved => mend(saved);
/**
 * Goes on by so many hours of the world. regionId: where the player is; help: what was done there since the last step (help.js); the
 * other fronts go on all the same. Changes the state it is given, and returns it.
 */
export const stepWar = (war, hours, regionId = '', help = null) => step(war, hours, regionId, help);

/** The line now: [[x, z], ...] in world metres, from one edge of the map to another. In the south its last part is the coast they hold. */
export function lineOf(war, regionId) {
  const { points } = drawnLine(frontOf(war, regionId)), out = [];
  for (let i = 0; i < points.length; i += 2) out.push([points[i], points[i + 1]]);
  return out;
}
/** The part of lineOf where the two sides face each other: without the coast. */
export const frontLineOf = (war, regionId) => lineOf(war, regionId).slice(0, lanesOf(regionId).columns);
/** True where they hold the ground. */
export const heldByThem = (war, regionId, x, z) => heldAt(frontOf(war, regionId), x, z);
/** Goes up by one whenever the region's line is drawn anew. */
export const versionOf = (war, regionId) => frontOf(war, regionId).version;
/**
 * Writes the held layer where it has changed since a version (0: all of it). Returns { version, x0, z0, x1, z1, boxes }, cells, both ends
 * included, or null when nothing has. boxes: the pieces that were written; the first five hold them all.
 */
export const paintHeld = (war, regionId, layer, since = 0) => paint(frontOf(war, regionId), layer, since);

/** What stands near a place: at most 60 of { id, kind, side, x, z, headingDeg, state }. fits(x, z): whether a point is dry, clear and level. */
export const nearby = (war, regionId, x, z, reachM = 6000, fits = null) => thingsNear(war, frontOf(war, regionId), x, z, reachM, fits);
/** One of those was hit. place: where it was, { x, z, headingDeg }: a vehicle that is destroyed on its way burns there. Returns { kind, side, destroyed }, or null when there is no such thing any more. */
export const hit = (war, regionId, id, damage, place = null) => hitThing(war, frontOf(war, regionId), id, damage, place);

/** Takes out what has happened since the last call, oldest first (news.js lists the types). */
export function newsOf(war) {
  const { news } = war;
  war.news = [];
  return news.map(openNews);
}
/** The attacks gathering or under way: { laneId, side, phase 'gathering' 'attacking', x, z, hoursLeft, crossing, vehicles, place { name, km } }, for the map and the radio. */
export function hotLanes(war, regionId) {
  const front = frontOf(war, regionId), lanes = lanesOf(regionId), out = [], spot = [0, 0];
  front.lanes.forEach((lane, l) => {
    if (!lane.op) return;
    lanes.pointAt((l + 0.5) * lanes.perLane, lane.at, spot);
    out.push({ laneId: l, side: lane.op.side ? 'them' : 'us', phase: lane.op.phase ? 'attacking' : 'gathering', x: Math.round(spot[0]), z: Math.round(spot[1]), hoursLeft: lane.op.left, crossing: lane.op.crossing, vehicles: vehiclesOf(lane).left, place: placeAt(landOf(regionId), spot[0], spot[1]) });
  });
  return out;
}
