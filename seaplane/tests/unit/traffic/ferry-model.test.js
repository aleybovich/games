// A ferry of the work game's company: the mooring off a dock, its take-offs and landings (ferry-docks-model.js), the
// way between over the water and the low ground (ferry-path-model.js), the way built from geometry in the shape it
// needs (ferry-model.js with ferry-geo-model.js: a longer climb-out, whole turns to climb, a longer line-up, whole turns
// to come down), the whole flight, and the pilot flying it from the mooring through the cruise to the final and the
// mooring at the other end.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  climbOutStart, createFerryPlanner, createWayContext, directWay, ferryFrom, homeDockRecord, lineUpPose, mooringSpot,
  planFerry, planRadiusM,
} from '../../../js/features/traffic/ferry-model.js';
import { arrivalOptions, departureOptions, dockHeadings, windOrder } from '../../../js/features/traffic/ferry-docks-model.js';
import {
  climbAhead, createGroundGrid, groundUnder, groundWithin, legHeightM, lowWay,
} from '../../../js/features/traffic/ferry-path-model.js';
import { createPilot, createTargets, pointPassed, stepPlan, turnLeadM } from '../../../js/features/traffic/plan-model.js';
import { legEscapeDeg } from '../../../js/features/traffic/terrain-model.js';
import { createFlight } from '../../../js/features/traffic/flight-model.js';
import { alongLineM, angleDiffDeg, distance2d, offLineM, pointFrom } from '../../../js/features/traffic/geo-model.js';
import * as CFG from '../../../js/features/traffic/config.js';

const sea = () => -30;
const calm = { x: 0, z: 0 };
const GLIDE = Math.tan(CFG.APPROACH.GLIDE_DEG * Math.PI / 180);
/** Two docks on open sea, 8 km apart east-west; each run of water north-south. */
const west = { id: '0,0', berthX: 0, berthZ: 0, berthHeadingDeg: 90, approachX: 0, approachZ: -150, approachHeadingDeg: 180, runwayHeadingDeg: 0 };
const east = { id: '8,0', berthX: 8000, berthZ: 0, berthHeadingDeg: 90, approachX: 8000, approachZ: -150, approachHeadingDeg: 180, runwayHeadingDeg: 0 };

/* ---- the docks ---- */

test('home as a dock record: the berth, an approach point straight out along its heading, the run along it', () => {
  const home = homeDockRecord({ x: -526, z: 82, heading: 25 * Math.PI / 180 }, CFG);
  assert.equal(home.id, 'home');
  assert.ok(Math.abs(home.berthHeadingDeg - 25) < 1e-9);
  assert.ok(Math.abs(distance2d(home.berthX, home.berthZ, home.approachX, home.approachZ) - CFG.FERRY.HOME_APPROACH_M) < 1e-6);
  assert.ok(Math.abs(alongLineM(-526, 82, 25, home.approachX, home.approachZ) - CFG.FERRY.HOME_APPROACH_M) < 1e-6);
  assert.ok(Math.abs(home.runwayHeadingDeg - 25) < 1e-9);
});

test('the mooring is off the berth and the lane, on deep water; the berth itself only when there is no such spot', () => {
  const moor = mooringSpot(sea, west, CFG);
  assert.equal(moor.atBerth, false);
  assert.equal(alongLineM(0, 0, 0, moor.x, moor.z), CFG.FERRY.MOOR_OUT_M[0]);
  assert.equal(Math.abs(offLineM(0, 0, 0, moor.x, moor.z)), Math.abs(CFG.FERRY.MOOR_SIDE_M[0]));
  // land east of x = 30: the first spot (to the right, east) is on it, so the left one is taken
  const left = mooringSpot((x) => (x > 30 ? 5 : -30), west, CFG);
  assert.ok(left.x < 0 && left.atBerth === false, JSON.stringify(left));
  const none = mooringSpot(() => -1, west, CFG);
  assert.equal(none.atBerth, true);
  assert.deepEqual([none.x, none.z], [0, 0]);
});

