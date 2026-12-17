// Drawing: the frame, the glass and the sparkle. Everything is drawn with one cell side = 1 unit;
// callers scale the canvas, and pass the size of a unit in pixels so lines keep their width.
import { bounds, centroid, keySet, point, polygon, sides } from './tri.js';

/** Glass tints as [hue, saturation, lightness]. */
export const TINTS = [
  [350, 80, 54], // ruby
  [20, 90, 57], // tangerine
  [43, 94, 56], // amber
  [84, 62, 50], // lime
  [152, 64, 43], // emerald
  [178, 72, 43], // teal
  [202, 84, 59], // sky
  [228, 74, 59], // cobalt
  [268, 64, 62], // violet
  [322, 74, 63], // rose
];

const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
const segment = (from, to, dx, dy) => {
  const [x1, y1] = point(from[0], from[1]);
  const [x2, y2] = point(to[0], to[1]);
  return [x1 - dx, y1 - dy, x2 - dx, y2 - dy];
};

/** A number in [-1, 1) from an integer, the same on every device. */
function wobble(n) {
  let h = Math.imul(n | 0, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 2147483648 - 1;
}

/**
 * Drawing data of one pose of a piece, measured from the piece's centre.
 * `tones` shade each cell a little; they depend on the distance from the centre, so they stay put when the piece turns.
 */
export function poseGeometry(cells, seed = 0) {
  const [cx, cy] = centroid(cells);
  const polys = cells.map(cell => polygon(cell).map(([x, y]) => [x - cx, y - cy]));
  const edges = sides(cells);
  const box = bounds(cells);
  let radius = 0;
  for (const poly of polys) for (const [x, y] of poly) radius = Math.max(radius, Math.hypot(x, y));
  const tones = polys.map(poly => {
    const mx = (poly[0][0] + poly[1][0] + poly[2][0]) / 3;
    const my = (poly[0][1] + poly[1][1] + poly[2][1]) / 3;
    return wobble(seed * 977 + Math.round(Math.hypot(mx, my) * 97));
  });
  return {
    cells, cx, cy, polys, radius, tones, keys: keySet(cells),
    centres: polys.map(poly => [(poly[0][0] + poly[1][0] + poly[2][0]) / 3, (poly[0][1] + poly[1][1] + poly[2][1]) / 3]),
    rim: edges.rim.map(([a, b]) => segment(a, b, cx, cy)),
    inner: edges.inner.map(([a, b]) => segment(a, b, cx, cy)),
    box: { minX: box.minX - cx, maxX: box.maxX - cx, minY: box.minY - cy, maxY: box.maxY - cy, width: box.width, height: box.height },
  };
}

/** Drawing data of a frame, in the frame's own coordinates. */
export function frameGeometry(cells) {
  const edges = sides(cells);
  return {
    cells, keys: keySet(cells), box: bounds(cells),
    polys: cells.map(cell => polygon(cell)),
    rim: edges.rim.map(([a, b]) => segment(a, b, 0, 0)),
    inner: edges.inner.map(([a, b]) => segment(a, b, 0, 0)),
  };
}

function tracePolys(ctx, polys) {
  ctx.beginPath();
  for (const poly of polys) {
    ctx.moveTo(poly[0][0], poly[0][1]);
    ctx.lineTo(poly[1][0], poly[1][1]);
    ctx.lineTo(poly[2][0], poly[2][1]);
    ctx.closePath();
  }
}

function traceSegments(ctx, segments) {
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segments) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
}

/** The empty frame: dim panes waiting for glass. */
export function paintFrameBed(ctx, frame, unit) {
  const px = 1 / unit;
  tracePolys(ctx, frame.polys);
  ctx.fillStyle = 'rgba(214,222,255,0.1)';
  ctx.fill();
  traceSegments(ctx, frame.inner);
  ctx.strokeStyle = 'rgba(226,232,255,0.16)';
  ctx.lineWidth = px;
  ctx.stroke();
}

/** The lead round the frame, drawn over the glass so its edge stays crisp. */
export function paintFrameRim(ctx, frame, unit, glow = 0) {
  const px = 1 / unit;
  ctx.lineCap = 'round';
  traceSegments(ctx, frame.rim);
  ctx.strokeStyle = '#0b0a12';
  ctx.lineWidth = Math.max(5, unit * 0.16) * px;
  ctx.stroke();
  ctx.strokeStyle = glow > 0 ? `rgba(${Math.round(150 + 90 * glow)},${Math.round(158 + 70 * glow)},${Math.round(178 + 20 * glow)},1)` : '#969eb2';
  ctx.lineWidth = Math.max(2, unit * 0.07) * px;
  ctx.stroke();
}

