// Landmarks on the nav map (sim.map.addLayer): a diamond with the kind's sign in it and the name beside it for
// every landmark found (also far away, where no chunk is loaded); with "Map landmarks: All" the loaded ones not
// found yet too, dimmer and without a name. Settlements sighted from the air are drawn the same way until the
// pilot has docked there (from then on the career feature's layer draws them).
import { MAP_MARK } from './config.js';

/** The signs, drawn in a box of -1..1 (y down) scaled to the diamond: strokes only. */
const SIGNS = {
  // a tower with a lamp and two rays
  lighthouse(g) {
    g.moveTo(-0.22, 0.6); g.lineTo(-0.12, -0.25); g.lineTo(0.12, -0.25); g.lineTo(0.22, 0.6);
    g.moveTo(-0.5, -0.45); g.lineTo(-0.2, -0.38);
    g.moveTo(0.5, -0.45); g.lineTo(0.2, -0.38);
  },
  // three pillars
  stacks(g) {
    for (const [x, top] of [[-0.4, -0.2], [0, -0.55], [0.4, 0]]) { g.moveTo(x, 0.55); g.lineTo(x, top); }
  },
  // a lip and falling lines
  waterfall(g) {
    g.moveTo(-0.5, -0.5); g.lineTo(0.05, -0.5);
    for (const x of [-0.25, 0.05, 0.3]) { g.moveTo(x, -0.35); g.lineTo(x, 0.5); }
  },
  // a tongue: a wedge narrowing downhill
  glacier(g) {
    g.moveTo(-0.5, -0.5); g.lineTo(0, 0.55); g.lineTo(0.5, -0.5);
    g.moveTo(-0.2, -0.5); g.lineTo(0, 0);
  },
  // a hull heeled over with a mast
  wreck(g) {
    g.moveTo(-0.55, 0.05); g.lineTo(-0.3, 0.45); g.lineTo(0.35, 0.3); g.lineTo(0.55, -0.15);
    g.moveTo(0, 0.35); g.lineTo(0.15, -0.5);
  },
  // a roof on stilts
  cannery(g) {
    g.moveTo(-0.5, -0.05); g.lineTo(0, -0.5); g.lineTo(0.5, -0.05); g.lineTo(-0.5, -0.05);
    for (const x of [-0.35, 0, 0.35]) { g.moveTo(x, -0.05); g.lineTo(x, 0.55); }
  },
  // a house
  village(g) {
    g.moveTo(-0.5, 0.5); g.lineTo(-0.5, -0.05); g.lineTo(0, -0.5); g.lineTo(0.5, -0.05); g.lineTo(0.5, 0.5); g.lineTo(-0.5, 0.5);
  },
  // logs: three circles' worth of strokes
  logging(g) {
    g.moveTo(-0.55, 0.45); g.lineTo(0.55, 0.45);
    g.moveTo(-0.4, 0.1); g.lineTo(0.4, 0.1);
    g.moveTo(-0.2, -0.25); g.lineTo(0.2, -0.25);
  },
  // a mast with a dish
  research(g) {
    g.moveTo(0, 0.55); g.lineTo(0, -0.55);
    g.moveTo(-0.4, -0.5); g.quadraticCurveTo(0, 0.15, 0.4, -0.5);
  },
  // a hull with a mast
  boat(g) {
    g.moveTo(-0.55, 0); g.lineTo(-0.35, 0.4); g.lineTo(0.35, 0.4); g.lineTo(0.55, 0);
    g.moveTo(0, 0); g.lineTo(0, -0.55);
  },
  // a pool and steam
  hotspring(g) {
    g.moveTo(-0.5, 0.45); g.lineTo(0.5, 0.45);
    for (const x of [-0.28, 0, 0.28]) { g.moveTo(x, 0.2); g.quadraticCurveTo(x + 0.2, -0.05, x, -0.3); g.quadraticCurveTo(x - 0.15, -0.45, x, -0.6); }
  },
};

/**
 * sources: { found: Map(id -> record) of the landmarks found, sighted: Map(id -> cabin record) of the settlements
 * sighted, hidden(record): true for a sighted settlement another layer draws, loaded(): the landmark records of the
 * loaded chunks, nameOf(record), mode(): 'found' | 'all' | 'off' }.
 */
export function createLandmarkLayer(sources) {
  const at = [0, 0];

  function font(canvasPx) {
    return '600 ' + canvasPx + 'px ' + MAP_MARK.font;
  }

  function drawDiamond(g, half, stroke) {
    g.beginPath();
    g.moveTo(at[0], at[1] - half);
    g.lineTo(at[0] + half, at[1]);
    g.lineTo(at[0], at[1] + half);
    g.lineTo(at[0] - half, at[1]);
    g.closePath();
    g.fillStyle = MAP_MARK.fill;
    g.fill();
    g.strokeStyle = stroke;
    g.stroke();
  }

  function drawSign(g, kind, half, colour) {
    const sign = SIGNS[kind];
    if (!sign) return;
    g.save();
    g.translate(at[0], at[1]);
    g.scale(half * 0.62, half * 0.62);
    g.lineWidth = 0.24;
    g.strokeStyle = colour;
    g.beginPath();
    sign(g);
    g.stroke();
    g.restore();
  }

  function drawMark(g, view, record, known) {
    const unit = view.unit;
    const half = MAP_MARK.halfPx * unit;
    g.lineWidth = 1.2 * unit;
    drawDiamond(g, half, known ? MAP_MARK.stroke : MAP_MARK.unknown);
    drawSign(g, record.kind, half, known ? MAP_MARK.sign : MAP_MARK.unknown);
  }

  function drawName(g, view, name) {
    const unit = view.unit;
    const size = view.fontPx(MAP_MARK.labelFontPx);
    g.font = font(size);
    const width = g.measureText(name).width;
    const gap = MAP_MARK.labelGapPx * unit;
    const edge = MAP_MARK.edgeMarginPx * unit;
    // right of the diamond, or left of it when the name would leave the map
    const x = at[0] + gap + width < view.width - edge ? at[0] + gap : at[0] - gap - width;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.lineWidth = MAP_MARK.outlinePx * unit;
    g.strokeStyle = MAP_MARK.outline;
    g.strokeText(name, x, at[1]);
    g.fillStyle = MAP_MARK.label;
    g.fillText(name, x, at[1]);
  }

  function onMap(view, record) {
    view.project(record.x, record.z, at);
    return view.inside(at, 0);
  }

  return function drawLandmarks(g, view) {
    const mode = sources.mode();
    if (mode === 'off') return;
    if (mode === 'all') {
      for (const record of sources.loaded()) {
        if (!sources.found.has(record.id) && onMap(view, record)) drawMark(g, view, record, false);
      }
    }
    for (const record of sources.found.values()) {
      if (!onMap(view, record)) continue;
      drawMark(g, view, record, true);
      drawName(g, view, sources.nameOf(record));
    }
    for (const record of sources.sighted.values()) {
      if (sources.hidden(record) || !onMap(view, record)) continue;
      drawMark(g, view, record, true);
      drawName(g, view, sources.nameOf(record));
    }
  };
}
