// What a job pays and the pay slip at delivery (PLAN 1.2, Economy). Pure.
// The base and the distance part of the formula, the Work economy's pay factor (W3), no quality bonuses
// yet. A slip is a list of lines so pieces add lines (W3: upkeep; later: landing, tip, conditions,
// repairs) without changing how a slip is shown or saved; the fuel burned is shown beside the lines,
// not charged again (it was paid at the pump).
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
function shortfallLine(job, payUsd, deliveredKg) {
  if (job.kind === 'passengers' || !(job.kg > 0)) return null;
  const delivered = Math.max(0, Math.min(job.kg, deliveredKg));
  if (job.kg - delivered < 0.5) return null;
  const paidUsd = Math.round((payUsd * delivered) / job.kg);
  return { id: 'short', label: 'Delivered ' + Math.round(delivered) + ' of ' + job.kg + ' kg', usd: paidUsd - payUsd };
}

/**
 * The economy's share of the pay the job was accepted at ("Relaxed economy +30%"), or null at Standard.
 * economyLabel: the level's name.
 */
function economyLine(job, quoteUsd, economyLabel) {
  const payUsd = Number.isFinite(job.pay) ? job.pay : quoteUsd;
  if (payUsd === quoteUsd) return null;
  const percent = Math.round((payUsd / quoteUsd - 1) * 100);
  const label = (economyLabel || 'Economy') + ' economy ' + (percent < 0 ? '' : '+') + percent + '%';
  return { id: 'economy', label, usd: payUsd - quoteUsd };
}

/**
 * The pay slip for delivering `job` with `deliveredKg` of its load aboard (passengers: always all).
 * job.pay is what it was accepted at (the economy's factor included). economyLabel: the level's name for
 * the economy line. -> { jobId, title, lines: [{ id, label, usd }], totalUsd }. The lines add up to the total.
 */
export function deliverySlip(job, deliveredKg, title, economyLabel) {
  const quote = quotePay(job.kind, job.distanceKm, job.kg, job.seats);
  const lines = [
    { id: 'base', label: 'Base', usd: quote.baseUsd },
    { id: 'distance', label: distanceLabel(job), usd: quote.distanceUsd },
  ];
  const economy = economyLine(job, quote.totalUsd, economyLabel);
  if (economy) lines.push(economy);
  const short = shortfallLine(job, sumLines(lines), deliveredKg);
  if (short) lines.push(short);
  return { jobId: job.id, title, lines, totalUsd: sumLines(lines) };
}

/** The total of a slip's lines (W3's costs are negative lines). */
export function sumLines(lines) {
  let total = 0;
  for (const line of lines) total += line.usd;
  return total;
}

/**
 * The slip with the costs since the last one (costs-model.js settleCosts): the upkeep line charged, the
 * fuel burned shown as { kg, usd } (paid at the pump) and the job's net after it. A new slip object.
 */
export function withCosts(slip, costs) {
  const lines = costs.line ? slip.lines.concat([costs.line]) : slip.lines.slice();
  const totalUsd = sumLines(lines);
  return Object.assign({}, slip, { lines, totalUsd, fuel: costs.fuel, netUsd: totalUsd - costs.fuel.usd });
}
