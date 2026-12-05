// What the plan screen shows (PLAN 1.2, Plan screen), as plain data for plan-view.js: the fuel slider with
// trip fuel, reserve and cost, the load, the mass against MTOW, the take-off checks here and at the
// destination, the range and the warnings. Pure: the run estimate is passed in (aircraft.estimateRun).
// Warnings only: nothing is blocked but what the pump and the money allow.
import { OVERDRAFT_LIMIT_USD } from './config.js';
import { fuelCostUsd } from './economy-model.js';
import { money } from './format-model.js';
import {
  affordableKg, dryRangeKm, fuelStops, neededFuelKg, rangeKm, reserveFuelKg, suggestedStop, tripFuelKg,
} from './fuel-plan-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { takeoffCheck } from './takeoff-check-model.js';

const METRES_PER_KM = 1000;
const VERDICT_TEXT = { ok: 'OK', marginal: 'Marginal', short: 'Short' };
/** The mass bar's full width is this share above MTOW, so an overweight load shows past the mark. */
const MASS_BAR_OVER = 1.15;

function kg(value) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' kg';
}

/** "700 m", "1.4 km". */
function distanceText(metres) {
  if (!Number.isFinite(metres)) return '–';
  return metres < METRES_PER_KM ? Math.round(metres) + ' m' : (metres / METRES_PER_KM).toFixed(1) + ' km';
}

function rangeText(km) {
  if (!Number.isFinite(km)) return 'Unlimited';
  return km < 10 ? km.toFixed(1) + ' km' : Math.round(km) + ' km';
}

/** The slider's stops and where it stands: { stops, index, plannedKg, buyKg, costUsd }. */
function fuelChoice(facts, neededKg) {
  const canBuy = facts.fuelReal && facts.pump && facts.pump.sells;
  const roomKg = canBuy ? affordableKg(facts.moneyUsd, facts.pump.usdPerKg, OVERDRAFT_LIMIT_USD) : 0;
  const stops = canBuy ? fuelStops(facts.aboardKg, Math.min(facts.capacityKg, facts.aboardKg + Math.floor(roomKg))) : [facts.aboardKg];
  const asked = Number.isInteger(facts.fuelStopIndex) ? facts.fuelStopIndex : suggestedStop(stops, neededKg);
  const index = Math.max(0, Math.min(stops.length - 1, asked));
  const plannedKg = stops[index];
  const buyKg = plannedKg - facts.aboardKg;
  return { canBuy, stops, index, plannedKg, buyKg, costUsd: canBuy ? fuelCostUsd(buyKg, facts.pump.usdPerKg) : 0 };
}

function priceText(facts) {
  if (!facts.fuelReal) return 'Fuel is free at Fuel & weight Off';
  if (!facts.pump || !facts.pump.sells) return 'No fuel sold at ' + facts.dock.name;
  return 'Fuel here $' + facts.pump.usdPerKg.toFixed(2) + '/kg';
}

/** The fuel part: { real, canBuy, stops, index, plannedKg, buyKg, costUsd, tripKg, reserveKg, needKg, text, priceText, rangeKm }. */
function fuelPart(facts) {
  const tripKg = facts.job ? tripFuelKg(facts.job.distanceKm) : 0;
  const needKg = facts.job ? neededFuelKg(facts.job.distanceKm) : reserveFuelKg();
  const choice = fuelChoice(facts, needKg);
  const buying = choice.buyKg > 0 ? 'buy ' + kg(choice.buyKg) + ' · ' + money(choice.costUsd) : 'buy none';
  const trip = facts.job ? 'trip ' + kg(tripKg) + ' + reserve ' + kg(reserveFuelKg()) : 'reserve ' + kg(reserveFuelKg());
  return Object.assign(choice, {
    real: facts.fuelReal,
    tripKg,
    reserveKg: reserveFuelKg(),
    needKg,
    text: facts.fuelReal ? trip + ' · ' + buying : kg(facts.aboardKg) + ' aboard, free',
    priceText: priceText(facts),
    rangeKm: facts.fuelReal ? rangeKm(choice.plannedKg, false) : Infinity,
    dryRangeKm: facts.fuelReal ? dryRangeKm(choice.plannedKg, false) : Infinity,
  });
}

/** "Propane 120 kg · pilot 80 kg": what will be aboard. */
function loadText(facts) {
  const parts = [];
  if (facts.job && !facts.jobAboard) parts.push(cargoText(facts.job));
  for (const item of facts.cargo || []) parts.push(item.label + ', ' + kg(item.kg));
  parts.push('pilot ' + kg(facts.crewKg));
  return parts.join(' · ');
}

