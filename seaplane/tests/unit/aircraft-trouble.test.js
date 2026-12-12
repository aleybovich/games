// Trouble with the aircraft (js/features/aircraft/trouble-model.js): a rough engine that clears with a rest on the
// water or stops when flown on, a fuel leak that multiplies the flow and keeps a stopped engine off, and saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TROUBLE, TROUBLE_LEAK, TROUBLE_ROUGH } from '../../js/features/aircraft/config.js';
import {
  ROUGH_EVENT, createTrouble, flowFactor, mend, powerFactor, restoreTrouble, roughness, startForbidden, startLeak, startRough,
  stepRough, troubleRecord,
} from '../../js/features/aircraft/trouble-model.js';

const DT = 0.5;
const FLYING = { running: true, onWater: false, rpm: 0.8 };
const IDLING = { running: true, onWater: true, rpm: 0.12 };
const STOPPED = { running: false, onWater: true, rpm: 0 };

/** Steps a rough engine for `seconds`; -> the events it gave, in order. */
function run(trouble, facts, seconds) {
  const events = [];
  for (let t = 0; t < seconds; t += DT) {
    const event = stepRough(trouble, facts, DT);
    if (event) events.push(event);
  }
  return events;
}

test('no trouble: full power, the plain fuel flow, the engine may be started', () => {
  const trouble = createTrouble();
  assert.equal(powerFactor(trouble), 1);
  assert.equal(flowFactor(trouble), 1);
  assert.equal(roughness(trouble, true), 0);
  assert.equal(startForbidden(trouble, true), null);
  assert.equal(stepRough(trouble, FLYING, 60), ROUGH_EVENT.NONE);
  assert.equal(troubleRecord(trouble), null);
  assert.equal(mend(trouble), false, 'nothing to mend');
});

test('a rough engine: a third of the power gone, rough while it runs, one trouble at a time', () => {
  const trouble = createTrouble();
  assert.equal(startRough(trouble, 0.5), true);
  assert.equal(trouble.kind, TROUBLE_ROUGH);
  assert.equal(powerFactor(trouble), TROUBLE.ROUGH_POWER);
  assert.ok(TROUBLE.ROUGH_POWER > 0.6 && TROUBLE.ROUGH_POWER < 0.75, 'about a third is lost');
  assert.equal(roughness(trouble, true), 1);
  assert.equal(roughness(trouble, false), 0, 'a stopped engine does not shake');
  assert.equal(flowFactor(trouble), 1);
  assert.equal(startRough(trouble, 0.1), false);
  assert.equal(startLeak(trouble, 0.1), false, 'never both at once');
  assert.equal(trouble.kind, TROUBLE_ROUGH);
});

test('it clears after half a minute on the water at idle; power or a take-off starts the count again', () => {
  const trouble = createTrouble();
  startRough(trouble, 0.5);
  assert.deepEqual(run(trouble, IDLING, TROUBLE.ROUGH_CLEAR_S - 2), []);
  assert.deepEqual(run(trouble, { running: true, onWater: true, rpm: 0.6 }, 2), [], 'taxiing with power is no rest');
  assert.equal(trouble.restS, 0);
  assert.deepEqual(run(trouble, IDLING, TROUBLE.ROUGH_CLEAR_S - 2), []);
  assert.deepEqual(run(trouble, IDLING, 3), [ROUGH_EVENT.CLEARED]);
  assert.equal(trouble.kind, null);
  assert.equal(powerFactor(trouble), 1);
  const stopped = createTrouble();
  startRough(stopped, 0.5);
  assert.deepEqual(run(stopped, STOPPED, TROUBLE.ROUGH_CLEAR_S + 1), [ROUGH_EVENT.CLEARED], 'stopped by the pilot on the water counts as rest');
});

