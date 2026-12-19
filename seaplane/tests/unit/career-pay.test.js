// Work mode: what a job pays, the pay slip, and the words of the cards and HUD.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FUEL_USD_PER_KG, NEW_PLACE_BONUS_USD, STREAK_MAX } from '../../js/features/career/config.js';
import { km, money, signedMoney } from '../../js/features/career/format-model.js';
import { deliverySlip, fuelChargeUsd, fuelCostUsd, jobPay, landingShare, quotePay, streakShare, sumLines } from '../../js/features/career/pay-model.js';
import { bearingText, chipText, dockTargetFor, objectiveFor } from '../../js/features/career/objective-model.js';

const SUPPLY = {
  id: 'home/0/0', kind: 'supply', kg: 220, seats: 0, distanceKm: 8, goods: 'Groceries', special: false, newPlace: false, pay: 432,
  dest: { id: '1,-1', name: 'Heron Arm', x: 0, z: -8000 }, origin: { id: 'home', name: 'Home dock', x: 0, z: 0 },
};
const PEOPLE = Object.assign({}, SUPPLY, { kind: 'passengers', kg: 170, seats: 2, goods: '2 anglers', pay: 368 });
const PLAIN = { title: 'Supplies · Heron Arm', grade: null, rewound: false, streak: 0, fuelKg: 0 };

test('pay: base plus a rate per km and load, whole dollars (the worked examples)', () => {
  assert.equal(quotePay('supply', 4.5, 230, 0), 205, '50 + 15 * 4.5 * 2.3');
  assert.equal(quotePay('supply', 8, 220, 0), 314);
  assert.equal(quotePay('passengers', 8, 170, 2), 274, '50 + 14 * 8 * 2');
  assert.equal(quotePay('supply', 0, 100, 0), 50, 'the base alone');
});

test('the number on the card: the Work level, a special half again, a new place a bonus on top', () => {
  assert.equal(jobPay(SUPPLY, 1), 314);
  assert.equal(jobPay(SUPPLY), 314);
  assert.equal(jobPay(SUPPLY, 1.3), 408);
  assert.equal(jobPay(Object.assign({}, SUPPLY, { special: true }), 1), 471);
  assert.equal(jobPay(Object.assign({}, SUPPLY, { newPlace: true }), 1.3), 408 + NEW_PLACE_BONUS_USD);
});

test('a plain delivery: one line, the pay on the card', () => {
  const slip = deliverySlip(SUPPLY, PLAIN);
  assert.deepEqual(slip, {
    jobId: 'home/0/0', title: 'Supplies · Heron Arm', lines: [{ id: 'pay', label: 'Delivery', usd: 432 }], totalUsd: 432,
  });
  assert.equal(deliverySlip(Object.assign({}, SUPPLY, { special: true }), PLAIN).lines[0].label, 'Special delivery');
});

test('a smooth landing tips, a streak adds, the fuel comes off; the lines add up', () => {
  const slip = deliverySlip(SUPPLY, Object.assign({}, PLAIN, { grade: 'A', streak: 2, fuelKg: 14.2 }));
  assert.deepEqual(slip.lines, [
    { id: 'pay', label: 'Delivery', usd: 432 },
    { id: 'landing', label: 'Smooth landing (A)', usd: 86 },
    { id: 'streak', label: '3 in a row', usd: 43 },
    { id: 'fuel', label: 'Fuel, 14 kg', usd: -28 },
  ]);
  assert.equal(slip.totalUsd, 432 + 86 + 43 - 28);
  assert.equal(slip.totalUsd, sumLines(slip.lines));
  assert.equal(deliverySlip(PEOPLE, Object.assign({}, PLAIN, { grade: 'B' })).lines[1].usd, 37);
  assert.equal(deliverySlip(SUPPLY, Object.assign({}, PLAIN, { grade: 'C' })).lines.length, 1, 'no tip below B');
  assert.equal(deliverySlip(SUPPLY, Object.assign({}, PLAIN, { grade: 'A', rewound: true })).lines.length, 1, 'no tip after a rewind');
  assert.equal(deliverySlip(SUPPLY, Object.assign({}, PLAIN, { fuelKg: 0.2 })).lines.length, 1, 'a splash of fuel is no line');
});

