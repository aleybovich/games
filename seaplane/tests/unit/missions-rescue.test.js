// Search and rescue: the tip in words, the search area, where the party is, when it can be seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { bandAround, describeTip, shortTip, windWords } from '../../js/features/missions/rescue/tip-model.js';
import {
  areaFromLandmark, boatPosition, canSpot, createSearchArea, findLandingFor, isInSearchArea, planRescue, probeBoat, probeCamp,
  randomPointInArea, rescueScore, timeScore,
} from '../../js/features/missions/rescue/search-model.js';
import { compassWord, isInSector, sectorName, sectorOf } from '../../js/features/missions/shared/compass.js';
import { DEG, distance2d, headingBetween } from '../../js/features/missions/shared/geometry.js';
import { isDeepWater, isWaterLane } from '../../js/features/missions/shared/terrain-probe.js';
import { coneIsland, highest, openSea, seededRand, straightShore } from './helpers/fake-terrain.js';
import { loadTerrain } from './helpers/load-terrain.js';

const HOME = { x: 0, z: 0 };

test('compass: sectors, names and widths', () => {
  assert.equal(sectorOf(0), 0);
  assert.equal(sectorOf(44 * DEG), 1);
  assert.equal(sectorOf(359 * DEG), 0);
  assert.equal(sectorOf(-90 * DEG), 6);
  assert.equal(sectorName(9), 'north-east');
  assert.equal(compassWord(225 * DEG), 'south-west');
  assert.ok(isInSector(60 * DEG, 1, 45));
  assert.ok(!isInSector(70 * DEG, 1, 45));
});

test('the tip is words only: a sector, a band, where, and the wind', () => {
  const tip = { kind: 'shore', sector: 1, bandKm: [4, 6], referenceName: null, wind: { speedKt: 8.2, fromDeg: 270, calm: false } };
  assert.equal(describeTip(tip), 'Smoke reported north-east of home, 4 to 6 km out, near the shore. Wind from the west at 8 kt.');
  assert.equal(shortTip(tip), 'north-east of home, 4 to 6 km');
  const boat = { kind: 'boat', sector: 4, bandKm: [0, 2], referenceName: 'Osprey Peak', wind: null };
  assert.equal(describeTip(boat), 'A skiff with a flare reported south of Osprey Peak, within 2 km, adrift on open water.');
  assert.equal(windWords({ speedKt: 1, fromDeg: 90, calm: false }), 'The air is calm.');
  assert.equal(windWords(null), '');
  assert.deepEqual(bandAround(2300, 2), [1, 3]);
  assert.deepEqual(bandAround(400, 2), [0, 2]);
});

test('the search area: a sector of a ring, and random points inside it', () => {
  const area = createSearchArea(HOME, 2, [2, 4]);
  assert.ok(isInSearchArea(area, { x: 3000, z: 0 }), 'east, 3 km');
  assert.ok(!isInSearchArea(area, { x: 5000, z: 0 }), 'too far');
  assert.ok(!isInSearchArea(area, { x: 0, z: -3000 }), 'north');
  const rand = seededRand(2);
  for (let i = 0; i < 100; i++) assert.ok(isInSearchArea(area, randomPointInArea(area, rand)));
});

test('a camp is on low ground by the water, with a pickup in deep water and a landing lane to it', () => {
  const shore = straightShore(-300, 0.05); // gentle beach north of z = -300
  const camp = probeCamp(shore, { x: 0, z: -150 }, 0);
  assert.ok(camp, 'found');
  assert.equal(camp.kind, 'shore');
  assert.ok(camp.y >= RESCUE.CAMP_MIN_HEIGHT_M && camp.y <= RESCUE.CAMP_MAX_HEIGHT_M);
  assert.ok(isDeepWater(shore, camp.pickup.x, camp.pickup.z));
  assert.ok(distance2d(camp.pickup, camp) < RESCUE.CAMP_WATER_MAX_M + RESCUE.PICKUP_PAST_SHORE_M);
  const landing = findLandingFor(shore, camp.pickup);
  assert.ok(landing);
  assert.ok(isWaterLane(shore, landing.x, landing.z, landing.heading, RESCUE.LANDING_LANE_M, RESCUE.LANDING_LANE_HALF_WIDTH_M, RESCUE.LANDING_LANE_STEP_M));
  const wall = (x, z) => (z < -300 ? 40 : -20); // a sheer wall straight out of deep water
  assert.equal(probeCamp(wall, { x: 0, z: -150 }, 0), null, 'nowhere to camp on a wall');
});

