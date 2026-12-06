// The circuit in the world and on the nav map: buoys at the touchdown point, gates down the glide path on final
// (task objects, removed when the task ends), and a map layer with the legs, the leg being flown and the landing lane.

import { circuitCorners, toWorld } from './circuit-model.js';

const FONT = '"Barlow Condensed","Arial Narrow",sans-serif';
const OUTLINE = 'rgba(8,14,18,0.85)';
const LEG_COLOR = 'rgba(111,224,255,0.55)';
const LEG_NOW_COLOR = '#6fe0ff';
const LANE_COLOR = '#f0b323';
const LINE_PX = 1.6;
const LEG_NOW_PX = 3;
const DASH_PX = 6;
const TD_RADIUS_PX = 4.5;
const LABEL_PX = 11;
/** corner i starts leg LEG_ORDER[i] */
const LEG_ORDER = ['upwind', 'crosswind', 'downwind', 'base', 'final'];

/** Buoys along the touchdown zone (yellow first pair) and gates down the glide path. */
export function placeMarkers(world, circuit, markers, floatDepthM) {
  const p = {};
  for (let i = 0; i < markers.BUOY_PAIRS; i++) {
    const along = markers.BUOY_FIRST_M + i * markers.BUOY_STEP_M;
    for (const side of [-1, 1]) {
      toWorld(circuit, along, side * markers.BUOY_HALF_SPACING_M, p);
      world.addBuoy(p.x, p.z, i === 0 ? 'yellow' : 'red', markers.BUOY_SCALE);
    }
  }
  for (const distance of markers.GATE_DISTANCES_M) {
    toWorld(circuit, -distance, 0, p);
    const centre = { x: p.x, y: distance * circuit.glideTan + floatDepthM, z: p.z };
    world.addGate(centre, { x: circuit.dirX, y: 0, z: circuit.dirZ }, markers.GATE_WIDTH_M, markers.GATE_HEIGHT_M);
  }
}

function strokePath(g, view, points, from, to) {
  const a = [0, 0];
  g.beginPath();
  for (let i = from; i <= to; i++) {
    view.project(points[i].x, points[i].z, a);
    if (i === from) g.moveTo(a[0], a[1]);
    else g.lineTo(a[0], a[1]);
  }
  g.stroke();
}

function drawTouchdown(g, view, circuit) {
  const unit = view.unit;
  const td = view.project(circuit.tdX, circuit.tdZ, [0, 0]);
  g.beginPath();
  g.arc(td[0], td[1], TD_RADIUS_PX * unit, 0, Math.PI * 2);
  g.fillStyle = LANE_COLOR;
  g.fill();
  g.lineWidth = LINE_PX * unit;
  g.strokeStyle = OUTLINE;
  g.stroke();
  if (!view.inside(td, 30 * unit)) return;
  g.font = `700 ${view.fontPx(LABEL_PX)}px ${FONT}`; // follows the Text size setting
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineWidth = 3 * unit;
  g.strokeText('LAND', td[0] + 8 * unit, td[1]);
  g.fillStyle = LANE_COLOR;
  g.fillText('LAND', td[0] + 8 * unit, td[1]);
}

/**
 * Adds the map layer. getState() -> { circuit, leg } (leg: the id of the leg being flown, or null), or null
 * while there is nothing to draw; the landing lane is drawn to laneEndM past the touchdown point. Returns the
 * remove function.
 */
export function addCircuitLayer(sim, getState, laneEndM) {
  let cachedCircuit = null;
  let corners = null;
  let lane = null;
  return sim.map.addLayer((g, view) => {
    const state = getState();
    if (!state || !state.circuit) return;
    if (state.circuit !== cachedCircuit) {
      cachedCircuit = state.circuit;
      corners = circuitCorners(state.circuit);
      lane = [corners[0], toWorld(state.circuit, laneEndM, 0, {})];
    }
    const unit = view.unit;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.setLineDash([DASH_PX * unit, DASH_PX * unit]);
    g.lineWidth = LINE_PX * unit;
    g.strokeStyle = LEG_COLOR;
    strokePath(g, view, corners, 0, corners.length - 1);
    g.setLineDash([]);
    g.strokeStyle = LANE_COLOR;
    g.lineWidth = LEG_NOW_PX * unit;
    strokePath(g, view, lane, 0, 1);
    const leg = LEG_ORDER.indexOf(state.leg);
    if (leg >= 0) {
      g.strokeStyle = LEG_NOW_COLOR;
      strokePath(g, view, corners, leg, leg + 1);
    }
    drawTouchdown(g, view, state.circuit);
  });
}
