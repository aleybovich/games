// Levels by number. Level n is always the same puzzle: a frame and the glass pieces cut from it.
import { makeRng, mix } from './rng.js';
import { makeFrame } from './shapes.js';
import { makeSolver } from './solver.js';
import { keyOf, neighbours, normalise, poses, shapeClass, signature } from './tri.js';

export const CHAPTER_LENGTH = 20;
export const TINTS = 10;

const FIXED = { rotate: false, flip: false };
const TURN = { rotate: true, flip: false };
const FLIP = { rotate: true, flip: true };

const SMALL_KINDS = { named: 5, mirror: 3, none: 2, pinwheel2: 1 };
const EARLY_KINDS = { named: 4, mirror: 4, none: 2, pinwheel2: 1, pinwheel3: 1, trefoil: 1 };
const MIXED_KINDS = { named: 3, mirror: 4, none: 2, pinwheel2: 1, cross: 1, pinwheel3: 1, trefoil: 2, pinwheel3v: 1, trefoilv: 1 };
const GRAND_KINDS = { named: 3, mirror: 4, none: 1, cross: 2, pinwheel3: 1, trefoil: 2, pinwheel3v: 1, trefoilv: 2, pinwheel6: 2, rose: 3 };

/**
 * Chapters of twenty levels. Sizes run from `size[0]` to `size[1]` cells across the chapter and the mean
 * piece from `piece[0]` to `piece[1]` cells; `span` is the smallest and largest piece allowed.
 */
export const CHAPTERS = [
  { name: 'Transom', note: 'Pieces stay as they lie', rules: FIXED, size: [6, 24], piece: [3, 4.2], span: [2, 6], gap: 0 },
  { name: 'Lancet', note: 'Tap a piece to turn it', rules: TURN, size: [9, 26], piece: [3.4, 4.5], span: [3, 6], gap: 0 },
  { name: 'Tracery', note: 'Bigger frames, more glass', rules: TURN, size: [24, 34], piece: [4.7, 4.8], span: [3, 7], gap: 0 },
  { name: 'Lattice', note: 'Frames with gaps', rules: TURN, size: [30, 44], piece: [4.9, 4.8], span: [3, 7], gap: 0.6 },
  { name: 'Mirror', note: 'Hold a piece to flip it', rules: FLIP, size: [12, 36], piece: [4, 4.8], span: [3, 7], gap: 0 },
  { name: 'Rose Window', note: 'Turn, flip and mind the gaps', rules: FLIP, size: [36, 50], piece: [4.9, 4.9], span: [3, 7], gap: 0.4 },
];
const ENDLESS = { name: 'Cathedral', note: 'No end in sight', rules: FLIP, piece: [4.9, 4.9], span: [3, 7], gap: 0.4 };
const ENDLESS_START_SIZE = 46;
const ENDLESS_STEP = 3;
const LARGEST_FRAME = 60;

const ROMAN = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];
function roman(n) {
  let text = '';
  for (const [value, mark] of ROMAN) while (n >= value) { text += mark; n -= value; }
  return text;
}

/** Chapter facts for a chapter index (0 based). Chapters past the last named one go on for ever. */
export function chapter(index) {
  if (index < CHAPTERS.length) return { ...CHAPTERS[index], index, first: index * CHAPTER_LENGTH + 1 };
  const round = index - CHAPTERS.length;
  const from = Math.min(LARGEST_FRAME - 6, ENDLESS_START_SIZE + round * ENDLESS_STEP);
  return {
    ...ENDLESS, index, first: index * CHAPTER_LENGTH + 1, size: [from, from + 6],
    name: round === 0 ? ENDLESS.name : `${ENDLESS.name} ${roman(round + 1)}`,
  };
}

export const chapterIndexOf = level => Math.floor((level - 1) / CHAPTER_LENGTH);

const TIPS = {
  1: 'Drag the glass into the frame.',
  2: 'Every piece has its place. Fill the whole frame.',
  [CHAPTER_LENGTH + 1]: 'New: tap a piece to turn it.',
  [3 * CHAPTER_LENGTH + 1]: 'New: some frames have gaps. Glass goes around them.',
  [4 * CHAPTER_LENGTH + 1]: 'New: press and hold a piece to flip it over.',
};

