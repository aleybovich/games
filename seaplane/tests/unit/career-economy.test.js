// Work mode W3: the Work economy levels, fuel priced by place, fuel by boat, upkeep and the ledger, the
// costs on the pay slip, the overdraft seam, and the calibration of ARCHITECTURE 4.20.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ECONOMY_DEFAULT, FUEL_CABIN_SELL_SHARE, FUEL_HOME_USD_PER_KG, FUEL_MAX_USD_PER_KG, OVERDRAFT_LIMIT_USD,
} from '../../js/features/career/config.js';
import {
  economyLevel, economyOf, emergencyQuote, fuelCostUsd, pumpAt, scaleCost, scalePay, standardFuelPrice,
} from '../../js/features/career/economy-model.js';
import {
  addBurn, addFlight, addTakeoff, copyCounters, createLedger, recordPurchase, restoreLedger, settleCosts, upkeepLabel, upkeepUsd,
} from '../../js/features/career/costs-model.js';
import { deliverySlip, quotePay, sumLines, withCosts } from '../../js/features/career/pay-model.js';
import { tripFuelKg } from '../../js/features/career/fuel-plan-model.js';
import { boardAt } from '../../js/features/career/board-model.js';
import { charge, createWork, restoreWork, spend } from '../../js/features/career/work-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };

/** Cabin ids on a lattice, each at its chunk's centre (a berth is somewhere in its chunk). */
function cabins(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const cx = (i % 21) - 10;
    const cz = Math.floor(i / 21) - 10;
    out.push({ id: cx + ',' + cz, name: 'C' + i, x: cx * 1000 + 500, z: cz * 1000 + 500 });
  }
  return out;
}

test('economy levels: Relaxed (the default) pays 30 % more and charges 30 % less; Standard as calibrated', () => {
  assert.equal(ECONOMY_DEFAULT, 'relaxed');
  assert.equal(economyLevel('standard'), 'standard');
  assert.equal(economyLevel('nonsense'), 'relaxed');
  assert.deepEqual(economyOf('standard'), { label: 'Standard', payFactor: 1, costsFactor: 1 });
  assert.equal(scalePay(338, 'standard'), 338);
  assert.equal(scalePay(338, 'relaxed'), 439);
  assert.equal(scaleCost(100, 'relaxed'), 70);
  assert.equal(scaleCost(100, 'standard'), 100);
});

test('fuel by place: home is cheapest, cabins dearer with distance, some sell none, deterministic', () => {
  assert.equal(standardFuelPrice(HOME, HOME), FUEL_HOME_USD_PER_KG);
  const all = cabins(441);
  const prices = all.map(site => standardFuelPrice(site, HOME));
  const selling = prices.filter(price => price != null);
  const share = selling.length / prices.length;
  assert.ok(share > FUEL_CABIN_SELL_SHARE - 0.1 && share < FUEL_CABIN_SELL_SHARE + 0.1, 'about 60 % sell fuel: ' + share);
  for (const price of selling) {
    assert.ok(price >= FUEL_HOME_USD_PER_KG && price <= FUEL_MAX_USD_PER_KG, String(price));
    assert.ok(Math.abs(price * 10 - Math.round(price * 10)) < 1e-9, 'in steps of 10 cents: ' + price);
  }
  const near = all.filter((site, i) => prices[i] != null && Math.hypot(site.x, site.z) < 2500).map(site => standardFuelPrice(site, HOME));
  const far = all.filter((site, i) => prices[i] != null && Math.hypot(site.x, site.z) > 9000).map(site => standardFuelPrice(site, HOME));
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(mean(near) < 4 && mean(far) > 5, `near ${mean(near)} far ${mean(far)}`);
  assert.deepEqual(all.map(site => standardFuelPrice(site, HOME)), prices, 'the same every time');
});

test('the pump at an economy level, and what fuel costs', () => {
  assert.deepEqual(pumpAt(HOME, HOME, 'standard'), { sells: true, usdPerKg: 3 });
  assert.deepEqual(pumpAt(HOME, HOME, 'relaxed'), { sells: true, usdPerKg: 2.1 });
  const dry = cabins(441).find(site => standardFuelPrice(site, HOME) == null);
  assert.deepEqual(pumpAt(dry, HOME, 'standard'), { sells: false, usdPerKg: 0 });
  assert.equal(fuelCostUsd(40, 3), 120);
  assert.equal(fuelCostUsd(-5, 3), 0);
});

