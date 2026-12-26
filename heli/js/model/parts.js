// A building (or a tree, or a clump of flowers) as a parts list: plain data that says what it is made of. This is
// the format a model comes in (docs/ARCHITECTURE.md, "Parts lists"): a module with one function,
//
//   export function build(add, { floors, bays } = {})
//     add.box(cx, cy, cz, w, h, d, colour, tag, yaw)           an upright box by its middle and size, turned by yaw
//                                                              (radians about the upright axis; left out: square on)
//     add.face(colour, tag, [x, y, z], [x, y, z], ...)         a flat sheet of three or more corners, none turned inward
//     add.cyl(ax, ay, az, bx, by, bz, radius, colour, tag)     an eight-sided bar between two points
//
// in metres, y up, standing on y = 0 with the middle of its ground at the origin and its entrance toward +z.
// colour is a whole number 0xrrggbb, as it should look on a screen in daylight. tag says how much the part
// matters: 'body' (the big masses: what is left from far away, and what the simulation's solids and the far boxes
// are worked out from), 'open' (doors, window surrounds, bays), 'glass' (panes: they mirror the sky and may be lit
// at night) and 'fine' (everything small). Here: the recorder such a module writes into, two helpers for modules
// of our own (a square bar, a lump of leaves), and the one function that turns a list into corners and faces for
// the picture (engine/scenery-parts.js) and for the tests that hold the picture to the solids. Pure.

/** How narrow a face is, as the fourth number of what lies behind it says it (meshOf's back): metres for each step. */
export const NARROW_METRES = 0.005;
export const TAGS = ['body', 'open', 'glass', 'fine'];
/** What a corner of the picture is, for the shader: 0 nothing special, 1..3 one of a shape's washes, 4 painted by its room, 5 glass. */
export const GROUP = { wash: 1, paint: 4, glass: 5 };
const GROUND_M = 0.02;                // a face that looks down from no higher than this lies on the ground: never seen
const PROBE_M = 0.004;                // "just outside a face": this far along its normal
const SIDES = 8;                      // a round bar has this many sides
const BUCKET_M = 2;                   // boxes are filed along x in strips of this width, to find a face's neighbours fast
const MOST_AGAINST = 24;               // a face is asked about no more neighbours than this

/** A parts list being written: what a module's build() is handed. list: the parts so far. */
export function makeAdd() {
  const list = [];
  return {
    list,
    box(cx, cy, cz, w, h, d, colour, tag = 'body', yaw = 0) {
      list.push({ shape: 'box', at: [cx, cy, cz], size: [Math.abs(w), Math.abs(h), Math.abs(d)], yaw, colour, tag });
    },
    face(colour, tag, ...points) {
      list.push({ shape: 'face', points, colour, tag });
    },
    cyl(ax, ay, az, bx, by, bz, radius, colour, tag = 'body') {
      list.push({ shape: 'cyl', from: [ax, ay, az], to: [bx, by, bz], radius, colour, tag });
    },
  };
}

/** The parts of a module: build(add, options) run into a new list. */
export function partsOf(build, options = {}) {
  const add = makeAdd();
  build(add, options);
  return add.list;
}

/**
 * The two directions across a bar from a to b, and its direction: the upright frame turned the shortest way that
 * stands y along the bar (as a modelling program turns a cylinder made upright).
 */
function across(a, b) {
  let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const length = Math.hypot(dx, dy, dz) || 1;
  dx /= length; dy /= length; dz /= length;
  const s = Math.hypot(dx, dz), kx = s > 1e-9 ? dz / s : 1, kz = s > 1e-9 ? -dx / s : 0;
  return {
    u: [dy + kx * kx * (1 - dy), kz * s, kx * kz * (1 - dy)], w: [kx * kz * (1 - dy), -kx * s, dy + kz * kz * (1 - dy)], d: [dx, dy, dz],
  };
}
const along = (end, f, cu, cw) => [end[0] + f.u[0] * cu + f.w[0] * cw, end[1] + f.u[1] * cu + f.w[1] * cw, end[2] + f.u[2] * cu + f.w[2] * cw];

/** A square bar `thick` across from a to b, for a module of our own: four sides and two ends, as faces. */
export function bar(add, a, b, thick, colour, tag = 'fine') {
  if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-6) return;
  const f = across(a, b), h = thick / 2;
  const ring = [[h, h], [h, -h], [-h, -h], [-h, h]];
  for (let k = 0; k < 4; k++) {
    const p = ring[k], q = ring[(k + 1) % 4];
    add.face(colour, tag, along(a, f, p[0], p[1]), along(a, f, q[0], q[1]), along(b, f, q[0], q[1]), along(b, f, p[0], p[1]));
  }
  add.face(colour, tag, ...ring.map(p => along(a, f, p[0], p[1])).reverse());
  add.face(colour, tag, ...ring.map(p => along(b, f, p[0], p[1])));
}

