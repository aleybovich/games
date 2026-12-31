// The line of a front, drawn from where it stands on each lane: its points, who holds a place, and the held layer of the map.
// The line joins one point on each column, in their order, and columns never cross: so it is one line without loops, whatever
// happens. What is worked out from the state is kept beside it (not in it) for as long as the line does not move. Pure.
import { landOf } from './land.js';
import { WAR } from './numbers.js';

const PACE = 4;                               // the quick look-up has squares of so many cells of the map
/** How far a strip over a wide water reaches to either side of its lane's middle, in columns: whole, and none. */
const HEAD_COLUMNS = [1, 2.4];

// ---- from lanes to points ---------------------------------------------------------------------------------------

/**
 * The step each column's point of the line stands at, into out. Between the middles of two lanes it goes over smoothly and never past
 * either (Fritsch and Carlson's way of drawing a curve through points), so there are neither teeth nor waves.
 */
function stepsOf(front, land, out) {
  const { lanes: { columns, perLane, count, coast }, list } = land, at = front.lanes.map(lane => (lane.head ? lane.head[1] : shownAt(lane))), slope = new Float64Array(count);
  for (let l = 1; l + 1 < count; l++) {
    const a = at[l] - at[l - 1], b = at[l + 1] - at[l];
    slope[l] = a * b > 0 ? 2 * a * b / (a + b) : 0;
  }
  for (let c = 0; c < columns; c++) {
    const f = c / perLane - 0.5, l = Math.max(0, Math.min(count - 2, Math.floor(f))), t = Math.max(0, Math.min(1, f - l)), t2 = t * t, t3 = t2 * t;
    const s = (2 * t3 - 3 * t2 + 1) * at[l] + (t3 - 2 * t2 + t) * slope[l] + (3 * t2 - 2 * t3) * at[l + 1] + (t3 - t2) * slope[l + 1];
    // (a column between two lanes goes no farther than both of them do)
    const a = Math.min(count - 1, Math.floor(c / perLane)), b = c % perLane ? a : Math.max(0, a - 1);
    out[c] = Math.max(list[a].ends[0], list[b].ends[0], Math.min(list[a].ends[1], list[b].ends[1], s));
  }
  front.lanes.forEach((lane, l) => {
    if (!lane.head) return;
    const middle = (l + 0.5) * perLane, [whole, none] = HEAD_COLUMNS;
    for (let c = Math.max(0, Math.ceil(middle - none)); c <= Math.min(columns - 1, middle + none); c++) {
      const share = Math.min(1, (none - Math.abs(c - middle)) / (none - whole));
      out[c] += (shownAt(lane) - out[c]) * share;
    }
  });
  // where the front ends at the sea, it ends on their coast
  if (coast.length) out[columns - 1] = Math.min(0, out[columns - 1]);
  return out;
}
const spot = [0, 0];
/** Puts a point on the edge of the map that is nearest to it: the outermost columns run along it, give or take the rounding of a bake. */
function toEdge(point, halfW, halfH) {
  if (halfW - Math.abs(point[0]) < halfH - Math.abs(point[1])) point[0] = Math.sign(point[0]) * halfW;
  else point[1] = Math.sign(point[1]) * halfH;
}
/** The points of the line, [x, z, x, z ...]: the columns' in their order, then the coast, from where the last column meets it. */
function pointsOf(land, steps) {
  const { lanes: { columns, coast, onColumn, worldWM, worldHM } } = land, out = [];
  for (let c = 0; c < columns; c++) {
    onColumn(c, steps[c], spot);
    if (!c || (c === columns - 1 && !coast.length)) toEdge(spot, worldWM / 2, worldHM / 2);
    out.push(spot[0], spot[1]);
  }
  if (!coast.length) return Float64Array.from(out);
  let near = 0, best = Infinity;
  coast.forEach(([x, z], i) => { const d = Math.hypot(x - spot[0], z - spot[1]); if (d < best) { best = d; near = i; } });
  for (let i = near + 1; i < coast.length; i++) {
    [spot[0], spot[1]] = coast[i];
    if (i === coast.length - 1) toEdge(spot, worldWM / 2, worldHM / 2);
    out.push(spot[0], spot[1]);
  }
  return Float64Array.from(out);
}

