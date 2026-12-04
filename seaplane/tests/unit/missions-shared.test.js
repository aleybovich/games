// Missions: the shared pure helpers (geometry, terrain probes, names, formats, landings, records).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEG, clamp, distance2d, headingBetween, headingToDeg, offsetPoint, pick, randomPointInRing, wrapAngle,
} from '../../js/features/missions/shared/geometry.js';
import {
  climbToSummit, distanceToLand, distanceToWater, findLandingWater, hasLineOfSight, isClearWater, isWaterLane, maxGroundBetween,
} from '../../js/features/missions/shared/terrain-probe.js';
import { NAME_KINDS, placeName, uniquePlaceName } from '../../js/features/missions/shared/names.js';
import { formatDistance, formatLanding, formatSink, formatTime } from '../../js/features/missions/shared/format.js';
import { landingFromGrade, landingFromTouchdown, scoreFromSink } from '../../js/features/missions/shared/landing-model.js';
import { beats, offerRecord, readRecords } from '../../js/features/missions/shared/records-model.js';
import { coneIsland, openSea, roundLake, seededRand, straightShore } from './helpers/fake-terrain.js';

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

test('terrain probes: summits, ground between points and line of sight', () => {
  const island = coneIsland(0, 0, 400, 200);
  const top = climbToSummit(island, 250, 100, 20, 60);
  near(top.y, 200, 25, 'climbs to the top');
  near(maxGroundBetween(island, { x: -1000, z: 0 }, { x: 1000, z: 0 }, 10), 200, 1, 'ridge on the way');
  assert.equal(maxGroundBetween(openSea(), { x: 0, z: 0 }, { x: 500, z: 0 }, 50), 0, 'the sea counts as 0');
  assert.ok(!hasLineOfSight(island, { x: -800, y: 50, z: 0 }, { x: 800, y: 50, z: 0 }, 20), 'the island is in the way');
  assert.ok(hasLineOfSight(island, { x: -800, y: 400, z: 0 }, { x: 800, y: 50, z: 0 }, 20), 'seen from above');
});

test('names: every kind gets a two-word name, and a repeat is avoided', () => {
  const rand = seededRand(11);
  for (const kind of NAME_KINDS) assert.match(placeName(kind, rand), /^\w+ \w+$/);
  const taken = [];
  for (let i = 0; i < 6; i++) taken.push(uniquePlaceName('peak', rand, taken));
  assert.equal(new Set(taken).size, taken.length);
});

test('format: times, sink rates, distances and landings', () => {
  assert.equal(formatTime(125), '2:05');
  assert.equal(formatTime(-3), '0:00');
  assert.equal(formatSink(-2), '394 fpm');
  assert.equal(formatSink(1), '0 fpm');
  assert.equal(formatDistance(640), '640 m');
  assert.equal(formatDistance(2380), '2.4 km');
  assert.equal(formatLanding({ grade: 'B', score: 81.4 }), 'B (81)');
  assert.equal(formatLanding({ grade: null, vs: -1 }), '197 fpm');
  assert.equal(formatLanding(null), '—');
});

test('landings: one shape with or without the flight log', () => {
  assert.equal(scoreFromSink(-0.5), 100);
  assert.equal(scoreFromSink(-6), 0);
  const mid = scoreFromSink(-2.5);
  assert.ok(mid > 0 && mid < 100);
  const fromLog = landingFromGrade({ score: 91, grade: 'A', sinkFpm: 197, x: 1, z: 2, crashed: false }, 196.85);
  assert.equal(fromLog.grade, 'A');
  near(fromLog.vs, -1, 0.01, 'sink back to m/s');
  assert.equal(fromLog.graded, true);
  const fromTouch = landingFromTouchdown({ vs: -0.5, x: 3, z: 4 });
  assert.deepEqual([fromTouch.score, fromTouch.grade, fromTouch.graded, fromTouch.x], [100, null, false, 3]);
});

test('records: damaged data reads as no bests, and only better results are kept', () => {
  assert.deepEqual(readRecords(null).best, {});
  assert.deepEqual(readRecords({ best: 'junk' }).best, {});
  assert.deepEqual(readRecords({ v: 0, best: { scenic: 80, rescue: 'x' } }).best, { scenic: 80 });
  assert.ok(beats(5, undefined, true));
  assert.ok(!beats(NaN, 3, true));
  assert.ok(beats(2, 3, false));
  let records = readRecords(null);
  const first = offerRecord(records, 'scenic', 70, true);
  assert.ok(first.isNew);
  records = first.records;
  const worse = offerRecord(records, 'scenic', 60, true);
  assert.equal(worse.isNew, false);
  assert.equal(worse.best, 70);
  assert.equal(worse.records, records, 'unchanged records are not copied');
  assert.equal(offerRecord(records, 'scenic', 90, true).records.best.scenic, 90);
});
