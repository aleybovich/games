// Two aircraft touching in the air: segments, shapes and a swept frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rotate, segmentDistance, sweptContact } from '../../../js/features/traffic/collision-model.js';
import { SHAPE } from '../../../js/features/traffic/config.js';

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