// the twelve-sided ball, a unit across the radius: its corners, and its faces worked out (each looks along
// (0, +-1, +-PHI) or a turn of that: the five corners nearest, in order round it)
const PHI = (1 + Math.sqrt(5)) / 2, INV = 1 / PHI;
const TWELVE_POINTS = [
  [-1, -1, -1], [-1, -1, 1], [-1, 1, -1], [-1, 1, 1], [1, -1, -1], [1, -1, 1], [1, 1, -1], [1, 1, 1],
  [0, -INV, -PHI], [0, -INV, PHI], [0, INV, -PHI], [0, INV, PHI], [-INV, -PHI, 0], [-INV, PHI, 0], [INV, -PHI, 0], [INV, PHI, 0],
  [-PHI, 0, -INV], [PHI, 0, -INV], [-PHI, 0, INV], [PHI, 0, INV],
].map(p => p.map(v => v / Math.sqrt(3)));
const TWELVE_FACES = [];
for (let turn = 0; turn < 3; turn++) {
  for (const a of [-1, 1]) {
    for (const b of [-PHI, PHI]) {
      const n = [0, a, b];
      for (let t = 0; t < turn; t++) n.unshift(n.pop());
      const dot = p => p[0] * n[0] + p[1] * n[1] + p[2] * n[2];
      const most = Math.max(...TWELVE_POINTS.map(dot));
      const five = TWELVE_POINTS.map((p, i) => i).filter(i => dot(TWELVE_POINTS[i]) > most - 1e-6);
      const u = Math.abs(n[0]) < 0.5 ? [1, 0, 0] : [0, 1, 0];
      const e = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
      const angle = i => Math.atan2(TWELVE_POINTS[i][0] * f[0] + TWELVE_POINTS[i][1] * f[1] + TWELVE_POINTS[i][2] * f[2], TWELVE_POINTS[i][0] * e[0] + TWELVE_POINTS[i][1] * e[1] + TWELVE_POINTS[i][2] * e[2]);
      TWELVE_FACES.push(five.sort((i, j) => angle(i) - angle(j)));
    }
  }
}
/** A twelve-sided lump (leaves, a flower head) of radius r, ry high, for a module of our own: twelve faces. */
export function ball(add, x, y, z, r, colour, tag = 'fine', ry = r) {
  for (const f of TWELVE_FACES) add.face(colour, tag, ...f.map(i => [x + TWELVE_POINTS[i][0] * r, y + TWELVE_POINTS[i][1] * ry, z + TWELVE_POINTS[i][2] * r]));
}

/** The corners of a part: a box's eight, a sheet's own, a bar's two rings. */
export function cornersOfPart(part) {
  if (part.shape === 'face') return part.points;
  if (part.shape === 'box') {
    const [x, y, z] = part.at, [w, h, d] = part.size, cos = Math.cos(part.yaw), sin = Math.sin(part.yaw);
    const out = [];
    for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const c of [-0.5, 0.5]) out.push([x + a * w * cos + c * d * sin, y + b * h, z - a * w * sin + c * d * cos]);
    return out;
  }
  const f = across(part.from, part.to), out = [];
  for (const end of [part.from, part.to]) {
    for (let k = 0; k < SIDES; k++) out.push(along(end, f, Math.cos(k / SIDES * Math.PI * 2) * part.radius, Math.sin(k / SIDES * Math.PI * 2) * part.radius));
  }
  return out;
}

/** The box a list stands in: [x0, y0, z0, x1, y1, z1]. */
export function boundsOf(list) {
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const part of list) {
    for (const p of cornersOfPart(part)) {
      for (let k = 0; k < 3; k++) {
        if (p[k] < bounds[k]) bounds[k] = p[k];
        if (p[k] > bounds[k + 3]) bounds[k + 3] = p[k];
      }
    }
  }
  return bounds;
}

// ---- a list cut into strips (a building put together bay by bay: model/buildings.js)

const CUT_MIN_M = 0.75;               // a part that reaches less than this past a cut is not cut there: it stays whole
export const OPEN = { low: [1, 4], high: [2, 8], from: 16, to: 32 };   // a part's `open`: the sides lost to a cut, by axis (x, y)

