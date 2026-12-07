import test from 'node:test';
import assert from 'node:assert/strict';
import { startsCold, switchAction, switchFace } from '../../js/features/aircraft/engine-switch-model.js';

test('a running engine: the switch reads STOP and a press stops it', () => {
  const report = { running: true, reason: null };
  assert.equal(switchAction(report), 'stop');
  assert.deepEqual(switchFace(report), { label: 'STOP', ready: true });
});

test('an engine the pilot stopped: the switch reads START and a press starts it', () => {
  const report = { running: false, reason: 'pilot' };
  assert.equal(switchAction(report), 'start');
  assert.deepEqual(switchFace(report), { label: 'START', ready: true });
});

test('an engine stopped for another reason cannot be started by the pilot', () => {
  for (const reason of ['fuel', 'failure', 'shutdown', 'oil pressure']) {
    const report = { running: false, reason };
    assert.equal(switchAction(report), 'refuse', reason);
    assert.deepEqual(switchFace(report), { label: 'START', ready: false }, reason);
  }
});

test('Engine at start: Off starts cold, Running does not', () => {
  assert.equal(startsCold('off', 'off'), true);
  assert.equal(startsCold('running', 'off'), false);
});
