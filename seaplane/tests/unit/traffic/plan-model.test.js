// The flight plan's phases: what each wants, and when it moves on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPilot, createTargets, stepPlan } from '../../../js/features/traffic/plan-model.js';
import { createFlight } from '../../../js/features/traffic/flight-model.js';
import * as CFG from '../../../js/features/traffic/config.js';

function flight(over) {
  return Object.assign(createFlight(), { onWater: false, heightM: 300, kt: 95, iasMs: 49, gsMs: 49 }, over);
}

const runway = { x: 0, z: 0, headingDeg: 0 };
const arrival = {
  kind: 'arrive', place: { x: 0, y: 270, z: 3400, headingDeg: 0, onWater: false }, runway,
  taxi: [{ x: 0, z: -300 }, { x: 40, z: -320 }], berthHeadingDeg: 90, cruiseHeightM: 268,
};
const departure = {
  kind: 'depart', place: { x: 40, y: 0, z: -320, headingDeg: 90, onWater: true }, runway, taxi: [{ x: 0, z: -300 }],
  route: [{ x: 0, z: -4000 }, { x: 0, z: -9000 }], cruiseHeightM: 400, waitS: 5,
};

test('a pass cruises toward its waypoints at its height and is done at the last', () => {
  const p = createPilot({ kind: 'pass', place: {}, route: [{ x: 0, z: -2000 }, { x: 2000, z: -2000 }], cruiseHeightM: 300 });
  assert.equal(p.phase, 'cruise');
  const t = stepPlan(p, flight({ x: 0, z: 0 }), 0.1, CFG, createTargets());
  assert.equal(t.vertical, 'path');
  assert.equal(t.heightM, 300);
  assert.ok(Math.abs(t.headingDeg) < 1e-6 || Math.abs(t.headingDeg - 360) < 1e-6);
  stepPlan(p, flight({ x: 0, z: -1800 }), 0.1, CFG, t);
  assert.equal(p.wp, 1);
  stepPlan(p, flight({ x: 1900, z: -2000 }), 0.1, CFG, t);
  assert.equal(p.done, true);
});

test('an arrival: on final the glide path; low over the touchdown the flare; on the water the rollout, then taxi', () => {
  const p = createPilot(arrival);
  assert.equal(p.phase, 'final');
  const t = createTargets();
  stepPlan(p, flight({ x: 0, z: 2000, heightM: 157 }), 0.1, CFG, t);
  assert.ok(Math.abs(t.heightM - 2000 * Math.tan(CFG.APPROACH.GLIDE_DEG * Math.PI / 180)) < 1e-6);
  assert.ok(t.vsRefMs < 0);
  stepPlan(p, flight({ x: 0, z: 50, heightM: 4, kt: 62 }), 0.1, CFG, t);
  assert.equal(p.phase, 'flare');
  stepPlan(p, flight({ x: 0, z: 0, heightM: 0, onWater: true, waterS: 1 }), 0.1, CFG, t);
  assert.equal(p.phase, 'rollout');
  stepPlan(p, flight({ x: 0, z: -100, heightM: 0, onWater: true, gsMs: 3 }), 0.1, CFG, t);
  assert.equal(p.phase, 'taxi');
});

test('the player in the way on final: a go-around, climbing on as a pass', () => {
  const p = createPilot(arrival);
  stepPlan(p, flight({ x: 0, z: 1500, heightM: 118 }), 0.1, CFG, createTargets(), true);
  assert.equal(p.phase, 'climb');
  assert.equal(p.wentAround, true);
  assert.equal(p.plan.kind, 'pass');
  assert.ok(p.plan.cruiseHeightM >= CFG.HEIGHTS.GO_AROUND_M);
});

test('taxiing to the berth it slows near the end and moors; held, it stops', () => {
  const p = createPilot(arrival);
  p.phase = 'taxi';
  const t = createTargets();
  const water = over => flight(Object.assign({ onWater: true, heightM: 0, gsMs: 3 }, over));
  stepPlan(p, water({ x: 0, z: -200 }), 0.1, CFG, t);
  assert.equal(t.taxiMs, CFG.SPEEDS.TAXI_MS);
  stepPlan(p, water({ x: 0, z: -300 }), 0.1, CFG, t);
  assert.equal(p.taxiIndex, 1);
  stepPlan(p, water({ x: 20, z: -310 }), 0.1, CFG, t);
  assert.equal(t.taxiMs, CFG.SPEEDS.TAXI_SLOW_MS);
  stepPlan(p, water({ x: 20, z: -310 }), 0.1, CFG, t, false, true);
  assert.equal(t.taxiMs, 0, 'held');
  stepPlan(p, water({ x: 38, z: -320 }), 0.1, CFG, t);
  assert.equal(p.phase, 'moored');
});

test('a departure waits at the berth, starts the engine, taxis, lines up and takes off', () => {
  const p = createPilot(departure);
  assert.equal(p.phase, 'moored');
  const t = createTargets();
  const water = over => flight(Object.assign({ onWater: true, heightM: 0, gsMs: 0, kt: 0 }, over));
  stepPlan(p, water({ x: 40, z: -320 }), 1, CFG, t);
  assert.equal(t.engine, false);
  stepPlan(p, water({ x: 40, z: -320 }), departure.waitS, CFG, t);
  assert.equal(t.engine, true);
  stepPlan(p, water({ x: 40, z: -320 }), CFG.PLAN.ENGINE_WARM_S, CFG, t);
  assert.equal(p.phase, 'taxi');
  stepPlan(p, water({ x: 2, z: -300 }), 0.1, CFG, t);
  assert.equal(p.phase, 'lineup');
  stepPlan(p, water({ x: 2, z: -300, headingDeg: 2 }), 0.1, CFG, t);
  assert.equal(p.phase, 'takeoff');
  stepPlan(p, water({ x: 0, z: -600, kt: 40 }), 0.1, CFG, t);
  assert.equal(t.throttle == null ? t.power : t.power, 1);
  assert.equal(t.vertical, 'water');
  stepPlan(p, flight({ x: 0, z: -900, heightM: CFG.HEIGHTS.AIRBORNE_M + 1, kt: 65 }), 0.1, CFG, t);
  assert.equal(p.phase, 'climb');
});
