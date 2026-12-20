// Two aircraft touching in the air: segments, shapes and a swept frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rotate, segmentDistance, sweptContact } from '../../../js/features/traffic/collision-model.js';
import { MODEL_SHAPES, SHAPE, modelShape } from '../../../js/features/traffic/config.js';

const level = { x: 0, y: 0, z: 0, w: 1 };
const turned = { x: 0, y: Math.sin(Math.PI / 2), z: 0, w: Math.cos(Math.PI / 2) }; // 180° about y

test('rotating by a unit quaternion', () => {
  const out = rotate(turned, 1, 2, 3, [0, 0, 0]);
  assert.ok(Math.abs(out[0] + 1) < 1e-9 && Math.abs(out[1] - 2) < 1e-9 && Math.abs(out[2] + 3) < 1e-9);
});

test('the shortest distance between segments', () => {
  assert.equal(segmentDistance([0, 0, 0], [10, 0, 0], [5, 3, -5], [5, 3, 5]), 3, 'crossing, apart in y');
  assert.equal(segmentDistance([0, 0, 0], [10, 0, 0], [12, 0, 0], [20, 0, 0]), 2, 'in line');
  assert.equal(segmentDistance([0, 0, 0], [0, 0, 0], [3, 4, 0], [3, 4, 0]), 5, 'points');
});

test('a head-on pass at 100 m/s closing in one frame does not jump through', () => {
  const a0 = { x: 0, y: 300, z: 0 }, a1 = { x: 0, y: 300, z: -0.9 };
  const b0 = { x: 0.5, y: 300.3, z: -1.8 }, b1 = { x: 0.5, y: 300.3, z: -0.9 };
  assert.equal(sweptContact(a0, a1, level, b0, b1, turned, SHAPE), true);
});

test('passing a wingspan and a half apart, or well above, is no contact', () => {
  const a0 = { x: 0, y: 300, z: 0 }, a1 = { x: 0, y: 300, z: -1 };
  assert.equal(sweptContact(a0, a1, level, { x: 22, y: 300, z: -2 }, { x: 22, y: 300, z: -1 }, turned, SHAPE), false);
  assert.equal(sweptContact(a0, a1, level, { x: 0, y: 310, z: -2 }, { x: 0, y: 310, z: -1 }, turned, SHAPE), false);
  assert.equal(sweptContact(a0, a1, level, { x: 0, y: 300, z: -500 }, { x: 0, y: 300, z: -499 }, turned, SHAPE), false);
});

test('wingtip to wingtip, side by side, touches', () => {
  const a0 = { x: 0, y: 300, z: 0 }, a1 = { x: 0, y: 300, z: -1 };
  assert.equal(sweptContact(a0, a1, level, { x: 14, y: 300, z: 0 }, { x: 14, y: 300, z: -1 }, level, SHAPE), true);
});

/* ---- each model its own shape (the Sea Eagle is wider, longer and taller than the Beaver) ---- */

const a0 = { x: 0, y: 300, z: 0 };
const a1 = { x: 0, y: 300, z: -1 };

test('a shape by model: the Beaver\'s is SHAPE itself; an unknown model is the Beaver', () => {
  assert.equal(modelShape('beaver').SEGMENTS, SHAPE.SEGMENTS);
  assert.equal(modelShape('beaver').WATER_BOXES, SHAPE.WATER_BOXES);
  assert.equal(modelShape('nope'), modelShape('beaver'));
  assert.equal(modelShape(undefined), modelShape('beaver'));
  assert.equal(modelShape('beaver').REACH_M * 2, SHAPE.REACH_M);
});

test('every part of a model\'s shape is within its reach', () => {
  for (const id of Object.keys(MODEL_SHAPES)) {
    const shape = MODEL_SHAPES[id];
    for (const s of shape.SEGMENTS) {
      for (const end of [s.a, s.b]) assert.ok(Math.hypot(end[0], end[1], end[2]) + s.r <= shape.REACH_M, `${id}: ${end}`);
    }
    assert.equal(shape.WATER_BOXES.length, 3, `${id}: two floats and the fuselage`);
  }
});

test('the Sea Eagle\'s longer wing touches where two Beavers pass clear', () => {
  const beaver = modelShape('beaver');
  const eagle = modelShape('seaeagle');
  // side by side, level, 16 m apart: two Beavers (7.3 m half spans) pass; a Sea Eagle's 9.9 m wing reaches the other
  const b0 = { x: 16, y: 300, z: 0 }, b1 = { x: 16, y: 300, z: -1 };
  assert.equal(sweptContact(a0, a1, level, b0, b1, level, SHAPE, beaver, beaver), false);
  assert.equal(sweptContact(a0, a1, level, b0, b1, level, SHAPE), false, 'as without shapes of their own');
  assert.equal(sweptContact(a0, a1, level, b0, b1, level, SHAPE, eagle, beaver), true);
  assert.equal(sweptContact(a0, a1, level, b0, b1, level, SHAPE, beaver, eagle), true);
  // two Sea Eagles 22 m apart are clear, and their reach lets the check see them at 21
  assert.equal(sweptContact(a0, a1, level, { x: 22, y: 300, z: 0 }, { x: 22, y: 300, z: -1 }, level, SHAPE, eagle, eagle), false);
  assert.equal(sweptContact(a0, a1, level, { x: 21, y: 300, z: 0 }, { x: 21, y: 300, z: -1 }, level, SHAPE, eagle, eagle), true);
});

test('the Sea Eagle\'s tall fin is struck from above where a Beaver\'s is cleared', () => {
  // crossing 4 m above the other's centre, right over its tail (the Beaver's fin tops out at 2.3 m, the Sea Eagle's near 5)
  const over0 = { x: 0, y: 304.6, z: 10.8 }, over1 = { x: 1, y: 304.6, z: 10.8 };
  const point = { SEGMENTS: [{ a: [0, 0, 0], b: [0, 0, 0.01], r: 0.2 }], REACH_M: 1 };
  assert.equal(sweptContact(a0, a0, level, over0, over1, level, SHAPE, modelShape('seaeagle'), point), true);
  assert.equal(sweptContact(a0, a0, level, over0, over1, level, SHAPE, modelShape('beaver'), point), false);
});