test('the headings tried at a dock: along its run both ways first, then the others nearest it', () => {
  const headings = dockHeadings(west, CFG);
  assert.deepEqual(headings.slice(0, 2), [0, 180]);
  assert.equal(new Set(headings).size, headings.length);
  assert.ok(Math.abs(angleDiffDeg(headings[2], 0)) <= CFG.FERRY.HEADING_STEP_DEG || Math.abs(angleDiffDeg(headings[2], 180)) <= CFG.FERRY.HEADING_STEP_DEG);
});

test('the take-offs: along the run first, the water ahead and the climb-out clear, apart; none where boxed in', () => {
  const options = departureOptions(sea, west, CFG);
  assert.equal(options.length, CFG.FERRY.DEPARTURES_MAX);
  assert.equal(options[0].runway.headingDeg, 0);
  assert.deepEqual(options[0].taxi, [{ x: 0, z: -150 }]);
  const run = options[0].runway;
  assert.ok(Math.abs(distance2d(run.x, run.z, options[0].out.x, options[0].out.z) - (CFG.DEPARTURE.LIFTOFF_M + CFG.FERRY.CLIMB_OUT_M)) < 1e-6);
  for (let i = 0; i < options.length; i++) {
    for (let j = 0; j < i; j++) assert.ok(Math.abs(angleDiffDeg(options[i].runway.headingDeg, options[j].runway.headingDeg)) >= CFG.FERRY.OPTION_APART_DEG);
  }
  const boxedIn = (x, z) => (Math.abs(z + 150) < 200 && Math.abs(x) < 200 ? -30 : 400);
  assert.deepEqual(departureOptions(boxedIn, west, CFG), []);
  const south = windOrder(options, { x: 0, z: 5 }, CFG); // the wind toward the south (+z): take off north (-z)
  assert.equal(south[0].runway.headingDeg, 0);
  const north = windOrder(options, { x: 0, z: -5 }, CFG);
  assert.equal(north[0].runway.headingDeg, 180);
});

test('the landings: the touchdown in the water with room to stop, each clear final, then taxi to the mooring', () => {
  const moor = mooringSpot(sea, east, CFG);
  const options = arrivalOptions(sea, east, moor, CFG);
  const F = CFG.FERRY;
  assert.equal(options.length, F.ARRIVALS_MAX * F.FINALS_M.length, 'on open sea every final of every heading');
  assert.deepEqual(options.slice(0, F.FINALS_M.length).map(leg => leg.finalM), F.FINALS_M, 'the longest first');
  for (const leg of options) {
    assert.ok(Math.abs(distance2d(leg.join.x, leg.join.z, leg.runway.x, leg.runway.z) - leg.finalM) < 1e-6);
    assert.ok(Math.abs(leg.joinHeightM - leg.finalM * GLIDE) < 1e-9);
    assert.deepEqual(leg.taxi[leg.taxi.length - 1], { x: moor.x, z: moor.z });
  }
  // a hill 2.4 to 2.7 km out on the final north and south: there a shorter final
  const hill = (x, z) => (Math.abs(x - 8000) < 300 && Math.abs(Math.abs(z + 150) - 2550) < 150 ? 300 : -30);
  const hilly = arrivalOptions(hill, east, moor, CFG);
  const northward = hilly.find(leg => leg.runway.headingDeg === 0);
  assert.ok(northward.finalM < CFG.FERRY.FINALS_M[0], 'a shorter final: ' + northward.finalM);
  assert.deepEqual(arrivalOptions(() => -1, east, moor, CFG), [], 'no water deep enough to land on');
});

/* ---- the way over the low ground ---- */

/** An island from x 3000 to 5000 (z -3000 to 3000), 600 m high, with a gap of water at z 1000 to 1600. */
const island = (x, z) => (x > 3000 && x < 5000 && Math.abs(z) < 3000 && !(z > 1000 && z < 1600) ? 600 : -30);

