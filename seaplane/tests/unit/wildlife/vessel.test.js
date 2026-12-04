// Boats steering along their routes, drifting boats, and the ferry shuttle.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approach, createBoat, createFerry, routeLength, stepBoat, stepFerry, travelHeading, wrapAngle,
} from '../../../js/features/wildlife/vessel-model.js';
import { distanceToSegment } from '../../../js/features/wildlife/placement-model.js';
import { BOAT, FERRY } from '../../../js/features/wildlife/config.js';

const DT = 1 / 60;
const EAST = Math.PI / 2;

function boatSpec(overrides = {}) {
  return {
    id: 'boat:test', kind: 'boat', x: 0, z: 0, route: [0, 0, 400, 0, 400, -300], cruiseMps: 3.5, phase: 0, variant: 2,
    gulls: false, seed: 1, ...overrides,
  };
}

function ferrySpec(overrides = {}) {
  const route = { ax: 0, az: 0, bx: 2000, bz: 0, ux: 1, uz: 0, lengthM: 2000, bearingRad: EAST };
  return { id: 'ferry:test', kind: 'ferry', x: 1000, z: 0, route, phase: 0, ...overrides };
}

function run(seconds, step) {
  for (let t = 0; t < seconds; t += DT) step(t);
}

test('angle and speed helpers', () => {
  assert.ok(Math.abs(wrapAngle(3 * Math.PI) - Math.PI) < 1e-12);
  assert.ok(Math.abs(wrapAngle(-Math.PI / 2 - 2 * Math.PI) + Math.PI / 2) < 1e-12);
  assert.equal(approach(1, 5, 2), 3);
  assert.equal(approach(4.5, 5, 2), 5);
  assert.equal(approach(5, 0, 1.5), 3.5);
  assert.equal(routeLength([0, 0, 400, 0, 400, -300]), 700);
});

test('a boat starts on its route where the clock says, heading along the leg', () => {
  const atStart = createBoat(boatSpec(), 0);
  assert.deepEqual([atStart.x, atStart.z], [0, 0]);
  assert.ok(Math.abs(atStart.heading - EAST) < 1e-9, 'heading east along the first leg');
  const later = createBoat(boatSpec(), 100); // 350 m along
  assert.ok(Math.abs(later.x - 350) < 1e-9 && later.z === 0);
  const secondLeg = createBoat(boatSpec(), 500 / 3.5);
  assert.ok(Math.abs(secondLeg.x - 400) < 1e-9 && Math.abs(secondLeg.z + 100) < 1e-9);
  assert.ok(Math.abs(secondLeg.heading) < 1e-9, 'heading north on the second leg');
  const returning = createBoat(boatSpec(), 800 / 3.5); // 100 m into the way back
  assert.ok(Math.abs(returning.x - 400) < 1e-9 && Math.abs(returning.z + 200) < 1e-9);
  assert.ok(Math.abs(Math.abs(returning.heading) - Math.PI) < 1e-9, 'heading south on the way back');
  assert.equal(returning.legDir, -1);
});

test('the same clock and phase always give the same boat', () => {
  const a = createBoat(boatSpec({ phase: 0.37 }), 1234.5);
  const b = createBoat(boatSpec({ phase: 0.37 }), 1234.5);
  assert.deepEqual([a.x, a.z, a.heading, a.target, a.legDir], [b.x, b.z, b.heading, b.target, b.legDir]);
});

test('a boat follows its route there and back, staying close to it and within its turn rate', () => {
  const spec = boatSpec();
  const boat = createBoat(spec, 0);
  const reached = new Set();
  let worstOffRoute = 0;
  let worstTurn = 0;
  let previousHeading = boat.heading;
  run(520, t => {
    stepBoat(boat, DT, t, false);
    worstTurn = Math.max(worstTurn, Math.abs(wrapAngle(boat.heading - previousHeading)) / DT);
    previousHeading = boat.heading;
    const offRoute = Math.min(
      distanceToSegment(boat.x, boat.z, 0, 0, 400, 0),
      distanceToSegment(boat.x, boat.z, 400, 0, 400, -300),
    );
    worstOffRoute = Math.max(worstOffRoute, offRoute);
    for (let i = 0; i < 3; i++) {
      if (Math.hypot(boat.x - spec.route[2 * i], boat.z - spec.route[2 * i + 1]) < BOAT.arriveM + 1) reached.add(i);
    }
    assert.ok(boat.speed <= spec.cruiseMps + 1e-9);
  });
  assert.deepEqual([...reached].sort(), [0, 1, 2], 'went to the far end and came back to the start');
  assert.ok(worstOffRoute < 2 * BOAT.arriveM + 2 * (spec.cruiseMps / BOAT.turnRateRadps), `off route by ${worstOffRoute.toFixed(1)} m`);
  assert.ok(worstTurn <= BOAT.turnRateRadps + 1e-6, `turn rate ${worstTurn}`);
});

