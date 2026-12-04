// Cell seeding and planning: deterministic, staged, and only in places that make sense.
// The second half plans a large area of the game's real coastline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAN_STAGE_COUNT, cellArea, cellIndex, cellKey, cellSeed, createCellPlan, createRng, isPlanComplete, planCell,
  planNextStage,
} from '../../../js/features/wildlife/spawn-model.js';
import {
  homeKeepOut, insideKeepOut, isOpenWater, isRingDeep, segmentCrossesKeepOut,
} from '../../../js/features/wildlife/placement-model.js';
import {
  BOAT_CLEAR_M, BOAT_MIN_DEPTH_M, CAPS, CELL_SIZE_M, EAGLE_MIN_GROUND_M, FERRY_MIN_DEPTH_M,
  WHALE_MIN_DEPTH_M, WHALE_TRACK_MIN_DEPTH_M, WORLD_SEED,
} from '../../../js/features/wildlife/config.js';
import { loadTerrain } from '../helpers/load-terrain.js';

const { terrainHeight } = loadTerrain();
const HOME_KEEP_OUT = homeKeepOut({ x: 0, z: 0, heading: 0 });
const OPTIONS = { worldSeed: WORLD_SEED, keepOut: HOME_KEEP_OUT, gullsPerFlock: CAPS.high.gullsPerFlock };
const SURVEY_CELLS = 10; // cells either side of home: 20 x 20 cells = 40 x 40 km
/** Most terrain samples one planning stage may take: it runs inside a frame. */
const STAGE_SAMPLE_BUDGET = 320;

function survey() {
  const plans = [];
  for (let ix = -SURVEY_CELLS; ix < SURVEY_CELLS; ix++) {
    for (let iz = -SURVEY_CELLS; iz < SURVEY_CELLS; iz++) plans.push(planCell(ix, iz, terrainHeight, OPTIONS));
  }
  return plans;
}
const PLANS = survey();
const SPECS = PLANS.flatMap(plan => plan.specs);
const ofKind = kind => SPECS.filter(spec => spec.kind === kind);

test('cell keys are unique numbers and cell indexes follow the grid', () => {
  const keys = new Set();
  for (let ix = -50; ix <= 50; ix++) {
    for (let iz = -50; iz <= 50; iz++) keys.add(cellKey(ix, iz));
  }
  assert.equal(keys.size, 101 * 101);
  assert.equal(cellIndex(0), 0);
  assert.equal(cellIndex(-1), -1);
  assert.equal(cellIndex(CELL_SIZE_M), 1);
  assert.deepEqual(cellArea(-1, 2), { x0: -CELL_SIZE_M, z0: 2 * CELL_SIZE_M, sizeM: CELL_SIZE_M });
});

test('the seeded generator is repeatable, in range and differs between cells, stages and seeds', () => {
  const a = createRng(cellSeed(3, -4, 0, 5));
  const b = createRng(cellSeed(3, -4, 0, 5));
  const first = [a(), a(), a()];
  assert.deepEqual(first, [b(), b(), b()]);
  assert.ok(first.every(value => value >= 0 && value < 1));
  const seeds = new Set([cellSeed(3, -4, 0, 5), cellSeed(3, -4, 1, 5), cellSeed(-4, 3, 0, 5), cellSeed(3, -4, 0, 6)]);
  assert.equal(seeds.size, 4);
});

test('a cell is planned in stages, and the same cell always gets the same plan', () => {
  const plan = createCellPlan(2, -3);
  let calls = 0;
  while (!isPlanComplete(plan)) {
    assert.equal(planNextStage(plan, terrainHeight, OPTIONS), plan.stage >= PLAN_STAGE_COUNT);
    calls++;
  }
  assert.equal(calls, PLAN_STAGE_COUNT);
  assert.equal(planNextStage(plan, terrainHeight, OPTIONS), true, 'a complete plan stays complete');
  assert.deepEqual(planCell(2, -3, terrainHeight, OPTIONS), plan);
});

test('another world seed gives other traffic', () => {
  const other = { ...OPTIONS, worldSeed: WORLD_SEED + 1 };
  const here = JSON.stringify(PLANS.slice(0, 40).map(plan => plan.specs));
  const there = [];
  for (let i = 0; i < 40; i++) there.push(planCell(PLANS[i].ix, PLANS[i].iz, terrainHeight, other).specs);
  assert.notEqual(JSON.stringify(there), here);
});

test('one planning stage never takes more than a few hundred terrain samples', () => {
  let samples = 0;
  const counted = (x, z) => {
    samples++;
    return terrainHeight(x, z);
  };
  let worst = 0;
  for (let ix = -6; ix < 6; ix++) {
    for (let iz = -6; iz < 6; iz++) {
      const plan = createCellPlan(ix, iz);
      while (!isPlanComplete(plan)) {
        const before = samples;
        planNextStage(plan, counted, OPTIONS);
        worst = Math.max(worst, samples - before);
      }
    }
  }
  assert.ok(worst <= STAGE_SAMPLE_BUDGET, `worst stage took ${worst} samples`);
});