test('the ground grid: the highest ground in a cell, the water as 0, and round a point', () => {
  const grid = createGroundGrid(island, CFG.FERRY.GRID_M);
  assert.equal(grid.groundAtPoint(4000, 0), 600);
  assert.equal(grid.groundAtPoint(0, 0), 0);
  assert.equal(grid.groundAtPoint(4000, 1300), 0, 'the gap');
  assert.equal(groundUnder(grid, { x: 0, z: 0 }, { x: 8000, z: 0 }), 600);
  assert.equal(groundWithin(grid, 1000, 0, 1500), 0);
  assert.equal(groundWithin(grid, 2000, 0, 1500), 600);
  assert.equal(legHeightM(0, CFG), CFG.FERRY.CRUISE_MIN_M);
  assert.equal(legHeightM(600, CFG), 600 + CFG.FERRY.CLEARANCE_M);
});

test('the way goes round the island through the gap, low over the water, not over the ridge', () => {
  const grid = createGroundGrid(island, CFG.FERRY.GRID_M);
  const legs = lowWay(grid, { x: 0, z: 0 }, { x: 8000, z: 0 }, 150, CFG);
  assert.ok(legs && legs.length > 2, 'a way with turns');
  for (let i = 1; i < legs.length; i++) {
    assert.ok(groundUnder(grid, legs[i - 1], legs[i]) < 600, 'no leg over the ridge');
    assert.ok(legs[i].heightM >= CFG.FERRY.CRUISE_MIN_M);
  }
  assert.deepEqual([legs[legs.length - 1].x, legs[legs.length - 1].z], [8000, 0]);
  const wall = (x) => (x > 3000 && x < 5000 ? 1500 : -30);
  assert.equal(lowWay(createGroundGrid(wall, CFG.FERRY.GRID_M), { x: 0, z: 0 }, { x: 8000, z: 0 }, 150, CFG), null, 'no way over a wall');
});

test('a leg is climbed to before it begins: the legs before a high one are raised', () => {
  const legs = [
    { x: 0, z: 0 }, { x: 2000, z: 0, heightM: 150, groundHeightM: 150 }, { x: 4000, z: 0, heightM: 150, groundHeightM: 150 },
    { x: 6000, z: 0, heightM: 600, groundHeightM: 600 },
  ];
  climbAhead(legs, CFG);
  assert.equal(legs[3].heightM, 600);
  assert.equal(legs[2].heightM, 600, 'the leg before a high one climbs to it');
  assert.ok(Math.abs(legs[1].heightM - (600 - 2000 * CFG.FERRY.CLIMB_AHEAD_GRADIENT)) < 1e-9, 'and the one before on the way');
});

/* ---- the way built from geometry ---- */

/** A landing northward at (x, z) with a final of finalM: its arrival as ferry-docks-model.js gives it. */
function arrivalAt(x, z, finalM) {
  const runway = { x, z, headingDeg: 0 };
  return { runway, join: pointFrom(x, z, 0, -finalM, 0), joinHeightM: finalM * GLIDE, finalM };
}

/** The pose at the end of the way and the way's last points: on the final's centreline, the start of the final last. */
function endsOnTheFinal(way, arrival) {
  const route = way.route;
  assert.deepEqual(route[route.length - 1], { x: arrival.join.x, z: arrival.join.z });
  const before = route[route.length - 2];
  const r = arrival.runway;
  assert.ok(Math.abs(offLineM(r.x, r.z, r.headingDeg, before.x, before.z)) < 1, 'the line-up starts on the centreline');
  assert.ok(alongLineM(r.x, r.z, r.headingDeg, before.x, before.z) < alongLineM(r.x, r.z, r.headingDeg, arrival.join.x, arrival.join.z));
  assert.equal(way.legHeightsM.length, route.length);
  assert.equal(way.legHeightsM[route.length - 1], arrival.joinHeightM, 'down to the start of the glide path on the last leg');
}

test('the way\'s ends: the climb-out\'s end, climbing along the run; the line-up on the centreline, heading along it', () => {
  const start = climbOutStart({ out: { x: 10, z: -800 }, runway: { x: 10, z: 0, headingDeg: 0 } }, CFG);
  assert.deepEqual([start.x, start.z, start.headingDeg, start.climbing], [10, -800, 0, true]);
  assert.ok(Math.abs(start.heightM - (CFG.HEIGHTS.AIRBORNE_M + CFG.FERRY.CLIMB_OUT_M * CFG.FERRY.CLIMB_GRADIENT)) < 1e-9);
  const arrival = arrivalAt(0, -9000, 3000);
  const lineUp = lineUpPose(arrival, CFG);
  assert.deepEqual([Math.round(lineUp.x), Math.round(lineUp.z), lineUp.headingDeg], [0, -6000 + CFG.FERRY.LINE_UP_MIN_M, 0]);
  assert.equal(Math.round(lineUpPose(arrival, CFG, 2000).z), -4000);
});

