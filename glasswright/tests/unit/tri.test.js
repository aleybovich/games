// The triangle grid: neighbours, symmetries and poses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIRROR, ROTATE, around, cellAt, centre, corners, hasHoles, isConnected, keyOf, mapCell, mapCells, mirrored, neighbours,
  normalise, poses, rotated, shapeClass, sides, signature, touching,
} from '../../js/tri.js';

const UP = { u: 0, v: 0, t: 0 };
const DOWN = { u: 0, v: 0, t: 1 };
const sample = [];
for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) for (let t = 0; t < 2; t++) sample.push({ u, v, t });
// a piece with no symmetry at all: five cells in a hooked line
const HOOK = [{ u: 0, v: 0, t: 0 }, { u: 0, v: 0, t: 1 }, { u: 1, v: 0, t: 0 }, { u: 1, v: 0, t: 1 }, { u: 1, v: 1, t: 0 }];

test('neighbours share exactly two corners and the link goes both ways', () => {
  for (const cell of sample) {
    const own = new Set(corners(cell).map(String));
    for (const next of neighbours(cell)) {
      assert.equal(next.t, 1 - cell.t);
      assert.equal(corners(next).filter(corner => own.has(String(corner))).length, 2);
      assert.ok(neighbours(next).some(back => keyOf(back) === keyOf(cell)));
    }
  }
});

test('six cells meet at a lattice point, and a cell touches twelve others', () => {
  const ring = around(2, -1);
  assert.equal(new Set(ring.map(keyOf)).size, 6);
  for (const cell of ring) assert.ok(corners(cell).some(([u, v]) => u === 2 && v === -1));
  assert.equal(touching(UP).length, 12);
});

test('the cell under the centre of a cell is that cell', () => {
  for (const cell of sample) {
    const [x, y] = centre(cell);
    assert.deepEqual(cellAt(x, y), cell);
  }
});

test('six turns, or two mirrorings, bring a cell back', () => {
  for (const cell of sample) {
    let turned = cell;
    for (let i = 0; i < 6; i++) turned = mapCell(turned, ROTATE);
    assert.deepEqual(turned, cell);
    assert.deepEqual(mapCell(mapCell(cell, MIRROR), MIRROR), cell);
    assert.notDeepEqual(mapCell(cell, ROTATE), cell);
  }
});

test('turning keeps a shape connected and the same size', () => {
  const turned = mapCells(HOOK, ROTATE);
  assert.equal(turned.length, HOOK.length);
  assert.ok(isConnected(turned));
  assert.ok(!isConnected([UP, { u: 2, v: 2, t: 0 }]));
});

test('poses: 1 when fixed, 6 turned, 12 turned and flipped for a piece without symmetry', () => {
  assert.equal(poses(HOOK, {}).length, 1);
  assert.equal(poses(HOOK, { rotate: true }).length, 6);
  assert.equal(poses(HOOK, { rotate: true, flip: true }).length, 12);
  assert.equal(signature(poses(HOOK, { rotate: true })[0]), signature(normalise(HOOK)));
});

test('poses: symmetric pieces repeat', () => {
  assert.equal(poses(around(0, 0), { rotate: true, flip: true }).length, 1, 'a hexagon looks the same every way');
  assert.equal(poses([UP], { rotate: true, flip: true }).length, 2, 'a triangle points up or down');
  assert.equal(poses([UP, DOWN], { rotate: true, flip: true }).length, 3, 'a rhombus leans three ways');
});

test('shapeClass is the same for every pose of a piece, and differs for its mirror image when flips are off', () => {
  const turnOnly = { rotate: true };
  const both = { rotate: true, flip: true };
  assert.equal(shapeClass(rotated(HOOK), turnOnly), shapeClass(HOOK, turnOnly));
  assert.notEqual(shapeClass(mirrored(HOOK), turnOnly), shapeClass(HOOK, turnOnly));
  assert.equal(shapeClass(mirrored(HOOK), both), shapeClass(HOOK, both));
});

test('sides: a hexagon has six rim sides and six inner ones', () => {
  const edges = sides(around(0, 0));
  assert.equal(edges.rim.length, 6);
  assert.equal(edges.inner.length, 6);
  assert.equal(sides([UP]).rim.length, 3);
});

test('hasHoles sees an enclosed cell', () => {
  const block = sample.filter(cell => Math.abs(cell.u) <= 2 && Math.abs(cell.v) <= 2);
  assert.ok(!hasHoles(block));
  assert.ok(hasHoles(block.filter(cell => keyOf(cell) !== keyOf(UP))));
});