/** A flat sheet's corners with what lies beyond `at` along `axis` cut away (keep: +1 what is higher, -1 what is lower). */
function clipSheet(points, axis, at, keep) {
  const out = [];
  for (let k = 0; k < points.length; k++) {
    const a = points[k], b = points[(k + 1) % points.length];
    const da = (a[axis] - at) * keep, db = (b[axis] - at) * keep;
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

/**
 * Cuts a list across one axis (0: x, 1: y) at the heights or places `cuts` (rising) into cuts.length + 1 lists: what
 * lies before the first cut, between each two, and beyond the last. A square-on box, a flat sheet and a bar that
 * runs along the axis are cut in two where a cut goes through them, and the two new sides are marked open (they
 * are never drawn: the next strip's piece stands against them); anything else, and anything that reaches less
 * than CUT_MIN_M past a cut, stays whole in the strip its middle is in. origins: for each strip, where its own
 * zero is along the axis (every part of the strip is moved back by that much).
 */
export function cutParts(list, axis, cuts, origins) {
  const strips = origins.map(() => []);
  const stripAt = v => {
    let k = 0;
    while (k < cuts.length && cuts[k] <= v) k++;
    return k;
  };
  const moved = (p, by) => { const q = [p[0], p[1], p[2]]; q[axis] -= by; return q; };
  for (const part of list) {
    let a = Infinity, b = -Infinity;
    for (const p of cornersOfPart(part)) { a = Math.min(a, p[axis]); b = Math.max(b, p[axis]); }
    const along = part.shape === 'cyl' && [0, 1, 2].every(k => k === axis || Math.abs(part.from[k] - part.to[k]) < 1e-9);
    const whole = (part.shape === 'box' && part.yaw) || (part.shape === 'cyl' && !along);
    const inner = whole ? [] : cuts.filter(v => v > a + CUT_MIN_M && v < b - CUT_MIN_M);
    const edges = [a, ...inner, b];
    for (let k = 0; k + 1 < edges.length; k++) {
      const lo = edges[k], hi = edges[k + 1], at = stripAt((lo + hi) / 2), by = origins[at];
      const lowCut = k > 0, highCut = k + 2 < edges.length;
      let piece = null;
      if (part.shape === 'box') {
        piece = { ...part, at: moved(part.at, by), size: part.size.slice() };
        if (lowCut || highCut) {
          piece.at[axis] = (lo + hi) / 2 - by;
          piece.size[axis] = hi - lo;
          piece.open = (part.open || 0) | (lowCut ? OPEN.low[axis] : 0) | (highCut ? OPEN.high[axis] : 0);
        }
      } else if (part.shape === 'face') {
        let points = part.points;
        if (lowCut) points = clipSheet(points, axis, lo, 1);
        if (highCut) points = clipSheet(points, axis, hi, -1);
        if (points.length < 3) continue;
        piece = { ...part, points: points.map(p => moved(p, by)) };
      } else {
        const from = part.from.slice(), to = part.to.slice();
        let open = part.open || 0;
        if (lowCut || highCut) {
          const up = to[axis] > from[axis];
          const low = up ? from : to, high = up ? to : from;
          if (lowCut) { low[axis] = lo; open |= up ? OPEN.from : OPEN.to; }
          if (highCut) { high[axis] = hi; open |= up ? OPEN.to : OPEN.from; }
        }
        piece = { ...part, from: moved(from, by), to: moved(to, by), open };
      }
      delete piece.filed;
      strips[at].push(piece);
    }
  }
  return strips;
}

// ---- what lies behind a thin part

// A glazing bar, a roof's rib, a moulding: from far enough off it is narrower than a pixel, and a pixel that
// happens to fall on it is a dot. So every face knows how narrow it is, and what it lies on: the picture lets it
// take that surface's colour and light as it comes near a pixel's width (engine/scenery-shader.js), and only then.
const NARROW_MOST_M = 0.6;            // a face at least this wide never fades
const SLAB = 2.5;                     // the edge of a slab (a part this many times wider than the edge) is seen as the slab is
const BACK_REACH_M = 0.3;             // a part lies on a surface that is no further behind it than this
const BACK_MIN_M = 0.45;              // and that is at least this wide, or four times as wide as the face itself
const BACK_LEAST_M = 0.2;             // a surface narrower than this has nothing lying on it
const SAME_COLOUR = 0.6;              // a part of its surface's own colour is told from it by the light alone: it counts as this much of its width
const RING_MOST_M = 0.2;              // a ring wider than this is a wall with a window in it
const APART_M = 0.012;                // two faces over one another are drawn at least this far apart
const RING_COVER = 0.45;              // a board with this much of its front covered by a smaller one (a pane in its frame) shows as a ring

/** How narrow a flat piece is: its area over its longest edge, or that edge if it is the shorter. */
function narrowOf(points) {
  let long = 0, nx = 0, ny = 0, nz = 0;
  const p = points[0];
  for (let k = 0; k < points.length; k++) {
    const a = points[k], b = points[(k + 1) % points.length], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    long = Math.max(long, ex * ex + ey * ey + ez * ez);
    if (k < 1 || k + 1 >= points.length) continue;
    const ux = a[0] - p[0], uy = a[1] - p[1], uz = a[2] - p[2], wx = b[0] - p[0], wy = b[1] - p[1], wz = b[2] - p[2];
    nx += uy * wz - uz * wy; ny += uz * wx - ux * wz; nz += ux * wy - uy * wx;
  }
  long = Math.sqrt(long);
  return Math.min(Math.sqrt(nx * nx + ny * ny + nz * nz) / 2 / (long || 1), long);
}
/**
 * The surfaces of a list a thin part may lie on: every flat face that is not narrow, filed in squares of x and y. A
 * box's side is { part, narrow, axis, dir, at, i, j, i0, i1, j0, j1 }: where it is along its axis, and what it
 * covers of the other two; a single sheet { part, narrow, axis: -1, points, n, d }.
 */
function fileSurfaces(list) {
  const cells = new Map();
  function file(surface, x0, x1, y0, y1) {
    const s1 = Math.floor((x1 + BACK_REACH_M) / BUCKET_M), t0 = Math.floor((y0 - BACK_REACH_M) / BUCKET_M), t1 = Math.floor((y1 + BACK_REACH_M) / BUCKET_M);
    for (let s = Math.floor((x0 - BACK_REACH_M) / BUCKET_M); s <= s1; s++) {
      for (let t = t0; t <= t1; t++) {
        const key = s * 4096 + t, cell = cells.get(key);
        if (cell) cell.push(surface); else cells.set(key, [surface]);
      }
    }
  }
  for (const part of list) {
    if (part.shape === 'box' && !part.yaw) {
      const b = part.filed, size = part.size;
      for (let axis = 0; axis < 3; axis++) {
        const i = (axis + 1) % 3, j = (axis + 2) % 3, narrow = Math.min(size[i], size[j]);
        if (narrow < BACK_LEAST_M) continue;
        for (let dir = -1; dir <= 1; dir += 2) {
          const at = b[dir > 0 ? axis + 3 : axis];
          file({ part, narrow, axis, dir, at, i, j, i0: b[i], i1: b[i + 3], j0: b[j], j1: b[j + 3], n: SQUARE[axis * 2 + (dir > 0 ? 1 : 0)] },
            axis === 0 ? at : b[0], axis === 0 ? at : b[3], axis === 1 ? at : b[1], axis === 1 ? at : b[4]);
        }
      }
    } else if (part.shape === 'face') {
      const narrow = narrowOf(part.points);
      if (narrow < BACK_LEAST_M) continue;
      const [a, c, e] = part.points;
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], wx = e[0] - a[0], wy = e[1] - a[1], wz = e[2] - a[2];
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-9) continue;
      for (let k = 0; k < 3; k++) n[k] /= l;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of part.points) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      file({ part, narrow, axis: -1, points: part.points, n, d: n[0] * a[0] + n[1] * a[1] + n[2] * a[2] }, x0, x1, y0, y1);
    }
  }
  return cells;
}
const SQUARE = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
/** True when a point of a sheet's plane lies in it, or no further than `margin` outside. */
function overSheet(points, n, x, y, z, margin) {
  let sign = 0;
  for (let k = 0; k < points.length; k++) {
    const a = points[k], b = points[(k + 1) % points.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], l = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (l < 1e-9) continue;
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const side = (n[0] * (ey * pz - ez * py) + n[1] * (ez * px - ex * pz) + n[2] * (ex * py - ey * px)) / l;
    if (Math.abs(side) <= margin) continue;
    if (sign && Math.sign(side) !== sign) return false;
    sign = Math.sign(side);
  }
  return true;
}
/**
 * How far a side of a square-on box is to be drawn out so that it does not lie in the very plane of a bigger side of
 * another part of another colour (two faces in one plane are a flicker of both): 0 as a rule.
 */