test('over the open sea: the shortest Dubins path to the line-up, nothing more, the same each time', () => {
  const ctx = createWayContext(createGroundGrid(sea, CFG.FERRY.GRID_M), CFG);
  const arrival = arrivalAt(6000, -9000, 3000);
  const start = { x: 0, z: 0, headingDeg: 0, heightM: 88, climbing: true };
  const way = directWay(ctx, start, arrival, true);
  assert.ok(way);
  assert.deepEqual(way.shape, { climb: 0, climbSide: way.shape.climbSide, outM: 0, descent: 0, descentSide: way.shape.descentSide, lineUpM: CFG.FERRY.LINE_UP_MIN_M });
  endsOnTheFinal(way, arrival);
  assert.deepEqual(way.route[0], { x: 0, z: 0 }, 'from the end of the climb-out');
  assert.ok(way.legHeightsM.slice(0, -1).every(h => h === CFG.FERRY.CRUISE_MIN_M), 'low over the sea');
  const straight = Math.hypot(arrival.join.x, arrival.join.z);
  assert.ok(way.lengthM >= straight && way.lengthM < straight + 2 * Math.PI * planRadiusM(CFG));
  assert.deepEqual(directWay(createWayContext(createGroundGrid(sea, CFG.FERRY.GRID_M), CFG), start, arrival, true), way);
});

test('a ridge straight ahead too high to climb over in time: whole turns over the sea first, then across', () => {
  // 500 m high across the way from z -5000 to -4400; the final far beyond it
  const ridge = (x, z) => (z < -4400 && z > -5000 ? 500 : -30);
  const ctx = createWayContext(createGroundGrid(ridge, CFG.FERRY.GRID_M), CFG);
  const arrival = arrivalAt(0, -20000, 3000);
  const way = directWay(ctx, { x: 0, z: 0, headingDeg: 0, heightM: 88, climbing: true }, arrival, true);
  assert.ok(way, 'a way across');
  assert.ok(way.shape.climb >= 1, JSON.stringify(way.shape));
  assert.equal(way.shape.outM, 0, 'straight on toward the ridge gains nothing');
  assert.ok(way.cruiseHeightM >= 500 + CFG.FERRY.CLEARANCE_M);
  endsOnTheFinal(way, arrival);
});

test('coming in high over the sea: a longer line-up to come down on; where that meets a hill, whole turns instead', () => {
  const arrival = arrivalAt(0, -12000, 3000);
  const lineUp = lineUpPose(arrival, CFG);
  // from abeam the line-up, 4 km east of it, heading the same way
  const abeam = { x: 4000, z: lineUp.z, headingDeg: 0, heightM: 750, climbing: false };
  const open = directWay(createWayContext(createGroundGrid(sea, CFG.FERRY.GRID_M), CFG), abeam, arrival, true);
  assert.ok(open);
  assert.ok(open.shape.lineUpM > CFG.FERRY.LINE_UP_MIN_M, JSON.stringify(open.shape));
  assert.equal(open.shape.descent, 0);
  endsOnTheFinal(open, arrival);
  // straight in along the centreline a longer line-up is no longer a way: down in whole turns
  const behind = { x: 0, z: 2000, headingDeg: 0, heightM: 900, climbing: false };
  const straight = directWay(createWayContext(createGroundGrid(sea, CFG.FERRY.GRID_M), CFG), behind, arrival, true);
  assert.ok(straight.shape.descent >= 1, JSON.stringify(straight.shape));
  assert.equal(straight.shape.lineUpM, CFG.FERRY.LINE_UP_MIN_M);
  endsOnTheFinal(straight, arrival);
  // a hill on the centreline from 2.5 km behind the line-up on: the longer line-up would meet it
  const hill = (x, z) => (Math.abs(x) < 400 && z > lineUp.z + 2500 && z < lineUp.z + 9000 ? 300 : -30);
  const side = { x: 6000, z: lineUp.z + 1500, headingDeg: 270, heightM: 900, climbing: false };
  const turned = directWay(createWayContext(createGroundGrid(hill, CFG.FERRY.GRID_M), CFG), side, arrival, true);
  assert.ok(turned);
  assert.ok(turned.shape.descent >= 1, JSON.stringify(turned.shape));
  endsOnTheFinal(turned, arrival);
});

