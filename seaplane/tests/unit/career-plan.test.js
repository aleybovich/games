// Work mode W3: fuel planning (trip, reserve, range, the slider), the take-off check, straight water at
// home, and what the plan screen shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  affordableKg, dryRangeKm, fuelStops, neededFuelKg, rangeKm, reserveFuelKg, stopIndexFor, suggestedStop, tripFuelKg,
} from '../../js/features/career/fuel-plan-model.js';
import { plannedHeadwindMs, takeoffCheck, takeoffVerdict } from '../../js/features/career/takeoff-check-model.js';
import { straightWater } from '../../js/features/career/water-model.js';
import { planModel } from '../../js/features/career/plan-model.js';
import { WATER_MIN_M } from '../../js/features/career/config.js';

test('reserve, trip fuel and range from the aircraft as flown', () => {
  assert.ok(Math.abs(reserveFuelKg() - 40.8) < 1e-9, '30 minutes of cruise, about 40 kg');
  assert.ok(Math.abs(tripFuelKg(5) - 5.52) < 1e-9, '3 kg a leg plus 5 km x 1.2 x 0.42 kg');
  assert.equal(tripFuelKg(-1), 3);
  assert.ok(Math.abs(neededFuelKg(5) - 46.32) < 1e-9);
  assert.equal(rangeKm(30, false), 0, 'below the reserve: no range');
  assert.ok(Math.abs(rangeKm(84.8, false) - 41 / 0.42) < 1e-9);
  assert.ok(rangeKm(100, true) > rangeKm(100, false), 'in the air the take-off is behind');
  assert.ok(dryRangeKm(100, false) - rangeKm(100, false) > 90, 'the reserve band is about 97 km wide');
});

test('the fuel slider: the fuel aboard, then 5 kg steps up to the tank or what money buys', () => {
  assert.deepEqual(fuelStops(137.3, 160), [137.3, 140, 145, 150, 155, 160]);
  assert.deepEqual(fuelStops(140, 152), [140, 145, 150, 152]);
  assert.deepEqual(fuelStops(260, 260), [260], 'full: nothing to buy');
  assert.deepEqual(fuelStops(139.8, 140), [139.8], 'dust is not a step');
  const stops = fuelStops(20, 260);
  assert.equal(stops[stops.length - 1], 260);
  assert.equal(suggestedStop(stops, 46.3), stops.indexOf(50), 'the first stop holding trip and reserve');
  assert.equal(suggestedStop(fuelStops(80, 260), 46.3), 0, 'enough aboard: buy nothing');
  assert.equal(suggestedStop([20, 25], 46.3), 1, 'short of it: as much as there is');
  assert.equal(stopIndexFor(stops, 101), stops.indexOf(100));
  assert.equal(affordableKg(300, 3, 1500), 600);
  assert.equal(affordableKg(-2000, 3, 1500), 0);
  assert.equal(affordableKg(10, 0, 0), Infinity, 'free fuel');
});

test('the planned headwind: the low end of the forecast along the water, into the wind either way', () => {
  const west = { calm: false, fromDeg: 270, minKt: 10, maxKt: 15, text: 'W 10–15 kt' };
  assert.ok(Math.abs(plannedHeadwindMs(west, 90) - 5.14444) < 1e-6, 'along the water: all of it');
  assert.ok(Math.abs(plannedHeadwindMs(west, 270) - 5.14444) < 1e-6, 'either direction');
  assert.ok(plannedHeadwindMs(west, 0) < 1e-9, 'square across: none');
  assert.equal(plannedHeadwindMs({ calm: true, fromDeg: 0, minKt: 0 }, 90), 0);
  assert.equal(plannedHeadwindMs(null, 90), 0);
  assert.equal(plannedHeadwindMs(west, undefined), 0);
});