function liftOf(surfaces, self, axis, dir, at, mid, area) {
  const cell = surfaces.get(Math.floor(mid[0] / BUCKET_M) * 4096 + Math.floor(mid[1] / BUCKET_M));
  if (!cell) return 0;
  let lift = 0;
  for (let k = 0; k < cell.length; k++) {
    const s = cell[k];
    if (s.axis !== axis || s.dir !== dir || s.part === self || s.part.colour === self.colour) continue;
    const over = (at - s.at) * dir;
    if (over < -1e-4 || over >= APART_M || mid[s.i] < s.i0 || mid[s.i] > s.i1 || mid[s.j] < s.j0 || mid[s.j] > s.j1) continue;
    if ((s.i1 - s.i0) * (s.j1 - s.j0) > area * 1.001) lift = Math.max(lift, APART_M - over);
  }
  return lift;
}
/** The nearest surface behind a point `at` (the middle of a narrow face `narrow` wide, of the part `self`), or null. */
function surfaceBehind(surfaces, self, at, narrow) {
  const least = Math.min(BACK_MIN_M, narrow * 4), margin = narrow + 0.05;
  const cell = surfaces.get(Math.floor(at[0] / BUCKET_M) * 4096 + Math.floor(at[1] / BUCKET_M));
  if (!cell) return null;
  let best = null, near = BACK_REACH_M;
  for (let k = 0; k < cell.length; k++) {
    const s = cell[k];
    if (s.narrow < least || s.part === self) continue;
    if (s.axis >= 0) {
      const away = (at[s.axis] - s.at) * s.dir;
      if (away < -0.02 || away >= near) continue;
      const u = at[s.i], v = at[s.j];
      if (u < s.i0 - margin || u > s.i1 + margin || v < s.j0 - margin || v > s.j1 + margin) continue;
      near = away;
    } else {
      const away = Math.abs(s.n[0] * at[0] + s.n[1] * at[1] + s.n[2] * at[2] - s.d);
      if (away >= near || !overSheet(s.points, s.n, at[0], at[1], at[2], margin)) continue;
      near = away;
    }
    best = s;
  }
  return best;
}

