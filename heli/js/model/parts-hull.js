// What a parts list (model/parts.js) is to the simulation and to the far view, worked out from the list itself so
// that neither can drift from the picture: its solids (hullOfParts: the big upright boxes and round towers tagged
// 'body' as they are, a ring of eight faces round one upright line as round solids, and everything that stands out
// of those by more than HELD_M as a field of square columns, joined into as few boxes as will do) and its boxes on
// the skyline (farBoxesOfParts: the body alone, each mass that stands clear of the one under it a box of its own).
// Pure.
import { cornersOfPart } from './parts.js';

export const HULL_TOLERANCE_M = 1.5;  // no drawn corner is further outside its hull than this, nor a hull's top above what is drawn
export const NOT_SOLID_BELOW_M = 1.5; // a fence, a kerb, a crate: what stands no higher than this is not a solid
export const FOOT_M = -3;             // walls go this far under the ground, so a slope shows no daylight
const HELD_M = HULL_TOLERANCE_M - 0.15;       // a corner this near a solid needs no solid of its own (a balcony, a sill, eaves)
const CELL_M = 1;                     // the columns are this wide
const BAND_M = 1.2;                   // columns whose tops differ by no more than this join into one box
const MAIN_MIN_M = 1.5;               // a body box at least this wide, deep and high is a solid as it is
const AIR_UNDER_M = 3;                // a thing whose underside is higher than this has air under it, not a wall
const THIN_M = 0.25;                  // a column is at least this far each way from its middle
const INNER_M = 0.25;                 // a solid that is nowhere further than this out of another is not kept
const BOX_FACES = 5;                  // a box drawn as faces: four walls and a lid
const RING = 8;                       // a round thing is drawn as rings of this many faces (a builder's "loft")
const RING_STEP_M = 1.6;              // a ring that widens by more than this is cut into slices that widen by no more
const RING_MIN_R = 0.75;              // a ring narrower than this all the way is a pole: left to the columns
const FAR_MIN_TOP_M = 8;              // nothing lower than this is on the skyline
const FAR_BODY_M = 5;                 // and of what is, the parts at least this high are its main mass
const FAR_MOST = 4;                   // a building is at most this many boxes there
const FAR_CLEAR = 1.25, FAR_CLEAR_M = 2;      // a mass stands clear of the one under it from this many times its top, and this much
const FAR_SLENDER_M = 6;              // a mass no wider than this either way is a stack or a spire: as high as its tip

const B = (x0, y0, z0, x1, y1, z1) => [0, x0, y0, z0, x1, y1, z1, ''];
const R = (x, z, r, y0, y1) => [1, x, z, r, y0, y1, 0, ''];
const upright = part => part.shape === 'cyl' && part.from[0] === part.to[0] && part.from[2] === part.to[2];

/** How far a point is outside a solid of the list's own kind (0 inside). */
function outside(s, x, y, z) {
  if (s[0] === 1) return Math.hypot(Math.max(Math.hypot(x - s[1], z - s[2]) - s[3], 0), Math.max(s[4] - y, 0, y - s[5]));
  if (s[8]) {
    const cx = (s[1] + s[4]) / 2, cz = (s[3] + s[6]) / 2, dx = x - cx, dz = z - cz;
    x = cx + dx * Math.cos(s[8]) - dz * Math.sin(s[8]);
    z = cz + dx * Math.sin(s[8]) + dz * Math.cos(s[8]);
  }
  return Math.hypot(Math.max(s[1] - x, 0, x - s[4]), Math.max(s[2] - y, 0, y - s[5]), Math.max(s[3] - z, 0, z - s[6]));
}

/**
 * The ring that `RING` faces of a list starting at `at` make, if they do: [x, z, y0, r0, y1, r1], round the upright
 * line through (x, z), from height y0 where it is r0 wide (to its flat sides) to y1 where it is r1. null if not.
 */
