// What a job pays and the pay slip at delivery (PLAN 1.2, Economy). Pure.
// W2 pays the base and the distance part of the formula only: no multipliers, no quality bonuses,
// no costs. A slip is a list of lines so W3 (fuel and upkeep) and later pieces (landing, tip,
// conditions, repairs) add lines without changing how a slip is shown or saved.
import {
  PAY_PASSENGER_BASE_USD,
  PAY_PASSENGER_PER_KM_PER_SEAT_USD,
  PAY_SUPPLY_BASE_USD,
  PAY_SUPPLY_PER_KM_PER_100KG_USD,
} from './config.js';

const KG_PER_LOAD_UNIT = 100;

/** The kind's base pay and rate per km and load unit (100 kg of supplies, one passenger seat). */
function rates(kind) {
  if (kind === 'passengers') return { baseUsd: PAY_PASSENGER_BASE_USD, perKmUsd: PAY_PASSENGER_PER_KM_PER_SEAT_USD };
  return { baseUsd: PAY_SUPPLY_BASE_USD, perKmUsd: PAY_SUPPLY_PER_KM_PER_100KG_USD };
}

/** The load factor of the formula: seats for passengers, kg / 100 for supplies. */
export function loadFactor(kind, kg, seats) {
  return kind === 'passengers' ? seats : kg / KG_PER_LOAD_UNIT;
}

/**
 * The pay for a job: { baseUsd, distanceUsd, totalUsd } in whole dollars, the distance part being
 * the total less the base, so the lines of a slip always add up. distanceKm: the direct distance.
 */
export function quotePay(kind, distanceKm, kg, seats) {
  const rate = rates(kind);
  const totalUsd = Math.round(rate.baseUsd + rate.perKmUsd * distanceKm * loadFactor(kind, kg, seats));
  return { baseUsd: rate.baseUsd, distanceUsd: totalUsd - rate.baseUsd, totalUsd };
}

/** "6.1 km × 220 kg", "6.1 km × 2 seats": what the distance line was paid for. */
function distanceLabel(job) {
  const load = job.kind === 'passengers' ? job.seats + (job.seats === 1 ? ' seat' : ' seats') : job.kg + ' kg';
  return job.distanceKm.toFixed(1) + ' km × ' + load;
}

/**
 * Cargo the pilot left behind is paid pro rata (PLAN 1.2: partial deliveries, not passengers):
 * a line taking off the share not delivered, or null when everything arrived.
 */
function shortfallLine(job, quoteUsd, deliveredKg) {
  if (job.kind === 'passengers' || !(job.kg > 0)) return null;
  const delivered = Math.max(0, Math.min(job.kg, deliveredKg));
  if (job.kg - delivered < 0.5) return null;
  const paidUsd = Math.round((quoteUsd * delivered) / job.kg);
  return { id: 'short', label: 'Delivered ' + Math.round(delivered) + ' of ' + job.kg + ' kg', usd: paidUsd - quoteUsd };
}

/**
 * The pay slip for delivering `job` with `deliveredKg` of its load aboard (passengers: always all).
 * -> { jobId, title, lines: [{ id, label, usd }], totalUsd }. The lines add up to the total.
 */
export function deliverySlip(job, deliveredKg, title) {
  const quote = quotePay(job.kind, job.distanceKm, job.kg, job.seats);
  const lines = [
    { id: 'base', label: 'Base', usd: quote.baseUsd },
    { id: 'distance', label: distanceLabel(job), usd: quote.distanceUsd },
  ];
  const short = shortfallLine(job, quote.totalUsd, deliveredKg);
  if (short) lines.push(short);
  return { jobId: job.id, title, lines, totalUsd: sumLines(lines) };
}

/** The total of a slip's lines (W3's costs are negative lines). */
export function sumLines(lines) {
  let total = 0;
  for (const line of lines) total += line.usd;
  return total;
}
