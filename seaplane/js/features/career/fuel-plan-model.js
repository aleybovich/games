// Fuel planning for the work mode: trip fuel, the reserve, range and the fuel slider's stops. Pure.
// The figures are the aircraft as flown (config.js PLAN_*; ARCHITECTURE 4.20).
import {
  PLAN_CRUISE_KG_PER_H,
  PLAN_FUEL_STEP_KG,
  PLAN_KG_PER_KM,
  PLAN_LANDING_KG,
  PLAN_LEG_FIXED_KG,
  PLAN_RESERVE_MIN,
  PLAN_ROUTE_FACTOR,
} from './config.js';

const MINUTES_PER_HOUR = 60;
/** A stop closer than this to the fuel aboard is the fuel aboard (nothing worth buying). */
const STOP_EPSILON_KG = 0.5;

/** The reserve: PLAN_RESERVE_MIN minutes of cruise, in kg (about 41). */
export function reserveFuelKg() {
  return (PLAN_CRUISE_KG_PER_H * PLAN_RESERVE_MIN) / MINUTES_PER_HOUR;
}

/** Fuel a leg of `distanceKm` (direct) burns: taxi, take-off, climb and landing plus the route as flown. */
export function tripFuelKg(distanceKm) {
  return PLAN_LEG_FIXED_KG + Math.max(0, distanceKm) * PLAN_ROUTE_FACTOR * PLAN_KG_PER_KM;
}

/** What a leg needs aboard at departure: the trip and the reserve. */
export function neededFuelKg(distanceKm) {
  return tripFuelKg(distanceKm) + reserveFuelKg();
}

/**
 * How far (km, straight, still air) `fuelKg` goes before the reserve: from the water (a take-off and a
 * landing to come) or in the air (only the landing). Never below 0.
 */
export function rangeKm(fuelKg, airborne) {
  const fixedKg = airborne ? PLAN_LANDING_KG : PLAN_LEG_FIXED_KG;
  return Math.max(0, (fuelKg - reserveFuelKg() - fixedKg) / PLAN_KG_PER_KM);
}

/** The range with the reserve burned too (the dry-tank ring, the reserve band inside it). */
export function dryRangeKm(fuelKg, airborne) {
  return rangeKm(fuelKg + reserveFuelKg(), airborne);
}

/**
 * The fuel slider's stops: the fuel aboard first (buy nothing), then every PLAN_FUEL_STEP_KG above it up to
 * topKg (the tank, or what money allows), and topKg itself. Fuel is never taken out. -> kg values, rising.
 */
export function fuelStops(aboardKg, topKg) {
  const stops = [aboardKg];
  const top = Math.max(aboardKg, topKg);
  let kg = Math.ceil((aboardKg + STOP_EPSILON_KG) / PLAN_FUEL_STEP_KG) * PLAN_FUEL_STEP_KG;
  for (; kg <= top + 1e-9; kg += PLAN_FUEL_STEP_KG) stops.push(kg);
  if (top - stops[stops.length - 1] > STOP_EPSILON_KG) stops.push(top);
  return stops;
}

/** The stop nearest to `kg` (an index into stops). */
export function stopIndexFor(stops, kg) {
  let best = 0;
  for (let i = 1; i < stops.length; i++) {
    if (Math.abs(stops[i] - kg) < Math.abs(stops[best] - kg)) best = i;
  }
  return best;
}

/** The first stop that holds `neededKg`, or the last (a leg longer than the tank); 0 when aboard already does. */
export function suggestedStop(stops, neededKg) {
  for (let i = 0; i < stops.length; i++) {
    if (stops[i] >= neededKg) return i;
  }
  return stops.length - 1;
}

/**
 * The most fuel that can be bought at `usdPerKg` with `moneyUsd`, going no lower than -overdraftUsd, kg.
 * Infinity when it costs nothing.
 */
export function affordableKg(moneyUsd, usdPerKg, overdraftUsd) {
  if (!(usdPerKg > 0)) return Infinity;
  return Math.max(0, (moneyUsd + overdraftUsd) / usdPerKg);
}