test('take-off verdicts: water against the run (1.5x fine, 1.1x marginal)', () => {
  assert.equal(takeoffVerdict(400, 600), 'ok');
  assert.equal(takeoffVerdict(400, 500), 'marginal');
  assert.equal(takeoffVerdict(400, 430), 'short');
  assert.equal(takeoffVerdict(Infinity, 4000), 'short');
  const asked = [];
  const estimate = facts => {
    asked.push(facts);
    return facts.massKg / 4;
  };
  const check = takeoffCheck({ massKg: 2000, waterM: 600, waterHeadingDeg: 90 }, { calm: false, fromDeg: 90, minKt: 10 }, estimate);
  assert.deepEqual(asked[0], { massKg: 2000, flapNotch: 1, headwindMs: 5.14444, powerScale: 1 });
  assert.equal(check.runM, 500);
  assert.equal(check.verdict, 'marginal');
  assert.equal(check.flapDeg, 15);
  assert.equal(takeoffCheck({ massKg: 2000 }, null, estimate).waterM, WATER_MIN_M, 'unknown water: the least a cabin has');
});

test('straight water through a point, both ways along a heading (home has no cabin record)', () => {
  // a channel 1 km long north to south, land beyond
  const heightAt = (x, z) => (Math.abs(x) < 100 && z > -600 && z < 400 ? -5 : 3);
  const along = straightWater(heightAt, 0, 0, 0);
  assert.equal(along.waterHeadingDeg, 0);
  assert.ok(Math.abs(along.waterM - 980) <= 20, String(along.waterM));
  assert.ok(straightWater(heightAt, 0, 0, 90).waterM < 200, 'across the channel');
  assert.equal(straightWater(() => -10, 0, 0, 0).waterM, 8000, 'open sea: capped each way');
});

/* ---- the plan screen ---- */

const DOCK = { id: '2,-1', name: 'Heron Arm', x: 2500, z: -500, headingDeg: 0, waterM: 720, waterHeadingDeg: 0 };
const JOB = {
  id: '2,-1/0/3', kind: 'supply', distanceKm: 5, kg: 320, seats: 0, goods: 'Timber', label: 'Supplies', fixed: false, pay: 500,
  dest: { id: '7,-1', name: 'Loon Cove', x: 7500, z: -500, waterM: 2000, waterHeadingDeg: 90 }, origin: DOCK,
};
/** A made-up estimate in the right range: 486 m at 1900 kg flaps 15, growing with the mass. */
const estimate = facts => 305 * Math.pow(facts.massKg / 1900, 1.35) * (1600 / (3500 - facts.massKg));

function facts(extra) {
  return Object.assign({
    fuelReal: true, dock: DOCK, pump: { sells: true, usdPerKg: 3 }, aboardKg: 30, capacityKg: 260, fuelStopIndex: null,
    moneyUsd: 1000, massKg: 1560 + 80 + 30, mtowKg: 2310, crewKg: 80, cargo: [], job: JOB, jobAboard: false,
    forecast: { calm: true, fromDeg: 0, minKt: 0, maxKt: 5, text: 'Calm' },
  }, extra);
}

test('plan: the suggested fuel holds trip and reserve, costs what the pump asks, and moves the mass', () => {
  const plan = planModel(facts(), estimate);
  assert.equal(plan.title, 'Supplies · Loon Cove');
  assert.equal(plan.fuel.plannedKg, 50, 'trip 5.5 + reserve 40.8: the first 5 kg step above');
  assert.equal(plan.fuel.buyKg, 20);
  assert.equal(plan.fuel.costUsd, 60);
  assert.equal(plan.fuel.text, 'trip 6 kg + reserve 41 kg · buy 20 kg · $60');
  assert.equal(plan.mass.massKg, 1670 + 20 + 320);
  assert.equal(plan.mass.over, false);
  assert.equal(plan.go.label, 'Go');
  assert.deepEqual(plan.warnings, []);
  assert.match(plan.rangeText, /^Range \d+(\.\d)? km$/);
  assert.equal(plan.checks.length, 2);
  assert.equal(plan.checks[0].label, 'Take-off here');
  assert.equal(plan.checks[1].label, 'Take-off at Loon Cove');
  assert.equal(plan.checks[1].where, 'there, unloaded');
  assert.equal(plan.checks[1].flapDeg, 15);
  assert.equal(plan.checks[0].text, 'here · run ' + Math.round(plan.checks[0].runM) + ' m of 720 m');
  assert.ok(plan.checks[1].runM < plan.checks[0].runM, 'lighter there: the load is off and the trip burned');
  const more = planModel(facts({ fuelStopIndex: plan.fuel.stops.length - 1 }), estimate);
  assert.equal(more.fuel.plannedKg, 260);
  assert.equal(more.fuel.costUsd, 690);
});

