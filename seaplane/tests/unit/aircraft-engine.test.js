import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEngineState, engineReport, failEngine, fuelActionForEngine, restoreEngine,
} from '../../js/features/aircraft/engine-model.js';

const runningEngine = () => ({ running: true, powerScale: 1 });

test('a failure stops the engine and remembers why', () => {
  const engine = runningEngine();
  const state = createEngineState();
  assert.deepEqual(engineReport(engine, state), { running: true, failed: false, reason: null });
  assert.equal(failEngine(engine, state, 'oil pressure'), true);
  assert.equal(engine.running, false);
  assert.deepEqual(engineReport(engine, state), { running: false, failed: true, reason: 'oil pressure' });
  assert.equal(failEngine(engine, state), false, 'already stopped');
  assert.equal(engineReport(engine, state).reason, 'failure', 'no reason given');
});

test('restore starts it again, except a starved engine with an empty tank', () => {
  const engine = runningEngine();
  const state = createEngineState();
  failEngine(engine, state, 'failure');
  assert.equal(restoreEngine(engine, state, 0), true, 'a failure is not about fuel');
  failEngine(engine, state, 'fuel');
  assert.equal(restoreEngine(engine, state, 0), false);
  assert.equal(engine.running, false);
  assert.equal(restoreEngine(engine, state, 10), true);
  assert.equal(engine.running, true);
});

test('the fuel system stops a dry engine and restarts a starved one once there is fuel', () => {
  const engine = runningEngine();
  const state = createEngineState();
  assert.equal(fuelActionForEngine(engine, state, 0, true), 'stop');
  assert.equal(fuelActionForEngine(engine, state, 0, false), 'none', 'nothing burns: never runs dry');
  assert.equal(fuelActionForEngine(engine, state, 5, true), 'none');
  failEngine(engine, state, 'fuel');
  assert.equal(fuelActionForEngine(engine, state, 0, true), 'none');
  assert.equal(fuelActionForEngine(engine, state, 5, true), 'restart');
  failEngine(engine, state, 'failure');
  assert.equal(fuelActionForEngine(engine, state, 5, true), 'none', 'a mission failure is not undone by fuel');
});
