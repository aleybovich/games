// Fuel: flow against engine power, burning, endurance, refuelling. Pure: no DOM, no BABYLON, no sim.
import {
  CRITICAL_FUEL_KG,
  CRUISE_POWER,
  ENDURANCE_FINE_BELOW_MIN,
  ENDURANCE_STEP_MIN,
  FUEL_FLOW_FULL_KG_PER_H,
  FUEL_FLOW_IDLE_KG_PER_H,
  IDLE_RPM_FRACTION,
  LOW_FUEL_KG,
} from './config.js';

const SECONDS_PER_HOUR = 3600;
const MINUTES_PER_HOUR = 60;

function clamp01(value) {
  if (!(value > 0)) return 0; // also catches NaN
  return value < 1 ? value : 1;
}

/** Engine power 0..1 from the engine speed fraction the core reports (idle = 0, full speed = 1). */
export function powerFromRpm(rpmFraction) {
  return clamp01((rpmFraction - IDLE_RPM_FRACTION) / (1 - IDLE_RPM_FRACTION));
}

/** Fuel flow in kg/h of a running engine at `power` 0..1. */
export function fuelFlowKgPerH(power) {
  return FUEL_FLOW_IDLE_KG_PER_H + (FUEL_FLOW_FULL_KG_PER_H - FUEL_FLOW_IDLE_KG_PER_H) * clamp01(power);
}

/** Fuel flow used when an endurance "in cruise" is quoted. */
export function cruiseFlowKgPerH() {
  return fuelFlowKgPerH(CRUISE_POWER);
}

/** Fuel left after running at `power` for `seconds`; never below zero. */
export function burnFuel(fuelKg, power, seconds) {
  const burned = (fuelFlowKgPerH(power) * seconds) / SECONDS_PER_HOUR;
  const left = fuelKg - burned;
  return left > 0 ? left : 0;
}

/** Minutes the fuel lasts at a steady flow. Infinity when nothing is being burned. */
export function enduranceMin(fuelKg, flowKgPerH) {
  if (!(fuelKg > 0)) return 0;
  if (!(flowKgPerH > 0)) return Infinity;
  return (fuelKg / flowKgPerH) * MINUTES_PER_HOUR;
}

/** Endurance rounded down to the step the HUD shows, so the read-out changes rarely. */
export function displayEnduranceMin(minutes) {
  if (!Number.isFinite(minutes)) return minutes;
  const step = minutes < ENDURANCE_FINE_BELOW_MIN ? 1 : ENDURANCE_STEP_MIN;
  return Math.floor(minutes / step) * step;
}

/** 'empty' | 'critical' | 'low' | 'ok' */
export function fuelLevel(fuelKg) {
  if (!(fuelKg > 0)) return 'empty';
  if (fuelKg < CRITICAL_FUEL_KG) return 'critical';
  if (fuelKg < LOW_FUEL_KG) return 'low';
  return 'ok';
}

/** How much of `requestKg` fits in the tank. A missing request means "fill it up". */
export function refuelAmountKg(fuelKg, capacityKg, requestKg) {
  const room = Math.max(0, capacityKg - fuelKg);
  if (requestKg == null) return room;
  if (!(requestKg > 0)) return 0;
  return Math.min(room, requestKg);
}

/** A fuel quantity forced into what the tank can hold. */
export function clampFuelKg(fuelKg, capacityKg) {
  if (!(fuelKg > 0)) return 0;
  return Math.min(fuelKg, capacityKg);
}