function ringAt(list, at) {
  if (at + RING > list.length) return null;
  let y0 = Infinity, y1 = -Infinity, x = 0, z = 0, n = 0;
  for (let k = at; k < at + RING; k++) {
    const part = list[k];
    if (part.shape !== 'face' || part.points.length > 4 || part.tag !== list[at].tag) return null;
    for (const p of part.points) {
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
      x += p[0]; z += p[2]; n++;
    }
  }
  if (y1 - y0 < 0.05) return null;
  // (a cone's faces have one corner at the tip, so the mean is not the line: take the middle of the wider end)
  const wide = [];
  for (let level = 0; level < 2; level++) {
    const y = level ? y1 : y0;
    let sx = 0, sz = 0, m = 0;
    for (let k = at; k < at + RING; k++) for (const p of list[k].points) if (Math.abs(p[1] - y) < 1e-6) { sx += p[0]; sz += p[2]; m++; }
    wide.push(m ? [sx / m, sz / m, m] : null);
  }
  if (!wide[0] || !wide[1]) return null;
  const mid = wide[0][2] >= wide[1][2] ? wide[0] : wide[1];
  x = mid[0]; z = mid[1];
  const r = [-1, -1];
  for (let k = at; k < at + RING; k++) {
    let low = 0, high = 0;
    for (const p of list[k].points) {
      const level = Math.abs(p[1] - y0) < 1e-6 ? 0 : Math.abs(p[1] - y1) < 1e-6 ? 1 : -1;
      if (level < 0) return null;
      if (level) high++; else low++;
      const d = Math.hypot(p[0] - x, p[2] - z);
      if (r[level] < 0) r[level] = d;
      if (Math.abs(d - r[level]) > 0.02 + 0.01 * r[level]) return null;
    }
    if (!low || !high) return null;
  }
  // (corners are further out than the flat sides between them)
  const flat = Math.cos(Math.PI / RING);
  return [x, z, y0, r[0] * flat, y1, r[1] * flat];
}

/**
 * The box that five faces of a list starting at `at` make, if they do (four walls and a lid, square to the axes: a
 * builder's "mass" with no floor): [x0, y0, z0, x1, y1, z1]. null if not.
 */
function boxAt(list, at) {
  if (at + BOX_FACES > list.length) return null;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let k = at; k < at + BOX_FACES; k++) {
    if (list[k].shape !== 'face' || list[k].points.length !== 4) return null;
    for (const p of list[k].points) {
      for (let a = 0; a < 3; a++) { low[a] = Math.min(low[a], p[a]); high[a] = Math.max(high[a], p[a]); }
    }
  }
  // each face lies in one side of that box and fills it; the five are four walls and the lid
  const sides = new Set();
  for (let k = at; k < at + BOX_FACES; k++) {
    let side = -1;
    for (let a = 0; a < 3 && side < 0; a++) {
      if (list[k].points.every(p => Math.abs(p[a] - low[a]) < 1e-6)) side = a * 2;
      if (list[k].points.every(p => Math.abs(p[a] - high[a]) < 1e-6)) side = a * 2 + 1;
    }
    if (side < 0 || sides.has(side)) return null;
    for (const p of list[k].points) {
      for (let a = 0; a < 3; a++) if (Math.abs(p[a] - low[a]) > 1e-6 && Math.abs(p[a] - high[a]) > 1e-6) return null;
    }
    sides.add(side);
  }
  if (sides.has(2)) return null;
  return [low[0], low[1], low[2], high[0], high[1], high[2]];
}

/** A ring as round solids: one if it is nearly upright, else slices each as wide as its own middle. */
function ringSolids(ring, out) {
  const [x, z, y0, r0, y1, r1] = ring;
  const slices = Math.max(1, Math.ceil(Math.abs(r1 - r0) / RING_STEP_M));
  for (let k = 0; k < slices; k++) {
    const a = y0 + (y1 - y0) * k / slices, b = y0 + (y1 - y0) * (k + 1) / slices;
    const r = r0 + (r1 - r0) * (k + 0.5) / slices;
    if (b <= NOT_SOLID_BELOW_M || r < 0.1) continue;
    out.push(R(x, z, r, a <= 0.5 ? FOOT_M : a, b));
  }
}

