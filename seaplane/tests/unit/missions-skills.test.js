// The missions' answers for the work mode's skill jobs (the 'missions' service, skills/): sights along a route,
// a pickup on open water, the short lakes around a dock, "stopped there", and smooth flying from any start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMFORT, RESCUE, SCENIC, SHORTLAKE, SKILLS } from '../../js/features/missions/config.js';
import {
  findShortLakes, isAtLakeStop, isAtPickupSpot, isClearOfEnds, orderAlongRoute, placeRandom, planPickupNear, planSightsAlong,
  routeViewpoints, shareAlong,
} from '../../js/features/missions/skills/skills-model.js';
import { createSmoothness, feelPlane, smoothLanding, smoothReport, smoothScore } from '../../js/features/missions/skills/smoothness-model.js';
import { isAtPickup } from '../../js/features/missions/rescue/search-model.js';
import { isSightSeen } from '../../js/features/missions/scenic/sights-model.js';
import { isStoppedNear } from '../../js/features/missions/shared/stop-model.js';
import { isClearWater } from '../../js/features/missions/shared/terrain-probe.js';
import { distance2d } from '../../js/features/missions/shared/geometry.js';
import { highest, coneIsland, openSea, seededRand, straightShore } from './helpers/fake-terrain.js';
import { loadTerrain } from './helpers/load-terrain.js';

const DEG = Math.PI / 180;
const FROM = { x: 0, z: 0 };
const TO = { x: 0, z: -6000 };

/** The core's plane, as much of it as the rules read. */
function plane(over = {}) {
  return Object.assign({
    onWater: false, airTime: 10, groundSpeed: 40, pos: { x: 0, y: 300, z: 0 },
    g: 1, bank: 0, vs: 0, angVel: { x: 0, y: 0, z: 0 }, stall: false,
  }, over);
}

/* ---------- route geometry ---------- */

test('shares along a route and the order a flight passes points in', () => {
  assert.equal(shareAlong(FROM, TO, { x: 0, z: -3000 }), 0.5);
  assert.equal(shareAlong(FROM, TO, { x: 900, z: -1500 }), 0.25, 'off to the side counts by its foot on the route');
  assert.ok(shareAlong(FROM, TO, { x: 0, z: 500 }) < 0);
  assert.equal(shareAlong(FROM, FROM, { x: 5, z: 5 }), 0);
  const points = [{ id: 'c', x: 0, z: -5000 }, { id: 'a', x: 300, z: -1000 }, { id: 'b', x: -200, z: -3000 }];
  assert.deepEqual(orderAlongRoute(FROM, TO, points).map(p => p.id), ['a', 'b', 'c']);
  assert.equal(points[0].id, 'c', 'a new array');
  assert.equal(isClearOfEnds(FROM, TO, { x: 0, z: -300 }), false);
  assert.equal(isClearOfEnds(FROM, TO, { x: 0, z: -5800 }), false);
  assert.equal(isClearOfEnds(FROM, TO, { x: 0, z: -3000 }), true);
});

test('viewpoints beside the route where the terrain offers nothing to name', () => {
  const views = routeViewpoints(openSea(), FROM, TO, seededRand(3));
  assert.equal(views.length, SKILLS.VIEWPOINT_SHARES.length);
  for (const view of views) {
    assert.equal(view.kind, 'view');
    assert.ok(view.name.length > 3);
    assert.equal(view.y, 0, 'over the sea');
    assert.ok(Math.abs(Math.abs(view.x) - SKILLS.VIEWPOINT_SIDE_M) < 1e-6, 'beside the route');
  }
  assert.ok(views[0].x * views[1].x < 0, 'one on either side');
  assert.notEqual(views[0].name, views[1].name);
});

/* ---------- scenic: sights along a route ---------- */