test('fuel by boat: 40 kg at $12 plus $150 at Standard, 30 % less at Relaxed', () => {
  assert.deepEqual(emergencyQuote('standard'), { kg: 40, usd: 630 });
  assert.deepEqual(emergencyQuote('relaxed'), { kg: 40, usd: 441 });
});

test('upkeep: $8 a km and $50 a take-off at Standard; the label', () => {
  assert.equal(upkeepUsd(6, 1, 'standard'), 98);
  assert.equal(upkeepUsd(6, 1, 'relaxed'), 69);
  assert.equal(upkeepUsd(0, 0, 'standard'), 0);
  assert.equal(upkeepLabel(6.14, 1), 'Upkeep · 6.1 km, 1 take-off');
  assert.equal(upkeepLabel(12, 2), 'Upkeep · 12.0 km, 2 take-offs');
});

test('the ledger: km, take-offs and fuel counted, settled on a slip, restored tolerantly', () => {
  const ledger = createLedger();
  addFlight(ledger, 6000);
  addFlight(ledger, -5);
  addTakeoff(ledger);
  addBurn(ledger, 5.5);
  addBurn(ledger, -1);
  assert.equal(ledger.pendingKm, 6);
  assert.equal(ledger.takeoffsSinceInspection, 1);
  const settled = settleCosts(ledger, 'standard', 3);
  assert.deepEqual(settled.line, { id: 'upkeep', label: 'Upkeep · 6.0 km, 1 take-off', usd: -98 });
  assert.deepEqual(settled.fuel, { kg: 5.5, usd: 17 });
  assert.equal(ledger.pendingKm, 0);
  assert.equal(ledger.pendingTakeoffs, 0);
  assert.equal(ledger.km, 6, 'totals stay');
  assert.equal(ledger.kmSinceInspection, 6, 'the inspection counters stay (W4)');
  assert.equal(ledger.upkeepUsd, 98);
  assert.equal(settleCosts(ledger, 'standard', 3).line, null, 'nothing flown, no line');

  const back = restoreLedger({ km: 12, takeoffs: 'x', pendingKm: -3, kmSinceInspection: 4 });
  assert.equal(back.km, 12);
  assert.equal(back.takeoffs, 0);
  assert.equal(back.pendingKm, 0);
  assert.equal(back.kmSinceInspection, 4);
  assert.deepEqual(restoreLedger(null), createLedger());
  const copy = copyCounters(ledger, createLedger());
  assert.deepEqual(copy, ledger);
});

test('a purchase moves the tank average price', () => {
  const ledger = createLedger();
  const price = recordPurchase(ledger, { kg: 100, usd: 500 }, { kg: 100, usdPerKg: 3 });
  assert.equal(price, 4);
  assert.equal(ledger.fuelKg, 100);
  assert.equal(ledger.fuelUsd, 500);
  assert.equal(recordPurchase(ledger, { kg: 0, usd: 0 }, { kg: 0, usdPerKg: 3 }), 3);
});

const JOB = {
  id: 'home/0/0', kind: 'supply', kg: 190, seats: 0, distanceKm: 5, goods: 'Groceries',
  dest: { id: '1,-1', name: 'Heron Arm', x: 0, z: -5000 }, origin: HOME,
};