/** The corners of a solid (a round one: eight points of each rim). */
function cornersOfSolid(s) {
  const out = [];
  if (s[0] === 1) {
    for (let k = 0; k < 8; k++) {
      const x = s[1] + Math.cos(k * Math.PI / 4) * s[3], z = s[2] + Math.sin(k * Math.PI / 4) * s[3];
      out.push([x, s[4], z], [x, s[5], z]);
    }
    return out;
  }
  for (const x of [s[1], s[4]]) for (const y of [s[2], s[5]]) for (const z of [s[3], s[6]]) out.push([x, y, z]);
  return out;
}

/** Takes out of a list the solids that lie inside another one of it (a band round a drum, a core inside a wall). */
function dropInner(solids) {
  for (let a = solids.length - 1; a >= 0; a--) {
    if (solids[a][8]) continue;       // its corners turn with the block
    const corners = cornersOfSolid(solids[a]);
    let inside = false;
    for (let b = 0; b < solids.length && !inside; b++) {
      if (b !== a) inside = corners.every(p => outside(solids[b], p[0], p[1], p[2]) <= INNER_M);
    }
    if (inside) solids.splice(a, 1);
  }
}

/** Points all over a part's top side, about half a column apart, each [x, y, z]: what a column under it must reach. */
function samples(part, cellM, visit) {
  const step = cellM / 2;
  if (part.shape === 'cyl') {
    const a = part.from, b = part.to, r = part.radius;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / step));
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n, z = a[2] + (b[2] - a[2]) * i / n;
      const m = Math.max(1, Math.ceil(r / step));
      for (let u = -m; u <= m; u++) for (let w = -m; w <= m; w++) if (u * u + w * w <= m * m) visit(x + r * u / m, y, z + r * w / m);
    }
    return;
  }
  // a box's top is a sheet of four corners; a sheet is a fan of triangles
  let points = part.points;
  if (part.shape === 'box') {
    const c = cornersOfPart(part);
    points = [c[2], c[3], c[7], c[6]];
  }
  for (let k = 2; k < points.length; k++) {
    const p = points[0], q = points[k - 1], s = points[k];
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(q[0] - p[0], q[2] - p[2]), Math.hypot(s[0] - p[0], s[2] - p[2]), Math.hypot(s[0] - q[0], s[2] - q[2])) / step));
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, w = 1 - u - v;
        visit(p[0] * w + q[0] * u + s[0] * v, p[1] * w + q[1] * u + s[1] * v, p[2] * w + q[2] * u + s[2] * v);
      }
    }
  }
}

/** A field of columns: for each square of ground the highest thing over it, the lowest underside, and how far its things reach. */
function makeField(skip = null, cellM = CELL_M) {
  const cells = new Map();
  const key = (i, j) => (i + 4096) * 8192 + (j + 4096);
  function raise(x, y, z, under, grounded) {
    const i = Math.floor(x / cellM), j = Math.floor(z / cellM), k = key(i, j);
    let cell = cells.get(k);
    if (!cell) {
      cell = { i, j, top: -Infinity, under: Infinity, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, gx0: Infinity, gx1: -Infinity, gz0: Infinity, gz1: -Infinity, done: false, box: null };
      cells.set(k, cell);
    }
    if (y > cell.top) cell.top = y;
    if (under < cell.under) cell.under = under;
    if (x < cell.x0) cell.x0 = x;
    if (x > cell.x1) cell.x1 = x;
    if (z < cell.z0) cell.z0 = z;
    if (z > cell.z1) cell.z1 = z;
    if (!grounded) return;
    if (x < cell.gx0) cell.gx0 = x;
    if (x > cell.gx1) cell.gx1 = x;
    if (z < cell.gz0) cell.gz0 = z;
    if (z > cell.gz1) cell.gz1 = z;
  }
  /** Puts a part into the field. */
  function add(part) {
    const corners = cornersOfPart(part);
    let under = Infinity;
    for (const p of corners) under = Math.min(under, p[1]);
    // (a leaning bar has air under it where it is high: a mast's legs do not fill the space below them)
    const leaning = part.shape === 'cyl' && !upright(part);
    samples(part, cellM, (x, y, z) => {
      if (skip && skip(x, y, z)) return;
      raise(x, y, z, leaning ? y - 2 * part.radius : under, under <= 0.5 && (!leaning || y <= 0.5));
    });
  }
  return { cells, key, add };
}

