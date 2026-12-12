import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrowNeedsTurn, arrowRotationDeg, compassName, forecastText, liveText, windFromVector,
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
  assert.equal(arrowRotationDeg(0, 0), 180, 'headwind: points down at the pilot');
  assert.equal(arrowRotationDeg(180, 0), 0, 'tailwind: points up, where the nose points');
  assert.equal(arrowRotationDeg(270, 0), 90, 'wind from the left pushes right');
  assert.equal(arrowRotationDeg(90, 0), 270, 'wind from the right pushes left');
  assert.equal(arrowRotationDeg(270, 90), 0, 'heading east with a west wind: tailwind');
  assert.equal(arrowRotationDeg(90, 25), 245, 'heading 025 with an east wind: from ahead and the right');
  assert.equal(arrowRotationDeg(272.5, 0), 92.5, 'not rounded: it turns smoothly with the nose');
  assert.equal(arrowRotationDeg(1, 181), 0, 'never 360');
});

test('the arrow is turned on the page only when it moved a couple of degrees, or shows or hides', () => {
  assert.equal(arrowNeedsTurn(NaN, 120, 2), true, 'the first drawing');
  assert.equal(arrowNeedsTurn(NaN, null, 2), true, 'the first drawing of calm air hides it');
  assert.equal(arrowNeedsTurn(120, 121.5, 2), false);
  assert.equal(arrowNeedsTurn(120, 122, 2), true);
  assert.equal(arrowNeedsTurn(359, 0.5, 2), false, 'across north the short way');
  assert.equal(arrowNeedsTurn(359, 1.5, 2), true);
  assert.equal(arrowNeedsTurn(120, null, 2), true, 'calm: hide it');
  assert.equal(arrowNeedsTurn(null, null, 2), false);
  assert.equal(arrowNeedsTurn(null, 30, 2), true, 'the wind is back: show it');
});
