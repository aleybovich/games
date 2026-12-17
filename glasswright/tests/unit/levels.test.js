// Levels: always solvable, always the same, and harder as they go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, CHAPTER_LENGTH, chapter, chapterIndexOf, frameFor, levelFor, specFor } from '../../js/levels.js';
import { makeSolver } from '../../js/solver.js';
import { isConnected, keyOf, signature, translate } from '../../js/tri.js';

const CHECKED = 150;

test('chapters: twenty levels each, then cathedrals for ever', () => {
  assert.equal(chapterIndexOf(1), 0);
  assert.equal(chapterIndexOf(CHAPTER_LENGTH), 0);
  assert.equal(chapterIndexOf(CHAPTER_LENGTH + 1), 1);
  assert.equal(chapter(0).first, 1);
  assert.equal(chapter(CHAPTERS.length).name, 'Cathedral');
  assert.equal(chapter(CHAPTERS.length + 1).name, 'Cathedral II');
  assert.equal(chapter(CHAPTERS.length + 3).name, 'Cathedral IV');
  assert.equal(chapter(CHAPTERS.length + 43).name, 'Cathedral XLIV');
  assert.ok(chapter(CHAPTERS.length + 40).size[1] <= 60, 'frames stop growing');
});

test('rules arrive in order: fixed, then turning, then flipping', () => {
  assert.deepEqual(specFor(1).rules, { rotate: false, flip: false });
  assert.deepEqual(specFor(CHAPTER_LENGTH + 1).rules, { rotate: true, flip: false });
  assert.deepEqual(specFor(4 * CHAPTER_LENGTH + 1).rules, { rotate: true, flip: true });
  for (const level of [1, CHAPTER_LENGTH + 1, 3 * CHAPTER_LENGTH + 1, 4 * CHAPTER_LENGTH + 1]) assert.ok(specFor(level).tip, `level ${level} explains what is new`);
});

test(`levels 1 to ${CHECKED}: the pieces are a cut of the frame`, () => {
  for (let n = 1; n <= CHECKED; n++) {
    const level = levelFor(n);
    assert.ok(isConnected(level.cells), `level ${n} frame is connected`);
    assert.ok(level.pieces.length >= 2, `level ${n} has ${level.pieces.length} pieces`);
    const covered = new Map();
    for (const piece of level.pieces) {
      assert.ok(isConnected(piece.poses[0]), `level ${n}: a piece is connected`);
      assert.ok(piece.start >= 0 && piece.start < piece.poses.length);
      assert.equal(new Set(piece.poses.map(signature)).size, piece.poses.length, `level ${n}: poses are distinct`);
      for (const cell of translate(piece.poses[piece.home.pose], piece.home.du, piece.home.dv)) {
        assert.ok(!covered.has(keyOf(cell)), `level ${n}: pieces do not overlap`);
        covered.set(keyOf(cell), true);
      }
    }
    assert.equal(covered.size, level.cells.length, `level ${n}: every cell is covered`);
    for (const cell of level.cells) assert.ok(covered.has(keyOf(cell)), `level ${n}: only frame cells are covered`);
  }
});

test('levels follow their spec: piece sizes, fixed pieces start in place, tints never repeat while they last', () => {
  for (let n = 1; n <= CHECKED; n++) {
    const level = levelFor(n);
    const { spec } = level;
    assert.ok(Math.abs(level.cells.length - spec.size) <= 4, `level ${n}: ${level.cells.length} cells for ${spec.size}`);
    for (const piece of level.pieces) {
      const size = piece.poses[0].length;
      assert.ok(size >= 2 && size <= spec.largestPiece + 1, `level ${n}: a piece of ${size}`);
      if (!spec.rules.rotate) {
        assert.equal(piece.poses.length, 1);
        assert.equal(piece.start, piece.home.pose);
      }
    }
    if (level.pieces.length <= 10) assert.equal(new Set(level.pieces.map(piece => piece.tint)).size, level.pieces.length, `level ${n}: tints differ`);
  }
});

test('the solver finds an answer for a spread of levels under their own rules', () => {
  for (const n of [1, 7, 20, 21, 33, 40, 55, 61, 78, 81, 95, 100, 110, 120, 135]) {
    const level = levelFor(n);
    const solver = makeSolver(level.cells, level.pieces.map(piece => ({ poses: piece.poses, group: piece.group })));
    const result = solver.solve({}, { limit: 1, budget: 400000 });
    assert.ok(result.answer, `level ${n} has an answer`);
  }
});

test('levels grow: later chapters have bigger frames and more pieces', () => {
  const mean = (from, pick) => {
    let sum = 0;
    for (let n = from; n < from + CHAPTER_LENGTH; n++) sum += pick(levelFor(n));
    return sum / CHAPTER_LENGTH;
  };
  const cells = level => level.cells.length;
  const count = level => level.pieces.length;
  assert.ok(mean(1, cells) < mean(41, cells) && mean(41, cells) < mean(61, cells) && mean(61, cells) < mean(101, cells));
  assert.ok(mean(1, count) < mean(41, count) && mean(41, count) < mean(101, count));
  assert.equal(levelFor(1).pieces.length, 2);
  assert.ok(levelFor(1).cells.length <= 8);
});

test('a level number always gives the same level', async () => {
  const again = await import('../../js/levels.js?again');
  for (const n of [1, 12, 37, 64, 99, 123]) {
    assert.deepEqual(again.levelFor(n).cells, levelFor(n).cells);
    assert.deepEqual(again.levelFor(n).pieces, levelFor(n).pieces);
    assert.deepEqual(again.frameFor(n), frameFor(n));
  }
});

test('levels are made fast enough to open without a wait', () => {
  let worst = 0;
  for (let n = 151; n <= 200; n++) {
    const start = performance.now();
    levelFor(n);
    worst = Math.max(worst, performance.now() - start);
  }
  assert.ok(worst < 1500, `slowest level took ${worst.toFixed(0)} ms`);
});

test('the first three frames are plain figures: a hexagon, a rhombus, a triangle', () => {
  assert.deepEqual([1, 2, 3].map(n => frameFor(n).cells.length), [6, 8, 9]);
  for (const n of [1, 2, 3]) assert.equal(frameFor(n).kind, 'named');
});
