// Collision and give-way geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aircraftHitsVessel, aircraftHitsWhale, aircraftIsOnTheWater, circleHitsBox, createProbes, isInTheWay, placeProbes,
} from '../../../js/features/wildlife/collision-model.js';
import { boatLayout, boatSolids } from '../../../js/features/wildlife/vessel-model.js';
import {
  AIRCRAFT, BOAT, BOAT_SHAPE, FERRY, GIVE_WAY, HUMPBACK, WHALE_HIT_HALF_LENGTH_SHARE, WHALE_SOLID_M,
} from '../../../js/features/wildlife/config.js';

const NORTH = 0;
const EAST = Math.PI / 2;
const ON_WATER_Y = AIRCRAFT.floatDepthM;

function boat(heading = NORTH, variant = 0) {
  return {
    x: 100, z: 200, heading, speed: 3.5, variant, halfLengthM: BOAT.halfLengthM, halfBeamM: BOAT.halfBeamM,
    solids: boatSolids(variant), brakeMps2: BOAT.brakeMps2,
  };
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

/** An aircraft at (x, z) on the water, or `above` metres higher, heading north, wings level unless q is given. */
function aircraftAt(x, z, above = 0, q = null) {
  return { x, y: ON_WATER_Y + above, z, q };
}

function hitsVessel(aircraft, vessel) {
  return aircraftHitsVessel(aircraft, placeProbes(aircraft, createProbes()), vessel);
}

function hitsWhale(aircraft, pose, config) {
  return aircraftHitsWhale(aircraft, placeProbes(aircraft, createProbes()), pose, config);
}

/** A quaternion turning by angle about a unit axis. */
function turn(axisX, axisY, axisZ, angle) {
  const s = Math.sin(angle / 2);
  return { x: axisX * s, y: axisY * s, z: axisZ * s, w: Math.cos(angle / 2) };
}

const r = AIRCRAFT.probeRadiusM;
const WINGTIP = AIRCRAFT.probes.reduce((tip, p) => (p[0] > tip[0] ? p : tip));

test('the probes follow the attitude: banked right, the right wingtip goes down; turned east, the nose points east', () => {
  const level = placeProbes(aircraftAt(0, 0), createProbes());
  const i = AIRCRAFT.probes.indexOf(WINGTIP);
  assert.ok(Math.abs(level.x[i] - WINGTIP[0]) < 1e-9 && Math.abs(level.y[i] - (ON_WATER_Y + WINGTIP[1])) < 1e-9);
  // a bank to the right is a turn about the nose-to-tail axis (+z points to the tail)
  const banked = placeProbes(aircraftAt(0, 0, 0, turn(0, 0, 1, -0.3)), createProbes());
  assert.ok(banked.y[i] < level.y[i] - 1, 'right wingtip lower');
  // heading east: turned clockwise seen from above, -90 degrees about +y
  const east = placeProbes(aircraftAt(0, 0, 0, turn(0, 1, 0, -Math.PI / 2)), createProbes());
  const nose = AIRCRAFT.probes.findIndex(p => p[2] < -2.7);
  assert.ok(east.x[nose] > 2.5 && Math.abs(east.z[nose]) < 1.5, 'the float bows point east');
  assert.ok(Math.abs(east.lowestY - level.lowestY) < 1e-9);
});

test('the aircraft hits a boat where its hull, wheelhouse and mast are, and nowhere else', () => {
  const v = boat();
  assert.equal(hitsVessel(aircraftAt(100, 200), v), true, 'sitting on it');
  // alongside: the float clears the hull, but the wing passes over the gunwale
  const floatClear = BOAT.halfBeamM + 1.35 + r + 0.2;
  const tipClear = BOAT.halfBeamM + WINGTIP[0] + r + 0.2;
  assert.equal(hitsVessel(aircraftAt(100 + tipClear, 200), v), false, 'passing clear alongside');
  assert.equal(hitsVessel(aircraftAt(100 + floatClear, 200 + BOAT.halfLengthM - 0.5), v), false,
    'the wing passes over the stern where there is no wheelhouse or mast');
  // the wing over the wheelhouse: its roof is as high as the wing
  const solids = boatSolids(v.variant);
  const house = solids[1];
  assert.equal(hitsVessel(aircraftAt(100 + floatClear, 200 + house.aheadM * -1), v), true, 'the wing strikes the wheelhouse');
  // high enough, it only meets the mast
  const mast = solids[2];
  const overMast = aircraftAt(100 + 4, 200 - mast.aheadM, house.topM);
  assert.equal(hitsVessel(overMast, v), true, 'the wing meets the mast');
  assert.equal(hitsVessel({ ...overMast, y: ON_WATER_Y + mast.topM + r + 1.5 }, v), false, 'above the masthead');
  // heading north, up to the stern from behind
  assert.equal(hitsVessel(aircraftAt(100, 200 + BOAT.halfLengthM + 2.75 + r + 0.2), v), false, 'stopped just short of the stern');
  assert.equal(hitsVessel(aircraftAt(100, 200 + BOAT.halfLengthM + 2.75 + r - 0.3), v), true, 'float bows touching the stern');
});

test('the two boat layouts have their wheelhouse and mast where the view draws them', () => {
  assert.equal(boatLayout(0), 0);
  assert.equal(boatLayout(BOAT_SHAPE.hullColors), 1);
  for (const variant of [0, BOAT_SHAPE.hullColors]) {
    const layout = BOAT_SHAPE.layouts[boatLayout(variant)];
    const [hull, house, mast] = boatSolids(variant);
    assert.equal(hull.topM, BOAT_SHAPE.gunwaleM);
    assert.equal(house.aheadM, -(layout.houseFrontZ + BOAT_SHAPE.house.lengthM / 2));
    assert.equal(mast.aheadM, -layout.mastZ);
    assert.ok(house.topM > hull.topM && mast.topM > house.topM);
  }
});

test('a ferry is tall and long: a low pass that clears a boat still hits a ferry', () => {
  const ferry = { x: 0, z: 0, heading: EAST, halfLengthM: FERRY.halfLengthM, halfBeamM: FERRY.halfBeamM, solids: [{ aheadM: 0, halfLengthM: FERRY.halfLengthM, halfBeamM: FERRY.halfBeamM, topM: FERRY.topM }] };
  const low = aircraftAt(15, 0, 6);
  assert.equal(hitsVessel(low, ferry), true);
  assert.equal(hitsVessel(aircraftAt(15, 0, FERRY.topM + 3), ferry), false);
  assert.equal(hitsVessel(aircraftAt(15, FERRY.halfBeamM + WINGTIP[0] + r + 1, 6), ferry), false);
});

test('a whale can be hit only where its body is, while its back is out', () => {
  // the body's middle is 5 m ahead of its place on the circle, as on its arc
  const pose = { x: 0, z: 0, bodyX: 0, bodyZ: -5, heading: NORTH, backY: 0.9 };
  const afloat = aircraftAt(0, -5);
  assert.equal(hitsWhale(afloat, pose, HUMPBACK), true);
  assert.equal(hitsWhale(afloat, { ...pose, backY: WHALE_SOLID_M - 0.01 }, HUMPBACK), false, 'under water');
  // beside it, its back under the wing: the wing is far above the back
  assert.equal(hitsWhale(aircraftAt(HUMPBACK.bodyRadiusM + 1.35 + r + 0.3, -5), pose, HUMPBACK), false, 'beside it');
  const halfL = HUMPBACK.lengthM * WHALE_HIT_HALF_LENGTH_SHARE;
  assert.equal(hitsWhale(aircraftAt(0, -5 - halfL - 1), pose, HUMPBACK), true, 'floats over its head');
  assert.equal(hitsWhale(aircraftAt(0, -5 + halfL + 2.75 + r + 0.5), pose, HUMPBACK), false, 'float bows short of it');
  assert.equal(hitsWhale(aircraftAt(0, -5, pose.backY + 2.5 + r), pose, HUMPBACK), false, 'skimming over it');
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
