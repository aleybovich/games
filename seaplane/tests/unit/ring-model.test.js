// Passing a marker ring (js/core/ring-model.js): through it, past it close by (a miss), its plane crossed far
// away (nothing), crossed backwards (nothing), and the next ring flown through first (a skip).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/ring-model.js');
const { defaultRingConfig, ringGeometry, ringCrossing, watchRing, ringCourseStep } = globalThis;

const CFG = defaultRingConfig();

/** A ring at (0, 100, -500) flown through northward (along -z). */
const ringAt = (z = -500, y = 100) => ({ c: { x: 0, y, z }, dir: { x: 0, y: 0, z: -1 }, prevSide: null });

/** Flies a straight line northward at x, y from z0 to z1 in 1 m steps; returns every verdict on the ring. */
function flyPast(ring, x, y, z0 = 0, z1 = -1000, next = null) {
  const verdicts = [];
  for (let z = z0; z >= z1; z -= 1) {
    const verdict = next ? ringCourseStep(ring, next, { x, y, z }, CFG) : watchRing(ring, { x, y, z }, CFG);
    if (verdict) verdicts.push(verdict);
  }
  return verdicts;
}

test('the geometry: the side along the axis and the distance from it', () => {
  const out = { side: 0, offAxisM: 0 };
  const ring = ringAt();
  ringGeometry({ x: 3, y: 104, z: -490 }, ring.c, ring.dir, out);
  assert.equal(out.side, -10);
  assert.equal(out.offAxisM, 5);
  ringGeometry({ x: 0, y: 100, z: -520 }, ring.c, ring.dir, out);
  assert.equal(out.side, 20);
  assert.equal(out.offAxisM, 0);
});

test('one crossing: through, outside close by, far away, backwards, first step', () => {
  assert.equal(ringCrossing(-0.5, 0.5, 0, CFG), 'pass');
  assert.equal(ringCrossing(-0.5, 0.5, 22.9, CFG), 'pass');
  assert.equal(ringCrossing(-0.5, 0.5, 23, CFG), 'miss');
  assert.equal(ringCrossing(-0.5, 0.5, 149, CFG), 'miss');
  assert.equal(ringCrossing(-0.5, 0.5, 150, CFG), null, 'a wide turn behind the ring is not a miss');
  assert.equal(ringCrossing(0.5, -0.5, 0, CFG), null, 'backwards through it');
  assert.equal(ringCrossing(null, 0.5, 0, CFG), null, 'nothing to compare with yet');
  assert.equal(ringCrossing(-2, -1, 0, CFG), null, 'still before it');
});

test('flying through the middle passes once', () => {
  assert.deepEqual(flyPast(ringAt(), 0, 100), ['pass']);
  assert.deepEqual(flyPast(ringAt(), 10, 115), ['pass'], 'off-centre but inside');
});

test('flying past just outside misses once; far away is nothing', () => {
  assert.deepEqual(flyPast(ringAt(), 40, 100), ['miss']);
  assert.deepEqual(flyPast(ringAt(), 0, 160), ['miss'], 'above it');
  assert.deepEqual(flyPast(ringAt(), 600, 100), []);
});

test('turning back and coming through again counts again', () => {
  const ring = ringAt();
  assert.deepEqual(flyPast(ring, 40, 100, 0, -1000), ['miss']);
  assert.deepEqual(flyPast(ring, 40, 100, -1000, 0).length, 0, 'flying back south through its plane: nothing');
  assert.deepEqual(flyPast(ring, 0, 100, 0, -1000), ['pass']);
});

test('the course: through the next ring with the current one still to do is a skip', () => {
  const current = { c: { x: 300, y: 100, z: -300 }, dir: { x: 0, y: 0, z: -1 }, prevSide: null };
  const next = ringAt(-700);
  // flying north along x = 0: the current ring's plane is crossed 300 m to the side (nothing), the next one dead centre
  assert.deepEqual(flyPast(current, 0, 100, 0, -1000, next), ['skip']);
  // through the current ring: a pass, and the next one is not judged as a skip on the same step
  const a = { c: { x: 0, y: 100, z: -300 }, dir: { x: 0, y: 0, z: -1 }, prevSide: null };
  const b = ringAt(-700);
  const verdicts = [];
  for (let z = 0; z >= -500; z -= 1) {
    const verdict = ringCourseStep(a, b, { x: 0, y: 100, z }, CFG);
    if (verdict) verdicts.push(verdict);
  }
  assert.deepEqual(verdicts, ['pass']);
});

test('watching allocates nothing new on the ring: only its prevSide changes', () => {
  const ring = ringAt();
  const keys = Object.keys(ring).sort();
  watchRing(ring, { x: 0, y: 100, z: 0 }, CFG);
  assert.deepEqual(Object.keys(ring).sort(), keys);
  assert.equal(ring.prevSide, -500);
});
