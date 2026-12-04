// The range ring on the nav map (a sim.map.addLayer layer): a dashed circle round the aircraft as far as
// the fuel goes before the reserve, with its distance written at the top. Amber when short. Drawn only
// while some of it is on the map. Canvas only; the range comes from the caller.
import { RANGE_LOW_KM, RANGE_RING } from './config.js';

const FULL_CIRCLE = Math.PI * 2;
const SOLID = [];
const METRES_PER_KM = 1000;
/** The label sits this far above the ring's top (CSS px). */
const LABEL_LIFT_PX = 4;

function labelText(km) {
  return 'RANGE ' + (km < 10 ? km.toFixed(1) : String(Math.round(km))) + ' KM';
}

/** rangeKm() -> km, or null for no ring now. Returns the layer's draw(g, view). */
export function createRangeLayer(rangeKm) {
  const at = [0, 0];
  const dash = [0, 0];

  function drawRing(g, view, radiusPx, color) {
    const unit = view.unit;
    dash[0] = RANGE_RING.dashPx * unit;
    dash[1] = RANGE_RING.dashPx * unit * 0.6;
    g.setLineDash(dash);
    g.strokeStyle = color;
    g.lineWidth = RANGE_RING.widthPx * unit;
    g.beginPath();
    g.arc(at[0], at[1], radiusPx, 0, FULL_CIRCLE);
    g.stroke();
    g.setLineDash(SOLID);
  }

  function drawLabel(g, view, radiusPx, km, color) {
    const unit = view.unit;
    const y = at[1] - radiusPx - LABEL_LIFT_PX * unit;
    if (y < RANGE_RING.fontPx * unit) return; // off the top of the map: the ring speaks for itself
    g.font = '600 ' + RANGE_RING.fontPx * unit + 'px ' + RANGE_RING.font;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.lineWidth = 3 * unit;
    g.strokeStyle = RANGE_RING.outline;
    g.strokeText(labelText(km), at[0], y);
    g.fillStyle = color;
    g.fillText(labelText(km), at[0], y);
  }

  return function drawRange(g, view) {
    const km = rangeKm();
    if (km == null || !Number.isFinite(km)) return;
    const radiusPx = km * METRES_PER_KM * view.scale;
    if (radiusPx > view.size * Math.SQRT1_2) return; // wholly off the map
    view.project(view.centerX, view.centerZ, at);
    const color = km < RANGE_LOW_KM ? RANGE_RING.low : RANGE_RING.color;
    drawRing(g, view, Math.max(radiusPx, 1), color);
    drawLabel(g, view, radiusPx, km, color);
  };
}
