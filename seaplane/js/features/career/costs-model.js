// The work mode's running costs (PLAN 1.2, Costs): km flown and take-offs counted for upkeep, which the
// next pay slip charges, the fuel burned since the last slip (shown on it at what the tank cost), the
// tank's average price, and the counters W4's inspections will read. Pure.
// Saved inside `work` as `ledger`:
// { pendingKm, pendingTakeoffs, pendingFuelKg,      since the last pay slip (charged or shown on the next)
//   km, takeoffs,                                   all work flying
//   kmSinceInspection, takeoffsSinceInspection,     W4 resets these at an inspection
//   fuelKg, fuelUsd, upkeepUsd, boatCalls }         bought and paid, for the company screen later
import { UPKEEP_USD_PER_KM, UPKEEP_USD_PER_TAKEOFF } from './config.js';
import { scaleCost } from './economy-model.js';

const METRES_PER_KM = 1000;
const COUNTERS = [
  'pendingKm', 'pendingTakeoffs', 'pendingFuelKg', 'km', 'takeoffs', 'kmSinceInspection', 'takeoffsSinceInspection',
  'fuelKg', 'fuelUsd', 'upkeepUsd', 'boatCalls',
];

/** A ledger with nothing flown. */
export function createLedger() {
  const ledger = {};
  for (const name of COUNTERS) ledger[name] = 0;
  return ledger;
}

/** The ledger from the save: every counter checked on its own (a bad one reads 0). */
export function restoreLedger(saved) {
  const ledger = createLedger();
  if (!saved || typeof saved !== 'object') return ledger;
  for (const name of COUNTERS) {
    const value = saved[name];
    if (Number.isFinite(value) && value > 0) ledger[name] = value;
  }
  return ledger;
}

/** `metres` flown in the air. */
export function addFlight(ledger, metres) {
  if (!(metres > 0)) return;
  const km = metres / METRES_PER_KM;
  ledger.pendingKm += km;
  ledger.km += km;
  ledger.kmSinceInspection += km;
}

/** One take-off. */
export function addTakeoff(ledger) {
  ledger.pendingTakeoffs += 1;
  ledger.takeoffs += 1;
  ledger.takeoffsSinceInspection += 1;
}

/** `kg` of fuel burned. */
export function addBurn(ledger, kg) {
  if (kg > 0) ledger.pendingFuelKg += kg;
}

/** Copies every counter from one ledger to another (a rewind puts them back). Returns `to`. */
export function copyCounters(from, to) {
  for (const name of COUNTERS) to[name] = from[name];
  return to;
}

/** Upkeep for `km` flown and `takeoffs` at this economy level, whole dollars. */
export function upkeepUsd(km, takeoffs, level) {
  return scaleCost(km * UPKEEP_USD_PER_KM + takeoffs * UPKEEP_USD_PER_TAKEOFF, level);
}

/** "Upkeep · 6.1 km, 1 take-off". */
export function upkeepLabel(km, takeoffs) {
  return 'Upkeep · ' + km.toFixed(1) + ' km, ' + takeoffs + (takeoffs === 1 ? ' take-off' : ' take-offs');
}

/**
 * Closes the costs since the last slip: the upkeep line (null when nothing was flown) and the fuel burned
 * valued at the tank's price. The pending counters start again from 0.
 * -> { line: { id: 'upkeep', label, usd (negative) } | null, fuel: { kg, usd } }.
 */
export function settleCosts(ledger, level, tankUsdPerKg) {
  const usd = upkeepUsd(ledger.pendingKm, ledger.pendingTakeoffs, level);
  const flew = ledger.pendingKm > 0 || ledger.pendingTakeoffs > 0;
  const line = flew ? { id: 'upkeep', label: upkeepLabel(ledger.pendingKm, ledger.pendingTakeoffs), usd: -usd } : null;
  const fuelKg = ledger.pendingFuelKg;
  const fuel = { kg: fuelKg, usd: Math.round(fuelKg * (tankUsdPerKg || 0)) };
  ledger.upkeepUsd += usd;
  ledger.pendingKm = 0;
  ledger.pendingTakeoffs = 0;
  ledger.pendingFuelKg = 0;
  return { line, fuel };
}

/** A purchase at the pump: counted, and the tank's average price ($/kg) afterwards. */
export function recordPurchase(ledger, purchase, tank) {
  ledger.fuelKg += purchase.kg;
  ledger.fuelUsd += purchase.usd;
  const totalKg = tank.kg + purchase.kg;
  if (!(totalKg > 0)) return tank.usdPerKg;
  return (tank.kg * tank.usdPerKg + purchase.usd) / totalKg;
}