/** The first frames a player ever sees: plain figures, each a little bigger than the last. */
const OPENING_FIGURES = {
  1: { name: 'hexagon 1-1-1' },
  2: { name: 'rhombus 2x2' },
  3: { name: 'triangle 3', upsideDown: true },
};

const lerp = (from, to, amount) => from + (to - from) * amount;

/** What level n asks for, before anything random is drawn. */
export function specFor(level) {
  const index = chapterIndexOf(level);
  const info = chapter(index);
  const step = (level - 1) % CHAPTER_LENGTH;
  const progress = step / (CHAPTER_LENGTH - 1);
  const size = Math.round(lerp(info.size[0], info.size[1], progress));
  const kinds = size < 9 ? SMALL_KINDS : size < 18 ? EARLY_KINDS : size < 34 ? MIXED_KINDS : GRAND_KINDS;
  return {
    level, chapter: index, step, rules: info.rules, size,
    kinds,
    figure: OPENING_FIGURES[level],
    slack: size < 12 ? 1 : 2,
    gap: info.gap,
    meanPiece: lerp(info.piece[0], info.piece[1], progress),
    smallestPiece: index === 0 && step >= 8 ? 3 : info.span[0],
    largestPiece: info.span[1],
    // 0 picks the cut with the most answers, 1 the cut with the fewest
    hardness: index === 0 ? 0.3 : Math.min(1, 0.25 + 0.75 * progress),
    tip: TIPS[level] || '',
  };
}

const FRAME_SALT = 11;
const CUT_SALT = 23;
const frames = new Map();
const levels = new Map();

/** The frame of level n: `{cells, kind}`. Cheap, so level lists can draw every frame. */
export function frameFor(level) {
  let frame = frames.get(level);
  if (!frame) {
    const spec = specFor(level);
    frame = makeFrame(makeRng(mix(level, FRAME_SALT)), spec);
    frames.set(level, frame);
  }
  return frame;
}

/* ---------- cutting a frame into pieces ---------- */

/** Cuts `cells` into `want` connected pieces of allowed sizes by merging neighbours. Null when it gets stuck. */
function cut(rng, cells, links, want, smallest, largest) {
  const groupOf = cells.map((cell, i) => i);
  const members = cells.map((cell, i) => [i]);
  let alive = cells.length;
  let stuck = 0;
  while (alive > want) {
    // small groups merge first, with some luck so sizes vary
    const open = [];
    const weights = [];
    for (let g = 0; g < members.length; g++) {
      if (!members[g]) continue;
      open.push(g);
      weights.push(1 / Math.pow(members[g].length, 3));
    }
    const group = open[rng.weighted(weights)];
    const partners = new Set();
    for (const cell of members[group]) {
      for (const next of links[cell]) {
        const other = groupOf[next];
        if (other !== group && members[other].length + members[group].length <= largest) partners.add(other);
      }
    }
    if (partners.size === 0) {
      // this group is done growing; another may still merge
      if (members[group].length >= smallest && ++stuck < 40) continue;
      return null;
    }
    stuck = 0;
    const options = [...partners];
    const partner = options[rng.weighted(options.map(g => 1 / (members[g].length * members[g].length)))];
    for (const cell of members[partner]) groupOf[cell] = group;
    members[group] = members[group].concat(members[partner]);
    members[partner] = null;
    alive--;
  }
  const pieces = members.filter(Boolean);
  if (pieces.some(piece => piece.length < smallest)) return null;
  return pieces.map(piece => piece.map(i => cells[i]));
}

/** Tries hard to cut the frame as asked, then settles for less. Always returns a cut. */
function cutSomehow(rng, cells, want, smallest, largest) {
  const indexOf = new Map(cells.map((cell, i) => [keyOf(cell), i]));
  const links = cells.map(cell => neighbours(cell).map(next => indexOf.get(keyOf(next))).filter(i => i !== undefined));
  const plans = [
    [want, smallest, largest], [want - 1, smallest, largest + 1], [want + 1, Math.max(2, smallest - 1), largest],
    [want, 2, largest + 2], [want, 1, largest + 3], [Math.max(1, want - 1), 1, cells.length],
  ];
  for (const [count, low, high] of plans) {
    if (count < 1) continue;
    for (let attempt = 0; attempt < 120; attempt++) {
      const pieces = cut(rng, cells, links, count, low, high);
      if (pieces) return pieces;
    }
  }
  return [cells];
}