test('a short hop whose final starts behind the climb-out: the way turns round over the water', () => {
  const ctx = createWayContext(createGroundGrid(sea, CFG.FERRY.GRID_M), CFG);
  // taken off northward; the landing 2 km on is northward too, its final starting behind the climb-out: round to it
  const arrival = arrivalAt(300, -2000, 1500);
  const start = climbOutStart({ out: { x: 0, z: -800 }, runway: { x: 0, z: 0, headingDeg: 0 } }, CFG);
  const way = directWay(ctx, start, arrival, true);
  assert.ok(way);
  endsOnTheFinal(way, arrival);
  assert.ok(way.lengthM > 2 * planRadiusM(CFG), 'round, not straight on: ' + way.lengthM);
});

/* ---- the whole flight ---- */

test('a ferry from the mooring: taxi, take off, climb out, the way, the final, and its arrival to the mooring there', () => {
  const plan = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'moored', waitS: 40 }, CFG);
  assert.equal(plan.kind, 'ferry');
  assert.equal(plan.place.onWater, true);
  const moor = mooringSpot(sea, west, CFG);
  assert.deepEqual([plan.place.x, plan.place.z], [moor.x, moor.z]);
  assert.equal(plan.waitS, 40);
  assert.equal(plan.route.length, plan.legHeightsM.length);
  assert.equal(plan.cruiseHeightM, Math.max(...plan.legHeightsM));
  const join = plan.route[plan.route.length - 1];
  const r = plan.arrival.runway;
  const finalM = distance2d(join.x, join.z, r.x, r.z);
  assert.ok(CFG.FERRY.FINALS_M.some(m => Math.abs(m - finalM) < 1e-6), 'a final of the lengths allowed: ' + finalM);
  assert.ok(Math.abs(offLineM(r.x, r.z, r.headingDeg, join.x, join.z)) < 1e-6, 'the final starts on the centreline');
  assert.equal(plan.arrival.kind, 'arrive');
  const far = mooringSpot(sea, east, CFG);
  assert.deepEqual(plan.arrival.taxi[plan.arrival.taxi.length - 1], { x: far.x, z: far.z });
});

test('a ferry placed in the cruise is on its way at that leg\'s height; one on the final is an arrival', () => {
  const full = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'moored', waitS: 0 }, CFG);
  const plan = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'air', fraction: 0.5 }, CFG);
  assert.equal(plan.place.onWater, false);
  assert.equal(plan.runway, null);
  assert.ok(plan.route.length <= full.route.length);
  assert.deepEqual(plan.route[plan.route.length - 1], full.route[full.route.length - 1]);
  const final = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'final' }, CFG);
  assert.equal(final.kind, 'arrive');
  assert.equal(final.place.onWater, false);
  assert.ok(Math.abs(final.place.y - final.cruiseHeightM - CFG.UNITS.FLOAT_DEPTH_M) < 1e-9);
  const round = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'air', x: 9000, z: 2000, headingDeg: 90, heightM: 200 }, CFG);
  assert.equal(round.kind, 'ferry', 'gone round: a way from where it is');
  assert.equal(round.place.onWater, false);
  assert.equal(planFerry({ heightAt: () => -1, wind: calm }, west, east, { kind: 'moored' }, CFG), null, 'no water to land on');
});