test('a boat that must give way slows to a stop and moves on afterwards', () => {
  const boat = createBoat(boatSpec(), 0);
  run(4, t => stepBoat(boat, DT, t, true));
  assert.equal(boat.speed, 0);
  assert.equal(boat.givingWay, true);
  const stoppedAt = boat.x;
  assert.ok(stoppedAt < 3.5 * 3.5 / (2 * BOAT.brakeMps2) + 1, `stopped within its braking distance: ${stoppedAt}`);
  run(12, t => stepBoat(boat, DT, t, false));
  assert.equal(boat.givingWay, false);
  assert.ok(boat.x > stoppedAt + 10 && boat.speed > 3);
});

test('a boat without a route drifts: it stays put and swings slowly', () => {
  const boat = createBoat(boatSpec({ route: null, phase: 0.25 }), 0);
  const headings = [];
  run(BOAT.driftSwingPeriodS, t => {
    stepBoat(boat, DT, t, false);
    headings.push(boat.heading);
  });
  assert.deepEqual([boat.x, boat.z, boat.speed], [0, 0, 0]);
  const swing = Math.max(...headings) - Math.min(...headings);
  assert.ok(swing > BOAT.driftSwingRad && swing <= 2 * BOAT.driftSwingRad + 1e-9, `swing ${swing}`);
});

test('a ferry starts where the clock says: crossing, alongside, coming back', () => {
  const crossingS = 2000 / FERRY.cruiseMps;
  const out = createFerry(ferrySpec(), 100);
  assert.ok(Math.abs(out.along - 100 * FERRY.cruiseMps) < 1e-9);
  assert.equal(out.dir, 1);
  assert.equal(out.x, out.along);
  const berthed = createFerry(ferrySpec(), crossingS + 10);
  assert.deepEqual([berthed.along, berthed.dir, berthed.speed], [2000, -1, 0]);
  assert.ok(Math.abs(berthed.dwellS - (FERRY.dwellS - 10)) < 1e-9);
  const back = createFerry(ferrySpec(), crossingS + FERRY.dwellS + 50);
  assert.equal(back.dir, -1);
  assert.ok(Math.abs(back.along - (2000 - 50 * FERRY.cruiseMps)) < 1e-9);
  const home = createFerry(ferrySpec(), 2 * crossingS + FERRY.dwellS + 5);
  assert.deepEqual([home.along, home.dir, home.speed], [0, 1, 0]);
  assert.equal(out.heading, EAST, 'the hull keeps the heading of the route');
});

test('a ferry shuttles between its terminals without leaving the route, waiting at each end', () => {
  const ferry = createFerry(ferrySpec(), 0);
  let berths = 0;
  let wasWaiting = false;
  let maxSpeed = 0;
  run(900, () => {
    stepFerry(ferry, DT, false);
    assert.ok(ferry.along >= 0 && ferry.along <= 2000, `on the route: ${ferry.along}`);
    assert.equal(ferry.z, 0);
    const waiting = ferry.dwellS > 0;
    if (waiting && !wasWaiting) berths++;
    wasWaiting = waiting;
    maxSpeed = Math.max(maxSpeed, ferry.speed);
  });
  assert.ok(berths >= 2, `berthed at both ends: ${berths}`);
  assert.ok(maxSpeed <= FERRY.cruiseMps + 1e-9 && maxSpeed > FERRY.cruiseMps - 0.01);
});

test('a ferry arrives slowly and reports the direction it travels in', () => {
  const ferry = createFerry(ferrySpec(), 0);
  let speedAtBerth = Infinity;
  run(400, () => {
    const before = ferry.speed;
    stepFerry(ferry, DT, false);
    if (ferry.dwellS === FERRY.dwellS) speedAtBerth = Math.min(speedAtBerth, before);
  });
  assert.ok(speedAtBerth <= FERRY.creepMps * 1.5, `speed on arrival: ${speedAtBerth}`);
  assert.equal(ferry.dir, -1);
  assert.ok(Math.abs(wrapAngle(travelHeading(ferry) - (EAST + Math.PI))) < 1e-9, 'coming back it travels west');
  assert.equal(ferry.heading, EAST);
});

test('a ferry that must give way stops within its braking distance and does not berth early', () => {
  const ferry = createFerry(ferrySpec(), 60);
  const from = ferry.along;
  run(40, () => stepFerry(ferry, DT, true));
  assert.equal(ferry.speed, 0);
  const brakingM = FERRY.cruiseMps ** 2 / (2 * FERRY.brakeMps2);
  assert.ok(ferry.along - from <= brakingM + 1, `stopped after ${ferry.along - from} m`);
  assert.equal(ferry.dwellS, 0);
  run(60, () => stepFerry(ferry, DT, false));
  assert.ok(ferry.speed > 3, 'under way again');
});
