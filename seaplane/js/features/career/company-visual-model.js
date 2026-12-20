// Coast Air in the world (ARCHITECTURE 4.18.4): when a pilot's run is shown as an aircraft of the traffic (the core's
// flight model, in the player's paint), where it starts, when it goes, and what it tells the run. Pure: the run comes
// from company-model.js pilotNow, the aircraft as the traffic service describes it ({ kind, phase, x, z, headingDeg,
// heightM, distanceM, crashed }), the player as { x, z }.
//
// A visual is the company's record of an aircraft it put in the world: { id (the traffic's), run (the pilot's runs
// count when it was given its flight: the run it flies), fromId, toId (the docks of that flight) }.

function distance(a, x, z) {
  return Math.hypot(a.x - x, a.z - z);
}

/**
 * What the world shows of the run under way, for company-model.js advanceCompany: 'arrived' (moored off this run's
 * dock after landing there), 'flying' (on its way there), or null (no aircraft for this run, a wreck, or one that is
 * not flying there).
 */
export function sightOf(visual, aircraft, pilot) {
  if (!visual || !aircraft || aircraft.crashed || visual.run !== pilot.runs) return null;
  if (aircraft.kind === 'arrive') return aircraft.phase === 'moored' ? 'arrived' : 'flying';
  // a ferry is on its way there; one gone round (a pass, until it is given the way back) says nothing of when the
  // run ends
  return aircraft.kind === 'ferry' ? 'flying' : null;
}

/**
 * Where an aircraft for the run would start, if one should be shown now: { kind: 'moored', waitS } off the run's first
 * dock (while loading there, or just after, before it would be well on its way), { kind: 'air', fraction } where the
 * run puts it in the cruise (that share of its way flown), { kind: 'final' } at the start of the final to the run's
 * dock (early enough in the arrival),
 * or null (the player too far, or nothing to show: the run is due). now: pilotNow(); player: { x, z }; cfg: VISUAL;
 * run: RUN (company-config.js).
 */
export function wantedStart(now, player, cfg, run) {
  const away = distance(now, player.x, player.z);
  if (now.phase === 'due' || away > cfg.SHOW_M) return null;
  if (now.phase === 'dock') return { kind: 'moored', waitS: now.phaseLeftS };
  if (now.phase === 'depart') return now.phaseLeftS >= run.DEPART_S / 2 ? { kind: 'moored', waitS: 0 } : null;
  if (now.phase === 'cruise') return away >= cfg.POP_MIN_M ? { kind: 'air', fraction: now.fraction } : null;
  return now.phaseLeftS >= run.ARRIVE_S * cfg.ARRIVE_SHOW_LEFT ? { kind: 'final' } : null;
}

/** May an aircraft be put at this place now: on the water clear of the player, in the air not close by (no pop-in). */
export function placeAllowed(place, player, cfg) {
  const away = distance(place, player.x, player.z);
  return place.onWater ? away >= cfg.MOORED_CLEAR_M : away >= cfg.POP_MIN_M;
}

/** Is the aircraft so far from the player that it goes back to being only the run (it comes again when near)? */
export function shouldHide(aircraft, cfg) {
  return aircraft.distanceM > cfg.HIDE_M;
}

/**
 * A new flight for an aircraft already in the world, or null:
 * - moored off the dock where the pilot's next run begins (it flew the run before): the run's flight from there,
 *   waiting out what is left of the loading;
 * - gone round on the final of this run (it climbs away as a pass): the flight to the run's dock again, from where it is.
 * -> { start, run, fromId, toId }.
 */
export function nextFlightFor(visual, aircraft, pilot, now) {
  if (!visual || !aircraft || aircraft.crashed) return null;
  const moored = aircraft.kind === 'arrive' && aircraft.phase === 'moored';
  if (visual.run < pilot.runs && moored && visual.toId === now.from.id) {
    const waitS = now.phase === 'dock' ? now.phaseLeftS : 0;
    return { start: { kind: 'moored', waitS }, run: pilot.runs, fromId: now.from.id, toId: now.to.id };
  }
  if (visual.run === pilot.runs && aircraft.kind === 'pass' && aircraft.phase === 'cruise') {
    const start = { kind: 'air', x: aircraft.x, z: aircraft.z, headingDeg: aircraft.headingDeg, heightM: aircraft.heightM };
    return { start, run: pilot.runs, fromId: visual.fromId, toId: visual.toId };
  }
  return null;
}