// ---- from parts to corners and faces

const squareBox = part => {
  const [x, y, z] = part.at, [w, h, d] = part.size;
  return [x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2];
};

/** The square-on boxes of a list filed in strips along x, for asking what lies against a face. */
function fileBoxes(list) {
  const strips = new Map();
  for (const part of list) {
    if (part.shape !== 'box' || part.yaw) continue;
    const b = squareBox(part);
    part.filed = b;
    for (let s = Math.floor(b[0] / BUCKET_M); s <= Math.floor(b[3] / BUCKET_M); s++) {
      const strip = strips.get(s);
      if (strip) strip.push(b); else strips.set(s, [b]);
    }
  }
  return strips;
}

const rects = [];
/**
 * True when a box's face can never be seen: everything just outside it lies inside other boxes. axis: 0 x, 1 y,
 * 2 z; at: where the face is along it; dir: +1 or -1, the way it looks; (a0, a1, b0, b1): its extent along the
 * other two axes, in the order x, y, z less its own.
 */
function buried(strips, self, axis, at, dir, a0, a1, b0, b1) {
  const probe = at + dir * PROBE_M;
  const ia = axis === 0 ? 1 : 0, ib = axis === 2 ? 1 : 2;
  const xLow = axis === 0 ? probe : a0, xHigh = axis === 0 ? probe : a1;
  rects.length = 0;
  for (let s = Math.floor(xLow / BUCKET_M); s <= Math.floor(xHigh / BUCKET_M); s++) {
    const strip = strips.get(s);
    if (!strip) continue;
    for (const b of strip) {
      if (b === self || !(b[axis] < probe && probe < b[axis + 3])) continue;
      if (b[ia] >= a1 || b[ia + 3] <= a0 || b[ib] >= b1 || b[ib + 3] <= b0) continue;
      // one neighbour over the whole face: the usual case
      if (b[ia] <= a0 && b[ia + 3] >= a1 && b[ib] <= b0 && b[ib + 3] >= b1) return true;
      rects.push(b[ia], b[ia + 3], b[ib], b[ib + 3]);
      // (a face with that many things against it is a whole wall with its windows: it shows between them)
      if (rects.length > 4 * MOST_AGAINST) return false;
    }
  }
  if (rects.length < 8) return false;
  // several neighbours: cut the face along all their edges and ask of every piece whether one of them is over it
  const as = [a0, a1], bs = [b0, b1];
  for (let r = 0; r < rects.length; r += 4) {
    for (const v of [rects[r], rects[r + 1]]) if (v > a0 && v < a1) as.push(v);
    for (const v of [rects[r + 2], rects[r + 3]]) if (v > b0 && v < b1) bs.push(v);
  }
  as.sort((p, q) => p - q);
  bs.sort((p, q) => p - q);
  for (let i = 0; i + 1 < as.length; i++) {
    if (as[i + 1] - as[i] < 1e-6) continue;
    const a = (as[i] + as[i + 1]) / 2;
    for (let j = 0; j + 1 < bs.length; j++) {
      if (bs[j + 1] - bs[j] < 1e-6) continue;
      const b = (bs[j] + bs[j + 1]) / 2;
      let over = false;
      for (let r = 0; r < rects.length && !over; r += 4) over = a > rects[r] && a < rects[r + 1] && b > rects[r + 2] && b < rects[r + 3];
      if (!over) return false;
    }
  }
  return true;
}

/** True when a point by a building's walls is on one of the two long ones (front or back), not on an end. */
const onLongWall = (x, z, rooms) => Math.abs(z) - rooms.halfZ >= Math.abs(x) - rooms.halfX;

/**
 * Which room a pane (or a painted balcony) belongs to, as two whole numbers: the bay along its wall, counted from
 * the wall's left end seen from outside, and the storey. rooms: { halfX, halfZ, bayM, storeyM, plinthM }: the walls
 * it stands in and the size of a room on them. Everything in one room gets the same two numbers, and the far
 * view's box counts its windows the same way (engine/scenery-facade.js).
 */
