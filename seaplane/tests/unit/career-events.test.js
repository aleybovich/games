// Work: events on a flight (js/features/career/events-model.js): how often a leg has one, which kind, the quiet
// legs, when it comes due, and how events and a distress call are saved with the journey.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENTS_DEFAULT, EVENTS_NORMAL, EVENTS_OFF, EVENTS_RARE, EVENT_DELAY_MAX_S, EVENT_DELAY_MIN_S, EVENT_QUIET_LEGS,
  EVENT_QUIET_START_LEGS, EVENT_RATES, EVENT_SHARES,
} from '../../js/features/career/config.js';
import { EVENT_KINDS, beginLeg, endLeg, eventDue, eventRate, kindFor, restoreCall, restoreEvent, rollLeg } from '../../js/features/career/events-model.js';
import { createWork, crashOutcome, restoreWork } from '../../js/features/career/work-model.js';

const REAL = { fuelReal: true };
const DECK = { shape: 'cabin', dockX: 0, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 5 };
const RUN = { count: 2, at: { kind: 'boat', x: 100, z: 200 }, aboard: false, drop: { id: '1,1', name: 'Heron Arm', x: 900, z: 900, deck: DECK }, done: false };

/** The events of legs 1..count of a journey. */
function legsOf(seed, count, level, facts = REAL) {
  const events = [];
  for (let leg = 1; leg <= count; leg++) events.push(rollLeg(seed, leg, level, facts));
  return events;
}

test('the setting: Off never, Rare the default, Normal twice as often; an unknown value is the default', () => {
  assert.equal(EVENTS_DEFAULT, EVENTS_RARE);
  assert.equal(eventRate(EVENTS_OFF), 0);
  assert.equal(eventRate(EVENTS_NORMAL), 2 * eventRate(EVENTS_RARE));
  assert.equal(eventRate('often'), EVENT_RATES[EVENTS_RARE]);
  assert.equal(eventRate(undefined), EVENT_RATES[EVENTS_RARE]);
  assert.ok(eventRate(EVENTS_RARE) > 0.1 && eventRate(EVENTS_RARE) < 0.25, 'not on every ride');
});

test('the kinds by their shares: a call in flight, a call at the next dock, a rough engine, a fuel leak', () => {
  assert.deepEqual(EVENT_KINDS, ['call', 'dockCall', 'rough', 'leak']);
  const total = EVENT_SHARES.reduce((sum, share) => sum + share[1], 0);
  assert.ok(Math.abs(total - 1) < 1e-9, 'the shares add up');
  assert.equal(kindFor(0), 'call');
  assert.equal(kindFor(0.29), 'call');
  assert.equal(kindFor(0.31), 'dockCall');
  assert.equal(kindFor(0.51), 'rough');
  assert.equal(kindFor(0.81), 'leak');
  assert.equal(kindFor(1), 'leak', 'a roll at the very top still has a kind');
});

test('a leg is rolled from the journey and its number: the same again, and at about the rate', () => {
  for (const [level, rate] of [[EVENTS_RARE, EVENT_RATES[EVENTS_RARE]], [EVENTS_NORMAL, EVENT_RATES[EVENTS_NORMAL]]]) {
    let events = 0;
    const kinds = {};
    for (let seed = 1; seed <= 40; seed++) {
      const legs = legsOf(seed * 7919, 100, level);
      assert.deepEqual(legsOf(seed * 7919, 100, level), legs, 'a reload or a rewind does not roll again');
      for (const event of legs) {
        if (!event) continue;
        events++;
        kinds[event.kind] = (kinds[event.kind] || 0) + 1;
        assert.ok(event.atS >= EVENT_DELAY_MIN_S && event.atS <= EVENT_DELAY_MAX_S, 'after ' + event.atS + ' s in the air');
        assert.ok(event.roll >= 0 && event.roll < 1);
        assert.deepEqual([event.flownS, event.fired], [0, false]);
      }
    }
    assert.ok(Math.abs(events / 4000 - rate) < 0.03, `${level}: ${events} of 4000`);
    for (const [kind, share] of EVENT_SHARES) assert.ok(Math.abs(kinds[kind] / events - share) < 0.06, `${level} ${kind}: ${kinds[kind]} of ${events}`);
  }
  assert.ok(legsOf(5, 300, EVENTS_OFF).every(event => event === null), 'Off: never');
});

test('without Fuel & weight Real a leak is no event; the other legs are the same', () => {
  const real = legsOf(31, 400, EVENTS_NORMAL, REAL);
  const simple = legsOf(31, 400, EVENTS_NORMAL, { fuelReal: false });
  assert.ok(real.some(event => event && event.kind === 'leak'));
  real.forEach((event, leg) => {
    if (event && event.kind === 'leak') assert.equal(simple[leg], null);
    else assert.deepEqual(simple[leg], event);
  });
});

