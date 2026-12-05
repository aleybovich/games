// Dead stick: the glide-range check that makes the engine failure fair, and the score.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEADSTICK } from '../../js/features/missions/config.js';
import {
  checkGlide, cruiseHeightM, deadStickScore, fairGlideRangeM, fallbackSetup, landingPoints, offCourseHeading, planDeadStick,
  trySetup, turnLossM, waterPoints, waterRoomM,
} from '../../js/features/missions/deadstick/glide-model.js';
import { DEG, distance2d, headingBetween, wrapAngle } from '../../js/features/missions/shared/geometry.js';
import { findLandingWater, maxGroundBetween } from '../../js/features/missions/shared/terrain-probe.js';
import { coneIsland, highest, openSea, roundLake, seededRand, straightShore } from './helpers/fake-terrain.js';
import { loadTerrain } from './helpers/load-terrain.js';

const HOME = { x: 0, z: 0 };

test('turns cost height; the planning range is the fair glide ratio times the height', () => {
  assert.equal(turnLossM(0), 0);
  assert.equal(turnLossM(-Math.PI), turnLossM(Math.PI));
  assert.ok(Math.abs(turnLossM(Math.PI) - Math.PI * DEADSTICK.TURN_LOSS_M_PER_RAD) < 1e-9);
  assert.equal(fairGlideRangeM(400), 400 * DEADSTICK.FAIR_GLIDE_RATIO);
  assert.equal(fairGlideRangeM(-5), 0);
});

test('the glide check: within reach over the sea, out of reach too far or behind a ridge', () => {
  const sea = openSea();
  const start = { x: 0, y: 600, z: 0, heading: 0 };
  const near = checkGlide(sea, start, { x: 0, z: -2000 });
  assert.ok(near.ok, JSON.stringify(near));
  assert.ok(Math.abs(near.arrivalHeightM - (600 - 2000 / DEADSTICK.FAIR_GLIDE_RATIO)) < 1e-6);
  assert.equal(checkGlide(sea, start, { x: 0, z: -4000 }).ok, false, 'too far');
  const behind = checkGlide(sea, start, { x: 0, z: 2000 });
  assert.ok(behind.arrivalHeightM < near.arrivalHeightM, 'turning round costs height');
  const ridge = highest(sea, coneIsland(0, -1000, 300, 500));
  const blocked = checkGlide(ridge, start, { x: 0, z: -2000 });
  assert.equal(blocked.ok, false, 'a ridge in the way');
  assert.ok(blocked.minClearanceM < DEADSTICK.TERRAIN_CLEARANCE_M);
});

test('cruise height clears the ground; the first heading is well off the course to the water', () => {
  const rand = seededRand(4);
  for (let i = 0; i < 50; i++) {
    const height = cruiseHeightM(400, rand);
    assert.ok(height >= 400 + DEADSTICK.GROUND_MARGIN_M);
    const off = Math.abs(wrapAngle(offCourseHeading(1, rand) - 1)) / DEG;
    assert.ok(off >= DEADSTICK.OFF_COURSE_MIN_DEG - 1e-9 && off <= DEADSTICK.OFF_COURSE_MAX_DEG + 1e-9, String(off));
  }
});

test('no set-up over the open sea: the start must be over land', () => {
  assert.equal(trySetup(openSea(), { x: 0, z: 0 }, seededRand(1)), null);
});

test('on the real terrain every seed gets a fair set-up: over land, water reachable, the path clear', () => {
  const { terrainHeight } = loadTerrain();
  const spec = { searchM: 0, clearRadiusM: DEADSTICK.SAFE_RADIUS_M, laneM: DEADSTICK.SAFE_LANE_M, laneHalfWidthM: DEADSTICK.SAFE_LANE_HALF_WIDTH_M, laneStepM: DEADSTICK.SAFE_LANE_STEP_M, headings: DEADSTICK.SAFE_HEADINGS };
  for (let seed = 1; seed <= 20; seed++) {
    const setup = planDeadStick(terrainHeight, HOME, seededRand(seed));
    assert.ok(setup, `seed ${seed}`);
    assert.ok(terrainHeight(setup.start.x, setup.start.z) >= DEADSTICK.START_GROUND_MIN_M, 'starts over land');
    const again = checkGlide(terrainHeight, setup.failure, setup.safe);
    assert.ok(again.ok, `seed ${seed}: ${JSON.stringify(again)}`);
    assert.ok(again.arrivalHeightM - DEADSTICK.ARRIVAL_RESERVE_M <= DEADSTICK.ARRIVAL_SPARE_MAX_M, 'not too easy');
    assert.ok(findLandingWater(terrainHeight, setup.safe, spec, setup.safe.heading), 'the marked water is landable');
    assert.ok(maxGroundBetween(terrainHeight, setup.start, setup.failure, 30) < setup.start.y - DEADSTICK.GROUND_MARGIN_M / 2);
    const off = Math.abs(wrapAngle(headingBetween(setup.start, setup.safe) - setup.start.heading)) / DEG;
    assert.ok(off >= DEADSTICK.OFF_COURSE_MIN_DEG - 15, `seed ${seed}: heading ${off} degrees off`);
  }
});

test('the fallback glides back to home, which is open water', () => {
  const setup = fallbackSetup(HOME);
  assert.equal(distance2d(setup.safe, HOME), 0);
  assert.ok(checkGlide(openSea(), setup.failure, setup.safe).ok);
});

test('water room: open sea is full room, a small lake little, land none', () => {
  assert.equal(waterRoomM(openSea(), 0, 0), DEADSTICK.ROOM_FULL_M);
  const pond = roundLake(0, 0, 80, 0.2);
  const room = waterRoomM(pond, 0, 0);
  assert.ok(room > 40 && room <= 80, String(room));
  assert.equal(waterRoomM(straightShore(0, 0.2), 0, -50), 0);
});

test('the score: landing points from the landing score, water points from the room', () => {
  assert.equal(landingPoints(100), DEADSTICK.LANDING_POINTS);
  assert.equal(landingPoints(0), 0);
  assert.equal(waterPoints(DEADSTICK.ROOM_FULL_M), DEADSTICK.WATER_POINTS);
  assert.equal(waterPoints(DEADSTICK.ROOM_NONE_M), 0);
  assert.deepEqual(deadStickScore(100, 500), { score: 100, landing: 60, water: 40 });
  const tight = deadStickScore(80, 60);
  assert.ok(tight.score < deadStickScore(80, 200).score);
  assert.equal(tight.landing, 48);
});
