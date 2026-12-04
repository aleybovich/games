// Where the living world may put things: water tests, boat and ferry routes, bird homes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  birdFloorHeight, distanceToSegment, findInArea, findOpenWater, findShoreline, homeKeepOut, insideKeepOut, isOpenWater,
  planBoatRoute, planFerryRoute, segmentCrossesKeepOut,
} from '../../../js/features/wildlife/placement-model.js';
import {
  BIRD_GROUND_CLEARANCE_M, BOAT_CLEAR_M, BOAT_MIN_DEPTH_M, BOAT_ROUTE_LEG_M, FERRY_MIN_DEPTH_M, FERRY_ROUTE_MIN_M,
  FERRY_SIDE_CLEAR_M, HOME_CLEAR_RADIUS_M, TAKEOFF_LANE,
} from '../../../js/features/wildlife/config.js';
import { createRng } from '../../../js/features/wildlife/spawn-model.js';

const DEEP = -40;
const HILL = 80;
const SHORE_SLOPE_M = 40;

/** A fjord running north-south: deep water for |x| < halfWidth, land beyond, with a short sloping shore. */
function fjord(halfWidthM) {
  return x => {
    const offshore = halfWidthM - Math.abs(x);
    if (offshore > SHORE_SLOPE_M) return DEEP;
    if (offshore < 0) return HILL;
    return -offshore;
  };
}
const openSea = () => DEEP;
const allLand = () => HILL;
const NO_KEEP_OUT = [];

test('open water needs depth at the point and no shore inside the clearance circle', () => {
  const h = fjord(500);
  assert.equal(isOpenWater(h, 0, 0, 10, 100), true);
  assert.equal(isOpenWater(h, 0, 0, 50, 100), false, 'not deep enough');
  assert.equal(isOpenWater(h, 450, 0, 10, 100), false, 'the shore is inside the circle');
  assert.equal(isOpenWater(h, 700, 0, 10, 100), false, 'on land');
});

test('a wide clearance circle is also checked half way in, so an islet in the middle is found', () => {
  const islet = (x, z) => (Math.abs(Math.hypot(x, z) - 100) < 30 ? HILL : DEEP);
  assert.equal(isOpenWater(islet, 0, 0, 10, 200), false);
  assert.equal(isOpenWater(openSea, 0, 0, 10, 200), true);
});

test('keep-out circles: points, margins and segments', () => {
  const zones = [{ x: 0, z: 0, radiusM: 1000 }];
  assert.equal(insideKeepOut(600, 600, zones), true);
  assert.equal(insideKeepOut(800, 800, zones), false);
  assert.equal(insideKeepOut(800, 800, zones, 200), true, 'within the margin');
  assert.equal(segmentCrossesKeepOut(-3000, 500, 3000, 500, zones), true);
  assert.equal(segmentCrossesKeepOut(-3000, 1500, 3000, 1500, zones), false);
  assert.equal(distanceToSegment(0, 5, -10, 0, 10, 0), 5);
  assert.equal(distanceToSegment(20, 0, -10, 0, 10, 0), 10, 'beyond the end of the segment');
});

test('home keeps its circle and the take-off lane ahead of it clear, whatever the heading', () => {
  const north = homeKeepOut({ x: 100, z: 50, heading: 0 });
  assert.equal(insideKeepOut(100 + HOME_CLEAR_RADIUS_M - 1, 50, north), true, 'inside the home circle');
  const laneEndZ = 50 - TAKEOFF_LANE.lengthM;
  assert.equal(insideKeepOut(100, laneEndZ, north), true, 'the far end of the lane, to the north');
  assert.equal(insideKeepOut(100 + TAKEOFF_LANE.radiusM - 1, (50 + laneEndZ) / 2, north), true, 'beside the lane centre line');
  assert.equal(insideKeepOut(100, 50 + HOME_CLEAR_RADIUS_M + 10, north), false, 'behind home');
  assert.equal(insideKeepOut(100 + TAKEOFF_LANE.radiusM + 10, laneEndZ, north), false, 'beside the far end');
  const east = homeKeepOut({ x: 0, z: 0, heading: Math.PI / 2 });
  assert.equal(insideKeepOut(TAKEOFF_LANE.lengthM, 0, east), true, 'an eastward lane');
  assert.equal(insideKeepOut(0, -TAKEOFF_LANE.lengthM, east), false);
});

test('findInArea gives up after its tries and stays inside the area', () => {
  const area = { x0: 1000, z0: -2000, sizeM: 500 };
  let tried = 0;
  const none = findInArea(createRng(1), area, 7, () => {
    tried++;
    return false;
  });
  assert.equal(none, null);
  assert.equal(tried, 7);
  const point = findInArea(createRng(1), area, 7, () => true);
  assert.ok(point.x >= 1000 && point.x < 1500 && point.z >= -2000 && point.z < -1500);
});

test('findOpenWater avoids land and the keep-out circles', () => {
  const area = { x0: -1000, z0: -1000, sizeM: 2000 };
  const options = { tries: 200, minDepthM: 10, clearM: 60, keepOut: [{ x: 0, z: 0, radiusM: 300 }] };
  const rand = createRng(7);
  for (let i = 0; i < 20; i++) {
    const spot = findOpenWater(fjord(500), rand, area, options);
    assert.ok(spot, 'there is plenty of water');
    assert.ok(Math.abs(spot.x) < 500 - 60, `clear of the shore: x=${spot.x}`);
    assert.ok(Math.hypot(spot.x, spot.z) >= 300, 'outside the keep-out circle');
  }
  assert.equal(findOpenWater(allLand, rand, area, options), null);
});

