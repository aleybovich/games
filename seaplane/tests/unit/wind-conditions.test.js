import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM_BELOW_KT, LEVEL_BANDS, LEVEL_CHALLENGING, LEVEL_EASY } from '../../js/features/wind/config.js';
import {
  calmConditions, forecastOf, normalizeDeg, overrideConditions, pickBand, rollConditions, seededRandom,
} from '../../js/features/wind/conditions-model.js';

const FLIGHTS = 4000;

function rollMany(level, seed) {
  const rand = seededRandom(seed);
  const flights = [];
  for (let i = 0; i < FLIGHTS; i++) flights.push(rollConditions(level, rand));
  return flights;
}

function share(flights, predicate) {
  return flights.filter(predicate).length / flights.length;
}

test('the weights of every level add up to one and the bands do not overlap', () => {
  for (const bands of Object.values(LEVEL_BANDS)) {
    const total = bands.reduce((sum, band) => sum + band.weight, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, `weights add up to ${total}`);
    for (let i = 1; i < bands.length; i++) assert.ok(bands[i].minKt >= bands[i - 1].maxKt);
  }
});

test('pickBand follows the weights and never falls off the end', () => {
  const bands = LEVEL_BANDS[LEVEL_CHALLENGING];
  assert.equal(pickBand(bands, 0).name, 'calm');
  assert.equal(pickBand(bands, 0.19).name, 'calm');
  assert.equal(pickBand(bands, 0.21).name, 'light');
  assert.equal(pickBand(bands, 0.5).name, 'moderate');
  assert.equal(pickBand(bands, 0.9).name, 'strong');
  assert.equal(pickBand(bands, 1).name, 'strong');
});

test('the same seed gives the same conditions, another seed gives others', () => {
  const a = rollConditions(LEVEL_CHALLENGING, seededRandom(42));
  const b = rollConditions(LEVEL_CHALLENGING, seededRandom(42));
  const c = rollConditions(LEVEL_CHALLENGING, seededRandom(43));
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('Easy is light and steady: 0 to 8 kt with small gusts and small shifts', () => {
  const flights = rollMany(LEVEL_EASY, 1);
  for (const flight of flights) {
    assert.ok(flight.speedKt >= 0 && flight.speedKt <= 8, `speed ${flight.speedKt}`);
    assert.ok(flight.gustKt >= flight.speedKt && flight.gustKt - flight.speedKt <= 1.5, `gust ${flight.gustKt}`);
    assert.ok(flight.shiftDeg <= 10);
    assert.ok(flight.fromDeg >= 0 && flight.fromDeg < 360);
  }
});

test('Challenging is a wider range: calm, light, moderate and strong days all occur with the stated odds', () => {
  const flights = rollMany(LEVEL_CHALLENGING, 2);
  for (const band of LEVEL_BANDS[LEVEL_CHALLENGING]) {
    const seen = share(flights, flight => flight.band === band.name);
    assert.ok(Math.abs(seen - band.weight) < 0.03, `${band.name}: ${seen} of flights, configured ${band.weight}`);
  }
  const calm = share(flights, flight => flight.speedKt < CALM_BELOW_KT);
  const moderate = share(flights, flight => flight.speedKt >= 10 && flight.speedKt <= 16);
  const strong = share(flights, flight => flight.speedKt >= 17);
  assert.ok(calm > 0.15 && calm < 0.25, `calm days ${calm}`);
  assert.ok(moderate > 0.25 && moderate < 0.35, `moderate days ${moderate}`);
  assert.ok(strong > 0.2 && strong < 0.3, `strong days ${strong}`);
  const speeds = flights.map(flight => flight.speedKt);
  const gusts = flights.map(flight => flight.gustKt);
  assert.ok(Math.max(...speeds) <= 22 && Math.max(...speeds) > 21);
  assert.ok(Math.max(...gusts) > 25 && Math.max(...gusts) <= 30, `strongest gust ${Math.max(...gusts)} kt`);
});

test('in Challenging stronger days are gustier and shift more', () => {
  const flights = rollMany(LEVEL_CHALLENGING, 3);
  const mean = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0) / list.length;
  const light = flights.filter(flight => flight.band === 'light');
  const strong = flights.filter(flight => flight.band === 'strong');
  const gustSpread = flight => flight.gustKt - flight.speedKt;
  assert.ok(mean(strong, gustSpread) > 2.5 * mean(light, gustSpread));
  assert.ok(strong[0].shiftDeg > light[0].shiftDeg);
  const calm = flights.find(flight => flight.band === 'calm');
  assert.equal(calm.gustKt, calm.speedKt, 'a calm day has no gusts');
});

test('directions cover the whole compass', () => {
  const flights = rollMany(LEVEL_CHALLENGING, 4);
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const seen = share(flights, flight => Math.floor(flight.fromDeg / 90) === quadrant);
    assert.ok(Math.abs(seen - 0.25) < 0.04, `quadrant ${quadrant}: ${seen}`);
  }
});

test('an unknown level and "off" give still air', () => {
  assert.deepEqual(rollConditions('off', seededRandom(1)), calmConditions());
  assert.deepEqual(rollConditions('nonsense', seededRandom(1)), calmConditions());
});

test('an override is taken as given, steady by default, and survives nonsense', () => {
  const steady = overrideConditions({ speedKt: 15, fromDeg: 270 });
  assert.equal(steady.speedKt, 15);
  assert.equal(steady.fromDeg, 270);
  assert.equal(steady.gustKt, 15);
  assert.equal(steady.shiftDeg, 0);
  assert.equal(steady.speedDriftFraction, 0);
  assert.equal(overrideConditions({ speedKt: 10, fromDeg: -90, gustKt: 18 }).fromDeg, 270);
  assert.equal(overrideConditions({ speedKt: 10, fromDeg: 0, gustKt: 18 }).gustKt, 18);
  assert.equal(overrideConditions({ speedKt: 10, fromDeg: 0, gustKt: 4 }).gustKt, 10, 'gusts are never below the mean');
  assert.equal(overrideConditions({ speedKt: 10, fromDeg: 0, gustKt: 90 }).gustKt, 20, 'gusts are capped');
  assert.deepEqual(overrideConditions({ speedKt: NaN, fromDeg: 'x' }), overrideConditions(null));
  assert.equal(overrideConditions({ speedKt: -5 }).speedKt, 0);
});

test('normalizeDeg wraps into 0..360', () => {
  assert.equal(normalizeDeg(-90), 270);
  assert.equal(normalizeDeg(725), 5);
  assert.equal(normalizeDeg(360), 0);
});

test('the forecast is coarse: a compass point and a 5 kt band, gusts only when they matter', () => {
  const moderate = forecastOf({ speedKt: 12.3, fromDeg: 262, gustKt: 15 });
  assert.deepEqual(moderate, { calm: false, fromDeg: 270, minKt: 10, maxKt: 15, gustKt: null });
  const gusty = forecastOf({ speedKt: 19, fromDeg: 350, gustKt: 26 });
  assert.deepEqual(gusty, { calm: false, fromDeg: 0, minKt: 15, maxKt: 20, gustKt: 25 });
  assert.equal(forecastOf({ speedKt: 1, fromDeg: 80, gustKt: 1 }).calm, true);
  assert.equal(forecastOf({ speedKt: 3, fromDeg: 80, gustKt: 3.4 }).calm, false);
});
