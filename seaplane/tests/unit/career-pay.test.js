// Work mode W2: what a job pays, the pay slip, the clock and the words of the cards and HUD.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_RATE, CLOCK_START_HOUR } from '../../js/features/career/config.js';
import { advanceClock, dayNumber, gameHoursFor, hourOfDay } from '../../js/features/career/clock-model.js';
import { clockText, km, money, openText, signedMoney } from '../../js/features/career/format-model.js';
import { deliverySlip, loadFactor, quotePay, sumLines } from '../../js/features/career/pay-model.js';
import { bearingText, chipText, objectiveFor } from '../../js/features/career/objective-model.js';

const SUPPLY = {
  id: 'home/0/0', kind: 'supply', kg: 220, seats: 0, distanceKm: 8, goods: 'Groceries',
  dest: { id: '1,-1', name: 'Heron Arm', x: 0, z: -8000 }, origin: { id: 'home', name: 'Home dock', x: 0, z: 0 },
};
const PEOPLE = Object.assign({}, SUPPLY, { kind: 'passengers', kg: 170, seats: 2, goods: '2 anglers' });

test('pay: base plus a rate per km and load unit, whole dollars (the worked examples)', () => {
  assert.deepEqual(quotePay('supply', 8, 220, 0), { baseUsd: 100, distanceUsd: 440, totalUsd: 540 });
  assert.deepEqual(quotePay('passengers', 8, 170, 2), { baseUsd: 70, distanceUsd: 352, totalUsd: 422 });
  assert.equal(quotePay('supply', 5, 190, 0).totalUsd, 338, 'the typical early job of ARCHITECTURE 4.20');
  assert.equal(loadFactor('supply', 150, 0), 1.5);
  assert.equal(loadFactor('passengers', 255, 3), 3);
  assert.ok(quotePay('supply', 2, 60, 0).totalUsd < quotePay('supply', 6, 60, 0).totalUsd, 'farther pays more');
  assert.ok(quotePay('supply', 4, 100, 0).totalUsd < quotePay('supply', 4, 300, 0).totalUsd, 'heavier pays more');
});

test('a pay slip lists base and distance and adds up to the quote', () => {
  const slip = deliverySlip(SUPPLY, 220, 'Supplies · Heron Arm');
  assert.equal(slip.jobId, 'home/0/0');
  assert.equal(slip.title, 'Supplies · Heron Arm');
  assert.deepEqual(slip.lines, [
    { id: 'base', label: 'Base', usd: 100 },
    { id: 'distance', label: '8.0 km × 220 kg', usd: 440 },
  ]);
  assert.equal(slip.totalUsd, 540);
  assert.equal(sumLines(slip.lines), 540);
  const people = deliverySlip(PEOPLE, 0, 'Passengers');
  assert.equal(people.lines[1].label, '8.0 km × 2 seats');
  assert.equal(people.totalUsd, 422, 'passengers are always all delivered');
});

test('cargo left behind is paid pro rata on a line of its own', () => {
  const slip = deliverySlip(SUPPLY, 110, 'x');
  assert.equal(slip.lines.length, 3);
  assert.deepEqual(slip.lines[2], { id: 'short', label: 'Delivered 110 of 220 kg', usd: -270 });
  assert.equal(slip.totalUsd, 270);
  assert.equal(deliverySlip(SUPPLY, 0, 'x').totalUsd, 0);
  assert.equal(deliverySlip(SUPPLY, 219.8, 'x').lines.length, 2, 'rounding dust is not a shortfall');
});

test('the clock: game hours from flight time, hour of day, days', () => {
  assert.equal(CLOCK_RATE, 4);
  assert.equal(gameHoursFor(900), 1, '15 minutes of flight are an hour of the day');
  assert.equal(gameHoursFor(-3), 0);
  assert.equal(gameHoursFor(Number.NaN), 0);
  assert.equal(advanceClock(2, 450), 2.5);
  assert.equal(advanceClock(0, 3600, 1), 1);
  assert.equal(hourOfDay(0), CLOCK_START_HOUR);
  assert.equal(hourOfDay(17.5), 1.5);
  assert.equal(dayNumber(15.9), 0);
  assert.equal(dayNumber(16), 1);
});

test('words: money, distances, clock times and time left on a board', () => {
  assert.equal(money(1240), '$1,240');
  assert.equal(money(1234567.4), '$1,234,567');
  assert.equal(money(-50), '-$50');
  assert.equal(money(0), '$0');
  assert.equal(signedMoney(255), '+$255');
  assert.equal(signedMoney(-40), '-$40');
  assert.equal(km(6130), '6.1 km');
  assert.equal(clockText(8), '08:00');
  assert.equal(clockText(13.6667), '13:40');
  assert.equal(clockText(23.999), '23:59');
  assert.equal(openText(2.1), 'open 2 h');
  assert.equal(openText(1.6), 'open 1 h 30');
  assert.equal(openText(0.42), 'open 25 min');
  assert.equal(openText(0.01), 'open 5 min');
  assert.equal(openText(0.995), 'open 1 h');
  assert.equal(openText(4), 'open 4 h');
  assert.equal(openText(3.997), 'open 4 h', 'to the nearest half hour, not down');
  assert.equal(openText(1.2), 'open 1 h');
});

test('the objective: a dock to go to, the board, the job on its way, the berth to unload at', () => {
  const home = { id: 'home', name: 'Home dock', x: 0, z: 0 };
  const near = { name: 'Heron Arm', x: 1000, z: -1000 };
  assert.deepEqual(objectiveFor({ x: 0, z: 0, job: null, dock: home, nearestDock: home }),
    { title: 'Home dock', text: 'Press BOARD for the jobs posted here.' });
  assert.deepEqual(objectiveFor({ x: 0, z: 0, job: null, dock: null, nearestDock: near }),
    { title: 'Work', text: 'Work is posted at docks: Heron Arm, 1.4 km NE.' });
  const flying = objectiveFor({ x: 0, z: 0, job: SUPPLY, dock: null, nearestDock: near });
  assert.deepEqual(flying, { title: 'Supplies · Heron Arm', text: '8.0 km N · Groceries, 220 kg' });
  const close = objectiveFor({ x: 0, z: -7000, job: SUPPLY, dock: null, nearestDock: near });
  assert.equal(close.text, '1.0 km N · land and taxi up to the berth.');
  const there = objectiveFor({ x: 0, z: -8000, job: SUPPLY, dock: SUPPLY.dest, nearestDock: near });
  assert.equal(there.text, 'At the berth: press UNLOAD.');
  assert.equal(bearingText(0, 0, { x: -3000, z: 0 }), '3.0 km W');
  assert.equal(chipText(1240, null), '$1,240');
  assert.equal(chipText(1240, 6130), '$1,240 · 6.1 km');
});