test('a boat route stays in open water and bends where the shore is in the way', () => {
  const h = fjord(260);
  for (let seed = 1; seed <= 40; seed++) {
    const route = planBoatRoute(h, createRng(seed), { x: 0, z: 0 }, NO_KEEP_OUT);
    assert.ok(route, `seed ${seed}: a route exists in a fjord`);
    assert.ok(route.length >= 4 && route.length % 2 === 0);
    for (let i = 0; i < route.length; i += 2) {
      const open = isOpenWater(h, route[i], route[i + 1], BOAT_MIN_DEPTH_M, BOAT_CLEAR_M);
      assert.ok(open, `seed ${seed}: waypoint ${i / 2} is open water`);
    }
    for (let i = 2; i < route.length; i += 2) {
      const legM = Math.hypot(route[i] - route[i - 2], route[i + 1] - route[i - 1]);
      assert.ok(Math.abs(legM - BOAT_ROUTE_LEG_M) < 1e-6, 'legs have the configured length');
    }
  }
});

test('a boat hemmed in by land or by the keep-out circle has no route', () => {
  const pond = (x, z) => (Math.hypot(x, z) < 90 ? DEEP : HILL);
  assert.equal(planBoatRoute(pond, createRng(3), { x: 0, z: 0 }, NO_KEEP_OUT), null);
  const everywhere = [{ x: 0, z: 0, radiusM: 5000 }];
  assert.equal(planBoatRoute(openSea, createRng(3), { x: 0, z: 0 }, everywhere), null);
});

test('a ferry route crosses the fjord from shore to shore and stops short of the shallows', () => {
  const halfWidthM = 1200;
  const h = fjord(halfWidthM);
  let found = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const route = planFerryRoute(h, createRng(seed), { x: 100, z: 0 }, NO_KEEP_OUT);
    if (!route) continue;
    found++;
    assert.ok(route.lengthM >= FERRY_ROUTE_MIN_M, `long enough: ${route.lengthM}`);
    assert.ok(Math.abs(Math.hypot(route.bx - route.ax, route.bz - route.az) - route.lengthM) < 1e-6);
    assert.ok(Math.abs(Math.hypot(route.ux, route.uz) - 1) < 1e-9, 'u is a unit vector');
    for (let s = 0; s <= route.lengthM; s += 50) {
      const x = route.ax + route.ux * s;
      const z = route.az + route.uz * s;
      const sideX = -route.uz * FERRY_SIDE_CLEAR_M;
      const sideZ = route.ux * FERRY_SIDE_CLEAR_M;
      assert.ok(h(x, z) <= -FERRY_MIN_DEPTH_M, `deep under the keel at ${s} m`);
      assert.ok(h(x + sideX, z + sideZ) <= -FERRY_MIN_DEPTH_M, 'deep to one side');
      assert.ok(h(x - sideX, z - sideZ) <= -FERRY_MIN_DEPTH_M, 'deep to the other side');
    }
    assert.ok(Math.abs(route.ax) < halfWidthM && Math.abs(route.bx) < halfWidthM, 'terminals are on the water');
  }
  assert.ok(found >= 10, `most bearings across a fjord work: ${found}/30`);
});

test('no ferry route on the open sea (no shores), across a narrow gut, or through a keep-out circle', () => {
  assert.equal(planFerryRoute(openSea, createRng(1), { x: 0, z: 0 }, NO_KEEP_OUT), null);
  assert.equal(planFerryRoute(fjord(300), createRng(1), { x: 0, z: 0 }, NO_KEEP_OUT), null);
  const blocked = [{ x: 0, z: 0, radiusM: 400 }];
  for (let seed = 1; seed <= 20; seed++) {
    assert.equal(planFerryRoute(fjord(1200), createRng(seed), { x: 100, z: 0 }, blocked), null);
  }
});

test('the shoreline finder returns a point on the water next to land', () => {
  const h = fjord(600);
  const area = { x0: -1000, z0: -1000, sizeM: 2000 };
  let found = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const point = findShoreline(h, createRng(seed), area, 3);
    if (!point) continue;
    found++;
    assert.ok(h(point.x, point.z) < 0, 'on the water');
    assert.ok(600 - Math.abs(point.x) < 100, `close to the shore: ${point.x}`);
  }
  assert.ok(found >= 20, `usually finds the shore: ${found}/30`);
  assert.equal(findShoreline(openSea, createRng(1), area, 3), null);
  assert.equal(findShoreline(allLand, createRng(1), area, 3), null);
});

test('birds fly above the highest ground around their home', () => {
  assert.equal(birdFloorHeight(openSea, 0, 0, 100), BIRD_GROUND_CLEARANCE_M);
  const cliff = x => (x > 50 ? 120 : DEEP);
  assert.equal(birdFloorHeight(cliff, 0, 0, 100), 120 + BIRD_GROUND_CLEARANCE_M);
});