// ---- who holds a place ------------------------------------------------------------------------------------------

/** The outline of their ground: the line, and round the outside of the map back to its beginning. */
function outlineOf(points, land) {
  const { worldWM, worldHM, theirs } = land.lanes, halfW = worldWM / 2, halfH = worldHM / 2, far = 1e6, n = points.length;
  // how far round the edge of the map a point is, clockwise as the map is looked at (north, east, south, west: 0 to 4)
  const roundAt = (x, z) => {
    const gaps = [halfH + z, halfW - x, halfH - z, halfW + x], side = gaps.indexOf(Math.min(...gaps));
    return side + (side === 0 ? x + halfW : side === 1 ? z + halfH : side === 2 ? halfW - x : halfH - z) / (side % 2 ? worldHM : worldWM);
  };
  const outward = at => { const side = Math.floor(at) % 4, t = at - Math.floor(at); return side === 0 ? [t * worldWM - halfW, -far] : side === 1 ? [far, t * worldHM - halfH] : side === 2 ? [halfW - t * worldWM, far] : [-far, halfH - t * worldHM]; };
  const corner = k => [[far, -far], [far, far], [-far, far], [-far, -far]][(k % 4 + 4) % 4];
  const start = roundAt(points[0], points[1]), end = roundAt(points[n - 2], points[n - 1]), out = [...points, ...outward(end)];
  // their ground lies to the left of the line or to its right: back round the outside, with it on the same hand
  if (theirs > 0) for (let k = Math.floor(end), last = start < end ? start : start - 4; k > last; k--) out.push(...corner(k - 1));
  else for (let k = Math.floor(end), last = start > end ? start : start + 4; k + 1 <= last; k++) out.push(...corner(k));
  out.push(...outward(start));
  return Float64Array.from(out);
}
/** For a row at height z, where the outline crosses it, sorted. */
function crossings(outline, z, from = 0, to = outline.length) {
  const out = [];
  for (let i = from; i < to; i += 2) {
    const j = i + 2 < outline.length ? i + 2 : 0, z0 = outline[i + 1], z1 = outline[j + 1];
    if (z0 > z !== z1 > z) out.push(outline[i] + (outline[j] - outline[i]) * (z - z0) / (z1 - z0));
  }
  return out.sort((a, b) => a - b);
}
/** The map in squares: 0 ours, 1 theirs, 2 and more: the line goes through, and squares[that] says how the middle is held and which pieces are there. */
function squaresOf(points, outline, land) {
  const { gridW, gridH, worldWM, worldHM } = land.lanes, w = Math.ceil(gridW / PACE), h = Math.ceil(gridH / PACE), sx = worldWM / w, sz = worldHM / h;
  const kind = new Uint16Array(w * h), mixed = [null, null];
  for (let r = 0; r < h; r++) {
    const xs = crossings(outline, (r + 0.5) * sz - worldHM / 2);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k] + worldWM / 2) / sx - 0.5)), b = Math.min(w - 1, Math.floor((xs[k + 1] + worldWM / 2) / sx - 0.5));
      for (let c = a; c <= b; c++) kind[r * w + c] = 1;
    }
  }
  for (let i = 0; i + 2 < points.length; i += 2) {
    const x0 = points[i] + worldWM / 2, z0 = points[i + 1] + worldHM / 2, x1 = points[i + 2] + worldWM / 2, z1 = points[i + 3] + worldHM / 2;
    const steps = Math.max(1, Math.ceil(Math.hypot((x1 - x0) / sx, (z1 - z0) / sz) * 4));
    for (let k = 0; k <= steps; k++) {
      const c = Math.floor((x0 + (x1 - x0) * k / steps) / sx), r = Math.floor((z0 + (z1 - z0) * k / steps) / sz);
      // (the squares beside it as well: a corner that was just cut is in the list too)
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const c1 = c + dc, r1 = r + dr;
        if (c1 < 0 || c1 >= w || r1 < 0 || r1 >= h) continue;
        const at = r1 * w + c1;
        if (kind[at] < 2) { mixed.push({ held: kind[at] === 1, pieces: [] }); kind[at] = mixed.length - 1; }
        const { pieces } = mixed[kind[at]];
        if (pieces[pieces.length - 1] !== i) pieces.push(i);
      }
    }
  }
  return { kind, mixed, w, h, sx, sz };
}
const cross = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);