export function roomOf(x, y, z, rooms) {
  const storey = Math.max(0, Math.floor((y - rooms.plinthM) / rooms.storeyM));
  const onLong = onLongWall(x, z, rooms);
  let from = 0;
  if (onLong) from = z > 0 ? x + rooms.halfX : rooms.halfX - x;
  else from = x > 0 ? rooms.halfZ - z : z + rooms.halfZ;
  return [Math.max(0, Math.floor(from / (onLong ? rooms.bayM : rooms.endBayM || rooms.bayM))), storey];
}

/**
 * A parts list as corners and faces for the picture. Every face is flat with corners of its own, so each is lit as
 * one plane; a round bar's sides are lit as a curve. Left out, because they can never be seen: a square-on box's
 * face that lies wholly inside other boxes (flush in a wall, behind a frame), and a face that looks down from the
 * ground. Nothing else is dropped.
 * rule (all optional): { rooms: see roomOf; washes: [[colour, ...], ...] up to three lists of colours, the parts
 * of each list one wash (the shape's wall, roof, trim: engine/scenery-parts.js tints them per building); paints:
 * [colour, ...] the parts painted by their room; turned: true stands the entrance to -z, as the game's buildings
 * face; at: [x, z] moves it there afterwards; only: [tag, ...] the tags taken (left out: all); strip: the list is
 * one bay of a building put together from strips (cutParts): see below }.
 * Returns { position: Float32Array (x, y, z), normal: Int8Array (x, y, z, 0: each -127..127), colour: Uint8Array
 * (r, g, b, group), room: Int16Array (bay, storey), back: Int8Array (the normal of what a narrow face lies on, then
 * how narrow the face is, in steps of NARROW_METRES: 0 for one that never fades), backColour: that surface's
 * colour, as colour, index: Uint32Array, vertices, triangles }.
 */
