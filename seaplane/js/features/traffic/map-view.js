// Traffic on the nav map (sim.map.addLayer): a small aircraft silhouette along its heading for every aircraft within
// RANGE.mapM of the player, as a traffic display shows it: the silhouette of its model (sim.map.aircraftOutline: a Sea
// Eagle is larger and shows its two engines). Nothing farther.

import { MAP_ICON, RANGE } from './config.js';

const D2R = Math.PI / 180;

/**
 * A layer drawing the aircraft in list() ([{ x, z, headingDeg, distanceM, model }]) within range; outlineOf(model):
 * the model's shape ({ points, size }: sim.map.aircraftOutline).
 */
export function createMapLayer(list, outlineOf) {
  const at = [0, 0];

  function drawOne(g, view, a) {
    view.project(a.x, a.z, at);
    if (!view.inside(at, 0)) return;
    const outline = outlineOf(a.model);
    const span = MAP_ICON.SPAN_PX * outline.size * view.unit;
    const length = MAP_ICON.LENGTH_PX * outline.size * view.unit;
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(a.headingDeg * D2R - view.headingRad);
    g.beginPath();
    outline.points.forEach(([x, y], i) => (i ? g.lineTo(x * span, y * length) : g.moveTo(x * span, y * length)));
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  return function drawTraffic(g, view) {
    const aircraft = list();
    if (!aircraft.length) return;
    g.fillStyle = MAP_ICON.FILL;
    g.strokeStyle = MAP_ICON.OUTLINE;
    g.lineWidth = MAP_ICON.OUTLINE_PX * view.unit;
    g.lineJoin = 'round';
    for (let i = 0; i < aircraft.length; i++) {
      if (aircraft[i].distanceM <= RANGE.mapM) drawOne(g, view, aircraft[i]);
    }
  };
}
