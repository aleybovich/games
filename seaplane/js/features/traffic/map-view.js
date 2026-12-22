// Traffic on the nav map (sim.map.addLayer): every aircraft of the traffic in the world as the silhouette of its model
// (sim.map.aircraftOutline: a Sea Eagle is larger and shows its two engines) along its heading, in a colour of its
// own (map-config.js): solid in the air, dark inside on the water. The map itself adds a tick on its rim for one that
// is off the map, and the chase (sim.map.addAircraft, ARCHITECTURE 4.9).

import { MAP_MARK } from './map-config.js';

const D2R = Math.PI / 180;

/**
 * A layer drawing the aircraft in list() ([{ x, z, headingDeg, model, onWater, crashed }]); outlineOf(model): the
 * model's shape ({ points, size }: sim.map.aircraftOutline).
 */
export function createMapLayer(list, outlineOf) {
  const at = [0, 0];
  const M = MAP_MARK;

  function trace(g, outline, span, length) {
    g.beginPath();
    outline.points.forEach(([x, y], i) => (i ? g.lineTo(x * span, y * length) : g.moveTo(x * span, y * length)));
    g.closePath();
  }

  function paintFlying(g, unit) {
    g.fillStyle = M.COLOR;
    g.strokeStyle = M.EDGE;
    g.lineWidth = M.EDGE_PX * unit;
    g.fill();
    g.stroke();
  }

  function paintOnWater(g, unit) {
    g.strokeStyle = M.EDGE;
    g.lineWidth = M.WATER_EDGE_PX * unit;
    g.stroke();
    g.fillStyle = M.WATER_FILL;
    g.fill();
    g.strokeStyle = M.COLOR;
    g.lineWidth = M.WATER_LINE_PX * unit;
    g.stroke();
  }

  function drawOne(g, view, a) {
    view.project(a.x, a.z, at);
    if (!view.inside(at, M.RIM_PX * view.unit)) return;
    const outline = outlineOf(a.model);
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(a.headingDeg * D2R - view.headingRad);
    g.globalAlpha = a.crashed ? M.WRECK_ALPHA : 1;
    trace(g, outline, M.SPAN_PX * outline.size * view.unit, M.LENGTH_PX * outline.size * view.unit);
    if (a.onWater || a.crashed) paintOnWater(g, view.unit);
    else paintFlying(g, view.unit);
    g.restore();
  }

  return function drawTraffic(g, view) {
    const aircraft = list();
    g.lineJoin = 'round';
    for (let i = 0; i < aircraft.length; i++) drawOne(g, view, aircraft[i]);
  };
}