export function meshOf(list, rule = {}) {
  const position = [], normal = [], colour = [], room = [], back = [], backColour = [], index = [];
  const strips = fileBoxes(list), surfaces = fileSurfaces(list);
  const groupOf = new Map();
  (rule.washes || []).forEach((colours, k) => { for (const c of colours) groupOf.set(c, GROUP.wash + k); });
  for (const c of rule.paints || []) groupOf.set(c, GROUP.paint);
  const flip = rule.turned ? -1 : 1, dx = rule.at ? rule.at[0] : 0, dz = rule.at ? rule.at[1] : 0;
  let paint = 0, group = 0, bay = 0, storey = 0;
  const groupOfPart = part => (part.tag === 'glass' ? GROUP.glass : groupOf.get(part.colour) || 0);
  const bytes = (x, y, z, w) => (Math.round(x * 127) & 255) | (Math.round(y * 127) & 255) << 8 | (Math.round(z * 127) & 255) << 16 | w << 24;
  const paintOf = part => (part.colour >> 16) & 255 | part.colour & 0xff00 | (part.colour & 255) << 16 | groupOfPart(part) << 24;
  let self = null, steps = 0, behind = null, behindPart = null;      // the part being written, how narrow its face is, the normal and the part it fades to
  const middle = [0, 0, 0];
  /** What the narrow face about to be written fades to: the surface behind `middle`. */
  function lies(narrow) {
    if (narrow >= NARROW_MOST_M) return;
    const found = surfaceBehind(surfaces, self, middle, narrow);
    if (!found) return;
    behind = found.n; behindPart = found.part;
    steps = stepsOf(found.part.colour === self.colour ? narrow * SAME_COLOUR : narrow);
  }
  const stepsOf = narrow => Math.min(127, Math.max(1, Math.round(narrow / NARROW_METRES)));
  /** Says what the face about to be written fades to: a flat piece with these corners and this normal. */
  function fades(points, n) {
    steps = 0; behind = n; behindPart = self;
    if (group === GROUP.glass) return;
    const narrow = narrowOf(points);
    if (narrow >= NARROW_MOST_M) return;
    middle[0] = middle[1] = middle[2] = 0;
    for (const p of points) for (let k = 0; k < 3; k++) middle[k] += p[k] / points.length;
    lies(narrow);
  }
  let thin = 0, second = 0;           // the part being written, a square-on box: its shortest side and how long the next one is
  /** The same for a side of a square-on box. */
  function sideFades(axis, dir, n) {
    steps = 0; behind = n; behindPart = self;
    if (group === GROUP.glass) return;
    const b = self.filed, size = self.size, narrow = Math.min(size[(axis + 1) % 3], size[(axis + 2) % 3]);
    if (narrow >= NARROW_MOST_M || axis === thin) {
      // the broad side of a board: narrow only as a ring round what covers most of it
      const ring = ringOf(axis, dir);
      if (!ring && narrow >= NARROW_MOST_M) return;
      for (let k = 0; k < 3; k++) middle[k] = (b[k] + b[k + 3]) / 2;
      middle[axis] = b[(ring ? -dir : dir) > 0 ? axis + 3 : axis];
      lies(ring || narrow);
    } else if (second >= SLAB * size[thin] && second >= BACK_MIN_M) {
      // the edge of a slab
      behind = SQUARE[thin * 2 + 1];
      steps = stepsOf(narrow);
    } else {
      for (let k = 0; k < 3; k++) middle[k] = (b[k] + b[k + 3]) / 2;
      middle[axis] = b[dir > 0 ? axis + 3 : axis];
      lies(narrow);
    }
  }
  /** How wide the ring is that shows of a square-on box's side round the boxes that cover most of it; 0 if none do. */
  function ringOf(axis, dir) {
    const b0 = self.filed, i = axis === 0 ? 1 : 0, j = axis === 2 ? 1 : 2, probe = b0[dir > 0 ? axis + 3 : axis] + dir * PROBE_M;
    const w = b0[i + 3] - b0[i], h = b0[j + 3] - b0[j];
    if (Math.min(w, h) > 4) return 0;
    let covered = 0;
    for (let s = Math.floor(b0[0] / BUCKET_M); s <= Math.floor(b0[3] / BUCKET_M); s++) {
      for (const o of strips.get(s) || []) {
        if (o === b0 || !(o[axis] < probe && probe < o[axis + 3])) continue;
        const u = Math.min(o[i + 3], b0[i + 3]) - Math.max(o[i], b0[i]), v = Math.min(o[j + 3], b0[j + 3]) - Math.max(o[j], b0[j]);
        if (u > 0 && v > 0) covered = Math.max(covered, u * v);
      }
    }
    const wide = (w * h - covered) / (2 * (w + h));
    return covered > RING_COVER * w * h && wide < RING_MOST_M ? wide : 0;
  }
  function corner(p, n) {
    position.push(p[0] * flip + dx, p[1], p[2] * flip + dz);
    // (four bytes as one whole number, the first lowest: a list a quarter as long)
    normal.push(bytes(n[0] * flip, n[1], n[2] * flip, 0));
    back.push(bytes(behind[0] * flip, behind[1], behind[2] * flip, steps));
    colour.push(paint);
    backColour.push(behindPart === self ? paint : paintOf(behindPart));
    room.push(bay, storey);
    return position.length / 3 - 1;
  }
  /** A flat face of three or more corners, counter-clockwise seen from where n points. */
  function flat(points, n) {
    fades(points, n);
    write(points, n);
  }
  function side(axis, dir, points) {
    const n = SQUARE[axis * 2 + (dir > 0 ? 1 : 0)];
    sideFades(axis, dir, n);
    const b = self.filed, i = (axis + 1) % 3, j = (axis + 2) % 3;
    for (let k = 0; k < 3; k++) middle[k] = (b[k] + b[k + 3]) / 2;
    const at = b[dir > 0 ? axis + 3 : axis];
    middle[axis] = at;
    const lift = liftOf(surfaces, self, axis, dir, at, middle, (b[i + 3] - b[i]) * (b[j + 3] - b[j]));
    if (lift > 0) for (const p of points) p[axis] += dir * lift;
    write(points, n);
  }
  function write(points, n) {
    const first = corner(points[0], n);
    for (let k = 1; k < points.length; k++) corner(points[k], n);
    for (let k = 2; k < points.length; k++) index.push(first, first + k - 1, first + k);
  }
  function box(part) {
    if (part.yaw) {
      // a turned box: its six faces from its eight corners (cornersOfPart: x, then y, then z, low before high)
      const c = cornersOfPart(part), cos = Math.cos(part.yaw), sin = Math.sin(part.yaw);
      flat([c[5], c[4], c[6], c[7]], [cos, 0, -sin]);
      flat([c[0], c[1], c[3], c[2]], [-cos, 0, sin]);
      flat([c[1], c[5], c[7], c[3]], [sin, 0, cos]);
      flat([c[4], c[0], c[2], c[6]], [-sin, 0, -cos]);
      flat([c[3], c[7], c[6], c[2]], [0, 1, 0]);
      if (c[0][1] > GROUND_M) flat([c[0], c[4], c[5], c[1]], [0, -1, 0]);
      return;
    }
    const own = part.filed, [x0, y0, z0, x1, y1, z1] = own, open = part.open || 0, size = part.size;
    thin = size[0] <= size[1] && size[0] <= size[2] ? 0 : size[1] <= size[2] ? 1 : 2;
    second = Math.min(size[(thin + 1) % 3], size[(thin + 2) % 3]);
    if (!(open & OPEN.high[0]) && !buried(strips, own, 0, x1, 1, y0, y1, z0, z1)) side(0, 1, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    if (!(open & OPEN.low[0]) && !buried(strips, own, 0, x0, -1, y0, y1, z0, z1)) side(0, -1, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    if (!buried(strips, own, 2, z1, 1, x0, x1, y0, y1)) side(2, 1, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    if (!buried(strips, own, 2, z0, -1, x0, x1, y0, y1)) side(2, -1, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    if (!(open & OPEN.high[1]) && !buried(strips, own, 1, y1, 1, x0, x1, z0, z1)) side(1, 1, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    if (y0 > GROUND_M && !(open & OPEN.low[1]) && !buried(strips, own, 1, y0, -1, x0, x1, z0, z1)) side(1, -1, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  }
  function cyl(part) {
    const a = part.from, e = part.to, f = across(a, e), rad = part.radius, first = position.length / 3;
    // (a bar's sides are as narrow as the bar, and one piece: the line down its middle says what it lies on)
    const found = 2 * rad < NARROW_MOST_M && group !== GROUP.glass ? surfaceBehind(surfaces, part, [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2], 2 * rad) : null;
    steps = found ? Math.min(127, Math.max(1, Math.round(2 * rad / NARROW_METRES))) : 0;
    behind = found ? found.n : f.d; behindPart = found ? found.part : part;
    const ends = [[], []];
    for (let k = 0; k <= SIDES; k++) {
      const t = k / SIDES * Math.PI * 2, cu = Math.cos(t), cw = Math.sin(t);
      const n = [f.u[0] * cu + f.w[0] * cw, f.u[1] * cu + f.w[1] * cw, f.u[2] * cu + f.w[2] * cw];
      corner(along(a, f, cu * rad, cw * rad), n);
      corner(along(e, f, cu * rad, cw * rad), n);
      if (k < SIDES) { ends[0].push(along(a, f, cu * rad, cw * rad)); ends[1].push(along(e, f, cu * rad, cw * rad)); }
    }
    for (let k = 0; k < SIDES; k++) {
      const i = first + k * 2;
      index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    // (the end a post stands on the ground with is never seen)
    const open = part.open || 0;
    if (!(open & OPEN.from) && !(a[1] <= GROUND_M && f.d[1] > 0.9)) flat(ends[0], [-f.d[0], -f.d[1], -f.d[2]]);
    if (!(open & OPEN.to) && !(e[1] <= GROUND_M && f.d[1] < -0.9)) flat(ends[1].reverse(), f.d);
  }
  function sheet(part) {
    const p = part.points, [a, c, e] = p;
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], wx = e[0] - a[0], wy = e[1] - a[1], wz = e[2] - a[2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    // (a sheet is seen from both sides: the picture lights whichever side faces the eye)
    if (Math.abs(n[1]) / l > 0.999 && Math.max(...p.map(q => q[1])) <= GROUND_M) return;
    flat(p, [n[0] / l, n[1] / l, n[2] / l]);
  }
  for (const part of list) {
    if (rule.only && !rule.only.includes(part.tag)) continue;
    group = groupOfPart(part);
    paint = paintOf(part);
    self = part;
    bay = 0; storey = 0;
    // (a narrow part may take the look of a pane or a painted front it lies on: it is given the room by its own place)
    if (rule.rooms) {
      const corners = cornersOfPart(part);
      let x = 0, y = 0, z = 0;
      for (const p of corners) { x += p[0] / corners.length; y += p[1] / corners.length; z += p[2] / corners.length; }
      [bay, storey] = roomOf(x, y, z, rule.rooms);
      // a strip of a building put together bay by bay: its own bay is 0, and on the back wall the bays are counted
      // from the other end, which the picture is told as -1 (engine/scenery-shader.js adds where the strip stands)
      if (rule.strip) bay = onLongWall(x, z, rule.rooms) ? (z > 0 ? 0 : -1) : bay;
    }
    if (part.shape === 'box') box(part);
    else if (part.shape === 'cyl') cyl(part);
    else if (part.shape === 'face') sheet(part);
    else throw new Error('a part of no known shape: ' + part.shape);
  }
  return {
    position: new Float32Array(position), normal: new Int8Array(new Int32Array(normal).buffer), colour: new Uint8Array(new Int32Array(colour).buffer), room: new Int16Array(room),
    back: new Int8Array(new Int32Array(back).buffer), backColour: new Uint8Array(new Int32Array(backColour).buffer),
    index: new Uint32Array(index), vertices: position.length / 3, triangles: index.length / 3,
  };
}

/** How many triangles a list is with nothing left out, by tag: { body, open, glass, fine, all }, counted as a model's maker counts. */
export function trianglesAsMade(list) {
  const n = { body: 0, open: 0, glass: 0, fine: 0, all: 0 };
  for (const part of list) {
    const count = part.shape === 'box' ? 12 : part.shape === 'cyl' ? 28 : part.points.length - 2;
    n[part.tag] += count;
    n.all += count;
  }
  return n;
}
