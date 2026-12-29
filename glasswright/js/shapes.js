// Frame shapes: named figures (hexagons, triangles, stars...) and grown figures with a chosen symmetry.
import {
  MIRROR, ROTATE, around, bounds, hasHoles, isConnected, keyOf, keySet, latticeCentre, mapCell, mapCells, neighbours,
  normalise, touching,
} from './tri.js';

/* ---------- named figures ---------- */

/** Every cell whose centre passes `test(a, b)` (fractional lattice coordinates), searched within `reach`. */
function cellsWhere(test, reach) {
  const cells = [];
  for (let u = -reach; u <= reach; u++) {
    for (let v = -reach; v <= reach; v++) {
      for (let t = 0; t < 2; t++) {
        const cell = { u, v, t };
        const [a, b] = latticeCentre(cell);
        if (test(a, b)) cells.push(cell);
      }
    }
  }
  return cells;
}

export const hexagon = (p, q, r) =>
  cellsWhere((a, b) => Math.abs(a) < p && Math.abs(b) < q && Math.abs(a + b) < r, p + q + r);
export const triangle = n => cellsWhere((a, b) => a > 0 && b > 0 && a + b < n, n + 1);
export const rhombus = (p, q) => cellsWhere((a, b) => a > 0 && a < p && b > 0 && b < q, p + q + 1);
export const trapezoid = (p, q) => cellsWhere((a, b) => a > 0 && b > 0 && b < q && a + b < p, p + 1);
export const star = n => cellsWhere((a, b) =>
  (a > -n && b > -n && a + b < n) || (a < n && b < n && a + b > -n), 3 * n + 1);

const compose = (...maps) => point => maps.reduceRight((p, map) => map(p), point);
const IDENTITY = point => point;
const TURNS = [IDENTITY];
for (let i = 1; i < 6; i++) TURNS.push(compose(ROTATE, TURNS[i - 1]));
const HALF_TURN = TURNS[3];
const ALL_POSES = [...TURNS, ...TURNS.map(turn => compose(MIRROR, turn))];
/** Poses that keep a figure upright: as drawn, upside down, and both mirrored. */
const UPRIGHT_POSES = [IDENTITY, HALF_TURN, MIRROR, compose(MIRROR, HALF_TURN)];

function buildCatalogue() {
  const list = [];
  const add = (name, cells, turns) => list.push({ name, cells, size: cells.length, turns });
  for (let p = 1; p <= 4; p++) {
    for (let q = p; q <= 4; q++) {
      for (let r = q; r <= 4; r++) {
        if (r >= p + q) continue; // the third pair of sides would vanish: that is a rhombus
        add(`hexagon ${p}-${q}-${r}`, hexagon(p, q, r), ALL_POSES);
      }
    }
  }
  for (let n = 2; n <= 7; n++) add(`triangle ${n}`, triangle(n), ALL_POSES);
  for (let p = 1; p <= 5; p++) {
    for (let q = p; q <= 6; q++) {
      if (p * q >= 2 && q <= p * 3) add(`rhombus ${p}x${q}`, rhombus(p, q), ALL_POSES);
    }
  }
  for (let p = 3; p <= 9; p++) {
    for (let q = 1; q <= p - 2; q++) {
      if (q * 4 >= p) add(`trapezoid ${p}/${q}`, trapezoid(p, q), UPRIGHT_POSES);
    }
  }
  add('star 1', star(1), ALL_POSES);
  add('star 2', star(2), ALL_POSES);
  return list;
}

export const CATALOGUE = buildCatalogue();

/* ---------- grown figures ---------- */

const HEXAGON_SEED = around(0, 0);
// symmetries about the centre of cell (0, 0, 0) instead of a lattice point
const TURN_ABOUT_CELL = ([u, v]) => [1 - u - v, u];
const MIRROR_ABOUT_CELL = ([u, v]) => [1 - u - v, v];
// half turn about the middle of the side between cells (0, 0, 0) and (0, 0, 1)
const HALF_TURN_ABOUT_SIDE = ([u, v]) => [1 - u, 1 - v];

const closure = generators => {
  // every distinct map the generators produce, compared by where they send three test points
  const probe = map => [[0, 0], [1, 0], [0, 1]].map(map).join(';');
  const found = new Map([[probe(IDENTITY), IDENTITY]]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const known of [...found.values()]) {
      for (const generator of generators) {
        const next = compose(generator, known);
        const id = probe(next);
        if (!found.has(id)) { found.set(id, next); grew = true; }
      }
    }
  }
  return [...found.values()];
};

/** Symmetry kinds: the maps a figure repeats under, and connected starting cells that the maps keep. */
export const SYMMETRIES = {
  none: { maps: [IDENTITY], seeds: [[{ u: 0, v: 0, t: 0 }]] },
  mirror: { maps: closure([MIRROR]), seeds: [[{ u: 0, v: -1, t: 0 }], [{ u: -1, v: 0, t: 1 }], HEXAGON_SEED] },
  pinwheel2: { maps: closure([HALF_TURN_ABOUT_SIDE]), seeds: [[{ u: 0, v: 0, t: 0 }, { u: 0, v: 0, t: 1 }]] },
  cross: { maps: closure([MIRROR, HALF_TURN]), seeds: [HEXAGON_SEED] },
  pinwheel3: { maps: closure([TURN_ABOUT_CELL]), seeds: [[{ u: 0, v: 0, t: 0 }]] },
  trefoil: { maps: closure([TURN_ABOUT_CELL, MIRROR_ABOUT_CELL]), seeds: [[{ u: 0, v: 0, t: 0 }]] },
  pinwheel3v: { maps: closure([TURNS[2]]), seeds: [HEXAGON_SEED] },
  trefoilv: { maps: closure([TURNS[2], MIRROR]), seeds: [HEXAGON_SEED] },
  pinwheel6: { maps: closure([ROTATE]), seeds: [HEXAGON_SEED] },
  rose: { maps: closure([ROTATE, MIRROR]), seeds: [HEXAGON_SEED] },
};

