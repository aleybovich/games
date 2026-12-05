// Scenic flight: finding sights in the terrain, ordering the tour, and the passenger's comfort.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMFORT, SCENIC } from '../../js/features/missions/config.js';
import {
  chooseTour, fallbackTour, isSightSeen, orderTour, planTour, probeCliff, probeFjord, probeIsland, probePeak, tourLength,
} from '../../js/features/missions/scenic/sights-model.js';
import {
  comfortBreakdown, comfortHint, comfortLevel, comfortMood, comfortRates, comfortScore, createComfort, landComfort, landingCost,
  restComfort, stepComfort,
} from '../../js/features/missions/scenic/comfort-model.js';
import { distance2d, headingBetween } from '../../js/features/missions/shared/geometry.js';
import { channel, coneIsland, openSea, seededRand, straightShore } from './helpers/fake-terrain.js';
import { loadTerrain } from './helpers/load-terrain.js';

const DEG = Math.PI / 180;
const HOME = { x: 0, z: 0 };
const calm = () => ({ g: 1, bank: 0, vs: 0, rollRate: 0, pitchRate: 0, stall: false });

/* ---------- sights ---------- */

test('a peak is found by walking uphill, within its height band', () => {
  const hill = coneIsland(0, 0, 900, 300);
  const peak = probePeak(hill, { x: 200, z: 150 });
  assert.equal(peak.kind, 'peak');
  assert.ok(peak.y >= SCENIC.PEAK_MIN_M && peak.y <= 300);
  assert.equal(probePeak(coneIsland(0, 0, 900, 90), { x: 50, z: 0 }), null, 'too low');
  assert.equal(probePeak(openSea(), { x: 0, z: 0 }), null);
});

test('a narrow fjord needs land close on both sides, walls, and open water along it', () => {
  assert.equal(probeFjord(channel(300, 0.5), { x: 0, z: 0 }).kind, 'fjord');
  assert.equal(probeFjord(channel(1500, 0.5), { x: 0, z: 0 }), null, 'too wide');
  assert.equal(probeFjord(channel(300, 0.05), { x: 0, z: 0 }), null, 'no walls');
  assert.equal(probeFjord(openSea(), { x: 0, z: 0 }), null);
});

test('an island is small land with water all round; a cliff is a high shore', () => {
  const island = probeIsland(coneIsland(0, 0, 200, 60), { x: 30, z: 20 });
  assert.equal(island.kind, 'island');
  assert.equal(probeIsland(straightShore(0, 0.1), { x: 0, z: -100 }), null, 'a mainland shore is no island');
  const cliff = probeCliff(straightShore(-100, 1), { x: 0, z: 0 });
  assert.equal(cliff.kind, 'cliff');
  assert.ok(Math.abs(cliff.z - -100) < SCENIC.CLIFF_PROBE_STEP_M + 1, 'marked at the shore');
  assert.equal(probeCliff(straightShore(-100, 0.2), { x: 0, z: 0 }), null, 'a gentle shore is no cliff');
});

test('the tour sweeps round once: bearings in order, starting after the widest gap', () => {
  const at = deg => ({ x: Math.sin(deg * DEG) * 2000, z: -Math.cos(deg * DEG) * 2000 });
  const sights = [at(100), at(260), at(10), at(200)]; // the widest gap is from 260 round to 10
  const clockwise = orderTour(HOME, sights, true).map(s => Math.round(headingBetween(HOME, s) / DEG));
  assert.deepEqual(clockwise, [10, 100, 200, 260]);
  const anti = orderTour(HOME, sights, false).map(s => Math.round(headingBetween(HOME, s) / DEG));
  assert.deepEqual(anti, [260, 200, 100, 10]);
  assert.ok(tourLength(HOME, orderTour(HOME, sights, true)) < tourLength(HOME, [at(10), at(200), at(100), at(260)]));
});

test('on the real terrain every seed gets three or four named, spaced sights in the ring', () => {
  const { terrainHeight } = loadTerrain();
  for (let seed = 1; seed <= 12; seed++) {
    const tour = planTour(terrainHeight, HOME, seededRand(seed));
    assert.ok(tour.length >= SCENIC.SIGHT_COUNT_MIN && tour.length <= SCENIC.SIGHT_COUNT, `seed ${seed}: ${tour.length}`);
    assert.equal(new Set(tour.map(s => s.name)).size, tour.length, 'names differ');
    for (const sight of tour) {
      const d = distance2d(HOME, sight);
      assert.ok(d >= SCENIC.SEARCH_MIN_M && d <= SCENIC.SEARCH_MAX_M, `${sight.name} at ${d}`);
    }
    for (let i = 0; i < tour.length; i++) {
      for (let j = i + 1; j < tour.length; j++) assert.ok(distance2d(tour[i], tour[j]) >= SCENIC.SIGHT_SPACING_M);
    }
  }
});