function massPart(facts, fuel) {
  const loadKg = facts.job && !facts.jobAboard ? facts.job.kg : 0;
  const massKg = facts.massKg + fuel.buyKg + loadKg;
  return {
    massKg,
    mtowKg: facts.mtowKg,
    over: massKg > facts.mtowKg,
    share: Math.min(1, massKg / (facts.mtowKg * MASS_BAR_OVER)),
    mtowShare: 1 / MASS_BAR_OVER,
    text: kg(massKg) + ' / ' + kg(facts.mtowKg),
  };
}

/** where: "here", "there, unloaded" (short: the title names the destination); label: how a warning names it. */
function checkRow(where, label, check) {
  return {
    label,
    where,
    verdict: check.verdict,
    verdictText: VERDICT_TEXT[check.verdict],
    /** "here · run 707 m of 975 m": the run against the straight water. */
    text: where + ' · run ' + distanceText(check.runM) + ' of ' + distanceText(check.waterM),
    flapDeg: check.flapDeg,
    runM: check.runM,
    waterM: check.waterM,
  };
}

/** The take-off checks: here at the planned mass, and at the destination with the load off and the trip burned. */
function checks(facts, fuel, mass, estimateRun) {
  const here = takeoffCheck({ massKg: mass.massKg, waterM: facts.dock.waterM, waterHeadingDeg: facts.dock.waterHeadingDeg },
    facts.forecast, estimateRun);
  const rows = [checkRow('here', 'Take-off here', here)];
  if (facts.job) {
    const massThere = mass.massKg - facts.job.kg - (facts.fuelReal ? fuel.tripKg : 0);
    const dest = facts.job.dest;
    const there = takeoffCheck({ massKg: massThere, waterM: dest.waterM, waterHeadingDeg: dest.waterHeadingDeg }, facts.forecast, estimateRun);
    rows.push(checkRow('there, unloaded', 'Take-off at ' + dest.name, there));
  }
  return rows;
}

function warnings(facts, fuel, mass, rows) {
  const out = [];
  if (fuel.real && fuel.plannedKg + 1e-6 < fuel.needKg) {
    const what = facts.job ? 'trip and reserve' : 'the reserve';
    out.push('Fuel below ' + what + ' by ' + kg(Math.ceil(fuel.needKg - fuel.plannedKg)));
  }
  if (mass.over) out.push('Over the maximum take-off mass by ' + kg(mass.massKg - mass.mtowKg));
  for (const row of rows) {
    if (row.verdict !== 'ok') out.push(row.label + ': ' + (row.verdict === 'short' ? 'not enough water' : 'little water to spare'));
  }
  const balanceUsd = facts.moneyUsd - fuel.costUsd;
  if (fuel.costUsd > 0 && balanceUsd < 0) out.push('Overdraft: the balance after the fuel is ' + money(balanceUsd));
  return out;
}

/**
 * facts: { fuelReal, dock ({ id, name, x, z, waterM, waterHeadingDeg }), pump ({ sells, usdPerKg }), aboardKg,
 * capacityKg, fuelStopIndex (null: suggested), moneyUsd, massKg (all-up now), mtowKg, crewKg, cargo (items
 * aboard not of the job), job (chosen or in the slot, or null), jobAboard, forecast }. estimateRun(facts) -> m.
 * -> { title, detail, fuel, load, mass, checks, warnings, go, chart }.
 */
export function planModel(facts, estimateRun) {
  const fuel = fuelPart(facts);
  const mass = massPart(facts, fuel);
  const rows = checks(facts, fuel, mass, estimateRun);
  const job = facts.job;
  return {
    title: job ? jobTitle(job) : 'Fuel at ' + facts.dock.name,
    detail: job ? job.distanceKm.toFixed(1) + ' km · pays ' + money(job.pay) + (facts.jobAboard ? ' · aboard' : '') : 'No job chosen: buy fuel only',
    fuel,
    load: loadText(facts),
    mass,
    checks: rows,
    warnings: warnings(facts, fuel, mass, rows),
    rangeText: 'Range ' + rangeText(fuel.rangeKm), // to the reserve: the reserve is never planned to be burned
    go: { label: job && !facts.jobAboard ? 'Go' : (fuel.buyKg > 0 ? 'Buy fuel' : 'Done') },
    chart: {
      dock: facts.dock, dest: job ? job.dest : null, rangeKm: fuel.rangeKm, dryRangeKm: fuel.dryRangeKm, forecast: facts.forecast,
      windText: facts.forecast && !facts.forecast.calm && facts.forecast.text ? 'Wind ' + facts.forecast.text : 'Wind calm',
    },
  };
}
