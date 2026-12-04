import test from 'node:test';
import assert from 'node:assert/strict';
import { KT_PER_MS, LEVEL_CHALLENGING, LEVEL_EASY } from '../../js/features/wind/config.js';
import { calmConditions, overrideConditions, rollConditions, seededRandom } from '../../js/features/wind/conditions-model.js';
import { createWindField } from '../../js/features/wind/wind-field-model.js';

const STEP_S = 1 / 120;

function fieldWith(conditions, startS = 0) {
  const field = createWindField();
  field.setConditions(conditions, startS);
  return field;
}

function speedKt(v) {
  return Math.hypot(v.x, v.z) * KT_PER_MS;
}

/** Samples a moored aircraft for `seconds` and returns the speeds in knots. */
function mooredSpeeds(field, seconds) {
  const out = { x: 0, y: 0, z: 0 };
  const speeds = [];
  for (let step = 0; step < seconds * 120; step += 6) {
    field.sample(40, 2, -70, step * STEP_S, out);
    speeds.push(speedKt(out));
  }
  return speeds;
}

test('a new field and calm conditions are exactly still air', () => {
  const out = { x: 9, y: 9, z: 9 };
  assert.deepEqual(createWindField().sample(1, 2, 3, 4, out), { x: 0, y: 0, z: 0 });
  assert.deepEqual(fieldWith(calmConditions()).sample(1, 2, 3, 4, out), { x: 0, y: 0, z: 0 });
  assert.deepEqual(fieldWith(calmConditions()).report(10), { speedKt: 0, fromDeg: 0, gustKt: 0, calm: true });
});

test('a steady wind from the west blows toward +x, from the north toward +z', () => {
  const out = { x: 0, y: 0, z: 0 };
  fieldWith(overrideConditions({ speedKt: 10 * KT_PER_MS, fromDeg: 270 })).sample(0, 0, 0, 5, out);
  assert.ok(Math.abs(out.x - 10) < 1e-9 && Math.abs(out.z) < 1e-9 && out.y === 0, JSON.stringify(out));
  fieldWith(overrideConditions({ speedKt: 10 * KT_PER_MS, fromDeg: 0 })).sample(0, 0, 0, 5, out);
  assert.ok(Math.abs(out.z - 10) < 1e-9 && Math.abs(out.x) < 1e-9, JSON.stringify(out));
});

test('sample writes into out, returns it and allocates nothing else', () => {
  const field = fieldWith(rollConditions(LEVEL_CHALLENGING, seededRandom(5)));
  const out = { x: 0, y: 0, z: 0 };
  assert.equal(field.sample(1, 2, 3, 4, out), out);
  assert.deepEqual(Object.keys(out), ['x', 'y', 'z']);
});

test('the same conditions give the same wind; it is a function of place and time only', () => {
  const conditions = rollConditions(LEVEL_CHALLENGING, seededRandom(77));
  const a = fieldWith(conditions);
  const b = fieldWith(conditions);
  const outA = { x: 0, y: 0, z: 0 };
  const outB = { x: 0, y: 0, z: 0 };
  b.sample(500, 0, 500, 3, outB); // an unrelated call in between changes nothing
  for (let t = 0; t < 30; t += 1.3) {
    assert.deepEqual(a.sample(10 * t, 5, -4 * t, t, outA), b.sample(10 * t, 5, -4 * t, t, outB));
  }
});

test('gusts stay between the lull and the gust speed, around the mean', () => {
  const conditions = overrideConditions({ speedKt: 14, fromDeg: 200, gustKt: 20 }, 9);
  const speeds = mooredSpeeds(fieldWith(conditions), 600);
  const mean = speeds.reduce((sum, v) => sum + v, 0) / speeds.length;
  assert.ok(Math.min(...speeds) >= 8 - 1e-9 && Math.max(...speeds) <= 20 + 1e-9);
  assert.ok(Math.abs(mean - 14) < 1, `mean ${mean} kt`);
  assert.ok(Math.max(...speeds) > 17 && Math.min(...speeds) < 11, 'gusts and lulls are felt');
});

test('gusts swing the direction a little, more on a gustier day', () => {
  const spread = gustKt => {
    const field = fieldWith(overrideConditions({ speedKt: 14, fromDeg: 270, gustKt }, 9));
    const out = { x: 0, y: 0, z: 0 };
    let widest = 0;
    for (let t = 0; t < 300; t += 0.25) {
      field.sample(0, 0, 0, t, out);
      widest = Math.max(widest, Math.abs(Math.atan2(out.z, out.x)) * 180 / Math.PI);
    }
    return widest;
  };
  assert.ok(spread(14) < 1e-9, 'a steady wind does not swing');
  assert.ok(spread(16) > 1 && spread(16) < spread(20));
  assert.ok(spread(20) < 20, `swing ${spread(20)} degrees`);
});

test('the wind never changes abruptly from one physics step to the next', () => {
  const field = fieldWith(rollConditions(LEVEL_CHALLENGING, seededRandom(8)));
  const out = { x: 0, y: 0, z: 0 };
  let previous = { ...field.sample(0, 0, 0, 0, out) };
  let largest = 0;
  for (let step = 1; step < 120 * 120; step++) {
    field.sample(step * 0.4, 0, 0, step * STEP_S, out); // flying east at 48 m/s
    largest = Math.max(largest, Math.hypot(out.x - previous.x, out.z - previous.z));
    previous = { ...out };
  }
  assert.ok(largest < 0.15, `largest change in one step ${largest} m/s`);
});

test('the mean starts exactly as rolled and then wanders within the band of the day', () => {
  const conditions = { band: 'moderate', speedKt: 12, fromDeg: 90, gustKt: 12, shiftDeg: 18, speedDriftFraction: 0.15, seed: 4 };
  const field = fieldWith(conditions, 100);
  const start = field.report(100);
  assert.ok(Math.abs(start.speedKt - 12) < 1e-9 && Math.abs(start.fromDeg - 90) < 1e-9);
  let widestShift = 0;
  let widestSpeed = 0;
  for (let t = 100; t < 100 + 3600; t += 10) {
    const now = field.report(t);
    widestShift = Math.max(widestShift, Math.abs(now.fromDeg - 90));
    widestSpeed = Math.max(widestSpeed, Math.abs(now.speedKt - 12));
  }
  assert.ok(widestShift > 5 && widestShift <= 18 + 1e-9, `shifted ${widestShift} degrees`);
  assert.ok(widestSpeed > 0.5 && widestSpeed <= 12 * 0.15 + 1e-9, `speed wandered ${widestSpeed} kt`);
  const tenSecondsOn = field.report(110);
  assert.ok(Math.abs(tenSecondsOn.fromDeg - 90) < 2, 'the drift is slow');
});

test('Easy flights stay light: under 10 kt even in the gusts, over a long flight', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const speeds = mooredSpeeds(fieldWith(rollConditions(LEVEL_EASY, seededRandom(seed))), 900);
    assert.ok(Math.max(...speeds) < 10, `seed ${seed}: ${Math.max(...speeds)} kt`);
  }
});

test('report gives the mean wind in knots with the gust speed above it', () => {
  const report = fieldWith(overrideConditions({ speedKt: 15, fromDeg: 315, gustKt: 22 })).report(50);
  assert.ok(Math.abs(report.speedKt - 15) < 1e-9);
  assert.ok(Math.abs(report.fromDeg - 315) < 1e-9);
  assert.ok(Math.abs(report.gustKt - 22) < 1e-9);
  assert.equal(report.calm, false);
  assert.equal(fieldWith(overrideConditions({ speedKt: 1, fromDeg: 0 })).report(0).calm, true);
});
