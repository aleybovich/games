// Missions: the shared pure helpers (geometry, terrain probes, names).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEG, clamp, distance2d, headingBetween, headingToDeg, offsetPoint, pick, randomPointInRing, wrapAngle,
} from '../../js/features/missions/shared/geometry.js';
import {
  climbToSummit, distanceToLand, distanceToWater, findLandingWater, isClearWater, isWaterLane,
} from '../../js/features/missions/shared/terrain-probe.js';
import { NAME_KINDS, placeName, uniquePlaceName } from '../../js/features/missions/shared/names.js';
import { coneIsland, roundLake, seededRand, straightShore } from './helpers/fake-terrain.js';

const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

test('geometry: headings are clockwise from north on the world axes', () => {
  near(headingBetween({ x: 0, z: 0 }, { x: 0, z: -100 }), 0, 1e-9, 'north');
  near(headingBetween({ x: 0, z: 0 }, { x: 100, z: 0 }), 90 * DEG, 1e-9, 'east');
  near(headingBetween({ x: 0, z: 0 }, { x: 0, z: 100 }), 180 * DEG, 1e-9, 'south');
  const p = offsetPoint({ x: 10, z: 10 }, 90 * DEG, 50);
  near(p.x, 60, 1e-9, 'x');
  near(p.z, 10, 1e-9, 'z');
  assert.equal(headingToDeg(0), 360);
  assert.equal(headingToDeg(270 * DEG), 270);
  near(wrapAngle(3 * Math.PI), Math.PI, 1e-9, 'wrap');
  near(wrapAngle(-3 * Math.PI / 2), Math.PI / 2, 1e-9, 'wrap negative');
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(distance2d({ x: 0, z: 0 }, { x: 3, z: 4 }), 5);
});

test('geometry: random points stay in their ring, picks stay in their list', () => {
  const rand = seededRand(3);
  for (let i = 0; i < 200; i++) {
    const d = distance2d({ x: 5, z: 5 }, randomPointInRing({ x: 5, z: 5 }, 100, 200, rand));
    assert.ok(d >= 100 - 1e-9 && d <= 200 + 1e-9, String(d));
    assert.ok(['a', 'b', 'c'].includes(pick(['a', 'b', 'c'], rand)));
  }
  assert.equal(pick(['only'], () => 0.999999), 'only');
});

test('terrain probes: shores, clear water and lanes on a straight coast', () => {
  const shore = straightShore(-500, 0.1); // land north of z = -500
  assert.equal(distanceToLand(shore, 0, 0, 0, 10, 2000), 500);
  assert.equal(distanceToLand(shore, 0, 0, Math.PI, 10, 2000), Infinity);
  near(distanceToWater(shore, 0, -600, Math.PI, 10, 400), 140, 10, 'back to deep water');
  assert.ok(isClearWater(shore, 0, 0, 300, 12));
  assert.ok(!isClearWater(shore, 0, 0, 600, 12));
  assert.ok(isWaterLane(shore, 0, 0, Math.PI / 2, 1000, 50, 20), 'along the shore');
  assert.ok(!isWaterLane(shore, 0, 0, 0, 1000, 50, 20), 'into the shore');
});

test('terrain probes: landing water is found next to a point, or not at all', () => {
  const spec = { searchM: 400, clearRadiusM: 100, laneM: 500, laneHalfWidthM: 30, laneStepM: 25, headings: 12 };
  const lake = roundLake(0, 0, 450, 0.2);
  const spot = findLandingWater(lake, { x: 0, z: 0 }, spec);
  assert.ok(spot, 'a 900 m lake has room');
  assert.ok(isWaterLane(lake, spot.x, spot.z, spot.heading, 500, 30, 25));
  assert.equal(findLandingWater(roundLake(0, 0, 200, 0.2), { x: 0, z: 0 }, spec), null, 'a 400 m pond has not');
});

test('terrain probes: a walk uphill ends on the summit', () => {
  const island = coneIsland(0, 0, 400, 200);
  const top = climbToSummit(island, 250, 100, 20, 60);
  near(top.y, 200, 25, 'climbs to the top');
});

test('names: every kind gets a two-word name, and a repeat is avoided', () => {
  const rand = seededRand(11);
  for (const kind of NAME_KINDS) assert.match(placeName(kind, rand), /^\w+ \w+$/);
  const taken = [];
  for (let i = 0; i < 6; i++) taken.push(uniquePlaceName('peak', rand, taken));
  assert.equal(new Set(taken).size, taken.length);
});
