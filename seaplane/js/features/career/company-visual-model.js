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

/**
 * Where an aircraft for the leg would start, if one should be shown now: { kind: 'moored', waitS } off the leg's first
 * dock (while loading there, or just after, before it would be well on its way), { kind: 'air', fraction } where the
 * leg puts it in the cruise (that share of its way flown), { kind: 'final' } at the start of the final to the leg's
 * dock (early enough in the arrival), { kind: 'parked', dockId } moored off the dock it is at with no flight under way
 * (waiting for work, or unloading), or null (the player too far, or nothing to show: the leg due, or a moment of the
 * leg with no place to start from). now: captainNow(); player: { x, z }; cfg: VISUAL; captain: CAPTAIN
 * (company-config.js).
 */
export function wantedStart(now, player, cfg, captain) {
  const away = distance(now, player.x, player.z);
  if (away > cfg.SHOW_M) return null;
  if (now.phase === 'dock') return { kind: 'moored', waitS: now.phaseLeftS };
  if (now.phase === 'depart') return now.phaseLeftS >= captain.DEPART_S / 2 ? { kind: 'moored', waitS: 0 } : null;
  if (now.phase === 'cruise') return away >= cfg.POP_MIN_M ? { kind: 'air', fraction: now.fraction } : null;
  if (now.phase === 'arrive') return now.phaseLeftS >= captain.ARRIVE_S * cfg.ARRIVE_SHOW_LEFT ? { kind: 'final' } : null;
  const at = parkedAt(now);
  return at ? { kind: 'parked', dockId: at.id } : null;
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

/** Is the aircraft so far from the player that it goes back to being only the leg (it comes again when near)? */
export function shouldHide(aircraft, cfg) {
  return aircraft.distanceM > cfg.HIDE_M;
}

/**
 * A new flight for an aircraft already in the world, or null:
 * - moored off the dock where the captain's next leg begins (it flew the leg before, or was shown moored there,
 *   `visual.parked`): the leg's flight from there, waiting out what is left of the loading;
 * - gone round on the final of this leg (it climbs away as a pass): the flight to the leg's dock again, from where it is.
 * -> { start, run, fromId, toId }.
 */
export function nextFlightFor(visual, aircraft, captain, now) {
  if (!visual || !aircraft || aircraft.crashed || !captain.leg || now.phase === 'unload') return null;
  const moored = aircraft.phase === 'moored' && (aircraft.kind === 'arrive' || !!visual.parked);
  if (visual.run < captain.legs && moored && visual.toId === now.from.id) {
    const waitS = now.phase === 'dock' ? now.phaseLeftS : 0;
    return { start: { kind: 'moored', waitS }, run: captain.legs, fromId: now.from.id, toId: now.to.id };
  }
  if (visual.run === captain.legs && aircraft.kind === 'pass' && aircraft.phase === 'cruise') {
    const start = { kind: 'air', x: aircraft.x, z: aircraft.z, headingDeg: aircraft.headingDeg, heightM: aircraft.heightM };
    return { start, run: captain.legs, fromId: visual.fromId, toId: visual.toId };
  }
  return null;
}
