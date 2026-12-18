// Traffic on the nav map (sim.map.addLayer): a small aircraft silhouette along its heading for every aircraft within
// RANGE.mapM of the player, as a traffic display shows it. Nothing farther.

import { MAP_ICON, RANGE } from './config.js';

const D2R = Math.PI / 180;

/** The silhouette, nose up, in units of the icon's size: fuselage, wing and tailplane. */
const OUTLINE = [
  [0, -0.5], [0.07, -0.35], [0.07, -0.12], [0.5, -0.06], [0.5, 0.04], [0.07, 0.06], [0.05, 0.34],
  [0.2, 0.4], [0.2, 0.47], [0, 0.45], [-0.2, 0.47], [-0.2, 0.4], [-0.05, 0.34], [-0.07, 0.06],
  [-0.5, 0.04], [-0.5, -0.06], [-0.07, -0.12], [-0.07, -0.35],
];

/** A layer drawing the aircraft in list() ([{ x, z, headingDeg, distanceM }]) within range. */
export function createMapLayer(list) {
  const at = [0, 0];

  function drawOne(g, view, a) {
    view.project(a.x, a.z, at);
    if (!view.inside(at, 0)) return;
    const span = MAP_ICON.SPAN_PX * view.unit;
    const length = MAP_ICON.LENGTH_PX * view.unit;
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(a.headingDeg * D2R - view.headingRad);
    g.beginPath();
    OUTLINE.forEach(([x, y], i) => (i ? g.lineTo(x * span, y * length) : g.moveTo(x * span, y * length)));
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