// ---- what is kept beside the state ------------------------------------------------------------------------------

const drawn = new WeakMap();
/** The line of a front as it is now: { version, steps, points, outline }, worked out anew only after it has moved. */
export function drawnLine(front) {
  let line = drawn.get(front);
  if (line && line.version === front.version) return line;
  const land = landOf(front.id), steps = stepsOf(front, land, new Float64Array(land.lanes.columns));
  line = { version: front.version, steps, points: pointsOf(land, steps), outline: null, squares: null };
  drawn.set(front, line);
  return line;
}
function squares(front) {
  const line = drawnLine(front);
  if (!line.squares) {
    const land = landOf(front.id);
    line.outline ||= outlineOf(line.points, land);
    line.squares = squaresOf(line.points, line.outline, land);
  }
  return line.squares;
}
export function heldAt(front, x, z) {
  const { lanes } = landOf(front.id), { kind, mixed, w, h, sx, sz } = squares(front);
  const px = x + lanes.worldWM / 2, pz = z + lanes.worldHM / 2, c = Math.min(w - 1, Math.max(0, Math.floor(px / sx))), r = Math.min(h - 1, Math.max(0, Math.floor(pz / sz))), what = kind[r * w + c];
  if (what < 2) return what === 1;
  // from the square's middle, whose holder is known, every crossing of the line changes sides
  const { points } = drawnLine(front), { held, pieces } = mixed[what], mx = (c + 0.5) * sx - lanes.worldWM / 2, mz = (r + 0.5) * sz - lanes.worldHM / 2;
  let out = held;
  for (let k = 0; k < pieces.length; k++) {
    const i = pieces[k], ax = points[i], az = points[i + 1], bx = points[i + 2], bz = points[i + 3];
    if (cross(ax, az, bx, bz, x, z) > 0 !== cross(ax, az, bx, bz, mx, mz) > 0 && cross(x, z, mx, mz, ax, az) > 0 !== cross(x, z, mx, mz, bx, bz) > 0) out = !out;
  }
  return out;
}

// ---- moving -----------------------------------------------------------------------------------------------------

/** Where a lane's line is drawn: where it stands, but for the metres it has moved since. */
export const shownAt = lane => lane.shown ?? lane.at;
/** After a tick: draws the line where lanes have moved enough, and notes which cells of the map that changes. True when it did. */
export function redraw(front) {
  let moved = false;
  for (const lane of front.lanes) if (Math.abs(lane.at - shownAt(lane)) >= WAR.SHOW || (lane.at !== shownAt(lane) && !lane.op)) moved = true;
  if (!moved) return false;
  const was = drawnLine(front), { lanes } = landOf(front.id);
  for (const lane of front.lanes) delete lane.shown;
  front.version += 1;
  const now = drawnLine(front), cellX = lanes.worldWM / lanes.gridW, cellZ = lanes.worldHM / lanes.gridH;
  let box = null;
  const note = () => {
    if (!box) return;
    const cell = (v, half, size, most) => Math.min(most - 1, Math.max(0, Math.floor((v + half) / size)));
    front.moves.push([front.version, cell(box[0] - 2 * cellX, lanes.worldWM / 2, cellX, lanes.gridW), cell(box[1] - 2 * cellZ, lanes.worldHM / 2, cellZ, lanes.gridH), cell(box[2] + 2 * cellX, lanes.worldWM / 2, cellX, lanes.gridW), cell(box[3] + 2 * cellZ, lanes.worldHM / 2, cellZ, lanes.gridH)]);
    box = null;
  };
  const wider = (x, z) => { box = box ? [Math.min(box[0], x), Math.min(box[1], z), Math.max(box[2], x), Math.max(box[3], z)] : [x, z, x, z]; };
  for (let c = 0; c < lanes.columns; c++) {
    const same = i => i < 0 || i >= lanes.columns || was.steps[i] === now.steps[i];
    // (a column that stands still beside one that moved has its half of the line moved too)
    if (same(c - 1) && same(c) && same(c + 1)) { note(); continue; }
    wider(was.points[c * 2], was.points[c * 2 + 1]);
    wider(now.points[c * 2], now.points[c * 2 + 1]);
  }
  if (lanes.coast.length && was.steps[lanes.columns - 1] !== now.steps[lanes.columns - 1]) for (const line of [was, now]) for (let i = lanes.columns - 1; i < Math.min(line.points.length / 2, lanes.columns + 12); i++) wider(line.points[i * 2], line.points[i * 2 + 1]);
  note();
  if (front.moves.length > WAR.MOVES) front.moves.splice(0, front.moves.length - WAR.MOVES);
  return true;
}

