import test from 'node:test';
import assert from 'node:assert/strict';
import {
  distanceParts, engineReasonText, formatDistance, formatEndurance, formatWaterAhead, panelContent, roundDistanceM,
} from '../../js/features/aircraft/readout-model.js';

test('distances round to 10 m and switch to km from a kilometre', () => {
  assert.equal(roundDistanceM(274), 270);
  assert.equal(roundDistanceM(Infinity), Infinity);
  assert.deepEqual(distanceParts(270), { value: '270', unit: 'm' });
  assert.deepEqual(distanceParts(1240), { value: '1.2', unit: 'km' });
  assert.deepEqual(distanceParts(Infinity), { value: '--', unit: '' });
  assert.equal(formatDistance(860), '860 m');
  assert.equal(formatWaterAhead(2500, true), 'of 2.5+ km');
  assert.equal(formatWaterAhead(600, false), 'of 600 m');
});

test('endurance texts', () => {
  assert.equal(formatEndurance(45.7), '45 min');
  assert.equal(formatEndurance(125), '2 h 05');
  assert.equal(formatEndurance(Infinity), '--');
});

test('engine reasons', () => {
  assert.equal(engineReasonText('fuel'), 'no fuel');
  assert.equal(engineReasonText('oil pressure'), 'oil pressure');
  assert.equal(engineReasonText(null), 'failure');
});

test('Off with an empty hold shows nothing but an engine failure', () => {
  const base = { real: false, cargoKg: 0, engineRunning: true, takeoffWanted: true };
  assert.deepEqual(panelContent(base), { fuel: false, load: false, status: 'hidden' });
  assert.deepEqual(panelContent({ ...base, engineRunning: false }), { fuel: false, load: false, status: 'engine' });
});

test('cargo aboard shows the load and the take-off read-out at either level; Real adds fuel', () => {
  const off = { real: false, cargoKg: 80, engineRunning: true, takeoffWanted: true };
  assert.deepEqual(panelContent(off), { fuel: false, load: true, status: 'takeoff' });
  assert.deepEqual(panelContent({ ...off, takeoffWanted: false }), { fuel: false, load: true, status: 'hidden' });
  const real = { real: true, cargoKg: 0, engineRunning: true, takeoffWanted: true };
  const out = { fuel: false, load: false, status: 'hidden' };
  assert.equal(panelContent(real, out), out, 'writes into out');
  assert.deepEqual(out, { fuel: true, load: true, status: 'takeoff' });
});