test('legs of a journey: the first are quiet, and two quiet legs follow every event', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const work = Object.assign(createWork(), { started: true, seed });
    assert.equal(work.quietLegs, EVENT_QUIET_START_LEGS);
    let sinceEvent = Infinity;
    for (let leg = 1; leg <= 200; leg++) {
      const event = beginLeg(work, EVENTS_NORMAL, REAL);
      assert.equal(work.legs, leg);
      assert.equal(work.legOpen, true);
      assert.equal(work.event, event);
      if (leg <= EVENT_QUIET_START_LEGS) assert.equal(event, null, 'the first legs are quiet');
      if (event) {
        assert.ok(sinceEvent > EVENT_QUIET_LEGS, `leg ${leg}: ${sinceEvent} legs after the last event`);
        assert.equal(event.leg, leg);
        assert.deepEqual(event, rollLeg(seed, leg, EVENTS_NORMAL, REAL));
        sinceEvent = 0;
      }
      sinceEvent++;
      endLeg(work);
      assert.equal(work.legOpen, false);
    }
  }
});

test('at a berth the leg is over: an event that never came is gone, a call waiting for a dock is kept', () => {
  const work = createWork();
  work.event = { kind: 'rough', leg: 3, atS: 60, flownS: 20, roll: 0.5, fired: false };
  endLeg(work);
  assert.equal(work.event, null, 'a short hop: nothing happened');
  work.event = { kind: 'dockCall', leg: 4, atS: 60, flownS: 0, roll: 0.5, fired: false };
  endLeg(work);
  assert.equal(work.event.kind, 'dockCall');
});

test('an event comes due once, after its time in the air; a call for a dock never in flight', () => {
  const event = { kind: 'leak', leg: 1, atS: 50, flownS: 0, roll: 0.2, fired: false };
  let due = 0;
  for (let t = 0; t < 49.5; t += 0.5) due += eventDue(event, 0.5) ? 1 : 0;
  assert.equal(due, 0);
  assert.equal(eventDue(event, 1), true);
  assert.equal(event.fired, true);
  assert.equal(eventDue(event, 100), false, 'only once');
  assert.equal(eventDue({ kind: 'dockCall', atS: 1, flownS: 0, fired: false }, 100), false);
  assert.equal(eventDue(null, 1), false);
});

test('saved with the journey: the event, a call that was taken; an offer not answered has lapsed', () => {
  const work = Object.assign(createWork(), { started: true, seed: 9, legs: 7, legOpen: true, quietLegs: 1 });
  work.event = { kind: 'dockCall', leg: 7, atS: 55.5, flownS: 12, roll: 0.4, fired: false, dockId: '2,0', run: RUN };
  work.call = { state: 'taken', leftS: 0, text: '2 people adrift', run: RUN };
  work.trouble = { kind: 'leak', stopAtS: 0, ranS: 0, stopped: false, factor: 3 };
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual([back.legs, back.legOpen, back.quietLegs], [7, true, 1]);
  assert.deepEqual(back.event, work.event);
  assert.deepEqual(back.call, work.call);
  assert.deepEqual(back.trouble, work.trouble);
  assert.equal(restoreCall({ state: 'offer', leftS: 20, text: 'x', run: RUN }), null);
  assert.equal(restoreCall({ state: 'taken', run: { count: 2 } }), null, 'a damaged run');
  assert.equal(restoreCall(null), null);
});

test('damaged events read as none, field by field; a journey of an older version has none and its quiet first legs', () => {
  for (const bad of [null, 'leak', [], {}, { kind: 'storm', atS: 5 }, { kind: 'leak' }]) assert.equal(restoreEvent(bad), null, JSON.stringify(bad));
  const partly = restoreEvent({ kind: 'rough', atS: 70, flownS: -4, roll: 7, fired: 'yes', run: { count: 1 } });
  assert.deepEqual(partly, { kind: 'rough', leg: 0, atS: 70, flownS: 0, roll: 1, fired: false, dockId: undefined, run: undefined });
  const old = restoreWork({ started: true, money: 500 });
  assert.deepEqual([old.legs, old.legOpen, old.quietLegs, old.event, old.call, old.trouble], [0, false, EVENT_QUIET_START_LEGS, null, null, null]);
  assert.equal(restoreWork({ started: true, trouble: 'leak' }).trouble, null);
});

test('a crash given up: the aircraft comes back mended, and the call and the event are over', () => {
  const work = Object.assign(createWork(), { started: true, money: 900, lastDock: { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 } });
  work.event = { kind: 'call', leg: 3, atS: 50, flownS: 60, roll: 0.3, fired: true };
  work.call = { state: 'taken', leftS: 0, text: '', run: RUN };
  work.trouble = { kind: 'rough', stopAtS: 300, ranS: 20, stopped: false, factor: 1 };
  crashOutcome(work, 300);
  assert.deepEqual([work.event, work.call, work.trouble], [null, null, null]);
});