test('a boat needs open water; it drifts slowly and never far', () => {
  assert.ok(probeBoat(openSea(), { x: 0, z: 0 }));
  assert.equal(probeBoat(straightShore(-100, 0.1), { x: 0, z: 0 }), null);
  const out = { x: 0, z: 0 };
  boatPosition({ x: 0, z: 0 }, 90 * DEG, 100, out);
  assert.ok(Math.abs(out.x - 100 * RESCUE.BOAT_DRIFT_MS) < 1e-9 && Math.abs(out.z) < 1e-9);
  boatPosition({ x: 0, z: 0 }, 0, 1e6, out);
  assert.ok(Math.abs(distance2d(out, { x: 0, z: 0 }) - RESCUE.BOAT_DRIFT_MAX_M) < 1e-9);
  assert.ok(RESCUE.BOAT_DRIFT_MAX_M < RESCUE.BOAT_CLEAR_RADIUS_M / 2, 'it stays inside its clear water');
});

test('spotting needs range and a clear line of sight', () => {
  const ridge = highest(openSea(), coneIsland(0, -1000, 300, 200));
  const signal = { x: 0, y: 45, z: -2000 };
  assert.ok(canSpot(openSea(), { x: 0, y: 100, z: 0 }, signal, 2300));
  assert.ok(!canSpot(openSea(), { x: 0, y: 100, z: 1000 }, signal, 2300), 'too far');
  assert.ok(!canSpot(ridge, { x: 0, y: 100, z: 0 }, signal, 2300), 'behind the island');
  assert.ok(canSpot(ridge, { x: 0, y: 600, z: 0 }, signal, 2300), 'seen over it from higher up');
});

test('a tip from a landmark still contains the target', () => {
  const target = { x: 1500, z: -1500 };
  const landmark = { x: 0, z: 0, y: 300 };
  const area = areaFromLandmark(landmark, target);
  assert.ok(area && isInSearchArea(area, target));
  assert.equal(area.sector, sectorOf(headingBetween(landmark, target)));
});

test('on the real terrain every seed gets a party inside its area, next to landable water', () => {
  const { terrainHeight } = loadTerrain();
  const kinds = new Set();
  let landmarks = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const plan = planRescue(terrainHeight, HOME, seededRand(seed));
    assert.ok(plan, `seed ${seed}`);
    const { target, area } = plan;
    kinds.add(target.kind);
    if (plan.landmark) landmarks++;
    assert.ok(isInSearchArea(area, target), `seed ${seed}: inside the area`);
    assert.ok(distance2d(HOME, target) <= 6000, 'within reach of home');
    assert.ok(distance2d(HOME, target) >= RESCUE.MIN_HOME_DISTANCE_M, 'out of sight from the start');
    assert.ok(isDeepWater(terrainHeight, target.pickup.x, target.pickup.z), 'pickup in deep water');
    assert.ok(isDeepWater(terrainHeight, target.landing.x, target.landing.z), 'landing in deep water');
    assert.ok(distance2d(target.landing, target.pickup) <= RESCUE.LANDING_SEARCH_M + 1);
  }
  assert.deepEqual([...kinds].sort(), ['boat', 'shore'], 'both kinds come up');
  assert.ok(landmarks > 0, 'some tips are given from a landmark');
});

test('the score: speed and landing, half each', () => {
  assert.equal(timeScore(60), 1);
  assert.equal(timeScore(RESCUE.SLOW_TIME_S + 1), 0);
  const mid = timeScore((RESCUE.PAR_TIME_S + RESCUE.SLOW_TIME_S) / 2);
  assert.ok(Math.abs(mid - 0.5) < 1e-9);
  assert.deepEqual(rescueScore(60, 100), { score: 100, time: 50, landing: 50 });
  assert.ok(rescueScore(600, 80).score < rescueScore(200, 80).score);
});