test('of the ways that fit, the shortest into the wind; downwind only when nothing else fits', () => {
  const a = Object.assign({}, west, { runwayHeadingDeg: 90, approachX: 150, approachZ: 0 });
  const b = Object.assign({}, east, { runwayHeadingDeg: 90, approachX: 7850, approachZ: 0 });
  const eastWind = { x: 5, z: 0 }; // blowing toward the east: take off and land west
  const plan = planFerry({ heightAt: sea, wind: eastWind }, a, b, { kind: 'moored', waitS: 0 }, CFG);
  assert.ok(Math.abs(angleDiffDeg(plan.runway.headingDeg, 270)) < 90, 'into the wind: ' + plan.runway.headingDeg);
  assert.ok(Math.abs(angleDiffDeg(plan.arrival.runway.headingDeg, 270)) < 90);
  const westWind = { x: -5, z: 0 };
  const other = planFerry({ heightAt: sea, wind: westWind }, a, b, { kind: 'moored', waitS: 0 }, CFG);
  assert.ok(Math.abs(angleDiffDeg(other.runway.headingDeg, 90)) < 90);
});

test('no way between clears the ground: no ferry at all, and no route for the company', () => {
  const wall = (x) => (x > 3500 && x < 4500 ? 1500 : -30);
  assert.equal(planFerry({ heightAt: wall, wind: calm }, west, east, { kind: 'moored', waitS: 12 }, CFG), null);
  assert.equal(planFerry({ heightAt: wall, wind: calm }, west, east, { kind: 'air', fraction: 0.4 }, CFG), null);
  assert.equal(createFerryPlanner(wall, CFG).route(west, east), null);
});

test('the company\'s route: the way flown in a calm, its length, the same each time it is asked', () => {
  const planner = createFerryPlanner(sea, CFG);
  const route = planner.route(west, east);
  assert.ok(route.km > 5 && route.km < 14, 'km ' + route.km);
  assert.ok(route.path.length >= 2);
  const full = planner.plan(west, east, { kind: 'moored', waitS: 0 }, calm);
  assert.deepEqual(route.path, full.route.map(p => ({ x: p.x, z: p.z })));
  assert.deepEqual(planner.route(west, east), route);
});

test('a plan does not depend on what its planner planned before (the pieces it keeps are the same ground)', () => {
  const start = { kind: 'moored', waitS: 0 };
  const fresh = createFerryPlanner(island, CFG).plan(west, east, start, calm);
  assert.ok(fresh, 'a ferry round the island');
  const used = createFerryPlanner(island, CFG);
  used.plan(east, west, start, calm);
  used.plan(west, east, start, { x: 6, z: 0 });
  used.plan(west, east, start, { x: 0, z: -6 });
  assert.deepEqual(used.plan(west, east, start, calm), fresh, 'the same plan, whatever came before');
  assert.deepEqual(used.route(west, east).path, fresh.route.map(p => ({ x: p.x, z: p.z })));
});

test('the flight from where a run is, cut from the whole ferry: the same as planned from there', () => {
  const planner = createFerryPlanner(island, CFG);
  const full = planner.plan(west, east, { kind: 'moored', waitS: 0 }, calm);
  for (const start of [{ kind: 'moored', waitS: 35 }, { kind: 'air', fraction: 0.3 }, { kind: 'air', fraction: 0.8 }, { kind: 'final' }]) {
    assert.deepEqual(ferryFrom(full, start, CFG), planner.plan(west, east, start, calm), JSON.stringify(start));
  }
  assert.equal(full.waitS, 0, 'the whole ferry is left as it was');
  assert.deepEqual(JSON.parse(JSON.stringify(full)), full, 'a plain value: it crosses from the worker as it is');
});

/* ---- the pilot flies it ---- */

function flight(over) {
  return Object.assign(createFlight(), { onWater: false, heightM: 300, kt: 95, iasMs: 49, gsMs: 49 }, over);
}

