// Coast Air on the nav map (sim.map.addLayer; ARCHITECTURE 4.18.4): each captain's aircraft as the silhouette of its
// model (sim.map.aircraftOutline) along its heading, in the company colour with a dark edge (solid in the air, dark
// inside on the water, as the traffic's), its captain's name on a dark plate beside it, and the way its leg's whole
// flight takes as a dashed line, at any distance: where the aircraft shown in the world is, else where the flight's
// track puts it now. The plate of a captain at a dock stands under the dock's name; plates never cover each other
// (company-map-model.js). An aircraft off the map is the map's to show (a mark on its rim, 4.9).
import { COMPANY_MAP } from './company-config.js';
import { createPlateBox, placePlates } from './company-map-model.js';

const D2R = Math.PI / 180;
/** Captains drawn on one redraw at most (their marks and boxes are made once). */
const MAX_MARKS = 8;

/**
 * list(): [{ name, model, x, z, headingDeg, onWater, shown (false: no place known, not drawn), target: { x, z } (the
 * leg's dock) or null (at a dock), way: [{ x, z }] (the flight's way) or null }], read on every redraw;
 * outlineOf(model): the model's shape ({ points, size }: sim.map.aircraftOutline).
 */
export function createCompanyLayer(list, outlineOf) {
  const a = [0, 0];
  const b = [0, 0];
  const at = [0, 0];
  const M = COMPANY_MAP;
  const marks = [];
  const boxes = [];
  for (let i = 0; i < MAX_MARKS; i++) {
    marks.push({ entry: null, x: 0, y: 0, width: 0, height: 0, moored: false });
    boxes.push(createPlateBox());
  }
  const map = { width: 0, height: 0 };
  const rule = { gap: 0, gapRow: 0, edge: 0 };
  const widths = new Map(); // a name's width at unit 1 and Small text, measured once

  function dashed(g, view) {
    g.strokeStyle = M.route;
    g.lineWidth = M.routeWidthPx * view.unit;
    g.setLineDash(M.dashPx.map(px => px * view.unit));
  }

  /** The way the leg's whole flight takes, from its mooring to the mooring at the leg's dock. */
  function drawWay(g, view, way) {
    dashed(g, view);
    g.beginPath();
    way.forEach((point, i) => {
      view.project(point.x, point.z, a);
      if (i) g.lineTo(a[0], a[1]);
      else g.moveTo(a[0], a[1]);
    });
    g.stroke();
    g.setLineDash([]);
  }

  /** With no way at hand: a straight line from the aircraft to the leg's dock. */
  function drawTarget(g, view, entry) {
    if (!entry.target || entry.shown === false) return;
    if (entry.way && entry.way.length > 1) {
      drawWay(g, view, entry.way);
      return;
    }
    view.project(entry.x, entry.z, a);
    view.project(entry.target.x, entry.target.z, b);
    dashed(g, view);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
    g.setLineDash([]);
  }

  function trace(g, outline, span, length) {
    g.beginPath();
    outline.points.forEach(([x, y], i) => (i ? g.lineTo(x * span, y * length) : g.moveTo(x * span, y * length)));
    g.closePath();
  }

  /** A dark edge all round, then the colour: solid in the air, a line round a dark inside on the water. */
  function paint(g, unit, onWater) {
    g.strokeStyle = M.outline;
    g.lineWidth = M.edgePx * unit;
    g.stroke();
    g.strokeStyle = M.color;
    g.lineWidth = (onWater ? M.waterLinePx : M.bodyPx) * unit;
    g.stroke();
    g.fillStyle = onWater ? M.waterFill : M.color;
    g.fill();
  }

  function drawSilhouette(g, view, mark) {
    const entry = mark.entry;
    const outline = outlineOf(entry.model);
    g.save();
    g.translate(mark.x, mark.y);
    g.rotate(entry.headingDeg * D2R - view.headingRad);
    trace(g, outline, M.spanPx * outline.size * view.unit, M.lengthPx * outline.size * view.unit);
    paint(g, view.unit, !!entry.onWater);
    g.restore();
  }

  function nameWidth(g, name, view) {
    let width = widths.get(name);
    if (width === undefined) {
      g.font = '700 ' + M.labelFontPx + 'px ' + M.font;
      width = g.measureText(name).width;
      widths.set(name, width);
    }
    return width * view.fontPx(M.labelFontPx) / M.labelFontPx;
  }

  /** The captains on the map this redraw, as marks with the size of their plates. -> how many. */
  function collect(g, view, entries) {
    let count = 0;
    const rim = M.rimPx * view.unit;
    for (const entry of entries) {
      if (entry.shown === false || count >= MAX_MARKS) continue;
      view.project(entry.x, entry.z, at);
      if (!view.inside(at, rim)) continue;
      const mark = marks[count++];
      mark.entry = entry;
      mark.x = at[0];
      mark.y = at[1];
      mark.width = nameWidth(g, entry.name, view) + 2 * M.platePadPx * view.unit + M.plateBarPx * view.unit;
      mark.height = view.fontPx(M.labelFontPx) * M.plateHeightEm;
      mark.moored = !entry.target;
    }
    return count;
  }

  function drawPlate(g, view, name, box) {
    const unit = view.unit;
    const bar = M.plateBarPx * unit;
    g.fillStyle = M.plate;
    g.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    g.strokeStyle = M.plateEdge;
    g.lineWidth = unit;
    g.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    g.fillStyle = M.color;
    g.fillRect(box.x0, box.y0, bar, box.y1 - box.y0);
    g.font = '700 ' + view.fontPx(M.labelFontPx) + 'px ' + M.font;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = M.label;
    g.fillText(name, box.x0 + bar + M.platePadPx * unit, (box.y0 + box.y1) / 2 + 0.5 * unit);
  }

  function drawMarks(g, view, count) {
    map.width = view.width;
    map.height = view.height;
    rule.gap = M.labelGapPx * view.unit;
    rule.gapRow = M.plateRowGapPx * view.unit;
    rule.edge = M.plateEdgePx * view.unit;
    placePlates(marks, count, map, rule, boxes);
    for (let i = 0; i < count; i++) drawSilhouette(g, view, marks[i]);
    for (let i = 0; i < count; i++) drawPlate(g, view, marks[i].entry.name, boxes[i]);
  }

  return function drawCompany(g, view) {
    const entries = list();
    if (!entries.length) return;
    g.lineJoin = 'round';
    for (const entry of entries) drawTarget(g, view, entry);
    drawMarks(g, view, collect(g, view, entries));
  };
}
