// Coast Air in the world (ARCHITECTURE 4.18.4): when a captain's leg is shown as an aircraft of the traffic (the core's
// flight model, in the player's paint), where it starts, when it goes, and what it tells the leg. Pure: the leg comes
// from captain-model.js captainNow, the aircraft as the traffic service describes it ({ kind, phase, x, z, headingDeg,
// heightM, distanceM, crashed }), the player as { x, z }.
//
// A visual is the company's record of an aircraft it put in the world: { id (the traffic's), run (the number of the
// captain's leg it was given its flight for: captain.legs then), fromId, toId (the docks of that flight) }.

function distance(a, x, z) {
  return Math.hypot(a.x - x, a.z - z);
}

/**
 * What the world shows of the leg under way, for captain-model.js stepCaptain: 'arrived' (moored off this leg's dock
 * after landing there), 'flying' (on its way there), or null (no aircraft for this leg, a wreck, one that is not
 * flying there, or a leg already delivered: its aircraft lies moored while it unloads and says nothing more).
 */
export function sightOf(visual, aircraft, captain) {
  if (!visual || visual.parked || !aircraft || aircraft.crashed || visual.run !== captain.legs) return null;
  if (!captain.leg || captain.leg.deliveredS != null) return null;
  if (aircraft.kind === 'arrive') return aircraft.phase === 'moored' ? 'arrived' : 'flying';
  // a ferry is on its way there; one gone round (a pass, until it is given the way back) says nothing of when the
  // leg ends
  return aircraft.kind === 'ferry' ? 'flying' : null;
}

/** The phases of a leg in which its whole flight is under way (captain-model.js captainNow). */
const FLIGHT_PHASES = Object.freeze(['depart', 'cruise', 'arrive']);

/**
 * Where an aircraft for the leg would start, if one should be shown now: { kind: 'moored', waitS } off the leg's first
 * dock while loading there, { kind: 'track', tS } where the leg's whole flight is now (tS seconds after it left the
 * mooring: the traffic cuts the flight from there, ferryFlightFrom, and says when no aircraft can be put at that
 * moment), { kind: 'parked', dockId } moored off the dock it is at with no flight under way (waiting for work, or
 * unloading), or null (the player too far, the leg due, or the flight's track not at hand: never from a guess). now:
 * captainNow() with the flight's track; player: { x, z }; cfg: VISUAL (company-config.js).
 */
export function wantedStart(now, player, cfg) {
  if (!now.placed || distance(now, player.x, player.z) > cfg.SHOW_M) return null;
  if (now.phase === 'dock') return { kind: 'moored', waitS: now.phaseLeftS };
  if (FLIGHT_PHASES.includes(now.phase)) return now.at ? { kind: 'track', tS: now.trackS } : null;
  const at = parkedAt(now);
  return at ? { kind: 'parked', dockId: at.id } : null;
}

/**
 * In a wind the aircraft in the world does not fly the leg's own flight (the worker flew it in a calm: its take-off
 * and landing may lie across or down the wind) but a ferry planned into the wind as it is now. Where that ferry
 * starts for `start` (wantedStart's), as the traffic's ferryFrom takes it: moored (before the take-off run: it leaves
 * when the loading is over, or at once), { kind: 'air', fraction } that far along the cruise, { kind: 'final' } early
 * in the arrival (cfg.ARRIVE_SHOW_LEFT of it left or more), or null (the take-off run, late in the arrival: nothing
 * to show now). flight: the leg's { rollS, airS, finalS, s }.
 */
export function windStart(start, flight, cfg) {
  if (start.kind === 'moored') return { kind: 'moored', waitS: Math.max(0, start.waitS) };
  const tS = start.tS;
  if (tS < flight.rollS) return { kind: 'moored', waitS: 0 };
  if (tS < flight.airS) return null;
  if (tS < flight.finalS) return { kind: 'air', fraction: (tS - flight.airS) / Math.max(1e-9, flight.finalS - flight.airS) };
  const left = (flight.s - tS) / Math.max(1e-9, flight.s - flight.finalS);
  return left >= cfg.ARRIVE_SHOW_LEFT ? { kind: 'final' } : null;
}

/** The dock a captain sits at with no flight under way (idle: its dock; unloading: the leg's dock), or null. */
export function parkedAt(now) {
  if (now.phase === 'idle') return now.from;
  if (now.phase === 'unload') return now.to;
  return null;
}

/** May an aircraft be put at this place now: on the water clear of the player, in the air not close by (no pop-in). */
export function placeAllowed(place, player, cfg) {
  const away = distance(place, player.x, player.z);
  return place.onWater ? away >= cfg.MOORED_CLEAR_M : away >= cfg.POP_MIN_M;
}

/**
 * Is a place on the water free of the company's other aircraft in the world (others: [{ x, z, onWater }]): none on the
 * water within cfg.MOORED_APART_M of it? Every company aircraft at a dock moors at the same spot off it (the ferry's):
 * a second one is not put into the first, it shows when the spot is free. A place in the air is always free.
 */
export function placeFree(place, others, cfg) {
  if (!place.onWater) return true;
  for (const other of others) if (other.onWater && distance(place, other.x, other.z) < cfg.MOORED_APART_M) return false;
  return true;
}

/**
 * Is the aircraft so far from the player that it goes back to being only the leg (it comes again when near)? Not
 * while its leg would show it again at once (`wanted`: the leg's own place is near the player, the aircraft is far
 * only because it flies another way round, into a wind): it stays, and never goes and comes again elsewhere.
 */
export function shouldHide(aircraft, cfg, wanted) {
  return aircraft.distanceM > cfg.HIDE_M && !wanted;
}

/**
 * A new flight for an aircraft already in the world, or null:
 * - moored off the dock where the captain's next leg begins (it flew the leg before, or was shown moored there,
 *   `visual.parked`): the leg's flight from there, waiting out what is left of the loading (waitS below zero: the
 *   flight left the mooring that long ago, so it starts at once);
 * - gone round on the final of this leg (it climbs away as a pass): the flight to the leg's dock again, from where it is.
 * -> { start, run, fromId, toId }.
 */
export function nextFlightFor(visual, aircraft, captain, now) {
  if (!visual || !aircraft || aircraft.crashed || !captain.leg || now.phase === 'unload') return null;
  const moored = aircraft.phase === 'moored' && (aircraft.kind === 'arrive' || !!visual.parked);
  if (visual.run < captain.legs && moored && visual.toId === now.from.id) {
    const waitS = now.phase === 'dock' ? now.phaseLeftS : -(now.trackS || 0);
    return { start: { kind: 'moored', waitS }, run: captain.legs, fromId: now.from.id, toId: now.to.id };
  }
  if (visual.run === captain.legs && aircraft.kind === 'pass' && aircraft.phase === 'cruise') {
    const start = { kind: 'air', x: aircraft.x, z: aircraft.z, headingDeg: aircraft.headingDeg, heightM: aircraft.heightM };
    return { start, run: captain.legs, fromId: visual.fromId, toId: visual.toId };
  }
  return null;
}
