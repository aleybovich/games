// Small geometry on the water plane (headings clockwise from north, -z north).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alongLineM, angleDiffDeg, bearingDeg, crabHeadingDeg, headingVector, joinLineDeg, offLineM, pointFrom,
} from '../../../js/features/traffic/geo-model.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('bearings and headings agree: north is -z, east is +x', () => {
  near(bearingDeg(0, -1), 0);
  near(bearingDeg(1, 0), 90);
  near(bearingDeg(0, 1), 180);
  near(bearingDeg(-1, 0), 270);
  const v = headingVector(90);
  near(v.x, 1);
  near(v.z, 0);
});

test('angle differences wrap to -180..180, positive to the right', () => {
  assert.equal(angleDiffDeg(10, 350), 20);
  assert.equal(angleDiffDeg(350, 10), -20);
  assert.equal(angleDiffDeg(90, 90), 0);
});

test('a point along and to the right of a heading, and back again as along / off the line', () => {
  const p = pointFrom(100, 200, 90, 50, 10); // east 50, then 10 to the right (south)
  near(p.x, 150);
  near(p.z, 210);
  near(alongLineM(100, 200, 90, p.x, p.z), 50);
  near(offLineM(100, 200, 90, p.x, p.z), 10);
});

test('joining a line turns toward it in proportion to the distance off it, within a limit', () => {
  // the line runs north through the origin; 20 m to its right the track turns left (toward it)
  near(joinLineDeg(0, 0, 0, 20, 0, 0.5, 30), 350);
  near(joinLineDeg(0, 0, 0, -1000, 0, 0.5, 30), 30);
  near(joinLineDeg(0, 0, 0, 0, -50, 0.5, 30), 0);
});

test('the crab into a crosswind: a wind from the left (blowing east) turns the nose left', () => {
  const h = crabHeadingDeg(0, 40, 5, 0);
  assert.ok(angleDiffDeg(h, 0) < -5 && angleDiffDeg(h, 0) > -10, String(h));
  assert.equal(crabHeadingDeg(0, 40, 0, 6), 0, 'a headwind needs no crab');
  assert.equal(crabHeadingDeg(123, 2, 5, 0), 123, 'too slow to crab');
});
