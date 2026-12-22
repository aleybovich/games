// A Coast Air captain's aircraft as the nav map's list of aircraft reads it (sim.map.addAircraft, ARCHITECTURE 4.9),
// so that the pilot can pick it on the map and chase it, near or far. Pure. While the traffic flies the aircraft in
// the world the entry is that aircraft, live; else it is where the leg's whole flight puts it now (captain-model.js
// captainNow: the track's place, height and speed), or at its dock. The entry keeps one id for the captain, so a
// chase goes on when the aircraft comes into the world or leaves it.
import { COMPANY_MAP } from './company-config.js';
import { PLANES } from './hangar-config.js';

const KT_PER_MS = 1.944;
/** A track's height under this is on the water (m; an aircraft's middle floats about 2 m over it). */
const ON_WATER_BELOW_M = 3.5;

/** The entry's id for captain `captainId`. */
export function mapAircraftId(captainId) {
  return 'captain:' + captainId;
}

function fromTrack(entry, now) {
  const at = now.at;
  entry.x = now.x;
  entry.z = now.z;
  entry.headingDeg = now.headingDeg;
  entry.y = at ? at.y : 0;
  entry.speedKt = at ? at.speedMs * KT_PER_MS : 0;
  entry.onWater = !at || at.y < ON_WATER_BELOW_M;
  entry.crashed = false;
}

function fromWorld(entry, place) {
  entry.x = place.x;
  entry.z = place.z;
  entry.headingDeg = place.headingDeg;
  entry.y = place.y;
  entry.speedKt = place.speedKt;
  entry.onWater = place.onWater;
  entry.crashed = place.crashed;
}

/**
 * Fills `entry` (the company's own map entry: company-map-view.js draws it) with what the map's list reads. captain:
 * { id, name }; aircraft: the hangar's { type, registration } (or null); place: the traffic's place(id) of its
 * aircraft in the world ({ x, y, z, headingDeg, speedKt, onWater, crashed }), or null when none flies; now:
 * captainNow. shown is false where the aircraft has no place (in the air with no track at hand).
 */
export function fillMapAircraft(entry, captain, aircraft, place, now) {
  const plane = aircraft ? PLANES[aircraft.type] : null;
  entry.id = mapAircraftId(captain.id);
  entry.name = captain.name;
  entry.type = plane ? plane.name : '';
  entry.registration = aircraft ? aircraft.registration : '';
  entry.color = COMPANY_MAP.color;
  entry.live = !!place;
  entry.shown = !!place || !!now.placed;
  if (place) fromWorld(entry, place);
  else fromTrack(entry, now);
  return entry;
}
