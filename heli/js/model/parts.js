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
 * (r, g, b, group), room: Int16Array (bay, storey), index: Uint32Array, vertices, triangles }.
 */
export function meshOf(list, rule = {}) {
  const position = [], normal = [], colour = [], room = [], index = [];
  const strips = fileBoxes(list);
  const groupOf = new Map();
  (rule.washes || []).forEach((colours, k) => { for (const c of colours) groupOf.set(c, GROUP.wash + k); });
  for (const c of rule.paints || []) groupOf.set(c, GROUP.paint);
  const flip = rule.turned ? -1 : 1, dx = rule.at ? rule.at[0] : 0, dz = rule.at ? rule.at[1] : 0;
  let r = 0, g = 0, b = 0, group = 0, bay = 0, storey = 0;
  function corner(p, n) {
    position.push(p[0] * flip + dx, p[1], p[2] * flip + dz);
    normal.push(Math.round(n[0] * flip * 127), Math.round(n[1] * 127), Math.round(n[2] * flip * 127), 0);
    colour.push(r, g, b, group);
    room.push(bay, storey);
    return position.length / 3 - 1;
  }
  /** A flat face of three or more corners, counter-clockwise seen from where n points. */
  function flat(points, n) {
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
    const self = part.filed, [x0, y0, z0, x1, y1, z1] = self, open = part.open || 0;
    if (!(open & OPEN.high[0]) && !buried(strips, self, 0, x1, 1, y0, y1, z0, z1)) flat([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]);
    if (!(open & OPEN.low[0]) && !buried(strips, self, 0, x0, -1, y0, y1, z0, z1)) flat([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
    if (!buried(strips, self, 2, z1, 1, x0, x1, y0, y1)) flat([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
    if (!buried(strips, self, 2, z0, -1, x0, x1, y0, y1)) flat([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
    if (!(open & OPEN.high[1]) && !buried(strips, self, 1, y1, 1, x0, x1, z0, z1)) flat([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
    if (y0 > GROUND_M && !(open & OPEN.low[1]) && !buried(strips, self, 1, y0, -1, x0, x1, z0, z1)) flat([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
  }
  function cyl(part) {
    const a = part.from, e = part.to, f = across(a, e), rad = part.radius, first = position.length / 3;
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
    r = (part.colour >> 16) & 255; g = (part.colour >> 8) & 255; b = part.colour & 255;
    group = part.tag === 'glass' ? GROUP.glass : groupOf.get(part.colour) || 0;
    bay = 0; storey = 0;
    if (rule.rooms && group >= GROUP.paint) {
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
    position: new Float32Array(position), normal: new Int8Array(normal), colour: new Uint8Array(colour), room: new Int16Array(room),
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