test('the pilot flies a ferry: moored, taxi, line up, take off, climb, cruise along the way, down on the last leg, the final', () => {
  const plan = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'moored', waitS: 5 }, CFG);
  const p = createPilot(plan);
  const t = createTargets();
  assert.equal(p.phase, 'moored');
  stepPlan(p, flight({ x: plan.place.x, z: plan.place.z, onWater: true, heightM: 0 }), 3, CFG, t);
  assert.equal(t.engine, false, 'waiting with the engine off');
  stepPlan(p, flight({ x: plan.place.x, z: plan.place.z, onWater: true, heightM: 0 }), 10, CFG, t);
  assert.equal(p.phase, 'taxi');
  p.phase = 'climb';
  p.wp = 0;
  stepPlan(p, flight({ x: plan.route[0].x, z: plan.route[0].z + 2000, heightM: plan.legHeightsM[0] }), 0.1, CFG, t);
  assert.equal(p.phase, 'cruise');
  // at each point it is past it (and past the next ones within its turn's lead: the arcs' points are close)
  for (let i = 0; i < plan.route.length - 1; i++) {
    if (p.wp > i) continue;
    stepPlan(p, flight({ x: plan.route[i].x, z: plan.route[i].z, heightM: plan.legHeightsM[i] }), 0.1, CFG, t);
    assert.ok(p.wp >= i + 1, 'past point ' + i);
  }
  const last = plan.route[plan.route.length - 2] || plan.route[0];
  for (let k = 0; k < 2; k++) stepPlan(p, flight({ x: last.x, z: last.z, heightM: plan.arrival.cruiseHeightM }), 0.1, CFG, t);
  assert.equal(p.phase, 'cruise');
  assert.equal(t.heightM, plan.arrival.cruiseHeightM, 'on the last leg: to the start of the glide path');
  const join = plan.route[plan.route.length - 1];
  stepPlan(p, flight({ x: join.x, z: join.z, heightM: plan.arrival.cruiseHeightM, trackDeg: plan.arrival.runway.headingDeg }), 0.1, CFG, t);
  assert.equal(p.phase, 'final');
  assert.equal(p.plan.kind, 'arrive');
  assert.equal(t.vertical, 'path');
});

test('after the landing the ferry taxis to the mooring and stays there with the engine off', () => {
  const plan = planFerry({ heightAt: sea, wind: calm }, west, east, { kind: 'final' }, CFG);
  const p = createPilot(plan);
  p.phase = 'taxi';
  const t = createTargets();
  const moor = plan.taxi[plan.taxi.length - 1];
  p.taxiIndex = plan.taxi.length - 1;
  stepPlan(p, flight({ x: moor.x, z: moor.z, onWater: true, heightM: 0, gsMs: 0.5 }), 0.1, CFG, t);
  assert.equal(p.phase, 'moored');
  stepPlan(p, flight({ x: moor.x, z: moor.z, onWater: true, heightM: 0 }), 100, CFG, t);
  assert.equal(p.phase, 'moored');
  assert.equal(t.engine, false);
});

test('a ferry turns early into its next leg, and a point it turned inside of is passed once it is abeam', () => {
  assert.equal(turnLeadM(0, 0, CFG), CFG.PLAN.LEAD_MIN_M);
  assert.ok(Math.abs(turnLeadM(0, 90, CFG) - Math.min(CFG.PLAN.WAYPOINT_M, CFG.PLAN.TURN_RADIUS_M)) < 1e-9);
  const plan = { kind: 'ferry', route: [{ x: 0, z: 0 }, { x: 0, z: -2000 }, { x: 2000, z: -2000 }] };
  assert.equal(pointPassed(plan, 1, 0, -500, 0, CFG), false, 'still on the way to it');
  assert.equal(pointPassed(plan, 1, 0, -1700, 0, CFG), true, 'within the lead of the turn');
  assert.equal(pointPassed(plan, 1, 900, -2100, 90, CFG), true, 'turned inside it, now beyond: passed');
  assert.equal(pointPassed({ kind: 'pass', route: plan.route }, 1, 900, -2100, 90, CFG), false, 'any other plan: only within reach');
});

test('a ferry on its way looks for the ground only as far as its leg goes', () => {
  const ridge = (x, z) => (z < -3000 && z > -3400 ? 800 : -30);
  assert.equal(legEscapeDeg(ridge, 0, 0, 0, 0, 300, CFG.TERRAIN, null, 2000), null, 'the leg turns before the ridge');
  assert.equal(legEscapeDeg(ridge, 0, -2600, 0, 0, 300, CFG.TERRAIN, null, 2000) != null, true, 'the ridge on the leg, close: away');
});
