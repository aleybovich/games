// Survivors adrift: a boat needs open water, landing room beside it and a straight taxi to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { findLandingFor, probeBoat } from '../../js/features/missions/rescue/search-model.js';
import { distance2d, headingBetween } from '../../js/features/missions/shared/geometry.js';
import { isDeepWater, isWaterLane } from '../../js/features/missions/shared/terrain-probe.js';
import { openSea, roundLake, straightShore } from './helpers/fake-terrain.js';

test('a boat adrift needs open water all round it', () => {
  const boat = probeBoat(openSea(), { x: 40, z: -70 });
  assert.deepEqual([boat.x, boat.z], [40, -70]);
  assert.ok(Number.isFinite(boat.landing.x) && Number.isFinite(boat.landing.heading));
  assert.equal(probeBoat(straightShore(-100, 0.1), { x: 0, z: 0 }), null, 'the shore is too near');
  assert.equal(probeBoat(() => 50, { x: 0, z: 0 }), null, 'dry land');
});

test('the landing water lies near the boat, is long enough to land on, and the taxi to the boat is all water', () => {
  const shore = straightShore(-600, 0.05); // land north of z = -600
  const pickup = { x: 0, z: 0 };
  const landing = findLandingFor(shore, pickup);
  assert.ok(landing);
  assert.ok(isDeepWater(shore, landing.x, landing.z));
  assert.ok(distance2d(landing, pickup) <= RESCUE.LANDING_SEARCH_M + 1);
  assert.ok(isWaterLane(shore, landing.x, landing.z, landing.heading, RESCUE.LANDING_LANE_M, RESCUE.LANDING_LANE_HALF_WIDTH_M, RESCUE.LANDING_LANE_STEP_M));
  const taxi = headingBetween(landing, pickup);
  assert.ok(isWaterLane(shore, landing.x, landing.z, taxi, distance2d(landing, pickup), RESCUE.TAXI_LANE_HALF_WIDTH_M, RESCUE.TAXI_LANE_STEP_M));
  assert.equal(findLandingFor(roundLake(0, 0, 150, 0.2), pickup), null, 'a pond has no room to land');
});