/**
 * A model stands on flat ground; the game's ground slopes, so its walls must go on down. The parts that do that for
 * a list: under every wall that stands on the ground (a body box, a box or a ring drawn as faces) the same outline
 * down to FOOT_M, in the wall's colour.
 */
export function skirtsOf(list, angled = false) {
  const out = [];
  // (a tower's foot can be a low ring of its own: half a metre of wall standing on the ground is a wall)
  const onGround = (y0, y1) => y0 <= 0.05 && y0 > FOOT_M / 2 && y1 >= 0.5;
  for (let at = 0; at < list.length; at++) {
    const part = list[at];
    if (part.tag !== 'body') continue;
    const ring = ringAt(list, at);
    if (ring) {
      if (onGround(ring[2], ring[4])) {
        for (let k = at; k < at + RING; k++) {
          const low = list[k].points.filter(p => Math.abs(p[1] - ring[2]) < 1e-6);
          if (low.length === 2) out.push({ shape: 'face', points: [[low[0][0], FOOT_M, low[0][2]], [low[1][0], FOOT_M, low[1][2]], low[1], low[0]], colour: part.colour, tag: 'body' });
        }
      }
      at += RING - 1;
      continue;
    }
    const made = boxAt(list, at);
    if (made) {
      if (onGround(made[1], made[4])) out.push({ shape: 'box', at: [(made[0] + made[3]) / 2, FOOT_M / 2, (made[2] + made[5]) / 2], size: [made[3] - made[0], -FOOT_M, made[5] - made[2]], yaw: 0, colour: part.colour, tag: 'body' });
      at += BOX_FACES - 1;
      continue;
    }
    if (part.shape !== 'box' || (part.yaw && !angled) || !onGround(part.at[1] - part.size[1] / 2, part.at[1] + part.size[1] / 2)) continue;
    out.push({ shape: 'box', at: [part.at[0], FOOT_M / 2, part.at[2]], size: [part.size[0], -FOOT_M, part.size[2]], yaw: part.yaw, colour: part.colour, tag: 'body' });
  }
  return out;
}

/**
 * The solids of a parts list, in the list's own frame: [[0, x0, y0, z0, x1, y1, z1, ''], [1, x, z, r, y0, y1, 0, ''], ...]
 * (a box, a round tower). For angled blocks a box can carry its turn about its middle at index 8.
 * Every corner of every part higher than NOT_SOLID_BELOW_M is inside one of them or within
 * HULL_TOLERANCE_M of one, and no solid's top stands further than that over what is drawn.
 */
