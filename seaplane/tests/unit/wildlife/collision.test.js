// Collision and give-way geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aircraftHitsVessel, aircraftHitsWhale, aircraftIsOnTheWater, circleHitsBox, floatHeight, isInTheWay,
} from '../../../js/features/wildlife/collision-model.js';
import {
  AIRCRAFT, BOAT, FERRY, GIVE_WAY, HUMPBACK, WHALE_HIT_HALF_LENGTH_SHARE, WHALE_SOLID_M,
} from '../../../js/features/wildlife/config.js';

const NORTH = 0;
const EAST = Math.PI / 2;
const ON_WATER_Y = AIRCRAFT.floatDepthM;

function boat(heading = NORTH) {
  return { x: 100, z: 200, heading, speed: 3.5, halfLengthM: BOAT.halfLengthM, halfBeamM: BOAT.halfBeamM, topM: BOAT.topM, brakeMps2: BOAT.brakeMps2 };
}

test('a circle touches a box along its heading, at the sides, the ends and the corners', () => {
  // a 20 x 4 box at the origin lying north-south
  assert.equal(circleHitsBox(0, 0, 1, 0, 0, NORTH, 10, 2), true);
  assert.equal(circleHitsBox(2.9, 0, 1, 0, 0, NORTH, 10, 2), true, 'side');
  assert.equal(circleHitsBox(3.1, 0, 1, 0, 0, NORTH, 10, 2), false);
  assert.equal(circleHitsBox(0, -10.9, 1, 0, 0, NORTH, 10, 2), true, 'bow');
  assert.equal(circleHitsBox(0, -11.1, 1, 0, 0, NORTH, 10, 2), false);
  assert.equal(circleHitsBox(2.6, -10.6, 1, 0, 0, NORTH, 10, 2), true, 'corner');
  assert.equal(circleHitsBox(2.8, -10.8, 1, 0, 0, NORTH, 10, 2), false, 'just past the corner');
  // the same box lying east-west
  assert.equal(circleHitsBox(10.9, 0, 1, 0, 0, EAST, 10, 2), true);
  assert.equal(circleHitsBox(0, 3.1, 1, 0, 0, EAST, 10, 2), false);
});

test('the aircraft hits a boat only where the boat is, and only below its top', () => {
  const afloat = { x: 100, y: ON_WATER_Y, z: 200 };
  assert.equal(aircraftHitsVessel(afloat, boat()), true);
  const beside = { x: 100 + BOAT.halfBeamM + AIRCRAFT.radiusM + 0.5, y: ON_WATER_Y, z: 200 };
  assert.equal(aircraftHitsVessel(beside, boat()), false, 'passing alongside');
  const ahead = { x: 100, y: ON_WATER_Y, z: 200 - BOAT.halfLengthM - AIRCRAFT.radiusM + 0.5 };
  assert.equal(aircraftHitsVessel(ahead, boat()), true, 'touching the bow');
  assert.equal(aircraftHitsVessel(ahead, boat(EAST)), false, 'the same spot is clear when the boat lies east-west');
  const overhead = { x: 100, y: ON_WATER_Y + BOAT.topM + 0.5, z: 200 };
  assert.equal(aircraftHitsVessel(overhead, boat()), false, 'flying over the wheelhouse');
  assert.equal(floatHeight(overhead), BOAT.topM + 0.5);
});

test('a ferry is tall and long: a low pass over a boat still hits a ferry', () => {
  const ferry = { x: 0, z: 0, heading: EAST, halfLengthM: FERRY.halfLengthM, halfBeamM: FERRY.halfBeamM, topM: FERRY.topM };
  const low = { x: 15, y: ON_WATER_Y + 6, z: 0 };
  assert.equal(aircraftHitsVessel(low, ferry), true);
  assert.equal(aircraftHitsVessel({ ...low, y: ON_WATER_Y + FERRY.topM + 1 }, ferry), false);
  assert.equal(aircraftHitsVessel({ ...low, x: FERRY.halfLengthM + AIRCRAFT.radiusM + 1 }, ferry), false);
});

test('a whale can be hit only where its body is, while its back is out, at water level', () => {
  // the body's middle is 5 m ahead of its place on the circle, as on its arc
  const pose = { x: 0, z: 0, bodyX: 0, bodyZ: -5, heading: NORTH, backY: 0.9 };
  const afloat = { x: 0, y: ON_WATER_Y, z: -5 };
  assert.equal(aircraftHitsWhale(afloat, pose, HUMPBACK), true);
  assert.equal(aircraftHitsWhale(afloat, { ...pose, backY: WHALE_SOLID_M - 0.01 }, HUMPBACK), false, 'under water');
  assert.equal(aircraftHitsWhale({ ...afloat, x: HUMPBACK.bodyRadiusM + AIRCRAFT.radiusM + 0.5 }, pose, HUMPBACK), false, 'beside it');
  const reach = HUMPBACK.lengthM * WHALE_HIT_HALF_LENGTH_SHARE + AIRCRAFT.radiusM;
  assert.equal(aircraftHitsWhale({ ...afloat, z: -5 - reach + 0.5 }, pose, HUMPBACK), true, 'over its head');
  assert.equal(aircraftHitsWhale({ ...afloat, z: -5 + reach + 0.5 }, pose, HUMPBACK), false, 'clear of its tail');
  assert.equal(aircraftHitsWhale({ ...afloat, y: ON_WATER_Y + pose.backY + 0.1 }, pose, HUMPBACK), false, 'skimming over it');
});

test('a point is in the way only ahead of the bow, inside the lane, within stopping distance plus margin', () => {
  const vessel = boat(NORTH); // heading north = toward -z
  const stoppingM = vessel.speed ** 2 / (2 * vessel.brakeMps2);
  const reach = vessel.halfLengthM + stoppingM + GIVE_WAY.aheadMarginM;
  assert.equal(isInTheWay(vessel, NORTH, 100, 200 - reach + 1, 0), true);
  assert.equal(isInTheWay(vessel, NORTH, 100, 200 - reach - 1, 0), false, 'too far ahead');
  assert.equal(isInTheWay(vessel, NORTH, 100, 230, 0), false, 'astern');
  const laneM = vessel.halfBeamM + GIVE_WAY.sideMarginM;
  assert.equal(isInTheWay(vessel, NORTH, 100 + laneM - 1, 180, 0), true);
  assert.equal(isInTheWay(vessel, NORTH, 100 + laneM + 1, 180, 0), false, 'outside the lane');
  assert.equal(isInTheWay(vessel, NORTH, 100 + laneM + 1, 180, 5), true, 'a bigger obstacle widens the lane');
  assert.equal(isInTheWay(vessel, NORTH + Math.PI, 100, 230, 0), true, 'a ferry going astern looks the other way');
});

test('a faster vessel looks further ahead', () => {
  const slow = { ...boat(NORTH), speed: 1 };
  const fast = { ...boat(NORTH), speed: 6 };
  assert.equal(isInTheWay(slow, NORTH, 100, 150, 0), false);
  assert.equal(isInTheWay(fast, NORTH, 100, 150, 0), true);
});

test('vessels give way only to an aircraft on or just above the water', () => {
  assert.equal(aircraftIsOnTheWater({ x: 0, y: ON_WATER_Y, z: 0 }), true);
  assert.equal(aircraftIsOnTheWater({ x: 0, y: ON_WATER_Y + GIVE_WAY.maxFloatHeightM + 1, z: 0 }), false);
});
