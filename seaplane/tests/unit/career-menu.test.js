// Work mode W2: what the Work tab shows (menu-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardOf, paneModel, startLabel, whereText } from '../../js/features/career/menu-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
const CABIN = { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600, headingDeg: 210 };
const JOB = {
  id: 'home/1/0', kind: 'supply', origin: HOME, dest: CABIN, distanceKm: 1.4, kg: 200, seats: 0,
  goods: 'Groceries', label: 'Supplies', fixed: false, pay: 85, postedH: 0, closesH: 2.5, hoursLeft: 2,
};
const PEOPLE = Object.assign({}, JOB, { id: 'home/2/0', kind: 'passengers', kg: 170, seats: 2, goods: '2 anglers', pay: 68, hoursLeft: 0.4 });

function facts(extra) {
  return Object.assign({
    started: true, working: true, x: 0, z: 0, dock: HOME, job: null, board: { open: [JOB, PEOPLE], gone: [] },
    moneyUsd: 1000, clockH: 1.5, jobsDone: 0, where: null, nearestDock: HOME, lastSlip: null,
  }, extra);
}

test('the Start button: Start work, Continue work, none while working', () => {
  assert.equal(startLabel(false, false), 'Start work');
  assert.equal(startLabel(true, false), 'Continue work');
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

test('a card: destination, distance, load, goods, pay and time left', () => {
  assert.deepEqual(cardOf(JOB, true), {
    id: 'home/1/0', kind: 'supply', title: 'Heron Arm', detail: '1.4 km · 200 kg · Groceries', pay: '$85', open: 'open 2 h', canAccept: true,
  });
  const people = cardOf(PEOPLE, false);
  assert.equal(people.detail, '1.4 km · 2 seats · 2 anglers');
  assert.equal(people.open, 'open 25 min');
  assert.equal(people.canAccept, false);
});

test('at a dock with an empty slot: the board with Accept on every card', () => {
  const model = paneModel(facts());
  assert.equal(model.title, 'Home dock');
  assert.equal(model.meta, '09:30 · $1,000');
  assert.equal(model.status, null);
  assert.equal(model.job, null);
  assert.deepEqual(model.cards.map(card => [card.id, card.canAccept]), [['home/1/0', true], ['home/2/0', true]]);
  assert.equal(model.note, null);
});

test('with a job in the slot: the job, the board without Accept, and why', () => {
  const model = paneModel(facts({ job: JOB, board: { open: [PEOPLE], gone: [JOB] } }));
  assert.deepEqual(model.job, { title: 'Supplies · Heron Arm', detail: 'Groceries, 200 kg · 1.4 km from Home dock', pay: '$85', canDrop: true });
  assert.equal(model.cards[0].canAccept, false);
  assert.equal(model.note, 'One job at a time: deliver yours first (Plan buys fuel).');
  assert.deepEqual(model.gone, [{ id: 'home/1/0', kind: 'supply', title: 'Heron Arm', detail: 'Taken by another operator' }]);
});

test('loading, an empty board, away from a dock, not working, never started', () => {
  assert.equal(paneModel(facts({ board: null })).note, 'Reading the board…');
  assert.equal(paneModel(facts({ board: { open: [], gone: [] } })).note, 'No work posted here right now.');
  const away = paneModel(facts({ dock: null, board: null, x: 0, z: 1000, nearestDock: HOME }));
  assert.equal(away.title, 'Work');
  assert.equal(away.status, 'No board here. Land at a dock and taxi up to its berth for work. Nearest: Home dock, 1.0 km N.');
  assert.deepEqual(away.cards, []);
  assert.equal(away.note, null);
  const parked = paneModel(facts({ working: false, dock: null, board: null, where: { kind: 'water', x: 1300, z: -600, headingDeg: 0 }, nearestDock: CABIN,
    lastSlip: { title: 'Supplies · Heron Arm', totalUsd: 85 }, jobsDone: 3 }));
  assert.equal(parked.status, 'At Heron Arm');
  assert.deepEqual(parked.lastSlip, { title: 'Supplies · Heron Arm', total: '$85', jobsDone: 3 });
  const fresh = paneModel(facts({ started: false, working: false, dock: null, board: null }));
  assert.equal(fresh.meta, '');
  assert.match(fresh.status, /^Fly jobs from dock to dock/);
});

test('W3: the Board | Plan switch at a dock, the pump and the wind under the heading', () => {
  const pump = { sells: true, usdPerKg: 2.1 };
  const board = paneModel(facts({ pump, fuelReal: true, windText: 'Wind W 10–15 kt' }));
  assert.equal(board.canSwitch, true);
  assert.equal(board.view, 'board');
  assert.equal(board.info, 'Fuel $2.10/kg · Wind W 10–15 kt');
  assert.equal(paneModel(facts({ view: 'plan', pump, fuelReal: true })).view, 'plan');
  assert.equal(paneModel(facts({ pump: { sells: false, usdPerKg: 0 }, fuelReal: true })).info, 'No fuel sold here');
  assert.equal(paneModel(facts({ pump, fuelReal: false })).info, 'Fuel free (Fuel & weight Off)');
  const away = paneModel(facts({ dock: null, view: 'plan' }));
  assert.equal(away.canSwitch, false, 'no plan away from a dock');
  assert.equal(away.view, 'board');
  assert.equal(away.info, null);
});