/**
 * One piece of glass, centred on the origin.
 * @param {object} look
 * @param {number} look.unit  pixels per cell side, for line widths
 * @param {number} look.lit  0 on the bench, 1 in the frame with light behind it
 * @param {number} look.raised  0..1 while carried: casts a shadow
 * @param {number} look.ratio  device pixel ratio, for shadow sizes
 * @param {Array<number>} [look.flash]  extra brightness per cell, 0..1
 */
export function paintGlass(ctx, geo, tint, look) {
  const [h, s, l] = TINTS[tint];
  const { unit, lit, raised, ratio } = look;
  const px = 1 / unit;
  const sat = s - (1 - lit) * 12;
  const light = l - (1 - lit) * 9;

  tracePolys(ctx, geo.polys);
  ctx.fillStyle = hsl(h, sat, light);
  ctx.strokeStyle = hsl(h, sat, light);
  ctx.lineWidth = px;
  ctx.lineJoin = 'round';
  ctx.save();
  if (raised > 0.01) {
    ctx.shadowColor = `rgba(0,0,0,${0.5 * raised})`;
    ctx.shadowBlur = 22 * ratio * raised;
    ctx.shadowOffsetY = 10 * ratio * raised;
  } else if (lit > 0.01) {
    ctx.shadowColor = hsl(h, s, 62, 0.55 * lit);
    ctx.shadowBlur = unit * 0.5 * ratio * lit;
  }
  ctx.fill();
  ctx.restore();
  // a hairline in the same colour closes the seams between panes
  ctx.stroke();

  // hand-made glass: every pane a slightly different tone
  for (let i = 0; i < geo.polys.length; i++) {
    const tone = geo.tones[i];
    const flash = look.flash ? look.flash[i] : 0;
    const poly = geo.polys[i];
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    ctx.lineTo(poly[1][0], poly[1][1]);
    ctx.lineTo(poly[2][0], poly[2][1]);
    ctx.closePath();
    ctx.fillStyle = tone > 0 ? `rgba(255,255,255,${0.11 * tone})` : `rgba(8,0,24,${-0.14 * tone})`;
    ctx.fill();
    if (flash > 0.01) {
      ctx.fillStyle = `rgba(255,250,235,${0.6 * flash})`;
      ctx.fill();
    }
  }

  // light falling across the whole sheet
  const sheen = ctx.createLinearGradient(geo.box.minX, geo.box.minY, geo.box.maxX, geo.box.maxY);
  sheen.addColorStop(0, `rgba(255,255,255,${0.2 + 0.1 * lit})`);
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(10,0,30,0.2)');
  tracePolys(ctx, geo.polys);
  ctx.fillStyle = sheen;
  ctx.fill();

  ctx.lineCap = 'round';
  traceSegments(ctx, geo.inner);
  ctx.strokeStyle = hsl(h, sat, Math.min(92, light + 24), 0.5);
  ctx.lineWidth = Math.max(1, unit * 0.03) * px;
  ctx.stroke();

  traceSegments(ctx, geo.rim);
  ctx.strokeStyle = hsl(h, sat * 0.75, Math.max(8, light - 34));
  ctx.lineWidth = Math.max(1.6, unit * 0.075) * px;
  ctx.stroke();
}

/** Where a carried piece would land. */
export function paintGhost(ctx, geo, tint, unit) {
  const [h, s] = TINTS[tint];
  const px = 1 / unit;
  tracePolys(ctx, geo.polys);
  ctx.fillStyle = hsl(h, s, 62, 0.3);
  ctx.fill();
  ctx.lineCap = 'round';
  traceSegments(ctx, geo.rim);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(1.5, unit * 0.05) * px;
  ctx.stroke();
}

/** A four-pointed glint, in pixels. */
export function paintSparkle(ctx, x, y, size, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#fff8e2';
  ctx.beginPath();
  const waist = size * 0.16;
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(waist, -waist, size, 0);
  ctx.quadraticCurveTo(waist, waist, 0, size);
  ctx.quadraticCurveTo(-waist, waist, -size, 0);
  ctx.quadraticCurveTo(-waist, -waist, 0, -size);
  ctx.fill();
  ctx.restore();
}

/** An SVG path for a frame (for small pictures of levels) and the box it fills. */
export function framePath(cells) {
  const box = bounds(cells);
  const round = n => Math.round(n * 100) / 100;
  const path = cells.map(cell => {
    const [a, b, c] = polygon(cell);
    return `M${round(a[0] - box.minX)} ${round(a[1] - box.minY)}L${round(b[0] - box.minX)} ${round(b[1] - box.minY)}L${round(c[0] - box.minX)} ${round(c[1] - box.minY)}Z`;
  }).join('');
  return { path, width: round(box.width), height: round(box.height) };
}
