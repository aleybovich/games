// When traffic turns up and what it flies, on made-up terrain and cabins.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseScenario, firstSpawnDelayS, glidePathClear, lowRoute, nextSpawnDelayS, planArrival, planDeparture, planFlight,
  planPass, runDirections, waterRunM,
} from '../../../js/features/traffic/spawn-model.js';
import * as CFG from '../../../js/features/traffic/config.js';
import { seededRandom } from '../../../js/features/traffic/rand-model.js';
import { distance2d } from '../../../js/features/traffic/geo-model.js';

const sea = () => -30;
const player = { x: 0, z: 0, vx: 0, vz: 0 };
/** A lake with a cabin on its south shore, the run east-west. */
const cabin = { id: '5,0', berthX: 3500, berthZ: 0, berthHeadingDeg: 0, approachX: 3500, approachZ: -80, runwayHeadingDeg: 90 };
const avoid = { player, home: { x: -5000, z: 0 }, target: null };

test('the waits: the first after its range, the next exponential but never under the minimum gap', () => {
  const rand = seededRandom(1);
  const d = CFG.DENSITY.rare;
  for (let i = 0; i < 200; i++) {
    const first = firstSpawnDelayS(d, rand);
    assert.ok(first >= d.firstAfterS[0] && first <= d.firstAfterS[1]);
    assert.ok(nextSpawnDelayS(d, rand) >= d.minGapS);
  }
  let sum = 0;
  for (let i = 0; i < 4000; i++) sum += nextSpawnDelayS(d, rand);
  assert.ok(Math.abs(sum / 4000 - d.meanGapS) < d.meanGapS * 0.25, `mean ${sum / 4000}`);
});

test('the scenario by weight', () => {
  assert.equal(chooseScenario({ pass: 1, arrive: 1 }, () => 0.1), 'pass');
  assert.equal(chooseScenario({ pass: 1, arrive: 1 }, () => 0.9), 'arrive');
  const rand = seededRandom(2);
  const counts = { pass: 0, arrive: 0, depart: 0 };
  for (let i = 0; i < 3000; i++) counts[chooseScenario(CFG.SCENARIO_WEIGHTS, rand)]++;
  assert.ok(counts.pass > counts.arrive && counts.arrive > counts.depart * 0.9);
});

test('the water straight on, in steps, up to the shore', () => {
  const shore = (x, z) => (x > 1000 ? 50 : -20);
  const run = waterRunM(shore, 0, 0, 90, CFG.PLACES);
  assert.ok(run >= 1000 - CFG.PLACES.RUN_STEP_M && run <= 1000, String(run));
  assert.equal(waterRunM(shore, 0, 0, 270, CFG.PLACES), CFG.PLACES.RUN_LOOK_M);
});

test('a low route follows a sound that bends rather than crossing the high ground', () => {
  // a sound 1.6 km wide north from the origin for 3 km, then east; 600 m high ground elsewhere
  const channel = (x, z) => ((Math.abs(x) < 800 && z > -3800 && z < 300) || (Math.abs(z + 3000) < 800 && x > -800) ? -40 : 600);
  const r = lowRoute(channel, 0, 0, 0, 6000, CFG);
  const end = r.points[r.points.length - 1];
  assert.ok(end.x > 1500, `ends east: ${JSON.stringify(end)}`);
  assert.ok(r.highestM < 600, `kept low: ${r.highestM}`);
});

test('a pass over open water: out of sight at the start, at the lowest height allowed', () => {
  const plan = planPass(sea, player, seededRandom(3), CFG);
  assert.equal(plan.kind, 'pass');
  assert.equal(plan.place.onWater, false);
  assert.ok(distance2d(plan.place.x, plan.place.z, 0, 0) >= CFG.RANGE.spawnMinM);
  assert.ok(plan.cruiseHeightM >= CFG.PASS.MIN_HEIGHT_M && plan.cruiseHeightM <= CFG.PASS.MIN_HEIGHT_M + CFG.PASS.EXTRA_HEIGHT_M);
  assert.ok(plan.route.length > 4);
  assert.ok(Math.abs(plan.place.y - plan.cruiseHeightM - CFG.UNITS.FLOAT_DEPTH_M) < 1e-9);
});

test('no pass where every way is over mountains too high', () => {
  assert.equal(planPass(() => 2000, player, seededRandom(3), CFG), null);
});

test('landing and take-off directions: into the wind first', () => {
  const [first] = runDirections(cabin, { x: 6, z: 0 }, Math.random, CFG); // the wind blows east: land west
  assert.equal(first, 270);
  const [other] = runDirections(cabin, { x: -6, z: 0 }, Math.random, CFG);
  assert.equal(other, 90);
});

test('an arrival: on the extended centreline, on the glide path, landing on the water, then to the berth', () => {
  const plan = planArrival(sea, [cabin], avoid, { x: 0, z: 0 }, seededRandom(4), CFG);
  assert.equal(plan.kind, 'arrive');
  assert.equal(plan.cabinId, cabin.id);
  const r = plan.runway;
  const out = distance2d(plan.place.x, plan.place.z, r.x, r.z);
  assert.ok(out >= CFG.APPROACH.PLACE_MIN_M && out <= CFG.APPROACH.PLACE_MAX_M);
  assert.ok(Math.abs(plan.cruiseHeightM - out * Math.tan(CFG.APPROACH.GLIDE_DEG * Math.PI / 180)) < 1e-6);
  assert.deepEqual(plan.taxi[plan.taxi.length - 1], { x: cabin.berthX, z: cabin.berthZ });
});

test('no glide path through a hill, nor a landing at a cabin too near the player', () => {
  const hill = (x, z) => (x > 2500 && x < 3000 ? 300 : -30);
  assert.equal(glidePathClear(hill, 6000, -80, 90, 4000, CFG), false);
  assert.equal(glidePathClear(sea, 6000, -80, 90, 4000, CFG), true);
  const near = Object.assign({}, cabin, { berthX: 300, approachX: 300 });
  assert.equal(planArrival(sea, [near], avoid, { x: 0, z: 0 }, seededRandom(4), CFG), null);
});

test('a departure: moored at the berth, taxi to the approach point, the run along the water, a route away', () => {
  const near = Object.assign({}, cabin, { berthX: 2000, approachX: 2000 });
  const plan = planDeparture(sea, [near], avoid, { x: 0, z: 0 }, seededRandom(5), CFG);
  assert.equal(plan.kind, 'depart');
  assert.equal(plan.place.onWater, true);
  assert.ok(plan.waitS >= CFG.DEPARTURE.WAIT_S[0] && plan.waitS <= CFG.DEPARTURE.WAIT_S[1]);
  assert.ok(plan.route.length >= 2);
  assert.ok(plan.cruiseHeightM >= CFG.PASS.MIN_HEIGHT_M);
});

test('with no cabin to use the flight falls back to a pass', () => {
  const world = { heightAt: sea, cabins: [], player, avoid, wind: { x: 0, z: 0 } };
  assert.equal(planFlight('arrive', world, seededRandom(6), CFG).kind, 'pass');
  assert.equal(planFlight('depart', world, seededRandom(6), CFG).kind, 'pass');
});