test('flat sea has no sights: the fallback still gives a tour, never an empty one', () => {
  assert.deepEqual(planTour(openSea(), HOME, seededRand(1)), []);
  const tour = chooseTour(openSea(), HOME, seededRand(1));
  assert.equal(tour.length, fallbackTour(openSea(), HOME, seededRand(1)).length);
  assert.ok(tour.length >= SCENIC.SIGHT_COUNT_MIN);
});

test('a sight counts as seen close by and fairly low, not from high above', () => {
  const peak = { kind: 'peak', x: 0, z: 0, y: 300 };
  assert.ok(isSightSeen(peak, { x: 400, y: 450, z: 0 }));
  assert.ok(!isSightSeen(peak, { x: 700, y: 450, z: 0 }), 'too far');
  assert.ok(!isSightSeen(peak, { x: 100, y: 300 + SCENIC.VIEW_MAX_ABOVE_M + 20, z: 0 }), 'too high');
});

/* ---------- comfort ---------- */

test('gentle flying costs nothing: the full score', () => {
  const comfort = createComfort();
  const gentle = { g: 1.15, bank: 25 * DEG, vs: -3, rollRate: 10 * DEG, pitchRate: 3 * DEG, stall: false };
  for (let i = 0; i < 600; i++) stepComfort(comfort, gentle, 1 / 60);
  assert.equal(comfortScore(comfort), 100);
  assert.equal(comfortMood(comfortScore(comfort)), 'Delighted');
  assert.equal(comfortHint(comfort), '');
});

test('each kind of rough flying costs points and names its cause', () => {
  const cases = [
    ['g', { g: 2 }, 'Easy on the stick'],
    ['bank', { bank: 60 * DEG }, 'Shallower turns'],
    ['vertical', { vs: -12 }, 'Gentler climbs and descents'],
    ['jolts', { rollRate: 80 * DEG }, 'Smoother hands'],
    ['stall', { stall: true }, 'Too slow!'],
  ];
  for (const [cause, change, hint] of cases) {
    const comfort = createComfort();
    const sample = Object.assign(calm(), change);
    for (let i = 0; i < 120; i++) stepComfort(comfort, sample, 1 / 60);
    assert.ok(comfort.lost[cause] > 1, `${cause} cost ${comfort.lost[cause]}`);
    assert.equal(comfortHint(comfort), hint);
    assert.ok(comfortScore(comfort) < 100);
    restComfort(comfort);
    assert.equal(comfortHint(comfort), '');
  }
});

test('a single jolt of g is smoothed away; a sustained pull is felt', () => {
  const jolt = createComfort();
  stepComfort(jolt, Object.assign(calm(), { g: 2.5 }), 1 / 60);
  for (let i = 0; i < 60; i++) stepComfort(jolt, calm(), 1 / 60);
  assert.ok(jolt.lost.g < 0.5, `jolt ${jolt.lost.g}`);
  const pull = createComfort();
  for (let i = 0; i < 60; i++) stepComfort(pull, Object.assign(calm(), { g: 2.5 }), 1 / 60);
  assert.ok(pull.lost.g > 5, `pull ${pull.lost.g}`);
});

test('rates allocate nothing new: the same object is filled in', () => {
  const out = {};
  assert.equal(comfortRates(calm(), out), out);
  assert.deepEqual(Object.keys(out).sort(), ['bank', 'g', 'jolts', 'landing', 'stall', 'vertical']);
});

test('a good landing is free, a firm one costs; the breakdown lists the biggest first', () => {
  assert.equal(landingCost(95), 0);
  assert.equal(landingCost(COMFORT.LANDING_FREE_SCORE), 0);
  assert.ok(landingCost(50) > landingCost(70));
  const comfort = createComfort();
  landComfort(comfort, 40);
  for (let i = 0; i < 60; i++) stepComfort(comfort, Object.assign(calm(), { bank: 45 * DEG }), 1 / 60);
  const breakdown = comfortBreakdown(comfort);
  assert.equal(breakdown[0][0], 'Landing');
  assert.equal(breakdown[1][0], 'Steep banks');
  assert.ok(breakdown[0][1] > breakdown[1][1]);
});

test('mood and colour follow the score down to zero', () => {
  assert.equal(comfortLevel(95), 'good');
  assert.equal(comfortLevel(60), 'caution');
  assert.equal(comfortLevel(10), 'warn');
  assert.equal(comfortMood(0), 'Wants out');
  const comfort = createComfort();
  landComfort(comfort, -1000);
  assert.equal(comfortScore(comfort), 0, 'never below zero');
});