export function hullOfParts(list, angled = false, { cellM = CELL_M, bandM = BAND_M } = {}) {
  const solids = [], rest = [];
  for (let at = 0; at < list.length; at++) {
    const part = list[at];
    const ring = ringAt(list, at);
    if (ring && Math.max(ring[3], ring[5]) >= RING_MIN_R) {
      ringSolids(ring, solids);
      at += RING - 1;
      continue;
    }
    const made = boxAt(list, at);
    if (made && made[3] - made[0] >= MAIN_MIN_M && made[4] - made[1] >= MAIN_MIN_M && made[5] - made[2] >= MAIN_MIN_M && made[4] > NOT_SOLID_BELOW_M) {
      solids.push(B(made[0], made[1] <= 0.5 ? FOOT_M : made[1], made[2], made[3], made[4], made[5]));
      at += BOX_FACES - 1;
      continue;
    }
    if (part.tag === 'body' && part.shape === 'box' && (!part.yaw || angled)) {
      const [x, y, z] = part.at, [w, h, d] = part.size;
      if (w >= MAIN_MIN_M && d >= MAIN_MIN_M && h >= MAIN_MIN_M && y + h / 2 > NOT_SOLID_BELOW_M) {
        const box = B(x - w / 2, y - h / 2 <= 0.5 ? FOOT_M : y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
        if (part.yaw) box.push(part.yaw);
        solids.push(box);
        continue;
      }
    }
    if (part.tag === 'body' && upright(part) && part.radius >= MAIN_MIN_M / 2 && Math.abs(part.to[1] - part.from[1]) >= MAIN_MIN_M) {
      const y0 = Math.min(part.from[1], part.to[1]), y1 = Math.max(part.from[1], part.to[1]);
      if (y1 > NOT_SOLID_BELOW_M) {
        // (eight flat sides: the round solid is the circle inside them)
        solids.push(R(part.from[0], part.from[2], part.radius, y0 <= 0.5 ? FOOT_M : y0, y1));
        continue;
      }
    }
    rest.push(part);
  }
  dropInner(solids);
  // what stands out of those: only the points of it that do
  const main = solids.length;
  const held = (x, y, z) => {
    for (let k = 0; k < main; k++) if (outside(solids[k], x, y, z) <= HELD_M) return true;
    return false;
  };
  const field = makeField(held, cellM), standing = [];
  for (const part of rest) {
    let out = false;
    for (const p of cornersOfPart(part)) {
      if (p[1] > NOT_SOLID_BELOW_M && !held(p[0], p[1], p[2])) { out = true; break; }
    }
    if (!out) continue;
    field.add(part);
    standing.push(part);
  }
  // columns into boxes: along x while the tops keep within the band, then row after row
  const cells = [...field.cells.values()].filter(cell => cell.top > NOT_SOLID_BELOW_M).sort((a, b) => a.j - b.j || a.i - b.i);
  const footOf = cell => (cell.under > AIR_UNDER_M ? cell.under : FOOT_M);
  const boxes = [];
  for (const first of cells) {
    if (first.done) continue;
    const foot = footOf(first);
    let low = first.top, high = first.top;
    const fits = cell => cell && !cell.done && cell.top > NOT_SOLID_BELOW_M && Math.abs(footOf(cell) - foot) < 0.5
      && Math.max(high, cell.top) - Math.min(low, cell.top) <= bandM;
    const take = cell => {
      low = Math.min(low, cell.top);
      high = Math.max(high, cell.top);
    };
    let i1 = first.i;
    for (;;) {
      const next = field.cells.get(field.key(i1 + 1, first.j));
      if (!fits(next)) break;
      take(next);
      i1++;
    }
    let j1 = first.j;
    for (;;) {
      const row = [];
      for (let i = first.i; i <= i1; i++) row.push(field.cells.get(field.key(i, j1 + 1)));
      const wasLow = low, wasHigh = high;
      let whole = true;
      for (let k = 0; k < row.length && whole; k++) {
        whole = Boolean(fits(row[k]));
        if (whole) take(row[k]);
      }
      if (!whole) { low = wasLow; high = wasHigh; break; }
      j1++;
    }
    // as wide as what stands in its columns, not as the columns
    const box = { cells: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, foot, top: high };
    for (let j = first.j; j <= j1; j++) {
      for (let i = first.i; i <= i1; i++) {
        const cell = field.cells.get(field.key(i, j));
        cell.done = true;
        cell.box = box;
        box.cells.push(cell);
        box.x0 = Math.min(box.x0, cell.x0); box.x1 = Math.max(box.x1, cell.x1);
        box.z0 = Math.min(box.z0, cell.z0); box.z1 = Math.max(box.z1, cell.z1);
      }
    }
    boxes.push(box);
  }
  // the biggest first; a smaller one that the ones before it already hold (a dormer on a roof, a rail on a
  // balcony) adds nothing
  const size = box => (box.x1 - box.x0 + THIN_M) * (box.z1 - box.z0 + THIN_M) * (box.top - box.foot);
  boxes.sort((a, b) => size(b) - size(a));
  const heldByAny = (x, y, z) => {
    for (let k = 0; k < solids.length; k++) if (outside(solids[k], x, y, z) <= HELD_M) return true;
    return false;
  };
  const keep = box => {
    const x = (box.x0 + box.x1) / 2, z = (box.z0 + box.z1) / 2;
    const hx = Math.max((box.x1 - box.x0) / 2, THIN_M), hz = Math.max((box.z1 - box.z0) / 2, THIN_M);
    solids.push(B(x - hx, box.foot, z - hz, x + hx, box.top, z + hz));
    box.kept = true;
  };
  for (const box of boxes) {
    let needed = false;
    for (let k = 0; k < box.cells.length && !needed; k++) {
      const cell = box.cells[k];
      needed = !(heldByAny(cell.x0, cell.top, cell.z0) && heldByAny(cell.x1, cell.top, cell.z0)
        && heldByAny(cell.x0, cell.top, cell.z1) && heldByAny(cell.x1, cell.top, cell.z1));
    }
    if (needed) keep(box);
  }
  // that looked at the tops only: a corner lower down that nothing holds after all brings its own box back
  for (const part of standing) {
    for (const p of cornersOfPart(part)) {
      if (p[1] <= NOT_SOLID_BELOW_M || heldByAny(p[0], p[1], p[2])) continue;
      const cell = field.cells.get(field.key(Math.floor(p[0] / cellM), Math.floor(p[2] / cellM)));
      if (cell && cell.box && !cell.box.kept) keep(cell.box);
    }
  }
  return solids;
}

/**
 * The boxes a parts list is on the skyline, from its 'body' parts alone: [[x, z, halfX, halfZ, top], ...] in the
 * list's own frame, at most FAR_MOST, none for a thing that nowhere reaches FAR_MIN_TOP_M. The first is the building's main
 * mass, as wide as its walls stand on the ground; each further one a part that stands clear above the one it
 * stands on (a stack, a tower, a dome).
 */
export function farBoxesOfParts(list) {
  const field = makeField();
  for (const part of list) if (part.tag === 'body') field.add(part);
  const boxes = [];
  /** The masses among `cells` (all at least `level` high), each a box, and the masses that stand clear on each. */
  function masses(cells, level, under) {
    const left = new Set(cells);
    while (left.size) {
      // one mass: the cells that touch
      const first = left.values().next().value, mass = [first], stack = [first];
      left.delete(first);
      while (stack.length) {
        const cell = stack.pop();
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const next = field.cells.get(field.key(cell.i + di, cell.j + dj));
          if (next && left.has(next)) { left.delete(next); mass.push(next); stack.push(next); }
        }
      }
      // as high as nearly all of it is, as wide as it stands on the ground (or, standing on a roof, as it is)
      const tops = mass.map(cell => cell.top).sort((a, b) => a - b), top = tops[Math.floor(tops.length * 0.15)];
      const grounded = mass.some(cell => cell.gx1 >= cell.gx0);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const cell of mass) {
        if (grounded && cell.gx1 < cell.gx0) continue;
        x0 = Math.min(x0, grounded ? cell.gx0 : cell.x0); x1 = Math.max(x1, grounded ? cell.gx1 : cell.x1);
        z0 = Math.min(z0, grounded ? cell.gz0 : cell.z0); z1 = Math.max(z1, grounded ? cell.gz1 : cell.z1);
      }
      const slender = x1 - x0 <= FAR_SLENDER_M && z1 - z0 <= FAR_SLENDER_M;
      const reach = slender ? tops[tops.length - 1] : top;
      boxes.push({ at: [(x0 + x1) / 2, (z0 + z1) / 2, Math.max((x1 - x0) / 2, 0.25), Math.max((z1 - z0) / 2, 0.25), reach], gain: (reach - under) * Math.min(x1 - x0 + 0.5, z1 - z0 + 0.5) });
      if (slender) continue;
      const clear = top * FAR_CLEAR + FAR_CLEAR_M;
      masses(mass.filter(cell => cell.top >= clear), clear, top);
    }
  }
  const all = [...field.cells.values()];
  if (!all.some(cell => cell.top >= FAR_MIN_TOP_M)) return [];
  masses(all.filter(cell => cell.top >= FAR_BODY_M), FAR_BODY_M, 0);
  // too many: the ones that add least to the outline go
  while (boxes.length > FAR_MOST) {
    let least = 0;
    for (let k = 1; k < boxes.length; k++) if (boxes[k].gain < boxes[least].gain) least = k;
    boxes.splice(least, 1);
  }
  return boxes.map(box => box.at);
}