test('plan: an overweight load at short water warns (never blocks)', () => {
  const heavy = planModel(facts({ cargo: [{ label: 'Cargo', kg: 300 }], massKg: 1670 + 300, fuelStopIndex: 46 }), estimate);
  assert.equal(heavy.fuel.plannedKg, 260);
  assert.equal(heavy.mass.over, true);
  assert.equal(heavy.checks[0].verdict, 'short');
  assert.ok(heavy.warnings.some(text => /^Over the maximum take-off mass by \d+ kg$/.test(text)), heavy.warnings.join('|'));
  assert.ok(heavy.warnings.includes('Take-off here: not enough water'), heavy.warnings.join('|'));
  assert.equal(heavy.go.label, 'Go');
  assert.match(heavy.load, /^Timber, 320 kg · Cargo, 300 kg · pilot 80 kg$/);
});

test('plan: too little fuel, no pump, the job already aboard, fuel only, an overdraft', () => {
  const low = planModel(facts({ fuelStopIndex: 0 }), estimate);
  assert.deepEqual(low.warnings, ['Fuel below trip and reserve by 17 kg']);
  const dry = planModel(facts({ pump: { sells: false, usdPerKg: 0 } }), estimate);
  assert.deepEqual(dry.fuel.stops, [30]);
  assert.equal(dry.fuel.priceText, 'No fuel sold at Heron Arm');
  const aboard = planModel(facts({ jobAboard: true, massKg: 1670 + 320, cargo: [{ label: 'Supplies', kg: 320 }] }), estimate);
  assert.equal(aboard.go.label, 'Buy fuel');
  assert.equal(aboard.mass.massKg, 1670 + 320 + 20, 'the load is counted once');
  const fuelOnly = planModel(facts({ job: null, aboardKg: 100, massKg: 1740 }), estimate);
  assert.equal(fuelOnly.title, 'Fuel at Heron Arm');
  assert.equal(fuelOnly.go.label, 'Done', 'enough aboard for the reserve: nothing to buy');
  assert.equal(fuelOnly.checks.length, 1);
  const poor = planModel(facts({ moneyUsd: 30 }), estimate);
  assert.ok(poor.warnings.includes('Overdraft: the balance after the fuel is -$30'), poor.warnings.join('|'));
  const broke = planModel(facts({ moneyUsd: -1500 }), estimate);
  assert.deepEqual(broke.fuel.stops, [30], 'past the overdraft limit the pump sells nothing');
});

test('plan at Fuel & weight Off: fuel free and fixed, loads still weigh, no range', () => {
  const off = planModel(facts({ fuelReal: false, aboardKg: 180, massKg: 1560 + 80 + 180 }), estimate);
  assert.deepEqual(off.fuel.stops, [180]);
  assert.equal(off.fuel.costUsd, 0);
  assert.equal(off.fuel.text, '180 kg aboard, free');
  assert.equal(off.fuel.priceText, 'Fuel is free at Fuel & weight Off');
  assert.equal(off.rangeText, 'Range Unlimited');
  assert.equal(off.mass.massKg, 1820 + 320);
  assert.deepEqual(off.warnings, []);
  const there = off.checks[1];
  assert.ok(Math.abs(there.runM - estimate({ massKg: 1820 })) < 1e-9, 'no trip fuel burned at Off');
});
