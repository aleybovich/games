// Search and rescue on the nav map: home, the landmark the tip names, the pier the party is brought to, and the
// search itself: the circle they are somewhere inside (menu setting "Rescue search" on Area) or the party and the
// water to stop on. Canvas only; the yellow navigation target is drawn by the map itself (ARCHITECTURE 4.9).
import { RESCUE } from '../config.js';
import { drawDot, drawLabel, drawTriangle, drawWorldRing, projectOnMap } from '../shared/map-view.js';

const MAP = Object.freeze({ home: '#6fe0ff', landmark: 'rgba(238,244,246,0.9)', party: '#ff6a1e', pier: '#e8d6a8', marginPx: 4 });

function drawPlace(g, view, place, text, color) {
  const point = projectOnMap(view, place.x, place.z, MAP.marginPx);
  if (!point) return;
  drawDot(g, view, point, color);
  drawLabel(g, view, point, text, color);
}

function drawLandmark(g, view, landmark) {
  const peak = projectOnMap(view, landmark.x, landmark.z, MAP.marginPx);
  if (!peak) return;
  drawTriangle(g, view, peak, MAP.landmark);
  drawLabel(g, view, peak, landmark.name, MAP.landmark);
}

/** The circle the party is somewhere inside. */
function drawSearchArea(g, view, marker) {
  const centre = projectOnMap(view, marker.centre.x, marker.centre.z, -marker.radiusM * view.scale / view.unit);
  if (centre) drawWorldRing(g, view, centre, marker.radiusM, MAP.party);
}

/** The party, and round the pickup the water to stop on. */
function drawParty(g, view, search) {
  const pickup = projectOnMap(view, search.pickup.x, search.pickup.z, MAP.marginPx);
  if (pickup) drawWorldRing(g, view, pickup, RESCUE.PICKUP_RADIUS_M, MAP.party);
  const party = projectOnMap(view, search.position.x, search.position.z, MAP.marginPx);
  if (party) drawDot(g, view, party, MAP.party);
}

/**
 * createSearchMap(sim, search) -> { dispose() }
 * search: { home, landmark: { x, z, name } | null, pier: { x, z }, pickup, position (the party now), marker
 * (marker-model.js), isAboard() }. Read on every redraw, so it follows the marker and the pickup.
 */
export function createSearchMap(sim, search) {
  const remove = sim.map.addLayer((g, view) => {
    drawPlace(g, view, search.home, 'Home', MAP.home);
    drawPlace(g, view, search.pier, 'Pier', MAP.pier);
    if (search.landmark) drawLandmark(g, view, search.landmark);
    if (search.isAboard()) return;
    if (search.marker.exact) drawParty(g, view, search);
    else drawSearchArea(g, view, search.marker);
  });
  return { dispose: remove };
}