test('the coast has all kinds of traffic and wildlife, and every spec has a unique id', () => {
  assert.ok(ofKind('boat').length > 150, `boats: ${ofKind('boat').length}`);
  assert.ok(ofKind('boat').some(boat => boat.route) && ofKind('boat').some(boat => !boat.route), 'routes and drifters');
  assert.ok(ofKind('ferry').length > 8, `ferries: ${ofKind('ferry').length}`);
  assert.ok(ofKind('ferry').length < ofKind('boat').length / 4, 'ferries are rare');
  assert.ok(ofKind('pod').some(pod => pod.species === 'orca') && ofKind('pod').some(pod => pod.species === 'humpback'));
  assert.ok(ofKind('flock').some(flock => flock.species === 'gull') && ofKind('flock').some(flock => flock.species === 'eagle'));
  assert.equal(new Set(SPECS.map(spec => spec.id)).size, SPECS.length);
});

test('every boat starts in open water and every waypoint of its route is open water', () => {
  for (const boat of ofKind('boat')) {
    const points = boat.route || [boat.x, boat.z];
    for (let i = 0; i < points.length; i += 2) {
      assert.ok(isOpenWater(terrainHeight, points[i], points[i + 1], BOAT_MIN_DEPTH_M, BOAT_CLEAR_M), `${boat.id} point ${i / 2}`);
    }
  }
});

test('boat routes never cut across land between waypoints', () => {
  for (const boat of ofKind('boat').filter(spec => spec.route)) {
    for (let i = 2; i < boat.route.length; i += 2) {
      for (let share = 0; share <= 1; share += 0.125) {
        const x = boat.route[i - 2] + (boat.route[i] - boat.route[i - 2]) * share;
        const z = boat.route[i - 1] + (boat.route[i + 1] - boat.route[i - 1]) * share;
        assert.ok(terrainHeight(x, z) < -1, `${boat.id} leg ${i / 2} at ${share}: ${terrainHeight(x, z).toFixed(1)} m`);
      }
    }
  }
});

test('every ferry route is deep water from end to end', () => {
  for (const ferry of ofKind('ferry')) {
    const route = ferry.route;
    for (let s = 0; s <= route.lengthM; s += 25) {
      const depth = -terrainHeight(route.ax + route.ux * s, route.az + route.uz * s);
      assert.ok(depth >= FERRY_MIN_DEPTH_M * 0.5, `${ferry.id} at ${s} m: ${depth.toFixed(1)} m deep`);
    }
  }
});

test('whales live in deep water far from shore; eagles over high ground; gulls on the water by the shore', () => {
  for (const pod of ofKind('pod')) {
    assert.ok(terrainHeight(pod.x, pod.z) < -WHALE_MIN_DEPTH_M, `${pod.id} anchor is deep`);
    assert.ok(isRingDeep(terrainHeight, pod.x, pod.z, pod.radiusM, WHALE_TRACK_MIN_DEPTH_M, 48), `${pod.id} swims in deep water`);
    assert.ok(pod.count >= 1 && pod.rolls >= 3 && pod.diveS > 0);
  }
  for (const flock of ofKind('flock')) {
    const ground = terrainHeight(flock.x, flock.z);
    if (flock.species === 'eagle') assert.ok(ground > EAGLE_MIN_GROUND_M, flock.id);
    else assert.ok(ground < 0, `${flock.id} is over water`);
    assert.ok(flock.floorM > Math.max(0, ground), `${flock.id} flies above the ground`);
    assert.ok(flock.count >= 1 && flock.count <= CAPS.high.gullsPerFlock);
  }
});

test('nothing that can be hit is placed or routed inside the home circle or the take-off lane', () => {
  for (const boat of ofKind('boat')) {
    assert.equal(insideKeepOut(boat.x, boat.z, HOME_KEEP_OUT), false, boat.id);
    const points = boat.route || [];
    for (let i = 2; i < points.length; i += 2) {
      const crosses = segmentCrossesKeepOut(points[i - 2], points[i - 1], points[i], points[i + 1], HOME_KEEP_OUT);
      assert.equal(crosses, false, boat.id);
    }
  }
  for (const ferry of ofKind('ferry')) {
    const route = ferry.route;
    for (let s = 0; s <= route.lengthM; s += 25) {
      assert.equal(insideKeepOut(route.ax + route.ux * s, route.az + route.uz * s, HOME_KEEP_OUT), false, ferry.id);
    }
  }
  for (const pod of ofKind('pod')) {
    assert.equal(insideKeepOut(pod.x, pod.z, HOME_KEEP_OUT, pod.radiusM), false, pod.id);
  }
});

test('the home bay is not empty: boats and gulls within sight of the start', () => {
  const near = (spec, radiusM) => Math.hypot(spec.x, spec.z) < radiusM;
  assert.ok(ofKind('boat').some(boat => near(boat, 1600)), 'a boat within 1.6 km');
  assert.ok(ofKind('flock').some(flock => flock.species === 'gull' && near(flock, 800)), 'gulls within 800 m');
});

test('the Fast setting plans smaller gull flocks', () => {
  const fast = { ...OPTIONS, gullsPerFlock: CAPS.fast.gullsPerFlock };
  for (let i = 0; i < 60; i++) {
    for (const spec of planCell(PLANS[i].ix, PLANS[i].iz, terrainHeight, fast).specs) {
      if (spec.kind === 'flock') assert.ok(spec.count <= CAPS.fast.gullsPerFlock);
    }
  }
});
