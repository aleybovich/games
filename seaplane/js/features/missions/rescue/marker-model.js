// Search and rescue: where the navigation target points (PLAN 1.5). The pilot always has one. With the menu
// setting "Rescue search" on Marker (the default) it is the party itself from the start; on Area it is the middle
// of a search circle that has the party somewhere inside it, and it gives way to the party once the aircraft is
// close or has them in sight. Pure.
import { RESCUE } from '../config.js';
import { TWO_PI, distance2d, offsetPoint } from '../shared/geometry.js';

const EXACT_LABEL = 'Rescue';
const AREA_LABEL = 'Search area';

/** The setting's value, or the default (the exact marker) for anything else. */
export function searchMode(value, cfg = RESCUE) {
  return value === cfg.SEARCH_AREA ? cfg.SEARCH_AREA : cfg.SEARCH_MARKER;
}

/** The middle of a search circle that has `party` inside it, well away from its edge. */
export function searchCentre(party, rand, cfg = RESCUE) {
  const offsetM = Math.sqrt(rand()) * cfg.AREA_RADIUS_M * cfg.AREA_OFFSET_SHARE;
  return offsetPoint(party, rand() * TWO_PI, offsetM);
}

function steps(value, stepM) {
  return Math.round(value / stepM) * stepM + 0; // + 0: never -0
}

/** The exact marker follows a drifting party in steps. */
function pointAtParty(marker, party, cfg) {
  marker.exact = true;
  marker.label = EXACT_LABEL;
  marker.point.x = steps(party.x, cfg.MARKER_STEP_M);
  marker.point.z = steps(party.z, cfg.MARKER_STEP_M);
}

/**
 * createSearchMarker(party, mode, rand) -> { exact, centre: { x, z }, radiusM, point: { x, y, z }, label }
 * party: { x, z } where they are now. point and label are what the navigation target shows; centre and radiusM
 * are the circle the nav map draws while the marker is not exact.
 */
export function createSearchMarker(party, mode, rand, cfg = RESCUE) {
  const exact = searchMode(mode, cfg) === cfg.SEARCH_MARKER;
  const centre = exact ? { x: party.x, z: party.z } : searchCentre(party, rand, cfg);
  const marker = { exact, centre, radiusM: cfg.AREA_RADIUS_M, point: { x: centre.x, y: 0, z: centre.z }, label: AREA_LABEL };
  if (exact) pointAtParty(marker, party, cfg);
  return marker;
}

/** Does a search circle give way to the exact spot now? Close enough, or the party in sight. */
export function shouldSnap(marker, party, planePos, spotted, cfg = RESCUE) {
  if (marker.exact) return false;
  return Boolean(spotted) || distance2d(planePos, party) <= cfg.SNAP_RANGE_M;
}

/**
 * One update: snaps a search circle to the party when it should and keeps an exact marker on a drifting party.
 * -> true when the marker became exact just now.
 */
export function updateSearchMarker(marker, party, planePos, spotted, cfg = RESCUE) {
  const snapped = shouldSnap(marker, party, planePos, spotted, cfg);
  if (marker.exact || snapped) pointAtParty(marker, party, cfg);
  return snapped;
}