test('flown on, it stops after 4 to 7 minutes of running; then half a minute on the water and it may be started', () => {
  for (const [roll, seconds] of [[0, TROUBLE.ROUGH_STOP_MIN_S], [1, TROUBLE.ROUGH_STOP_MAX_S], [0.5, (TROUBLE.ROUGH_STOP_MIN_S + TROUBLE.ROUGH_STOP_MAX_S) / 2]]) {
    const trouble = createTrouble();
    startRough(trouble, roll);
    assert.equal(trouble.stopAtS, seconds);
    assert.deepEqual(run(trouble, FLYING, seconds - 1), []);
    assert.equal(startForbidden(trouble, false), null, 'it still runs');
    assert.deepEqual(run(trouble, FLYING, 2), [ROUGH_EVENT.STOP]);
    assert.equal(startForbidden(trouble, false), TROUBLE_ROUGH, 'no restart in the air');
    assert.equal(startForbidden(trouble, true), TROUBLE_ROUGH);
    assert.deepEqual(run(trouble, { running: false, onWater: false, rpm: 0 }, 120), [], 'gliding is no rest, and it stops only once');
    assert.deepEqual(run(trouble, STOPPED, TROUBLE.ROUGH_CLEAR_S + 1), [ROUGH_EVENT.RESTED]);
    assert.equal(trouble.kind, null);
    assert.equal(startForbidden(trouble, true), null);
  }
  assert.ok(TROUBLE.ROUGH_STOP_MIN_S >= 240 && TROUBLE.ROUGH_STOP_MAX_S <= 420);
});

test('time on the water at idle does not count toward the stop', () => {
  const trouble = createTrouble();
  startRough(trouble, 0);
  run(trouble, FLYING, 100);
  run(trouble, IDLING, 10);
  assert.equal(trouble.ranS, 100);
});

test('a fuel leak: two to four times the fuel flow; an engine stopped on the water stays off until it is mended', () => {
  const trouble = createTrouble();
  assert.equal(startLeak(trouble, 0.5), true);
  assert.equal(trouble.kind, TROUBLE_LEAK);
  assert.equal(flowFactor(trouble), (TROUBLE.LEAK_MIN_FACTOR + TROUBLE.LEAK_MAX_FACTOR) / 2);
  assert.equal(powerFactor(trouble), 1, 'the engine itself is well');
  assert.equal(roughness(trouble, true), 0);
  assert.equal(startForbidden(trouble, true), TROUBLE_LEAK);
  assert.equal(startForbidden(trouble, false), null, 'in the air a restart is allowed');
  assert.equal(stepRough(trouble, IDLING, 100), ROUGH_EVENT.NONE, 'a rest does not mend a leak');
  assert.equal(trouble.kind, TROUBLE_LEAK);
  assert.equal(mend(trouble), true);
  assert.equal(flowFactor(trouble), 1);
  assert.equal(startForbidden(trouble, true), null);
  const light = createTrouble();
  startLeak(light, -3);
  assert.equal(flowFactor(light), TROUBLE.LEAK_MIN_FACTOR, 'a roll out of range is kept in range');
});

test('a trouble is saved and put back; damaged data reads as no trouble or is kept in range', () => {
  const rough = createTrouble();
  startRough(rough, 0.25);
  run(rough, FLYING, 50);
  const back = restoreTrouble(createTrouble(), JSON.parse(JSON.stringify(troubleRecord(rough))));
  assert.deepEqual(troubleRecord(back), troubleRecord(rough));
  assert.equal(back.restS, 0, 'the rest starts again');
  const leak = createTrouble();
  startLeak(leak, 0.9);
  assert.equal(flowFactor(restoreTrouble(createTrouble(), troubleRecord(leak))), flowFactor(leak));
  for (const bad of [null, undefined, 'leak', {}, { kind: 'fire' }]) assert.equal(restoreTrouble(createTrouble(), bad).kind, null, JSON.stringify(bad));
  const wild = restoreTrouble(createTrouble(), { kind: TROUBLE_LEAK, factor: 99, ranS: -5 });
  assert.deepEqual([wild.factor, wild.ranS, wild.stopped], [TROUBLE.LEAK_MAX_FACTOR, 0, false]);
  const used = createTrouble();
  startLeak(used, 1);
  assert.equal(restoreTrouble(used, null).kind, null, 'restoring nothing clears what was there');
});
