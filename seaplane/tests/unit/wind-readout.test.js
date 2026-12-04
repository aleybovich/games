import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVEL_EASY, LEVEL_OFF, LEVEL_REAL } from '../../js/features/wind/config.js';
import {
  arrowRotationDeg, briefing, compassName, forecastText, liveText, windFromVector,
} from '../../js/features/wind/readout-model.js';

test('compass names', () => {
  assert.equal(compassName(0), 'N');
  assert.equal(compassName(359), 'N');
  assert.equal(compassName(44), 'NE');
  assert.equal(compassName(270), 'W');
  assert.equal(compassName(-90), 'W');
  assert.equal(compassName(200), 'S');
});

test('speed and direction of an air velocity', () => {
  const out = {};
  windFromVector(10, 0, out); // air moving east: a west wind
  assert.ok(Math.abs(out.fromDeg - 270) < 1e-9);
  assert.ok(Math.abs(out.speedKt - 19.44) < 1e-9);
  windFromVector(0, 5, out); // air moving south: a north wind
  assert.ok(Math.abs(out.fromDeg) < 1e-9 || Math.abs(out.fromDeg - 360) < 1e-9);
  windFromVector(0, -5, out);
  assert.ok(Math.abs(out.fromDeg - 180) < 1e-9);
});

test('the forecast text is a compass point and a band; the live text an exact speed', () => {
  assert.equal(forecastText({ calm: false, fromDeg: 270, minKt: 10, maxKt: 15, gustKt: null }), 'W 10–15 kt');
  assert.equal(forecastText({ calm: true, fromDeg: 270, minKt: 0, maxKt: 5, gustKt: null }), 'Calm');
  assert.equal(liveText({ calm: false, fromDeg: 268, speedKt: 6.4 }), 'W 6 kt');
  assert.equal(liveText({ calm: true, fromDeg: 268, speedKt: 0.4 }), 'Calm');
});

test('the arrow shows where the air goes, seen from the cockpit', () => {
  assert.equal(arrowRotationDeg(0, 0, 5), 180, 'headwind: points down at the pilot');
  assert.equal(arrowRotationDeg(180, 0, 5), 0, 'tailwind: points ahead');
  assert.equal(arrowRotationDeg(270, 0, 5), 90, 'wind from the left pushes right');
  assert.equal(arrowRotationDeg(270, 90, 5), 0, 'heading east with a west wind: tailwind');
  assert.equal(arrowRotationDeg(272, 0, 5), 90, 'rounded to the step');
  assert.equal(arrowRotationDeg(1, 182, 5), 0, 'never 360');
});

test('the start-of-flight message: exact in Easy, a forecast in Real', () => {
  const report = { calm: false, fromDeg: 270, speedKt: 6.2, gustKt: 7 };
  const forecast = { calm: false, fromDeg: 270, minKt: 5, maxKt: 10, gustKt: null };
  assert.deepEqual(briefing({ windLevel: LEVEL_EASY, forecast, report, seaWords: null }), {
    title: 'Wind W 6 kt', text: 'Light and steady: take off and land into it.', kind: 'info',
  });
  const light = briefing({ windLevel: LEVEL_REAL, forecast, report, seaWords: null });
  assert.equal(light.title, 'Wind W 5\u201310 kt');
  assert.equal(light.kind, 'info');
  assert.equal(light.text, 'Forecast only: read the water and the windsock.');
});

test('the message warns on a strong day, mentions gusts, and says so when it is calm', () => {
  const strongDay = { calm: false, fromDeg: 45, minKt: 15, maxKt: 20, gustKt: 25 };
  const strong = briefing({ windLevel: LEVEL_REAL, forecast: strongDay, report: null, seaWords: null });
  assert.equal(strong.title, 'Wind NE 15\u201320 kt');
  assert.equal(strong.kind, 'warn');
  assert.ok(strong.text.startsWith('Gusts to 25 kt.'));
  const calmDay = { calm: true, fromDeg: 0, minKt: 0, maxKt: 5, gustKt: null };
  const calm = briefing({ windLevel: LEVEL_REAL, forecast: calmDay, report: null, seaWords: null });
  assert.equal(calm.title, 'Wind calm');
  assert.equal(calm.kind, 'info');
  const stillAir = { calm: true, fromDeg: 0, speedKt: 1, gustKt: 1 };
  assert.equal(briefing({ windLevel: LEVEL_EASY, forecast: null, report: stillAir, seaWords: null }).title, 'Wind calm');
});

test('the sea is mentioned when there are words for it, the wind only when the wind is on', () => {
  const report = { calm: false, fromDeg: 270, speedKt: 6.2, gustKt: 7 };
  const forecast = { calm: false, fromDeg: 270, minKt: 15, maxKt: 20, gustKt: 25 };
  const easy = briefing({ windLevel: LEVEL_EASY, forecast, report, seaWords: 'light swell' });
  assert.equal(easy.text, 'Light and steady: take off and land into it. Light swell.');
  const real = briefing({ windLevel: LEVEL_REAL, forecast, report, seaWords: 'heavy swell' });
  assert.equal(real.text, 'Gusts to 25 kt. Heavy swell. Forecast only: read the water and the windsock.');
  assert.deepEqual(briefing({ windLevel: LEVEL_OFF, forecast: null, report: null, seaWords: 'smooth sea' }), {
    title: 'Smooth sea', text: '', kind: 'info',
  });
  assert.equal(briefing({ windLevel: LEVEL_OFF, forecast: null, report: null, seaWords: null }), null, 'nothing to tell');
});
