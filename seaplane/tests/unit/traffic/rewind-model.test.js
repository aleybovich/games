// What a rewind keeps of the air traffic (ARCHITECTURE 4.26, *A rewind*): the pilot's whole state copied, with nothing
// shared between the copy and the pilot; an aircraft kept and put back; the traffic's count and the aircraft kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrafficPilot, stepTrafficPilot } from '../../../js/features/traffic/pilot-model.js';
import { createFlight } from '../../../js/features/traffic/flight-model.js';
import * as CFG from '../../../js/features/traffic/config.js';
import {
  REWIND_AIRCRAFT_MAX, captureAircraft, captureTraffic, copyPilot, createPilotCopy, createTrafficSlot, isKept, restoreAircraft,
} from '../../../js/features/traffic/rewind-model.js';

const sea = () => -30;
const plan = Object.freeze({ kind: 'pass', place: {}, route: [{ x: 0, z: 9000 }, { x: 0, z: 15000 }], cruiseHeightM: 300 });
const player = { x: 20, y: 302.2, z: 1500, vx: 0, vy: 0, vz: -47, headingDeg: 0, trackDeg: 0, heightM: 300 };

function southbound() {
  return Object.assign(createFlight(), {
    x: 0, y: 302.2, z: 0, vx: 0, vy: 0, vz: 48, heightM: 300, headingDeg: 180, trackDeg: 180,
    kt: 95, iasMs: 48.9, gsMs: 48, onWater: false, throttle: 0.6,
  });
}

/** A pilot that has flown `steps` steps head-on to the player: every part of its state has left its start. */
function flownPilot(steps) {
  const tp = createTrafficPilot(plan);
  for (let i = 0; i < steps; i++) stepTrafficPilot(tp, southbound(), player, sea, 0.1, CFG);
  return tp;
}

/** A body as the core's handle, for the model: what it keeps is one number. */
function fakeBody(value) {
  return {
    value,
    capture(snapshot) {
      snapshot.value = this.value;
    },
    restore(snapshot) {
      this.value = snapshot.value;
    },
  };
}

function aircraft(id, value) {
  return { id, plan, body: fakeBody(value), tp: flownPilot(3), crashed: false, crashedS: 0, hitPlayer: false, farSteps: 2 };
}

test('a pilot\'s state is copied whole, and the copy shares nothing with it but the plan', () => {
  const tp = flownPilot(40);
  assert.equal(tp.avoid.active, true, 'it is avoiding the player: a state far from a new pilot\'s');
  const copy = copyPilot(tp, createPilotCopy());
  assert.deepEqual(copy, tp);
  assert.equal(copy.pilot.plan, plan, 'the plan itself: plans are never changed');
  // every value under the pilot is a plain value, the plan, or one of the parts the copy has its own of
  for (const [key, value] of Object.entries(tp)) {
    if (value === null || typeof value !== 'object') continue;
    assert.notEqual(copy[key], value, key + ': the copy has its own');
    for (const [name, inner] of Object.entries(value)) {
      assert.ok(inner === null || typeof inner !== 'object' || inner === plan, `${key}.${name} is a plain value`);
    }
  }
  // the pilot flies on; the copy stays; put back, the pilot does the same again
  const kept = JSON.stringify(copy);
  stepTrafficPilot(tp, southbound(), player, sea, 0.1, CFG);
  const after = JSON.stringify(tp);
  assert.notEqual(after, kept);
  assert.equal(JSON.stringify(copy), kept);
  copyPilot(copy, tp);
  assert.equal(JSON.stringify(tp), kept);
  stepTrafficPilot(tp, southbound(), player, sea, 0.1, CFG);
  assert.equal(JSON.stringify(tp), after, 'the same step from the same state: the same state');
});

test('an aircraft kept and put back: its body, its pilot, its plan, whether it is a wreck', () => {
  const slot = createTrafficSlot(() => ({})).aircraft[0];
  const a = aircraft('t1', 7);
  captureAircraft(a, slot);
  const pilotThen = JSON.stringify(a.tp);
  // it gets another plan and a new pilot, flies on and is wrecked by the player
  const other = Object.freeze({ kind: 'ferry', place: { onWater: true }, route: [{ x: 5, z: 5 }] });
  Object.assign(a, { plan: other, tp: createTrafficPilot(other), crashed: true, crashedS: 12, hitPlayer: true, farSteps: 0 });
  a.body.value = 99;
  assert.equal(restoreAircraft(slot), a);
  assert.deepEqual([a.plan, a.body.value, a.crashed, a.crashedS, a.hitPlayer, a.farSteps], [plan, 7, false, 0, false, 2]);
  assert.equal(JSON.stringify(a.tp), pilotThen, 'the pilot of then, in the pilot it has now');
  assert.equal(a.tp.pilot.plan, plan);
});

test('the traffic kept: its aircraft, when the next is due, and how far the random series is', () => {
  const slot = createTrafficSlot(() => ({}));
  assert.equal(slot.aircraft.length, REWIND_AIRCRAFT_MAX);
  const [one, two, three] = [aircraft('t1', 1), aircraft('t2', 2), aircraft('t3', 3)];
  captureTraffic({ list: [one, two], dueInS: 41.5, flying: true }, 17, slot);
  assert.deepEqual([slot.count, slot.dueInS, slot.flying, slot.drawn], [2, 41.5, true, 17]);
  assert.deepEqual([isKept(slot, one), isKept(slot, two), isKept(slot, three)], [true, true, false]);
  // a later moment with one aircraft: the place of the second is not counted, whatever it still holds
  captureTraffic({ list: [three], dueInS: Infinity, flying: false }, 20, slot);
  assert.deepEqual([slot.count, slot.dueInS, slot.flying, slot.drawn], [1, Infinity, false, 20]);
  assert.deepEqual([isKept(slot, one), isKept(slot, two), isKept(slot, three)], [false, false, true]);
  // more aircraft than places: the first ones are kept
  const many = Array.from({ length: REWIND_AIRCRAFT_MAX + 2 }, (_, i) => aircraft('m' + i, i));
  captureTraffic({ list: many, dueInS: 5, flying: true }, 0, slot);
  assert.equal(slot.count, REWIND_AIRCRAFT_MAX);
  assert.equal(isKept(slot, many[REWIND_AIRCRAFT_MAX]), false);
});

test('a capture allocates nothing: the same places are filled again', () => {
  const slot = createTrafficSlot(() => ({}));
  const a = aircraft('t1', 1);
  captureTraffic({ list: [a], dueInS: 1, flying: true }, 0, slot);
  const first = slot.aircraft[0];
  const places = [first, first.tp, first.tp.ap, first.tp.avoid, first.body];
  stepTrafficPilot(a.tp, southbound(), player, sea, 0.1, CFG);
  captureTraffic({ list: [a], dueInS: 1, flying: true }, 0, slot);
  const again = slot.aircraft[0];
  assert.deepEqual([again, again.tp, again.tp.ap, again.tp.avoid, again.body].map((place, i) => place === places[i]), [true, true, true, true, true]);
  assert.deepEqual(again.tp, a.tp);
});
