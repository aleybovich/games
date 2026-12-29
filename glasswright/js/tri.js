// Triangle grid math. No DOM, so it runs in the browser and under node for tests.
//
// Lattice points are (u, v) with basis e1 = (1, 0), e2 = (1/2, H): a unit triangular lattice, y down.
// A cell is one unit triangle {u, v, t}:
//   t = 0  corners (u, v), (u+1, v), (u, v+1)       (flat side up on screen)
//   t = 1  corners (u+1, v), (u+1, v+1), (u, v+1)   (flat side down on screen)
// A shape is a list of cells. Shapes move by lattice translations, which keep t.

export const H = Math.sqrt(3) / 2;

const OFFSET = 512;
const SPAN = 1024;

/** One integer per cell, usable as a Map or Set key. */
export const cellKey = (u, v, t) => ((u + OFFSET) * SPAN + (v + OFFSET)) * 2 + t;
export const keyOf = cell => cellKey(cell.u, cell.v, cell.t);

/** Lattice point to unit pixel coordinates (cell side = 1). */
export const point = (u, v) => [u + v / 2, v * H];

export function corners(cell) {
  const { u, v } = cell;
  return cell.t === 0 ? [[u, v], [u + 1, v], [u, v + 1]] : [[u + 1, v], [u + 1, v + 1], [u, v + 1]];
}

/** The three corners in unit pixel coordinates. */
export const polygon = cell => corners(cell).map(([u, v]) => point(u, v));

/** Centre of a cell in unit pixel coordinates. */
export function centre(cell) {
  const shift = cell.t === 0 ? 1 / 3 : 2 / 3;
  return point(cell.u + shift, cell.v + shift);
}

/** Centre of a cell in fractional lattice coordinates. */
export function latticeCentre(cell) {
  const shift = cell.t === 0 ? 1 / 3 : 2 / 3;
  return [cell.u + shift, cell.v + shift];
}

/** The three cells that share a side with this one. */
export function neighbours(cell) {
  const { u, v } = cell;
  return cell.t === 0
    ? [{ u, v: v - 1, t: 1 }, { u: u - 1, v, t: 1 }, { u, v, t: 1 }]
    : [{ u, v, t: 0 }, { u: u + 1, v, t: 0 }, { u, v: v + 1, t: 0 }];
}

/** The six cells around a lattice point. */
export function around(u, v) {
  return [
    { u, v, t: 0 }, { u: u - 1, v, t: 1 }, { u: u - 1, v, t: 0 },
    { u: u - 1, v: v - 1, t: 1 }, { u, v: v - 1, t: 0 }, { u, v: v - 1, t: 1 },
  ];
}

/** Every cell that touches this one, by a side or only by a corner. */
export function touching(cell) {
  const own = keyOf(cell);
  const seen = new Map();
  for (const [u, v] of corners(cell)) {
    for (const other of around(u, v)) {
      const key = keyOf(other);
      if (key !== own) seen.set(key, other);
    }
  }
  return [...seen.values()];
}

/** The cell under a point given in unit pixel coordinates. */
export function cellAt(x, y) {
  const vf = y / H;
  const uf = x - vf / 2;
  const u = Math.floor(uf);
  const v = Math.floor(vf);
  return { u, v, t: (uf - u) + (vf - v) > 1 ? 1 : 0 };
}

/* ---------- symmetries ---------- */

/** Lattice point maps. ROTATE turns 60 degrees clockwise on screen; MIRROR swaps left and right. */
export const ROTATE = ([u, v]) => [-v, u + v];
export const MIRROR = ([u, v]) => [-u - v, v];

/** The cell a lattice symmetry sends this cell to. */
export function mapCell(cell, map) {
  const moved = corners(cell).map(map);
  const u = Math.min(moved[0][0], moved[1][0], moved[2][0]);
  const v = Math.min(moved[0][1], moved[1][1], moved[2][1]);
  const extra = moved[0][0] + moved[1][0] + moved[2][0] - 3 * u;
  return { u: u || 0, v: v || 0, t: extra === 1 ? 0 : 1 }; // `|| 0` turns -0 into 0
}

export const mapCells = (cells, map) => cells.map(cell => mapCell(cell, map));
export const translate = (cells, du, dv) => cells.map(cell => ({ u: cell.u + du, v: cell.v + dv, t: cell.t }));

/** The same shape moved against the axes (smallest u and v are 0) with its cells in a fixed order. */
export function normalise(cells) {
  let minU = Infinity;
  let minV = Infinity;
  for (const cell of cells) {
    if (cell.u < minU) minU = cell.u;
    if (cell.v < minV) minV = cell.v;
  }
  return translate(cells, -minU, -minV).sort((a, b) => keyOf(a) - keyOf(b));
}

