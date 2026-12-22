// Cabins on the nav map (sim.map.addLayer). The core already draws every cabin of a loaded chunk
// as a square with a tick along its dock (ARCHITECTURE 4.7); this layer adds what the career
// knows: a ring and the name beside each discovered cabin (also far away, where no chunk is
// loaded and the core draws nothing), and a "?" beside the cabins nearby still to be found.
// Names never overlap each other or the aircraft: the nearest cabins are labelled first, each
// name goes right of its ring, else left of it, else the same a line higher or lower, and a name
// with no room is left out (its ring stays; zooming in brings it back).
import { MAP_MARK } from './config.js';

const FULL_CIRCLE = Math.PI * 2;
/** Half the side of the core's cabin square (MAP_CABIN_HALF_PX in js/core/nav-map.js), CSS px. */
const SQUARE_HALF_PX = 2.5;
/** The aircraft symbol in the middle (js/core/nav-map.js) as two boxes kept free, wings and fuselage: half sizes in CSS px. */
const AIRCRAFT_PARTS = [{ halfWidthPx: 9.5, halfHeightPx: 2.5 }, { halfWidthPx: 4.5, halfHeightPx: 9.5 }];
/** Where a name may go, in order of preference: beside the ring, then a line up or down. */
const LABEL_SPOTS = [
  { side: 'right', rows: 0 }, { side: 'left', rows: 0 },
  { side: 'right', rows: -1 }, { side: 'left', rows: -1 },
  { side: 'right', rows: 1 }, { side: 'left', rows: 1 },
];
/** A label's height as a share of its font size. */
const LABEL_HEIGHT_EM = 1.15;
/** Labels placed on one redraw at most (boxes are preallocated). */
const MAX_LABELS = 40;

function createBox() {
  return { x0: 0, y0: 0, x1: 0, y1: 0 };
}

function setBox(box, x0, y0, x1, y1) {
  box.x0 = x0;
  box.y0 = y0;
  box.x1 = x1;
  box.y1 = y1;
  return box;
}

