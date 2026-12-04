// The scenic tour in the world and on the map: a marker over every sight (the next one bright,
// the ones still to come dim, the ones shown hidden) and numbered sights on the nav map.
import { SCENIC } from '../config.js';
import { createMarker } from '../shared/marker-view.js';
import { drawDot, drawLabel, projectOnMap } from '../shared/map-view.js';
import { markerPoint } from './sights-model.js';

const MAP_NEXT = '#ffb23e';
const MAP_LATER = 'rgba(238,244,246,0.85)';
const MAP_DONE = '#63e08a';
const MAP_MARGIN_PX = 4;

function markerState(index, nextIndex, seen) {
  if (seen) return 'hidden';
  return index === nextIndex ? 'next' : 'later';
}

/**
 * createTourView(sim, tour) -> { update(seen, nextIndex, timeS), dispose() }
 * tour: the sights in order; seen: array of booleans; nextIndex: the sight to fly to (or -1).
 */
export function createTourView(sim, tour) {
  const world = sim.world;
  const markers = tour.map(sight => {
    const point = markerPoint(sight, SCENIC);
    const marker = createMarker(point, Math.max(0, world.heightAt(sight.x, sight.z)));
    world.track(marker.object);
    return marker;
  });
  const state = { seen: tour.map(() => false), nextIndex: 0 };

  function drawSight(g, view, sight, index) {
    const point = projectOnMap(view, sight.x, sight.z, MAP_MARGIN_PX);
    if (!point) return;
    const seen = state.seen[index];
    const next = index === state.nextIndex;
    const color = seen ? MAP_DONE : next ? MAP_NEXT : MAP_LATER;
    drawDot(g, view, point, color);
    drawLabel(g, view, point, next ? (index + 1) + ' ' + sight.name : String(index + 1), color);
  }

  const removeLayer = sim.map.addLayer((g, view) => {
    tour.forEach((sight, index) => drawSight(g, view, sight, index));
  });

  function update(seen, nextIndex, timeS) {
    state.seen = seen;
    state.nextIndex = nextIndex;
    for (let i = 0; i < markers.length; i++) {
      markers[i].setState(markerState(i, nextIndex, seen[i]));
      markers[i].animate(timeS);
    }
  }

  return { update, dispose: removeLayer };
}