/** Text that is equal for two normalised shapes exactly when they are the same shape in the same pose. */
export const signature = cells => cells.map(keyOf).join('.');

export const rotated = cells => normalise(mapCells(cells, ROTATE));
export const mirrored = cells => normalise(mapCells(cells, MIRROR));

/**
 * Every distinct pose of a shape under the allowed moves, the given pose first.
 * @param {{rotate?: boolean, flip?: boolean}} rules
 */
export function poses(cells, rules = {}) {
  const found = [];
  const seen = new Set();
  const add = shape => {
    const sig = signature(shape);
    if (!seen.has(sig)) { seen.add(sig); found.push(shape); }
  };
  let shape = normalise(cells);
  add(shape);
  const sides = rules.flip ? 2 : 1;
  const turns = rules.rotate ? 6 : 1;
  for (let side = 0; side < sides; side++) {
    for (let turn = 0; turn < turns; turn++) {
      add(shape);
      if (rules.rotate) shape = rotated(shape);
    }
    shape = mirrored(shape);
  }
  return found;
}

/** A signature shared by every pose of a shape under the rules: equal for interchangeable pieces. */
export function shapeClass(cells, rules = {}) {
  return poses(cells, rules).map(signature).sort()[0];
}

/* ---------- regions ---------- */

export function keySet(cells) {
  const set = new Set();
  for (const cell of cells) set.add(keyOf(cell));
  return set;
}

export function isConnected(cells) {
  if (cells.length === 0) return false;
  const inside = keySet(cells);
  const seen = new Set([keyOf(cells[0])]);
  const queue = [cells[0]];
  while (queue.length) {
    for (const next of neighbours(queue.pop())) {
      const key = keyOf(next);
      if (inside.has(key) && !seen.has(key)) { seen.add(key); queue.push(next); }
    }
  }
  return seen.size === cells.length;
}

/** Bounding box in lattice coordinates, one cell wider than the shape on every side. */
function paddedLatticeBox(cells) {
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const cell of cells) {
    minU = Math.min(minU, cell.u); maxU = Math.max(maxU, cell.u);
    minV = Math.min(minV, cell.v); maxV = Math.max(maxV, cell.v);
  }
  return { minU: minU - 1, maxU: maxU + 1, minV: minV - 1, maxV: maxV + 1 };
}

/** True when the shape encloses empty cells. */
export function hasHoles(cells) {
  const inside = keySet(cells);
  const box = paddedLatticeBox(cells);
  const total = (box.maxU - box.minU + 1) * (box.maxV - box.minV + 1) * 2;
  const start = { u: box.minU, v: box.minV, t: 0 };
  const seen = new Set([keyOf(start)]);
  const queue = [start];
  while (queue.length) {
    for (const next of neighbours(queue.pop())) {
      if (next.u < box.minU || next.u > box.maxU || next.v < box.minV || next.v > box.maxV) continue;
      const key = keyOf(next);
      if (!inside.has(key) && !seen.has(key)) { seen.add(key); queue.push(next); }
    }
  }
  return seen.size + cells.length < total;
}

/** Bounding box in unit pixel coordinates. */
export function bounds(cells) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const cell of cells) {
    for (const [x, y] of polygon(cell)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

/** Mean of the cell centres, in unit pixel coordinates. */
export function centroid(cells) {
  let x = 0;
  let y = 0;
  for (const cell of cells) {
    const [cx, cy] = centre(cell);
    x += cx;
    y += cy;
  }
  return [x / cells.length, y / cells.length];
}

/**
 * The sides of a shape, as corner pairs in lattice coordinates:
 * `rim` are sides on the outside (or on a hole), `inner` are sides between two of its cells.
 */
export function sides(cells) {
  const inside = keySet(cells);
  const rim = [];
  const inner = [];
  for (const cell of cells) {
    const [a, b, c] = corners(cell);
    const { u, v } = cell;
    // each side paired with the neighbour across it, in the order neighbours() lists them
    const pairs = cell.t === 0
      ? [[a, b, cellKey(u, v - 1, 1)], [a, c, cellKey(u - 1, v, 1)], [b, c, cellKey(u, v, 1)]]
      : [[a, c, cellKey(u, v, 0)], [a, b, cellKey(u + 1, v, 0)], [b, c, cellKey(u, v + 1, 0)]];
    for (const [from, to, across] of pairs) {
      if (!inside.has(across)) rim.push([from, to]);
      else if (cell.t === 0) inner.push([from, to]); // counted once, from the t = 0 side
    }
  }
  return { rim, inner };
}
