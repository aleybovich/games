// Coast Air on the nav map (sim.map.addLayer; ARCHITECTURE 4.18.4): each captain's aircraft as a silhouette along its
// heading with the captain's name beside it, and a dashed line from it to the dock its leg goes to, in the company
// colour, at any distance: where the aircraft shown in the world is, else where the leg puts it.
import { COMPANY_MAP } from './company-config.js';

const D2R = Math.PI / 180;
/** The silhouette, nose up, in units of its size (as the traffic's: fuselage, wing, tailplane). */
const OUTLINE = [
  [0, -0.5], [0.07, -0.35], [0.07, -0.12], [0.5, -0.06], [0.5, 0.04], [0.07, 0.06], [0.05, 0.34],
  [0.2, 0.4], [0.2, 0.47], [0, 0.45], [-0.2, 0.47], [-0.2, 0.4], [-0.05, 0.34], [-0.07, 0.06],
  [-0.5, 0.04], [-0.5, -0.06], [-0.07, -0.12], [-0.07, -0.35],
];

/** list(): [{ name, x, z, headingDeg, target: { x, z } (the leg's dock) or null (at a dock) }], read on every redraw. */
export function createCompanyLayer(list) {
  const a = [0, 0];
  const b = [0, 0];
  const at = [0, 0];
  const M = COMPANY_MAP;

  function drawTarget(g, view, entry) {
    if (!entry.target) return;
    view.project(entry.x, entry.z, a);
    view.project(entry.target.x, entry.target.z, b);
    g.strokeStyle = M.route;
    g.lineWidth = M.routeWidthPx * view.unit;
    g.setLineDash(M.dashPx.map(px => px * view.unit));
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
    g.setLineDash([]);
  }

  function drawAircraft(g, view, entry) {
    view.project(entry.x, entry.z, at);
    if (!view.inside(at, 0)) return;
    const span = M.spanPx * view.unit;
    const length = M.lengthPx * view.unit;
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(entry.headingDeg * D2R - view.headingRad);
    g.beginPath();
    OUTLINE.forEach(([x, y], i) => (i ? g.lineTo(x * span, y * length) : g.moveTo(x * span, y * length)));
    g.closePath();
    g.fillStyle = M.color;
    g.strokeStyle = M.outline;
    g.lineWidth = M.outlinePx * view.unit;
    g.fill();
    g.stroke();
    g.restore();
    g.font = '600 ' + view.fontPx(M.labelFontPx) + 'px ' + M.font;
    g.textBaseline = 'middle';
    g.lineWidth = 3 * view.unit;
    g.strokeStyle = M.outline;
    g.fillStyle = M.label;
    const x = at[0] + M.labelGapPx * view.unit;
    g.strokeText(entry.name, x, at[1]);
    g.fillText(entry.name, x, at[1]);
  }

  return function drawCompany(g, view) {
    const entries = list();
    if (!entries.length) return;
    g.lineJoin = 'round';
    for (const entry of entries) drawTarget(g, view, entry);
    for (const entry of entries) drawAircraft(g, view, entry);
  };
}
