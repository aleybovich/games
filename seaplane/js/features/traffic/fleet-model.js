// The traffic as a whole: when the next aircraft is due and when one is gone (docs/ARCHITECTURE.md 4.26). Pure.

import { firstSpawnDelayS, nextSpawnDelayS } from './spawn-model.js';

/** A fresh fleet: no aircraft, nothing due until a flight starts (startFleet). */
export function createFleet() {
  return { list: [], nextId: 1, dueInS: Infinity, flying: false };
}

/** A flight starts: everything goes, the first aircraft comes after the density's first wait. */
export function startFleet(fleet, density, rand) {
  fleet.flying = !!density;
  fleet.dueInS = density ? firstSpawnDelayS(density, rand) : Infinity;
}

/** Traffic stops (setting Off, a lesson): nothing more is due. */
export function stopFleet(fleet) {
  fleet.flying = false;
  fleet.dueInS = Infinity;
}

/** How many of the fleet's aircraft are the traffic's own (not kept by the work game's company: `keep`). */
export function ownCount(fleet) {
  let n = 0;
  for (const a of fleet.list) if (!a.keep) n++;
  return n;
}

/**
 * Counts down; true when a new aircraft should be planned now (the caller then calls spawned or retry). The company's
 * aircraft (`keep`) do not count against the density: with them in the sky the traffic comes as without.
 */
export function spawnDue(fleet, dt, density) {
  if (!fleet.flying || !density) return false;
  fleet.dueInS -= dt;
  return fleet.dueInS <= 0 && ownCount(fleet) < density.maxAlive;
}

/** An aircraft was placed (or none could be): the next one is due after the density's wait. */
export function scheduleNext(fleet, density, rand) {
  fleet.dueInS = nextSpawnDelayS(density, rand);
}

/** No place was found now: try again soon. */
export function retrySoon(fleet, seconds) {
  fleet.dueInS = seconds;
}

/**
 * Why an aircraft should go now, or null to keep it. a: { tp (pilot-model.js createTrafficPilot), crashed, crashedS, distanceM,
 * keep }.
 * - beyond RANGE.despawnM; a pass or departure at the end of its route out of sight
 * - a wreck after a while (sooner when the player is not near)
 * - moored after its arrival for a while with the player well away
 * An aircraft kept by the work game's company (`keep`) goes only far away or as a wreck: the company takes it away.
 */
export function goneReason(a, cfg) {
  const R = cfg.RANGE;
  if (a.distanceM > R.despawnM) return 'far';
  const p = a.tp.pilot;
  if (a.crashed && a.crashedS > (a.distanceM > R.detailM ? cfg.WRECK.FAR_S : cfg.WRECK.NEAR_S)) return 'wreck';
  if (a.keep) return null;
  if (p.done && a.distanceM > R.spawnMinM) return 'route';
  if (p.phase === 'moored' && p.plan.kind === 'arrive' && p.mooredS > cfg.PLACES.MOORED_MIN_S && a.distanceM > cfg.PLACES.LEAVE_M) {
    return 'moored';
  }
  return null;
}

/** Takes an aircraft out of the list. */
export function removeAircraft(fleet, a) {
  const i = fleet.list.indexOf(a);
  if (i >= 0) fleet.list.splice(i, 1);
}

/** The ids of the aircraft within radiusM of (x, z) (a reset or a rewind clears them round the player). */
export function aircraftNear(fleet, x, z, radiusM) {
  return fleet.list.filter(a => Math.hypot(a.x - x, a.z - z) < radiusM);
}