/** The distinct cells a cell is copied to by the maps. */
function orbit(cell, maps) {
  const found = new Map();
  for (const map of maps) {
    const copy = mapCell(cell, map);
    found.set(keyOf(copy), copy);
  }
  return [...found.values()];
}

/**
 * Grows a connected figure of about `size` cells, adding one cell (and its copies) at a time.
 * `tightness` above 1 favours cells that fill notches, which keeps the figure compact.
 */
export function grow(rng, size, symmetry, tightness) {
  const { maps, seeds } = SYMMETRIES[symmetry];
  const region = new Map();
  const edge = new Map();
  const add = cell => {
    region.set(keyOf(cell), cell);
    edge.delete(keyOf(cell));
    for (const next of neighbours(cell)) {
      if (!region.has(keyOf(next))) edge.set(keyOf(next), next);
    }
  };
  for (const cell of rng.pick(seeds)) add(cell);
  while (region.size < size) {
    const options = [...edge.values()];
    const weights = options.map(cell => {
      let touches = 0;
      for (const next of neighbours(cell)) if (region.has(keyOf(next))) touches++;
      return Math.pow(touches, tightness);
    });
    for (const copy of orbit(options[rng.weighted(weights)], maps)) add(copy);
  }
  return [...region.values()];
}

/* ---------- gaps ---------- */

/** Removes one gap (a cell, or the six cells round a point) and its symmetric copies. Null when none fits. */
function cutGap(rng, cells, maps, wide) {
  const inside = keySet(cells);
  const deepInside = cell => touching(cell).every(other => inside.has(keyOf(other)));
  const options = [];
  if (wide) {
    const tried = new Set();
    for (const cell of cells) {
      for (const [u, v] of [[cell.u, cell.v], [cell.u + 1, cell.v], [cell.u, cell.v + 1]]) {
        const id = u + ',' + v;
        if (tried.has(id)) continue;
        tried.add(id);
        const ring = around(u, v);
        if (ring.every(member => inside.has(keyOf(member)) && deepInside(member))) options.push(ring);
      }
    }
  } else {
    for (const cell of cells) if (deepInside(cell)) options.push([cell]);
  }
  rng.shuffle(options);
  for (const option of options.slice(0, 12)) {
    const gone = new Set();
    for (const cell of option) for (const copy of orbit(cell, maps)) gone.add(keyOf(copy));
    const rest = cells.filter(cell => !gone.has(keyOf(cell)));
    // every removed cell must still be walled in, so the gap does not open to the outside or thin the rim
    const restSet = keySet(rest);
    const walled = cells.filter(cell => gone.has(keyOf(cell)))
      .every(cell => touching(cell).every(other => gone.has(keyOf(other)) || restSet.has(keyOf(other))));
    if (walled && isConnected(rest)) return rest;
  }
  return null;
}

/* ---------- choosing a frame ---------- */

const MAX_ASPECT = 2.1;

function wellShaped(cells, allowHoles) {
  const box = bounds(cells);
  const aspect = box.width / box.height;
  if (aspect > MAX_ASPECT || aspect < 1 / MAX_ASPECT) return false;
  return allowHoles || !hasHoles(cells);
}

/**
 * A frame of about `size` cells.
 * @param {{size: number, slack: number, kinds: Record<string, number>, gap: number,
 *   figure?: {name: string, upsideDown?: boolean}}} want
 *   `kinds` weighs 'named' and the symmetry kinds; `gap` is the chance of a gap inside the frame;
 *   `figure` asks for one catalogue figure by name instead.
 * @returns {{cells: Array, kind: string}}
 */
export function makeFrame(rng, want) {
  if (want.figure) {
    const entry = CATALOGUE.find(candidate => candidate.name === want.figure.name);
    return { cells: normalise(mapCells(entry.cells, want.figure.upsideDown ? HALF_TURN : IDENTITY)), kind: 'named' };
  }
  const names = Object.keys(want.kinds);
  const weights = names.map(name => want.kinds[name]);
  for (let attempt = 0; attempt < 400; attempt++) {
    // loosen the size match when nothing fits
    const slack = want.slack + Math.floor(attempt / 60);
    const kind = names[rng.weighted(weights)];
    const withGap = rng.chance(want.gap) && want.size >= 24;
    const wideGap = withGap && want.size >= 36 && rng.chance(0.5);
    const target = want.size + (withGap ? (wideGap ? 6 : 1) : 0);
    let cells;
    let maps = [IDENTITY];
    if (kind === 'named') {
      const fits = CATALOGUE.filter(entry => Math.abs(entry.size - target) <= slack);
      if (fits.length === 0) continue;
      const entry = rng.pick(fits);
      cells = mapCells(entry.cells, rng.pick(entry.turns));
    } else {
      maps = SYMMETRIES[kind].maps;
      cells = grow(rng, target, kind, 1 + rng.next() * 1.6);
      if (kind === 'none') cells = mapCells(cells, rng.pick(ALL_POSES));
    }
    if (withGap) {
      cells = cutGap(rng, cells, maps, wideGap);
      if (!cells) continue;
    }
    if (Math.abs(cells.length - want.size) > slack) continue;
    if (!wellShaped(cells, withGap)) continue;
    return { cells: normalise(cells), kind: withGap ? kind + ' with a gap' : kind };
  }
  // never reached in practice; a plain grown figure always exists
  return { cells: normalise(grow(rng, want.size, 'none', 2)), kind: 'none' };
}