// ---- the held layer ---------------------------------------------------------------------------------------------

/** Writes the cells of a box: 255 theirs, 0 ours, and in the cells the line goes through how much of each, so that half is the line itself. */
function paintBox(front, layer, x0, z0, x1, z1) {
  squares(front);
  const { lanes } = landOf(front.id), { points, outline } = drawnLine(front), { gridW, worldWM, worldHM } = lanes, cellX = worldWM / gridW, cellZ = worldHM / lanes.gridH;
  for (let r = z0; r <= z1; r++) {
    const xs = crossings(outline, (r + 0.5) * cellZ - worldHM / 2), row = r * gridW;
    layer.fill(0, row + x0, row + x1 + 1);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(x0, Math.ceil((xs[k] + worldWM / 2) / cellX - 0.5)), b = Math.min(x1, Math.ceil((xs[k + 1] + worldWM / 2) / cellX - 0.5) - 1);
      if (b >= a) layer.fill(255, row + a, row + b + 1);
    }
  }
  // the nearest piece says how far a cell's middle is from the line
  const near = new Map();
  for (let i = 0; i + 2 < points.length; i += 2) {
    const ax = (points[i] + worldWM / 2) / cellX - 0.5, az = (points[i + 1] + worldHM / 2) / cellZ - 0.5, bx = (points[i + 2] + worldWM / 2) / cellX - 0.5, bz = (points[i + 3] + worldHM / 2) / cellZ - 0.5;
    if (Math.max(ax, bx) < x0 - 1 || Math.min(ax, bx) > x1 + 1 || Math.max(az, bz) < z0 - 1 || Math.min(az, bz) > z1 + 1) continue;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz))) + 1;
    for (let k = 0; k <= steps; k++) {
      const c0 = Math.round(ax + dx * k / steps), r0 = Math.round(az + dz * k / steps);
      for (let r = Math.max(z0, r0 - 1); r <= Math.min(z1, r0 + 1); r++) for (let c = Math.max(x0, c0 - 1); c <= Math.min(x1, c0 + 1); c++) {
        const t = Math.min(1, Math.max(0, ((c - ax) * dx + (r - az) * dz) / l2)), far = Math.hypot(ax + dx * t - c, az + dz * t - r), at = r * gridW + c;
        if (far < 1 && !(near.get(at) <= far)) near.set(at, far);
      }
    }
  }
  for (const [at, far] of near) layer[at] = layer[at] >= 128 ? 128 + Math.round(127 * far) : 127 - Math.round(127 * far);
}
export function paint(front, layer, since) {
  const { lanes: { gridW, gridH } } = landOf(front.id);
  if (since === front.version) return null;
  const first = front.moves.length ? front.moves[0][0] : front.version + 1;
  // all of it, when it is not known what has changed since
  const known = since > 0 && since < front.version && (first <= since || front.moves.length < WAR.MOVES);      // (of the first one kept a part may be gone)
  const boxes = known ? front.moves.filter(move => move[0] > since) : [[front.version, 0, 0, gridW - 1, gridH - 1]];
  if (!boxes.length) return null;
  const out = { version: front.version, x0: gridW, z0: gridH, x1: 0, z1: 0, boxes: [] };
  for (const [, x0, z0, x1, z1] of boxes) {
    paintBox(front, layer, x0, z0, x1, z1);
    out.boxes.push({ x0, z0, x1, z1 });
    Object.assign(out, { x0: Math.min(out.x0, x0), z0: Math.min(out.z0, z0), x1: Math.max(out.x1, x1), z1: Math.max(out.z1, z1) });
  }
  return out;
}
