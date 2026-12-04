// The Work economy setting (PLAN 1.2, Difficulty options) and fuel priced by place. Pure.
// Prices in config.js are Standard; Relaxed pays more and charges less (ECONOMY_LEVELS).
import {
  ECONOMY_DEFAULT,
  ECONOMY_LEVELS,
  EMERGENCY_CALLOUT_USD,
  EMERGENCY_FUEL_KG,
  EMERGENCY_FUEL_USD_PER_KG,
  FUEL_CABIN_BASE_USD_PER_KG,
  FUEL_CABIN_SELL_SHARE,
  FUEL_HOME_USD_PER_KG,
  FUEL_JITTER_USD_PER_KG,
  FUEL_MAX_USD_PER_KG,
  FUEL_NEAR_KM,
  FUEL_PRICE_STEP_USD,
  FUEL_REMOTE_USD_PER_KG_PER_KM,
  FUEL_SEED,
  HOME_SITE_ID,
} from './config.js';
import { hashString, mixSeed } from './rand-model.js';

const METRES_PER_KM = 1000;
const UINT32_RANGE = 4294967296;
const CENTS = 100;

/** The level's settings ({ label, payFactor, costsFactor }); an unknown level reads as the default. */
export function economyOf(level) {
  return ECONOMY_LEVELS[level] || ECONOMY_LEVELS[ECONOMY_DEFAULT];
}

/** The level itself when known, else the default. */
export function economyLevel(level) {
  return ECONOMY_LEVELS[level] ? level : ECONOMY_DEFAULT;
}

/** A job's pay at this level, whole dollars. */
export function scalePay(usd, level) {
  return Math.round(usd * economyOf(level).payFactor);
}

/** A cost at this level, whole dollars. */
export function scaleCost(usd, level) {
  return Math.round(usd * economyOf(level).costsFactor);
}

/** Two numbers in [0, 1) from a site id: whether it sells fuel, and where its price sits. */
function siteDraws(siteId) {
  const a = mixSeed(FUEL_SEED, hashString(siteId), 1);
  const b = mixSeed(FUEL_SEED, hashString(siteId), 2);
  return { sell: a / UINT32_RANGE, jitter: b / UINT32_RANGE };
}

function roundToStep(usd) {
  return Math.round(usd / FUEL_PRICE_STEP_USD) * FUEL_PRICE_STEP_USD;
}

/**
 * The Standard fuel price at a site ({ id, x, z }; home: { x, z } of the home berth), $/kg, or null
 * when it sells none. Home sells the cheapest; a cabin's price grows with its distance from home.
 */
export function standardFuelPrice(site, home) {
  if (site.id === HOME_SITE_ID) return FUEL_HOME_USD_PER_KG;
  const draws = siteDraws(site.id);
  if (draws.sell >= FUEL_CABIN_SELL_SHARE) return null;
  const awayKm = Math.hypot(site.x - home.x, site.z - home.z) / METRES_PER_KM;
  const remote = Math.max(0, awayKm - FUEL_NEAR_KM) * FUEL_REMOTE_USD_PER_KG_PER_KM;
  const jitter = (draws.jitter * 2 - 1) * FUEL_JITTER_USD_PER_KG;
  const price = Math.min(FUEL_MAX_USD_PER_KG, FUEL_CABIN_BASE_USD_PER_KG + remote + jitter);
  return Math.max(FUEL_HOME_USD_PER_KG, roundToStep(price));
}

/** A site's pump at this economy level: { sells, usdPerKg } (usdPerKg 0 when it sells none), to the cent. */
export function pumpAt(site, home, level) {
  const standard = standardFuelPrice(site, home);
  if (standard == null) return { sells: false, usdPerKg: 0 };
  return { sells: true, usdPerKg: Math.round(standard * economyOf(level).costsFactor * CENTS) / CENTS };
}

/** What `kg` costs at `usdPerKg`, whole dollars. */
export function fuelCostUsd(kg, usdPerKg) {
  return Math.round(Math.max(0, kg) * usdPerKg);
}

/** Fuel by boat at this level: { kg, usd }. */
export function emergencyQuote(level) {
  const standard = EMERGENCY_FUEL_KG * EMERGENCY_FUEL_USD_PER_KG + EMERGENCY_CALLOUT_USD;
  return { kg: EMERGENCY_FUEL_KG, usd: scaleCost(standard, level) };
}