test('sights along a route: named terrain near it, clear of both ends, in flying order; viewpoints over open sea', () => {
  const islands = highest(coneIsland(400, -2000, 300, 120), coneIsland(-500, -4000, 300, 90), coneIsland(5000, 5000, 900, 300));
  const sights = planSightsAlong(islands, FROM, TO, seededRand(5));
  assert.ok(sights.length >= SKILLS.SIGHT_COUNT_MIN && sights.length <= SKILLS.SIGHT_COUNT, `${sights.length} sights`);
  for (const sight of sights) {
    assert.ok(isClearOfEnds(FROM, TO, sight), 'not right at a dock');
    assert.ok(typeof sight.name === 'string' && sight.name.length > 3);
  }
  const shares = sights.map(sight => shareAlong(FROM, TO, sight));
  assert.deepEqual(shares, shares.slice().sort((a, b) => a - b), 'in the order they are passed');
  assert.deepEqual(planSightsAlong(islands, FROM, TO, seededRand(5)), sights, 'the same series, the same sights');

  const sea = planSightsAlong(openSea(), FROM, TO, seededRand(5));
  assert.equal(sea.length, SKILLS.VIEWPOINT_SHARES.length, 'never empty');
  assert.ok(sea.every(sight => sight.kind === 'view'));
});

test('sights along routes in the real terrain are close to the route and can be seen', () => {
  const { terrainHeight } = loadTerrain();
  const routes = [[{ x: 0, z: 0 }, { x: 2600, z: -3400 }], [{ x: -2200, z: -500 }, { x: 1300, z: -600 }], [{ x: 300, z: -4800 }, { x: 2600, z: 900 }]];
  for (const [from, to] of routes) {
    const sights = planSightsAlong(terrainHeight, from, to, seededRand(11));
    assert.ok(sights.length >= 2 && sights.length <= 3);
    const reach = Math.max(SKILLS.SIGHT_SEARCH_MIN_RADIUS_M, distance2d(from, to) / 2 + SKILLS.SIGHT_ROUTE_MARGIN_M);
    const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
    for (const sight of sights) {
      assert.ok(distance2d(middle, sight) <= reach + SCENIC.PEAK_CLIMB_STEP_M * SCENIC.PEAK_CLIMB_STEPS, 'near the route');
      assert.ok(isSightSeen(sight, { x: sight.x, y: Math.max(0, sight.y) + 150, z: sight.z }), 'seen flying over it low');
    }
  }
});

/* ---------- rescue: a pickup on open water ---------- */

test('a pickup on open water near the middle of the route, with landing room; none where there is no water', () => {
  const sea = openSea();
  const pickup = planPickupNear(sea, { x: 0, z: -3000 }, seededRand(2));
  assert.ok(pickup);
  assert.ok(distance2d(pickup, { x: 0, z: -3000 }) <= SKILLS.PICKUP_SEARCH_M);
  assert.ok(isClearWater(sea, pickup.x, pickup.z, RESCUE.BOAT_CLEAR_RADIUS_M, RESCUE.CAMP_SPOKES));
  assert.ok(pickup.landing && Number.isFinite(pickup.landing.x));
  assert.equal(planPickupNear(() => 50, { x: 0, z: 0 }, seededRand(2)), null, 'dry land: none');

  const shore = straightShore(-1000, 0.05); // land north of z = -1000
  const nearShore = planPickupNear(shore, { x: 0, z: -900 }, seededRand(4));
  assert.ok(nearShore, 'water within the wider search');
  assert.ok(shore(nearShore.x, nearShore.z) < -1.5, 'on the water');

  const { terrainHeight } = loadTerrain();
  const real = planPickupNear(terrainHeight, { x: 1500, z: -1500 }, seededRand(9));
  assert.ok(real && terrainHeight(real.x, real.z) < -1.5, 'the real coast has water for it');
});

test('stopped there: afloat, slower than a crawl, close enough (the rescue and short lake rules)', () => {
  const spot = { x: 100, z: 0 };
  const here = over => plane(Object.assign({ onWater: true, groundSpeed: 0.5, pos: { x: 100 + 30, z: 0 } }, over));
  assert.equal(isStoppedNear(here(), spot, 45), true);
  assert.equal(isStoppedNear(here({ onWater: false }), spot, 45), false, 'not in the air');
  assert.equal(isStoppedNear(here({ groundSpeed: 3 }), spot, 45), false, 'still moving');
  assert.equal(isStoppedNear(here({ pos: { x: 160, z: 0 } }), spot, 45), false, 'too far');
  assert.equal(isAtPickup(here({ pos: { x: 155, z: 0 } }), spot), true, `the rescue takes ${RESCUE.PICKUP_RADIUS_M} m`);
  assert.equal(isAtPickupSpot(here({ pos: { x: 155, z: 0 } }), spot), true);
  assert.equal(isAtLakeStop(here({ pos: { x: 155, z: 0 } }), spot), false, `the lake's buoy ${SHORTLAKE.PICKUP_RADIUS_M} m`);
  assert.equal(isAtLakeStop(here(), spot), true);
});