function overlaps(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/**
 * sources: { known: Map(id -> record) of discovered cabins, loaded: Map(id -> record) of the
 * cabins of loaded chunks, nameOf(record) }. Both maps are read on every redraw, never copied.
 */
export function createCabinLayer(sources) {
  const at = [0, 0];
  const widths = new Map(); // label widths at unit 1 and Small text, so text is measured once per name
  const boxes = [];
  for (let i = 0; i < MAX_LABELS + AIRCRAFT_PARTS.length; i++) boxes.push(createBox());
  const trial = createBox();
  let placed = 0;
  /** Discovered cabins on the map this redraw, nearest the centre first (reused array). */
  const visible = [];
  const centre = { x: 0, z: 0 };
  const byDistance = (a, b) => distance2(a) - distance2(b);

  function distance2(record) {
    const dx = record.x - centre.x;
    const dz = record.z - centre.z;
    return dx * dx + dz * dz;
  }

  /** A canvas font of `canvasPx` canvas pixels. */
  function font(canvasPx) {
    return '600 ' + canvasPx + 'px ' + MAP_MARK.font;
  }

  /** The name's width in canvas pixels; text width grows with the font size (the Text size setting). */
  function labelWidth(g, name, view) {
    let width = widths.get(name);
    if (width === undefined) {
      g.font = font(MAP_MARK.labelFontPx);
      width = g.measureText(name).width;
      widths.set(name, width);
    }
    return width * view.fontPx(MAP_MARK.labelFontPx) / MAP_MARK.labelFontPx;
  }

  function isFree(box) {
    for (let i = 0; i < placed; i++) {
      if (overlaps(box, boxes[i])) return false;
    }
    return true;
  }

  function keep(box) {
    setBox(boxes[placed++], box.x0, box.y0, box.x1, box.y1);
  }

  /** Puts the name's box at `spot` in `trial`; true when that is on the map and free. */
  function trySpot(view, spot, width) {
    const unit = view.unit;
    const gap = MAP_MARK.labelGapPx * unit;
    const height = view.fontPx(MAP_MARK.labelFontPx) * LABEL_HEIGHT_EM;
    const edge = MAP_MARK.edgeMarginPx * unit;
    const x0 = spot.side === 'right' ? at[0] + gap : at[0] - gap - width;
    const y0 = at[1] + spot.rows * height - height / 2;
    setBox(trial, x0, y0, x0 + width, y0 + height);
    const onMap = trial.x0 > edge && trial.y0 > edge && trial.x1 < view.width - edge && trial.y1 < view.height - edge;
    return onMap && isFree(trial);
  }

  /** The first free spot for a name of this width (its box left in `trial`), or null. */
  function placeLabel(view, width) {
    if (placed >= boxes.length) return null;
    for (const spot of LABEL_SPOTS) {
      if (trySpot(view, spot, width)) return spot;
    }
    return null;
  }

  function keepAircraftFree(view) {
    const x = view.planeX;
    const y = view.planeY;
    const unit = view.unit;
    for (const part of AIRCRAFT_PARTS) {
      const w = part.halfWidthPx * unit;
      const h = part.halfHeightPx * unit;
      keep(setBox(trial, x - w, y - h, x + w, y + h));
    }
  }

  function drawSquare(g, unit) {
    const half = SQUARE_HALF_PX * unit;
    g.fillStyle = MAP_MARK.label;
    g.beginPath();
    g.rect(at[0] - half, at[1] - half, 2 * half, 2 * half);
    g.fill();
  }

  function drawRing(g, unit) {
    g.strokeStyle = MAP_MARK.ring;
    g.lineWidth = MAP_MARK.ringWidthPx * unit;
    g.beginPath();
    g.arc(at[0], at[1], MAP_MARK.ringRadiusPx * unit, 0, FULL_CIRCLE);
    g.stroke();
  }

  function drawLabel(g, view, name) {
    const unit = view.unit;
    const spot = placeLabel(view, labelWidth(g, name, view));
    if (!spot) return;
    keep(trial);
    const y = (trial.y0 + trial.y1) / 2;
    g.font = font(view.fontPx(MAP_MARK.labelFontPx));
    g.textAlign = 'left';
    g.lineWidth = MAP_MARK.outlinePx * unit;
    g.strokeStyle = MAP_MARK.outline;
    g.strokeText(name, trial.x0, y);
    g.fillStyle = MAP_MARK.label;
    g.fillText(name, trial.x0, y);
  }

  /** Fills `visible` with the discovered cabins on the map, nearest the centre first. */
  function collectVisible(view) {
    visible.length = 0;
    centre.x = view.centerX;
    centre.z = view.centerZ;
    for (const record of sources.known.values()) {
      view.project(record.x, record.z, at);
      if (view.inside(at, 0)) visible.push(record);
    }
    visible.sort(byDistance);
  }

  function drawKnown(g, view) {
    collectVisible(view);
    placed = 0;
    keepAircraftFree(view);
    for (const record of visible) {
      view.project(record.x, record.z, at);
      if (!sources.loaded.has(record.id)) drawSquare(g, view.unit);
      drawRing(g, view.unit);
    }
    for (const record of visible) {
      view.project(record.x, record.z, at);
      drawLabel(g, view, sources.nameOf(record));
    }
  }

  function drawUnknown(g, view) {
    const unit = view.unit;
    const offset = SQUARE_HALF_PX * unit + 1.5 * unit;
    g.font = font(view.fontPx(MAP_MARK.unknownFontPx));
    g.textAlign = 'left';
    g.lineWidth = MAP_MARK.outlinePx * unit;
    g.strokeStyle = MAP_MARK.outline;
    g.fillStyle = MAP_MARK.unknown;
    for (const record of sources.loaded.values()) {
      if (sources.known.has(record.id)) continue;
      view.project(record.x, record.z, at);
      if (!view.inside(at, 0)) continue;
      g.strokeText('?', at[0] + offset, at[1] - offset);
      g.fillText('?', at[0] + offset, at[1] - offset);
    }
  }

  return function drawCabins(g, view) {
    g.textBaseline = 'middle';
    drawUnknown(g, view);
    drawKnown(g, view);
  };
}