// ---- a building put together from strips (model/buildings.js): its strips' solids made one building's

const SAME_M = 0.06;                  // two boxes whose sides differ by no more than this are one box cut in two
const SAME_ROOF_M = 0.6;              // and on a pitched roof, whose columns are the bays' own, by no more than this

/** Joins the boxes of a list that are one box cut across `axis` (0: x, 1: y): the same across it (to `same`), touching along it. */
function joinAlong(solids, axis, same = SAME_M) {
  const lo = axis === 0 ? 1 : 2, hi = lo + 3;
  const others = [1, 2, 3].filter(k => k !== lo);
  const boxes = solids.filter(s => s[0] === 0).sort((a, b) => a[lo] - b[lo]);
  const out = solids.filter(s => s[0] !== 0);
  const open = [];
  for (const box of boxes) {
    const mate = open.find(m => box[lo] <= m[hi] + SAME_M && others.every(k => Math.abs(m[k] - box[k]) < same && Math.abs(m[k + 3] - box[k + 3]) < same));
    if (mate) { mate[hi] = Math.max(mate[hi], box[hi]); for (const k of others) { mate[k] = Math.min(mate[k], box[k]); mate[k + 3] = Math.max(mate[k + 3], box[k + 3]); } }
    else open.push(box.slice());
  }
  return out.concat(open);
}

