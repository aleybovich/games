// Work mode: what the Work tab's board shows (menu-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardOf, paneModel, startLabel, towPrice, whereText } from '../../js/features/career/menu-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
const CABIN = { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600, headingDeg: 210 };
const JOB = {
  id: 'home/1/0', kind: 'supply', origin: HOME, dest: CABIN, distanceKm: 1.4, kg: 200, seats: 0,
  goods: 'Groceries', label: 'Supplies', special: false, newPlace: false, pay: 108,
};
const PEOPLE = Object.assign({}, JOB, { id: 'home/1/1', kind: 'passengers', kg: 170, seats: 2, goods: 'a film crew', pay: 320, special: true, newPlace: true });

function facts(extra) {
  return Object.assign({
    started: true, working: true, x: 0, z: 0, dock: HOME, job: null, board: [JOB, PEOPLE],
    moneyUsd: 1000, jobsDone: 0, streak: 0, where: null, nearestDock: HOME, lastDock: HOME, lastSlip: null,
  }, extra);
}

test('the Start button: Start flying, Continue, none while the game is the flight behind the menu', () => {
  assert.equal(startLabel(false, false), 'Start flying');
  assert.equal(startLabel(true, false), 'Continue');
  assert.equal(startLabel(true, true), null);
});

test('where a saved journey stands', () => {
  assert.equal(whereText(null, HOME), 'At Home dock');
  assert.equal(whereText({ kind: 'water', x: 1310, z: -600, headingDeg: 0 }, CABIN), 'At Heron Arm');
  assert.equal(whereText({ kind: 'water', x: 1300, z: -1600, headingDeg: 0 }, CABIN), 'On the water, 1.0 km N of Heron Arm');
  assert.equal(whereText({ kind: 'air', x: 3300, y: 200, z: -600, headingDeg: 0, airspeedMps: 50, throttle: 0.5 }, CABIN),
    'Flying, 2.0 km E of Heron Arm');
  assert.equal(whereText(null, null), '');
});

test('a card says where, what and the pay; a special and a new place are tagged', () => {
  assert.deepEqual(cardOf(JOB, true), {
    id: 'home/1/0', kind: 'supply', title: 'Heron Arm', detail: '1.4 km NE · Groceries, 200 kg', pay: '$108', tags: [], special: false,
    canAccept: true,
  });
  const people = cardOf(PEOPLE, false);
  assert.equal(people.detail, '1.4 km NE · a film crew');
  assert.deepEqual(people.tags, ['Special', 'New place']);
  assert.equal(people.special, true);
  assert.equal(people.canAccept, false);
});

test('at a dock with an empty slot: the dock, the money, the board with Take on every card', () => {
  const model = paneModel(facts());
  assert.equal(model.title, 'Home dock');
  assert.equal(model.meta, '$1,000');
  assert.equal(model.status, null);
  assert.equal(model.job, null);
  assert.equal(model.cards.length, 2);
  assert.ok(model.cards.every(card => card.canAccept));
  assert.equal(model.note, null);
  assert.equal(model.tow, null);
});

test('with a job in the slot: the job, the board without Take, and why', () => {
  const model = paneModel(facts({ job: JOB }));
  assert.deepEqual(model.job, { title: 'Supplies · Heron Arm', detail: 'Groceries, 200 kg · 1.4 km from Home dock', pay: '$108', canDrop: true });
  assert.ok(model.cards.every(card => !card.canAccept));
  assert.equal(model.note, 'One job at a time: deliver yours first.');
});

test('loading, an empty board, away from a dock (with a tow), not working, never started', () => {
  assert.equal(paneModel(facts({ board: null })).note, 'Reading the board…');
  assert.equal(paneModel(facts({ board: [] })).note, 'No work posted here.');
  // every card taken (the shared board: the player's own job, Coast Air's captains): when the next one is posted
  assert.equal(paneModel(facts({ board: [], nextPostInS: 170 })).note,
    'Every job here is taken. The next one is posted in about 3 min of play (the clock stands still in this menu).');
  assert.match(paneModel(facts({ board: [], nextPostInS: 20 })).note, /posted in under a minute of play/);
  assert.equal(paneModel(facts({ nextPostInS: 170 })).note, null, 'a board with cards says nothing of it');
  const away = paneModel(facts({ dock: null, x: 0, z: 1000, nearestDock: HOME }));
  assert.equal(away.title, 'Work');
  assert.equal(away.status, 'No board here. Land at a dock and taxi up to its berth for work. Nearest: Home dock, 1.0 km N.');
  assert.deepEqual(away.cards, []);
  assert.deepEqual(away.tow, { label: 'Tow to Home dock · $50' });
  const broke = paneModel(facts({ dock: null, x: 0, z: 1000, nearestDock: HOME, moneyUsd: 20 }));
  assert.deepEqual(broke.tow, { label: 'Tow to Home dock · $20' }, 'short of money: a tow for all there is');
  assert.equal(towPrice(0), 0);
  assert.equal(towPrice(-5), 0);
  assert.equal(towPrice(NaN), 0);
  assert.equal(towPrice(5000), 50);
  const paused = paneModel(facts({ working: false, dock: null, job: JOB }));
  assert.equal(paused.status, 'At Home dock');
  assert.equal(paused.job.canDrop, false, 'the job is handed back while working only');
  assert.equal(paused.tow, null);
  const fresh = paneModel(facts({ started: false, working: false, dock: null }));
  assert.match(fresh.status, /^Pick a job from a dock/);
  assert.equal(fresh.meta, '');
});

test('the last job in a line, with the streak once there is one', () => {
  const slip = { title: 'Supplies · Heron Arm', lines: [], totalUsd: 338 };
  assert.equal(paneModel(facts({ lastSlip: slip, jobsDone: 1, streak: 1 })).lastSlip, 'Last job: Supplies · Heron Arm, paid $338 · 1 done');
  assert.equal(paneModel(facts({ lastSlip: slip, jobsDone: 12, streak: 3 })).lastSlip,
    'Last job: Supplies · Heron Arm, paid $338 · 12 done · 3 in a row');
  assert.equal(paneModel(facts()).lastSlip, null);
});

test('the last job when the fuel took the pay: never "paid -$15"', () => {
  const line = totalUsd => paneModel(facts({ lastSlip: { title: 'Supplies · Heron Arm', lines: [], totalUsd }, jobsDone: 2 })).lastSlip;
  assert.equal(line(0), 'Last job: Supplies · Heron Arm, the fuel took all the pay · 2 done');
  assert.equal(line(-15), 'Last job: Supplies · Heron Arm, fuel $15 over the pay · 2 done');
  assert.equal(line(1240), 'Last job: Supplies · Heron Arm, paid $1,240 · 2 done');
});
