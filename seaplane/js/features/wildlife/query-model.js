// Read access to the living world for other features (the `wildlife` service): plain
// descriptions of what exists and nearest-thing lookups. Pure.
// Positions are world metres, headings degrees clockwise from north (direction of travel).
import { travelHeading } from './vessel-model.js';

const RAD_TO_DEG = 180 / Math.PI;
const FULL_TURN_DEG = 360;

function headingDeg(headingRad) {
  return ((headingRad * RAD_TO_DEG) % FULL_TURN_DEG + FULL_TURN_DEG) % FULL_TURN_DEG;
}

function describeVessel(vessel) {
  return {
    id: vessel.id,
    kind: vessel.kind,
    x: vessel.x,
    z: vessel.z,
    headingDeg: headingDeg(travelHeading(vessel)),
    speedMps: vessel.speed,
    lengthM: vessel.halfLengthM * 2,
    givingWay: vessel.givingWay,
  };
}

function podIsSurfaced(pod) {
  return pod.near && pod.whales.some(whale => whale.pose.surface > 0);
}

function describePod(pod) {
  return {
    id: pod.id,
    kind: 'whale',
    species: pod.species,
    x: pod.x,
    z: pod.z,
    count: pod.whales.length,
    surfaced: podIsSurfaced(pod),
  };
}

function describeFlock(flock) {
  return {
    id: flock.id,
    kind: 'birds',
    species: flock.species,
    x: flock.homeX,
    y: flock.homeY,
    z: flock.homeZ,
    count: flock.count,
  };
}

/** Fishing boats and ferries: [{ id, kind: 'boat' | 'ferry', x, z, headingDeg, speedMps, lengthM, givingWay }]. */
export function describeVessels(world) {
  return world.lists.boat.concat(world.lists.ferry).map(describeVessel);
}

/** Whale groups: [{ id, kind: 'whale', species: 'humpback' | 'orca', x, z, count, surfaced }] (x, z: middle of the group's range). */
export function describeWhales(world) {
  return world.lists.pod.map(describePod);
}

/** Bird flocks: [{ id, kind: 'birds', species: 'gull' | 'eagle', x, y, z, count }]. */
export function describeFlocks(world) {
  return world.lists.flock.map(describeFlock);
}

/** Everything of one kind: 'boat', 'ferry', 'vessel' (both), 'whale' or 'birds'. Unknown kinds give []. */
export function describeKind(world, kind) {
  if (kind === 'vessel') return describeVessels(world);
  if (kind === 'boat' || kind === 'ferry') return world.lists[kind].map(describeVessel);
  if (kind === 'whale') return describeWhales(world);
  if (kind === 'birds') return describeFlocks(world);
  return [];
}

/**
 * The nearest thing of a kind to pos { x, z }: its description plus distanceM, or null when
 * there is none (within maxDistanceM, if given).
 */
export function nearestOfKind(world, kind, pos, maxDistanceM = Infinity) {
  let nearest = null;
  for (const item of describeKind(world, kind)) {
    const distanceM = Math.hypot(item.x - pos.x, item.z - pos.z);
    if (distanceM > maxDistanceM) continue;
    if (nearest && distanceM >= nearest.distanceM) continue;
    item.distanceM = distanceM;
    nearest = item;
  }
  return nearest;
}

/** How many things exist: { boats, ferries, whales (groups), flocks, birds }. */
export function countEntities(world) {
  let birds = 0;
  for (const flock of world.lists.flock) birds += flock.count;
  return {
    boats: world.lists.boat.length,
    ferries: world.lists.ferry.length,
    whales: world.lists.pod.length,
    flocks: world.lists.flock.length,
    birds,
  };
}