/**
 * The solids of a building put together from strips, from its strips' own solids stood where the strips stand
 * (the list's frame). across: the axis the strips follow one another along (0: bays side by side, 1: storeys one
 * on another). Side by side: the walls are one box from under the ground to flatTop (how high the building's flat
 * roof or cornice lies); a stack of balconies, a porch and what stands on the roof stay boxes of their own,
 * joined where a cut went through them. What the walls' box holds anyway is left out.
 */
export function fuseSolids(solids, across, flatTop = -Infinity) {
  let list = solids.map(s => s.slice());
  let main = null;
  if (across === 0) {
    // (the walls: the biggest box there is, and every box that like it stands across the building's middle line)
    let wallTop = -Infinity, most = 0;
    for (const s of list) {
      const size = s[0] === 0 ? (s[4] - s[1]) * (s[5] - s[2]) * (s[6] - s[3]) : 0;
      if (size > most) { most = size; wallTop = s[5]; }
    }
    const rest = [];
    for (const s of list) {
      if (s[0] !== 0 || s[2] >= wallTop - 1 || s[3] >= 0 || s[6] <= 0) { rest.push(s); continue; }
      if (!main) main = B(Infinity, FOOT_M, Infinity, -Infinity, wallTop, -Infinity);
      main[1] = Math.min(main[1], s[1]); main[4] = Math.max(main[4], s[4]);
      main[3] = Math.min(main[3], s[3]); main[6] = Math.max(main[6], s[6]);
      main[5] = Math.max(main[5], s[5]);
    }
    if (main && flatTop > main[5] && flatTop - main[5] < HULL_TOLERANCE_M) main[5] = flatTop;
    // what stands on the walls: joined more freely, and not past their ends, where the next house may stand
    const onWalls = s => s[0] === 0 && main && s[2] >= wallTop - 1;
    list = joinAlong(rest.filter(s => !onWalls(s)), 0).concat(joinAlong(rest.filter(onWalls), 0, SAME_ROOF_M));
    for (const s of list) if (onWalls(s)) { s[1] = Math.max(s[1], main[1]); s[4] = Math.min(s[4], main[4]); }
  } else {
    list = joinAlong(list, 1);
    for (const s of list) if (s[0] === 0 && (!main || (s[4] - s[1]) * (s[5] - s[2]) * (s[6] - s[3]) > (main[4] - main[1]) * (main[5] - main[2]) * (main[6] - main[3]))) main = s;
    list = list.filter(s => s !== main);
  }
  if (!main) return list;
  const kept = [main];
  for (const s of list) if (!cornersOfSolid(s).every(p => outside(main, p[0], p[1], p[2]) <= HELD_M)) kept.push(s);
  return kept;
}
