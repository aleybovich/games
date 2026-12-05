import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITICAL_FUEL_KG, FUEL_FLOW_FULL_KG_PER_H, FUEL_FLOW_IDLE_KG_PER_H, IDLE_RPM_FRACTION, LOW_FUEL_KG,
} from '../../js/features/aircraft/config.js';
import {
  burnFuel, clampFuelKg, cruiseFlowKgPerH, displayEnduranceMin, enduranceMin, fuelFlowKgPerH, fuelLevel,
  powerFromRpm, refuelAmountKg,
} from '../../js/features/aircraft/fuel-model.js';

const FULL_TANK_KG = 260; // sim.aircraft.fuelCapacityKg

test('power follows the engine speed from idle (0) to full (1)', () => {
  assert.equal(powerFromRpm(IDLE_RPM_FRACTION), 0);
  assert.equal(powerFromRpm(1), 1);
  assert.equal(powerFromRpm(0), 0, 'a stopped engine makes no power');
  assert.equal(powerFromRpm(NaN), 0);
  assert.ok(Math.abs(powerFromRpm((1 + IDLE_RPM_FRACTION) / 2) - 0.5) < 1e-12);
});

test('fuel flow: about 25 kg/h at idle, about 95 kg/h at full power, linear between', () => {
  assert.equal(fuelFlowKgPerH(0), FUEL_FLOW_IDLE_KG_PER_H);
  assert.equal(fuelFlowKgPerH(1), FUEL_FLOW_FULL_KG_PER_H);
  assert.ok(FUEL_FLOW_IDLE_KG_PER_H >= 20 && FUEL_FLOW_IDLE_KG_PER_H <= 30);
  assert.ok(FUEL_FLOW_FULL_KG_PER_H >= 90 && FUEL_FLOW_FULL_KG_PER_H <= 100);
  assert.equal(fuelFlowKgPerH(0.5), (FUEL_FLOW_IDLE_KG_PER_H + FUEL_FLOW_FULL_KG_PER_H) / 2);
  assert.equal(fuelFlowKgPerH(2), FUEL_FLOW_FULL_KG_PER_H, 'clamped');
});

test('a full tank lasts about three hours in cruise', () => {
  const hours = enduranceMin(FULL_TANK_KG, cruiseFlowKgPerH()) / 60;
  assert.ok(hours > 2.7 && hours < 3.5, `${hours} h`);
});

test('burning takes fuel in proportion to time and never goes below zero', () => {
  const left = burnFuel(100, 1, 3600);
  assert.ok(Math.abs(left - (100 - FUEL_FLOW_FULL_KG_PER_H)) < 1e-9 || left === 0);
  assert.ok(Math.abs(burnFuel(100, 0, 360) - (100 - FUEL_FLOW_IDLE_KG_PER_H / 10)) < 1e-9);
  assert.equal(burnFuel(1, 1, 3600), 0);
});

test('endurance: zero without fuel, Infinity without flow', () => {
  assert.equal(enduranceMin(0, 50), 0);
  assert.equal(enduranceMin(50, 0), Infinity);
  assert.equal(enduranceMin(50, 100), 30);
});

test('the endurance read-out moves in 5-minute steps, single minutes when short', () => {
  assert.equal(displayEnduranceMin(134.9), 130);
  assert.equal(displayEnduranceMin(29.7), 29);
  assert.equal(displayEnduranceMin(Infinity), Infinity);
});

test('fuel state bands', () => {
  assert.equal(fuelLevel(0), 'empty');
  assert.equal(fuelLevel(CRITICAL_FUEL_KG - 1), 'critical');
  assert.equal(fuelLevel(LOW_FUEL_KG - 1), 'low');
  assert.equal(fuelLevel(LOW_FUEL_KG), 'ok');
});

test('refuelling fills up to the capacity; no amount means fill it up', () => {
  assert.equal(refuelAmountKg(200, 260, 100), 60);
  assert.equal(refuelAmountKg(200, 260, 20), 20);
  assert.equal(refuelAmountKg(200, 260), 60);
  assert.equal(refuelAmountKg(200, 260, -5), 0);
  assert.equal(refuelAmountKg(270, 260, 5), 0);
  assert.equal(clampFuelKg(300, 260), 260);
  assert.equal(clampFuelKg(-1, 260), 0);
});