test('the slip: the economy line, pro rata on the pay accepted, upkeep charged, the net after the fuel burned', () => {
  const relaxed = Object.assign({}, JOB, { pay: scalePay(338, 'relaxed') });
  const slip = deliverySlip(relaxed, 190, 'Supplies · Heron Arm', 'Relaxed');
  assert.deepEqual(slip.lines.map(line => [line.id, line.usd]), [['base', 100], ['distance', 238], ['economy', 101]]);
  assert.equal(slip.lines[2].label, 'Relaxed economy +30%');
  assert.equal(slip.totalUsd, 439);
  const half = deliverySlip(relaxed, 95, 'x', 'Relaxed');
  assert.equal(half.totalUsd, 220, 'half delivered: half of what was accepted');
  const standard = deliverySlip(Object.assign({}, JOB, { pay: 338 }), 190, 'x', 'Standard');
  assert.equal(standard.lines.length, 2, 'no economy line at Standard');

  const costs = withCosts(standard, { line: { id: 'upkeep', label: 'Upkeep · 6.0 km, 1 take-off', usd: -98 }, fuel: { kg: 5.5, usd: 17 } });
  assert.equal(costs.totalUsd, 240);
  assert.equal(sumLines(costs.lines), costs.totalUsd, 'the lines add up');
  assert.equal(costs.netUsd, 223);
  assert.deepEqual(costs.fuel, { kg: 5.5, usd: 17 });
  assert.equal(standard.lines.length, 2, 'the slip given is left alone');
});

test('the calibration (ARCHITECTURE 4.20): a typical 5 km job grosses a few hundred and nets 55 to 70 % at Standard', () => {
  const grossUsd = quotePay('supply', 5, 190, 0).totalUsd;
  const flownKm = 5 * 1.2;
  const fuelKg = tripFuelKg(5);
  for (const usdPerKg of [3.0, 4.5, 6.0]) {
    const costsUsd = upkeepUsd(flownKm, 1, 'standard') + fuelCostUsd(fuelKg, usdPerKg);
    const share = (grossUsd - costsUsd) / grossUsd;
    assert.ok(share >= 0.55 && share <= 0.70, `net share ${share.toFixed(2)} at $${usdPerKg}/kg`);
  }
  assert.ok(grossUsd >= 200 && grossUsd <= 400, String(grossUsd));
  const people = quotePay('passengers', 5, 212, 2.5).totalUsd;
  assert.ok(Math.abs(people - grossUsd) / grossUsd < 0.2, 'passengers pay about the same for the same weight: ' + people);
  const shortest = quotePay('supply', 1, 60, 0).totalUsd - upkeepUsd(1.2, 1, 'standard') - fuelCostUsd(tripFuelKg(1), 3);
  assert.ok(shortest > 0, 'even the shortest, lightest job pays: ' + shortest);
});

test('boards price their jobs at the economy (payFactor)', () => {
  const input = { seed: 7, site: HOME, destinations: [JOB.dest], clockH: 1, taken: {} };
  const standard = boardAt(input).open;
  const relaxed = boardAt(Object.assign({ payFactor: 1.3 }, input)).open;
  assert.ok(standard.length > 0);
  relaxed.forEach((job, i) => {
    assert.equal(job.id, standard[i].id);
    assert.equal(job.pay, Math.round(standard[i].pay * 1.3));
  });
});

test('money: spend never goes into the red; charge does, or stops at a floor (the overdraft seam)', () => {
  const work = createWork();
  work.money = 100;
  assert.equal(spend(work, 150), false);
  assert.equal(charge(work, 150), true);
  assert.equal(work.money, -50);
  assert.equal(charge(work, OVERDRAFT_LIMIT_USD, -OVERDRAFT_LIMIT_USD), false, 'past the limit at a pump');
  assert.equal(charge(work, 100, -OVERDRAFT_LIMIT_USD), true);
  assert.equal(work.money, -150);
  assert.equal(charge(work, 0), false);
});

test('the journey saves the tank price and the ledger, and restores them tolerantly', () => {
  const fresh = createWork();
  assert.equal(fresh.tankUsdPerKg, FUEL_HOME_USD_PER_KG);
  assert.deepEqual(fresh.ledger, createLedger());
  const back = restoreWork({ started: true, tankUsdPerKg: 4.2, ledger: { km: 30, takeoffs: 5 } });
  assert.equal(back.tankUsdPerKg, 4.2);
  assert.equal(back.ledger.km, 30);
  assert.equal(back.ledger.takeoffs, 5);
  const damaged = restoreWork({ started: true, tankUsdPerKg: 'x', ledger: 'y' });
  assert.equal(damaged.tankUsdPerKg, FUEL_HOME_USD_PER_KG);
  assert.deepEqual(damaged.ledger, createLedger());
});
