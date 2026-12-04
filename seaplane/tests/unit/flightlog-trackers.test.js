import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNCE_MIN_AIR_S, GO_AROUND_S, SETTLE_S } from '../../js/features/flightlog/config.js';
import { createFlightTracker } from '../../js/features/flightlog/flight-tracker-model.js';
import { createLandingTracker, touchdownFacts } from '../../js/features/flightlog/landing-tracker-model.js';

const D2R = Math.PI / 180;
const STEP_S = 1 / 60;

function touch(overrides) {
  return { x: 5, z: 6, vs: -1, ias: 28, gs: 28, time: 12, pitch: 5 * D2R, bank: 0, ...overrides };
}

const still = { velX: 0, velZ: -28, headingDeg: 0, windX: 0, windZ: 0 };

test('touchdown facts in pilot units', () => {
  const facts = touchdownFacts(touch(), still);
  assert.ok(Math.abs(facts.sinkFpm - 196.85) < 1e-9);
  assert.ok(Math.abs(facts.pitchDeg - 5) < 1e-9);
  assert.ok(Math.abs(facts.speedKt - 28 * 1.944) < 1e-9);
  assert.equal(facts.driftKt, 0);
  assert.equal(facts.crosswindKt, 0);
  assert.equal(touchdownFacts(touch({ vs: 0.5 }), still).sinkFpm, 0, 'climbing is no sink');
});

test('drift and crosswind are measured across the heading', () => {
  // heading north; moving east at 2 m/s is a drift to the right; air moving east is wind from the left
  const facts = touchdownFacts(touch(), { velX: 2, velZ: -28, headingDeg: 0, windX: 5, windZ: 0 });
  assert.ok(Math.abs(facts.driftKt - 2 * 1.944) < 1e-9);
  assert.ok(Math.abs(facts.crosswindKt - 5 * 1.944) < 1e-9);
  const east = touchdownFacts(touch(), { velX: 28, velZ: 0, headingDeg: 90, windX: 0, windZ: 3 });
  assert.ok(Math.abs(east.driftKt) < 1e-9);
  assert.ok(Math.abs(east.crosswindKt - 3 * 1.944) < 1e-9, 'heading east, air moving south: from the left');
});

function run(tracker, seconds, onWater, vs) {
  let outcome = null;
  for (let t = 0; t < seconds && !outcome; t += STEP_S) outcome = tracker.update(STEP_S, onWater, vs);
  return outcome;
}

test('a landing settles after SETTLE_S on the water', () => {
  const tracker = createLandingTracker();
  assert.equal(tracker.update(STEP_S, true, 0), null, 'idle until a touchdown');
  tracker.begin(touchdownFacts(touch(), still));
  assert.equal(tracker.isActive(), true);
  assert.equal(run(tracker, SETTLE_S - 0.1, true, 0), null);
  assert.equal(run(tracker, 0.2, true, 0), 'settled');
  const facts = tracker.finish('settled');
  assert.equal(facts.bounces, 0);
  assert.equal(tracker.isActive(), false);
  assert.equal(tracker.finish('settled'), null);
});

test('a bounce is counted and a harder second contact raises the sink rate', () => {
  const tracker = createLandingTracker();
  tracker.begin(touchdownFacts(touch(), still));
  run(tracker, 0.2, true, 0);
  assert.equal(run(tracker, BOUNCE_MIN_AIR_S - 0.1, false, -1), null);
  run(tracker, 0.5, false, -3); // in the air long enough to count, coming down at 3 m/s
  run(tracker, SETTLE_S + 0.1, true, 0);
  const facts = tracker.finish('settled');
  assert.equal(facts.bounces, 1);
  assert.ok(Math.abs(facts.sinkFpm - 3 * 196.85) < 1e-6);
});

test('a short skip off a wave is no bounce', () => {
  const tracker = createLandingTracker();
  tracker.begin(touchdownFacts(touch(), still));
  run(tracker, BOUNCE_MIN_AIR_S / 2, false, 0);
  run(tracker, SETTLE_S + 0.1, true, 0);
  assert.equal(tracker.finish('settled').bounces, 0);
});

test('flying off again is a touch-and-go, not a bounce; a crash keeps its reason', () => {
  const tracker = createLandingTracker();
  tracker.begin(touchdownFacts(touch(), still));
  run(tracker, 1, true, 0);
  assert.equal(run(tracker, GO_AROUND_S + 1, false, 2), 'gone');
  const gone = tracker.finish('gone');
  assert.equal(gone.touchAndGo, true);
  assert.equal(gone.bounces, 0);
  tracker.begin(touchdownFacts(touch(), still));
  const crashed = tracker.finish('crashed', 'Dug in');
  assert.equal(crashed.crashed, true);
  assert.equal(crashed.crashReason, 'Dug in');
  tracker.begin(touchdownFacts(touch(), still));
  tracker.cancel();
  assert.equal(tracker.isActive(), false);
});

test('a flight measures time aloft, distance over the ground and the highest point', () => {
  const flight = createFlightTracker();
  assert.equal(flight.finish('landed'), null, 'no flight on');
  flight.sample(1, 100, 100, 500); // ignored while no flight is on
  flight.start(0, 0, 1.5);
  flight.sample(1, 30, 40, 200);
  flight.sample(1, 30, 140, 350);
  flight.sample(1, 30, 140, 300);
  assert.equal(flight.isActive(), true);
  assert.deepEqual(flight.finish('landed'), { durationS: 4.5, distanceM: 150, maxAltFt: 350, outcome: 'landed' });
  assert.equal(flight.isActive(), false);
});
