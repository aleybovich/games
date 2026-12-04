// The wake trail: a ring buffer of where a vessel's stern has been.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearTrail, createTrail, expireTrail, recordTrail, seedTrail, trailSlot,
} from '../../../js/features/wildlife/wake-model.js';

function points(trail) {
  const list = [];
  for (let back = 0; back < trail.count; back++) {
    const slot = trailSlot(trail, back);
    list.push([trail.x[slot], trail.z[slot], trail.bornS[slot]]);
  }
  return list;
}

test('points are kept only once the stern has moved a full spacing', () => {
  const trail = createTrail(8);
  assert.equal(recordTrail(trail, 0, 0, 0, 5), true, 'the first point is always kept');
  assert.equal(recordTrail(trail, 3, 0, 1, 5), false);
  assert.equal(recordTrail(trail, 5, 0, 2, 5), true);
  assert.equal(recordTrail(trail, 5, 4.9, 3, 5), false);
  assert.equal(recordTrail(trail, 5, 5, 4, 5), true);
  assert.deepEqual(points(trail), [[5, 5, 4], [5, 0, 2], [0, 0, 0]], 'newest first');
  assert.equal(trail.lastMoveS, 4, 'every call counts as movement');
});

test('a full trail forgets its oldest points', () => {
  const trail = createTrail(4);
  for (let i = 0; i < 10; i++) recordTrail(trail, i * 10, 0, i, 5);
  assert.equal(trail.count, 4);
  assert.deepEqual(points(trail).map(point => point[0]), [90, 80, 70, 60]);
});

test('old points expire', () => {
  const trail = createTrail(8);
  for (let i = 0; i < 6; i++) recordTrail(trail, i * 10, 0, i * 2, 5);
  expireTrail(trail, 12, 5);
  assert.deepEqual(points(trail).map(point => point[2]), [10, 8]);
  expireTrail(trail, 100, 5);
  assert.equal(trail.count, 0);
  expireTrail(trail, 200, 5);
  assert.equal(trail.count, 0, 'an empty trail stays empty');
});

test('a seeded trail runs straight back from the stern with the right ages', () => {
  const trail = createTrail(10);
  seedTrail(trail, 100, 50, 1, 0, 4, 1000, 8, 30);
  const list = points(trail);
  assert.equal(list.length, 9, 'as many points as fit behind the newest');
  assert.deepEqual(list[0], [92, 50, 998]);
  assert.deepEqual(list[8], [28, 50, 982]);
  assert.equal(trail.lastMoveS, 1000);
  assert.equal(recordTrail(trail, 100, 50, 1000, 8), true, 'the stern is a full spacing ahead of the newest point');
});

test('a seeded trail is no longer than the wake lasts, and a stopped vessel gets none', () => {
  const short = createTrail(40);
  seedTrail(short, 0, 0, 0, 1, 2, 500, 5, 10); // 2 m/s for 10 s: 20 m
  assert.equal(short.count, 4);
  seedTrail(short, 0, 0, 0, 1, 0, 500, 5, 10);
  assert.equal(short.count, 0);
});

test('clearing empties the trail', () => {
  const trail = createTrail(4);
  recordTrail(trail, 0, 0, 0, 5);
  clearTrail(trail);
  assert.equal(trail.count, 0);
  assert.equal(trail.lastMoveS, -Infinity);
  assert.equal(recordTrail(trail, 1, 1, 1, 5), true);
});