/* ---------- short lakes ---------- */

test('short lakes around a place in the real terrain: named, with a buoy in the water, the same every time', () => {
  const { terrainHeight } = loadTerrain();
  const centre = { x: 3000, z: -2000 };
  const lakes = findShortLakes(terrainHeight, centre);
  assert.ok(lakes.length >= 1, 'the coast has short lakes');
  for (const lake of lakes) {
    assert.match(lake.id, /^lake:-?\d+,-?\d+$/);
    assert.match(lake.name, /(Tarn|Pond|Hole|Basin)( \d+)?$/);
    assert.ok(terrainHeight(lake.x, lake.z) < -1.5, 'the buoy is in deep water');
    const away = distance2d(centre, lake.lake);
    assert.ok(away >= SKILLS.LAKE_SEARCH_MIN_M - 600 && away <= SKILLS.LAKE_SEARCH_MAX_M + 600, `in the ring: ${away}`);
    assert.ok(lake.lengthM >= SHORTLAKE.LENGTH_MIN_M && lake.lengthM <= SHORTLAKE.LENGTH_MAX_M, 'short');
  }
  assert.equal(new Set(lakes.map(lake => lake.name)).size, lakes.length, 'no two alike');
  assert.deepEqual(findShortLakes(terrainHeight, centre), lakes);
  assert.deepEqual(findShortLakes(openSea(), centre), [], 'none in open sea');
});

test('a place always gets the same random series', () => {
  const a = placeRandom(1234.4, -567.2);
  const b = placeRandom(1234, -567);
  for (let i = 0; i < 20; i++) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
  assert.notEqual(placeRandom(1, 2)(), placeRandom(2, 1)());
});

/* ---------- smooth flying ---------- */

test('smooth flying: gentle flying keeps every point, a steep bank and a hard landing cost some', () => {
  const smooth = createSmoothness();
  for (let i = 0; i < 600; i++) feelPlane(smooth, plane(), 0.1);
  assert.equal(smoothScore(smooth), COMFORT.START);
  assert.deepEqual(smoothReport(smooth), { score: 100, mood: 'Delighted', hint: '' });
  for (let i = 0; i < 50; i++) feelPlane(smooth, plane({ bank: 60 * DEG }), 0.1);
  const banked = smoothScore(smooth);
  assert.ok(banked < 100 && banked > 70, `${banked}`);
  assert.equal(smoothReport(smooth).hint, 'Shallower turns');
  assert.ok(smoothLanding(smooth, 60) > 0, 'a firm landing costs comfort');
  assert.equal(smoothLanding(smooth, 95), 0, 'a gentle one nothing');
  assert.ok(smoothScore(smooth) < banked);
});

test('smooth flying is not scored on the water or just after lift-off, and carries on from a saved score', () => {
  const smooth = createSmoothness();
  for (let i = 0; i < 30; i++) feelPlane(smooth, plane({ onWater: true, bank: 60 * DEG }), 0.1);
  for (let i = 0; i < 5; i++) feelPlane(smooth, plane({ airTime: 0.5, bank: 60 * DEG }), 0.1);
  assert.equal(smoothScore(smooth), 100);
  const resumed = createSmoothness(83.5);
  assert.equal(smoothScore(resumed), 83.5);
  for (let i = 0; i < 50; i++) feelPlane(resumed, plane({ bank: 60 * DEG }), 0.1);
  assert.ok(smoothScore(resumed) < 83.5);
  assert.equal(smoothScore(createSmoothness(null)), 100, 'nothing saved: a fresh passenger');
  const worn = createSmoothness(1);
  for (let i = 0; i < 50; i++) feelPlane(worn, plane({ bank: 80 * DEG }), 0.1);
  assert.equal(smoothScore(worn), 0, 'never below 0');
});
