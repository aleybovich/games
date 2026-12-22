// Coast Air's name plates on the nav map (js/features/career/company-map-model.js): beside the mark, a row lower at a
// dock, stacked where two would cover each other, kept on the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlateBox, placePlates } from '../../js/features/career/company-map-model.js';

const MAP = { width: 362, height: 783 };
const RULE = { gap: 13, gapRow: 2, edge: 2 };
const mark = (x, y, over) => Object.assign({ x, y, width: 50, height: 16, moored: false }, over);
const place = (marks, map = MAP) => placePlates(marks, marks.length, map, RULE, marks.map(createPlateBox)).map(b => ({ ...b }));
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test('a plate stands right of its mark, level with it', () => {
  assert.deepEqual(place([mark(100, 200)]), [{ x0: 113, y0: 192, x1: 163, y1: 208 }]);
});

test('the plate of a captain at a dock stands a row lower: under the dock\'s own name', () => {
  const [box] = place([mark(100, 200, { moored: true })]);
  assert.deepEqual(box, { x0: 113, y0: 210, x1: 163, y1: 226 });
  assert.ok(box.y0 >= 208, 'clear of the row of the dock\'s name');
});

test('two captains at the same dock: their names are stacked, not printed over each other', () => {
  const boxes = place([mark(100, 200, { moored: true }), mark(100, 200, { moored: true, width: 70 })]);
  assert.ok(!overlap(boxes[0], boxes[1]));
  assert.equal(boxes[0].x0, boxes[1].x0, 'one column');
  assert.equal(boxes[1].y0, boxes[0].y1 + RULE.gapRow, 'the second right under the first');
});

test('three at one place, and two aircraft close together in the air: every name can be read', () => {
  const three = place([mark(100, 200), mark(101, 201), mark(99, 199)]);
  for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) assert.ok(!overlap(three[i], three[k]), `${i} and ${k}`);
  const near = place([mark(100, 200), mark(120, 206)]);
  assert.ok(!overlap(near[0], near[1]));
  const apart = place([mark(100, 200), mark(100, 300)]);
  assert.deepEqual(apart.map(b => b.y0), [192, 292], 'marks apart keep their plates beside them');
});

test('a plate that would leave the map goes to the other side of its mark, or up', () => {
  const [left] = place([mark(340, 200)]);
  assert.deepEqual([left.x0, left.x1], [277, 327], 'left of a mark by the right edge');
  const stacked = place([mark(100, 770, { moored: true }), mark(100, 770, { moored: true })]);
  assert.ok(stacked.every(b => b.y1 <= MAP.height - RULE.edge), 'at the foot of the map they go up');
  assert.ok(!overlap(stacked[0], stacked[1]));
});

test('only the first `count` marks are placed', () => {
  const marks = [mark(100, 200), mark(100, 200)];
  const boxes = marks.map(createPlateBox);
  placePlates(marks, 1, MAP, RULE, boxes);
  assert.deepEqual({ ...boxes[1] }, { x0: 0, y0: 0, x1: 0, y1: 0 });
});
