// The search that grades levels and gives hints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hexagon, triangle } from '../../js/shapes.js';
import { makeSolver } from '../../js/solver.js';
import { normalise, poses, shapeClass } from '../../js/tri.js';

const piece = (cells, rules) => ({ poses: poses(cells, rules), group: shapeClass(cells, rules) });
const HEX = normalise(hexagon(1, 1, 1));
// half a hexagon: three cells in a row
const HALF = normalise(HEX.filter(cell => cell.v === 0));
const OTHER_HALF = normalise(HEX.filter(cell => cell.v === 1));
const FIXED = {};
const TURN = { rotate: true };

test('two halves fill a hexagon one way as they lie', () => {
  const solver = makeSolver(HEX, [piece(HALF, FIXED), piece(OTHER_HALF, FIXED)]);
  const result = solver.solve({}, { limit: 10 });
  assert.equal(result.count, 1);
  assert.ok(result.finished);
  assert.equal(result.answer.length, 2);
});

test('two halves that may turn fill a hexagon three ways (equal pieces are not counted twice)', () => {
  const solver = makeSolver(HEX, [piece(HALF, TURN), piece(OTHER_HALF, TURN)]);
  assert.equal(solver.solve({}, { limit: 10 }).count, 3);
});

test('pieces that cannot fill the frame give no answer', () => {
  const solver = makeSolver(HEX, [piece(HALF, FIXED), piece(HALF, FIXED)]);
  const result = solver.solve({}, { limit: 10 });
  assert.equal(result.count, 0);
  assert.equal(result.answer, null);
  assert.ok(result.finished);
});

test('pieces already in the frame are kept where they are', () => {
  const solver = makeSolver(HEX, [piece(HALF, TURN), piece(OTHER_HALF, TURN)]);
  const first = solver.solve({}, { limit: 1 }).answer;
  const again = solver.solve({ placed: [first[0], null] }, { limit: 10 });
  assert.equal(again.count, 1);
  assert.deepEqual(again.answer[0], first[0]);
});

test('a piece placed outside the frame or on another piece gives no answer', () => {
  const solver = makeSolver(HEX, [piece(HALF, FIXED), piece(OTHER_HALF, FIXED)]);
  assert.equal(solver.solve({ placed: [{ pose: 0, du: 5, dv: 5 }, null] }).count, 0);
});

test('the search stops at its budget and says so', () => {
  const big = normalise(triangle(7));
  // single cells that are not marked as interchangeable: far too many orders to try
  const bits = big.map(cell => ({ poses: poses([cell], TURN) }));
  const solver = makeSolver(big, bits);
  const result = solver.solve({}, { limit: 1e9, budget: 500 });
  assert.equal(result.finished, false);
});
