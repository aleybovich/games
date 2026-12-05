// Drawing helpers for the missions' nav-map layers (sim.map.addLayer, docs/ARCHITECTURE.md 4.9).
// Canvas 2D only. Sizes are CSS pixels, multiplied by view.unit (font sizes through view.fontPx, the Text size setting).

const FONT = '"Barlow Condensed","Arial Narrow",sans-serif';
const OUTLINE = 'rgba(8,14,18,0.85)';
const LABEL_GAP_PX = 7;
const LABEL_SIZE_PX = 11;
const LABEL_OUTLINE_PX = 3;
const DOT_RADIUS_PX = 4.5;
const LINE_PX = 1.2;
const FULL_TURN = Math.PI * 2;

const projected = [0, 0];

/** Projects a world point; returns the shared [px, py] array, or null when it is off the map. */
export function projectOnMap(view, x, z, marginPx) {
  view.project(x, z, projected);
  return view.inside(projected, (marginPx || 0) * view.unit) ? projected : null;
}

/** A small text label to the right of a point. */
export function drawLabel(g, view, point, text, color) {
  const unit = view.unit;
  g.font = `700 ${view.fontPx(LABEL_SIZE_PX)}px ${FONT}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineWidth = LABEL_OUTLINE_PX * unit;
  g.strokeStyle = OUTLINE;
  g.strokeText(text, point[0] + LABEL_GAP_PX * unit, point[1]);
  g.fillStyle = color;
  g.fillText(text, point[0] + LABEL_GAP_PX * unit, point[1]);
}

/** A filled dot with a dark outline. */
export function drawDot(g, view, point, color, radiusPx) {
  const unit = view.unit;
  g.beginPath();
  g.arc(point[0], point[1], (radiusPx || DOT_RADIUS_PX) * unit, 0, FULL_TURN);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = LINE_PX * unit;
  g.strokeStyle = OUTLINE;
  g.stroke();
}

/** A hollow ring of a world radius (m), e.g. a landing area. */
export function drawWorldRing(g, view, point, radiusM, color) {
  g.beginPath();
  g.arc(point[0], point[1], Math.max(view.unit * DOT_RADIUS_PX, radiusM * view.scale), 0, FULL_TURN);
  g.lineWidth = LINE_PX * 1.5 * view.unit;
  g.strokeStyle = color;
  g.stroke();
}

/** A triangle (a summit or landmark). */
export function drawTriangle(g, view, point, color) {
  const size = DOT_RADIUS_PX * 1.3 * view.unit;
  g.beginPath();
  g.moveTo(point[0], point[1] - size);
  g.lineTo(point[0] + size, point[1] + size * 0.8);
  g.lineTo(point[0] - size, point[1] + size * 0.8);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.lineWidth = LINE_PX * view.unit;
  g.strokeStyle = OUTLINE;
  g.stroke();
}