test('money never goes below zero: the fuel line charges what the slip and the money in hand can pay', () => {
  assert.equal(fuelChargeUsd(14.2, 432, 0), 28, 'the pay covers the fuel');
  assert.equal(fuelChargeUsd(500, 300, 100), 400, 'pay and money together');
  assert.equal(fuelChargeUsd(500, 0, 0), 0);
  assert.equal(fuelChargeUsd(500, 0, -50), 0, 'damaged money counts as none');
  assert.equal(fuelChargeUsd(500, 300), fuelCostUsd(500), 'money unknown: the full price');
  const cheap = Object.assign({}, SUPPLY, { pay: 60 });
  const slip = deliverySlip(cheap, Object.assign({}, PLAIN, { fuelKg: 200, moneyUsd: 15 }));
  assert.deepEqual(slip.lines[1], { id: 'fuel', label: 'Fuel, 200 kg', usd: -75 }, 'the slip shows what was charged');
  assert.equal(slip.totalUsd, -15);
  assert.equal(slip.totalUsd, sumLines(slip.lines));
  assert.ok(15 + slip.totalUsd >= 0);
  const plenty = deliverySlip(cheap, Object.assign({}, PLAIN, { fuelKg: 200, moneyUsd: 5000 }));
  assert.equal(plenty.lines[1].usd, -fuelCostUsd(200), 'with money enough: the full price');
});

test('bonus shares and the fuel price', () => {
  assert.equal(landingShare('A', false), 0.2);
  assert.equal(landingShare('B', false), 0.1);
  assert.equal(landingShare('D', false), 0);
  assert.equal(landingShare(null, false), 0);
  assert.equal(landingShare('A', true), 0);
  assert.equal(streakShare(0), 0);
  assert.equal(streakShare(1), 0.05);
  assert.equal(streakShare(40), STREAK_MAX);
  assert.equal(fuelCostUsd(10), 10 * FUEL_USD_PER_KG);
  assert.equal(fuelCostUsd(-3), 0);
});

test('words: money and distances', () => {
  assert.equal(money(1240), '$1,240');
  assert.equal(money(1234567.4), '$1,234,567');
  assert.equal(money(-50), '-$50');
  assert.equal(money(0), '$0');
  assert.equal(signedMoney(255), '+$255');
  assert.equal(signedMoney(-40), '-$40');
  assert.equal(km(6130), '6.1 km');
});

test('the objective: a dock to go to, the board, the job on its way, the berth to unload at', () => {
  const home = { id: 'home', name: 'Home dock', x: 0, z: 0 };
  const near = { name: 'Heron Arm', x: 1000, z: -1000 };
  assert.deepEqual(objectiveFor({ x: 0, z: 0, job: null, dock: home, nearestDock: home }),
    { title: 'Home dock', text: 'Press BOARD for the jobs posted here.', progress: null });
  assert.deepEqual(objectiveFor({ x: 0, z: 0, job: null, dock: null, nearestDock: near }),
    { title: 'Work', text: 'Work is posted at docks: Heron Arm, 1.4 km NE.', progress: null });
  const flying = objectiveFor({ x: 0, z: 0, job: SUPPLY, dock: null, nearestDock: near });
  assert.deepEqual(flying, { title: 'Supplies · Heron Arm', text: '8.0 km N · Groceries, 220 kg', progress: null });
  assert.equal(objectiveFor({ x: 0, z: 0, job: PEOPLE, dock: null, nearestDock: near }).text, '8.0 km N · 2 anglers');
  const close = objectiveFor({ x: 0, z: -7000, job: SUPPLY, dock: null, nearestDock: near });
  assert.equal(close.text, '1.0 km N · land and taxi up to the berth.');
  const there = objectiveFor({ x: 0, z: -8000, job: SUPPLY, dock: SUPPLY.dest, nearestDock: near });
  assert.equal(there.text, 'At the berth: press UNLOAD.');
  assert.equal(bearingText(0, 0, { x: -3000, z: 0 }), '3.0 km W');
  assert.equal(chipText(1240, null), '$1,240');
  assert.equal(chipText(1240, 6130), '$1,240 · 6.1 km');
  assert.equal(chipText(1240, 20), '$1,240', 'there already: no "0.0 km"');
});

test('the target with no job: the dock the objective names, with its name; none at a berth, with a job or no dock', () => {
  const near = { id: '3,-1', name: 'Heron Arm', x: 1000, z: -1000, headingDeg: 90 };
  const after = { x: 0, z: 0, job: null, dock: null, nearestDock: near };
  assert.deepEqual(dockTargetFor(after), { id: '3,-1', x: 1000, y: 0, z: -1000, label: 'Heron Arm' }, 'a fire put out: fly to the dock');
  assert.match(objectiveFor(after).text, /Heron Arm/, 'the dock the objective names');
  assert.equal(dockTargetFor(Object.assign({}, after, { dock: near })), null, 'at its berth: BOARD, no target');
  assert.equal(dockTargetFor(Object.assign({}, after, { job: SUPPLY })), null, "a job aboard: the job's stop is the target");
  assert.equal(dockTargetFor(Object.assign({}, after, { nearestDock: null })), null, 'no dock known');
  assert.equal(dockTargetFor(Object.assign({}, after, { x: 1010, z: -1010 })), null, 'at the dock already, before the berth counts');
  assert.ok(dockTargetFor(Object.assign({}, after, { x: 1040, z: -1000 })), 'taxiing up 40 m off: still marked');
});