/** How many of the cut's pieces repeat a shape another piece already has. */
function repeats(pieces, rules) {
  const seen = new Set();
  let count = 0;
  for (const piece of pieces) {
    const id = shapeClass(piece, rules);
    if (seen.has(id)) count++;
    seen.add(id);
  }
  return count;
}

const CANDIDATE_CUTS = 8;
const ANSWER_LIMIT = 40;
const GRADING_BUDGET = 25000;

/** Counts the answers of a cut (up to a limit): fewer answers make a harder level. */
function grade(cells, pieces, rules) {
  const solver = makeSolver(cells, pieces.map(piece => ({ poses: poses(piece, rules), group: shapeClass(piece, rules) })));
  const result = solver.solve({}, { limit: ANSWER_LIMIT, budget: GRADING_BUDGET });
  return result.finished ? Math.max(1, result.count) : ANSWER_LIMIT;
}

function chooseCut(rng, cells, spec) {
  const want = Math.max(2, Math.round(cells.length / spec.meanPiece));
  const candidates = [];
  for (let i = 0; i < CANDIDATE_CUTS; i++) {
    const pieces = cutSomehow(rng, cells, want, spec.smallestPiece, spec.largestPiece);
    candidates.push({ pieces, answers: grade(cells, pieces, spec.rules), repeats: repeats(pieces, FLIP) });
  }
  // most answers first; among equals, fewer repeated shapes are more interesting
  candidates.sort((a, b) => b.answers - a.answers || b.repeats - a.repeats);
  return candidates[Math.round(spec.hardness * (candidates.length - 1))];
}

/* ---------- colours ---------- */

/** A tint per piece: all different while they last, and never the same on two pieces that touch. */
function tintsFor(rng, cells, pieces) {
  const owner = new Map();
  pieces.forEach((piece, p) => piece.forEach(cell => owner.set(keyOf(cell), p)));
  const order = rng.shuffle(Array.from({ length: TINTS }, (unused, i) => i));
  const used = new Array(TINTS).fill(0);
  const tints = [];
  pieces.forEach((piece, p) => {
    const taken = new Set();
    for (const cell of piece) {
      for (const next of neighbours(cell)) {
        const other = owner.get(keyOf(next));
        if (other !== undefined && other < p) taken.add(tints[other]);
      }
    }
    let best = order[0];
    let bestScore = Infinity;
    for (const tint of order) {
      const score = used[tint] + (taken.has(tint) ? 100 : 0);
      if (score < bestScore) { best = tint; bestScore = score; }
    }
    used[best]++;
    tints.push(best);
  });
  return tints;
}

/**
 * Level n, ready to play.
 * @returns {{level:number, spec:object, cells:Array, kind:string, answers:number, pieces:Array<{
 *   poses:Array<Array>, start:number, home:{pose:number,du:number,dv:number}, tint:number, group:string}>}}
 *   `poses` are the piece's allowed poses, `start` the pose it is dealt in, `home` one spot that solves the level.
 */
export function levelFor(level) {
  const known = levels.get(level);
  if (known) return known;
  const spec = specFor(level);
  const { cells, kind } = frameFor(level);
  const rng = makeRng(mix(level, CUT_SALT));
  const chosen = chooseCut(rng, cells, spec);
  const tints = tintsFor(rng, cells, chosen.pieces);
  const pieces = chosen.pieces.map((piece, p) => {
    const lying = normalise(piece);
    const options = poses(lying, spec.rules);
    const du = Math.min(...piece.map(cell => cell.u));
    const dv = Math.min(...piece.map(cell => cell.v));
    return {
      poses: options,
      start: rng.int(options.length),
      home: { pose: options.findIndex(pose => signature(pose) === signature(lying)), du, dv },
      tint: tints[p],
      group: shapeClass(lying, spec.rules),
    };
  });
  // dealt in a mixed order, so the tray says nothing about where pieces go
  rng.shuffle(pieces);
  const made = { level, spec, cells, kind, answers: chosen.answers, pieces };
  levels.set(level, made);
  return made;
}
