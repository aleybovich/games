import test from 'node:test';
import assert from 'node:assert/strict';
import { engineReasonText, formatEndurance, panelContent } from '../../js/features/aircraft/readout-model.js';

test('endurance texts', () => {
  assert.equal(formatEndurance(45.7), '45 min');
  assert.equal(formatEndurance(125), '2 h 05');
  assert.equal(formatEndurance(Infinity), '--');
});

test('engine reasons', () => {
  assert.equal(engineReasonText('fuel'), 'no fuel');
  assert.equal(engineReasonText('pilot'), 'press START');
  assert.equal(engineReasonText('oil pressure'), 'oil pressure');
  assert.equal(engineReasonText(null), 'failure');
});

test('Off with an empty hold shows nothing but an engine failure', () => {
  const base = { real: false, cargoKg: 0, engineRunning: true };
  assert.deepEqual(panelContent(base), { fuel: false, load: false, status: 'hidden' });
  assert.deepEqual(panelContent({ ...base, engineRunning: false }), { fuel: false, load: false, status: 'engine' });
});

test('cargo aboard shows the load at either level; Real adds fuel; no take-off box', () => {
  const off = { real: false, cargoKg: 80, engineRunning: true };
  assert.deepEqual(panelContent(off), { fuel: false, load: true, status: 'hidden' });
  const real = { real: true, cargoKg: 0, engineRunning: true };
  const out = { fuel: false, load: false, status: 'hidden' };
  assert.equal(panelContent(real, out), out, 'writes into out');
  assert.deepEqual(out, { fuel: true, load: true, status: 'hidden' });
  assert.deepEqual(panelContent({ ...real, engineRunning: false }), { fuel: true, load: true, status: 'engine' });
});
