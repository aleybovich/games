// What a job pays and the pay slip at delivery (PLAN 1.2). Pure.
// A job has one price, the number on its card. The slip adds what the flight earned on top (a smooth
// landing, a streak) and takes off the fuel put in since the last slip: a short list of lines that
// add up to the total.
import {
  BOMBER_BASE_USD,
  BOMBER_PER_KM_USD,
  FUEL_USD_PER_KG,
  LANDING_TIP,
  NEW_PLACE_BONUS_USD,
  PAY_PASSENGER_BASE_USD,
  PAY_PASSENGER_PER_KM_PER_SEAT_USD,
  PAY_SUPPLY_BASE_USD,
  PAY_SUPPLY_PER_KM_PER_100KG_USD,
  RESCUE_CALL_OUT_USD,
  RESCUE_PAY_FACTOR,
  SKILL_PAY_FACTOR,
  SKILL_PAY_LABELS,
  SKILL_TIP_FROM_SCORE,
  SKILL_TIP_LABELS,
  SKILL_TIP_MAX,
  SPECIAL_PAY_FACTOR,
  STREAK_MAX,
  STREAK_STEP,
} from './config.js';

const KG_PER_LOAD_UNIT = 100;
const FULL_SCORE = 100;
/** Fuel below this is not worth a line. */
const FUEL_SHOWN_KG = 0.5;

/** The pay at Normal for carrying a load: base + rate * km * load (seats, or kg / 100), whole dollars. */
export function quotePay(kind, distanceKm, kg, seats) {
  if (kind === 'passengers') return Math.round(PAY_PASSENGER_BASE_USD + PAY_PASSENGER_PER_KM_PER_SEAT_USD * distanceKm * seats);
  return Math.round(PAY_SUPPLY_BASE_USD + PAY_SUPPLY_PER_KM_PER_100KG_USD * distanceKm * (kg / KG_PER_LOAD_UNIT));
}

/** The pay at Normal for a fire put out `distanceKm` from the dock: a base and a rate per km (no load is carried). */
export function quoteBomber(distanceKm) {
  return Math.round(BOMBER_BASE_USD + BOMBER_PER_KM_USD * distanceKm);
}

/** What multiplies the plain rate of a special job: a rescue's, else the scenic tour's and the supply run's. */
function skillFactor(skill) {
  if (!skill) return 1;
  return skill.kind === 'rescue' ? RESCUE_PAY_FACTOR : SKILL_PAY_FACTOR;
}

/**
 * The number on a job's card. job: { kind, distanceKm, kg, seats, special, newPlace, skill }; payFactor: the
 * Work level's (1 at Normal). A "Special" pays SPECIAL_PAY_FACTOR times; a scenic tour and a supply run
 * SKILL_PAY_FACTOR times; a rescue RESCUE_PAY_FACTOR times the passenger rate for its survivors over the whole
 * route, plus the call-out; a water bomber job by the distance to its fire. A place not found yet adds a bonus.
 */
export function jobPay(job, payFactor) {
  const level = Number.isFinite(payFactor) ? payFactor : 1;
  const kind = job.skill ? job.skill.kind : null;
  if (kind === 'bomber') return Math.round(quoteBomber(job.distanceKm) * level);
  const factor = level * (job.special ? SPECIAL_PAY_FACTOR : 1) * skillFactor(job.skill);
  const callOut = kind === 'rescue' ? Math.round(RESCUE_CALL_OUT_USD * level) : 0;
  return Math.round(quotePay(job.kind, job.distanceKm, job.kg, job.seats) * factor) + callOut + (job.newPlace ? NEW_PLACE_BONUS_USD : 0);
}

/** What a card offers: the pay and, for weather and wind (outlook-model.js), its bonus. */
export function offeredPay(job) {
  return job.pay + (job.bonus && job.bonus.usd > 0 ? job.bonus.usd : 0);
}

/** The share of the pay a streak adds: `streak` deliveries in a row before this one. */
export function streakShare(streak) {
  return Math.min(STREAK_MAX, Math.max(0, streak) * STREAK_STEP);
}

/** The share of the pay a landing of this grade tips (none after a rewind). */
export function landingShare(grade, rewound) {
  return rewound ? 0 : LANDING_TIP[grade] || 0;
}

/** What `kg` of fuel costs, whole dollars. */
export function fuelCostUsd(kg) {
  return Math.round(Math.max(0, kg) * FUEL_USD_PER_KG);
}

/** The share of the pay a skill score (0..100, or null) tips: nothing up to SKILL_TIP_FROM_SCORE, SKILL_TIP_MAX at 100. */
export function skillTipShare(score, rewound) {
  if (rewound || !Number.isFinite(score)) return 0;
  const share = (score - SKILL_TIP_FROM_SCORE) / (FULL_SCORE - SKILL_TIP_FROM_SCORE);
  return SKILL_TIP_MAX * Math.min(1, Math.max(0, share));
}

/** The tip line: the skill's for a skill job ("Smooth flying (94)"), else the landing's; null for no tip. */
function tipLine(job, facts) {
  if (job.skill) {
    if (!SKILL_TIP_LABELS[job.skill.kind]) return null; // a rescue is not tipped
    const usd = Math.round(job.pay * skillTipShare(facts.skillScore, facts.rewound));
    const label = SKILL_TIP_LABELS[job.skill.kind] + ' (' + Math.round(facts.skillScore) + ')';
    return usd > 0 ? { id: 'skill', label, usd } : null;
  }
  const tip = Math.round(job.pay * landingShare(facts.grade, facts.rewound));
  return tip > 0 ? { id: 'landing', label: 'Smooth landing (' + facts.grade + ')', usd: tip } : null;
}

/** The weather and wind bonus decided when the card was drawn: "Fog +20 %". */
function weatherLine(job) {
  const bonus = job.bonus;
  return bonus && bonus.usd > 0 ? { id: 'weather', label: bonus.label, usd: bonus.usd } : null;
}

function bonusLines(job, facts) {
  const lines = [];
  const weather = weatherLine(job);
  if (weather) lines.push(weather);
  const tip = tipLine(job, facts);
  if (tip) lines.push(tip);
  const streak = Math.round(job.pay * streakShare(facts.streak));
  if (streak > 0) lines.push({ id: 'streak', label: (facts.streak + 1) + ' in a row', usd: streak });
  return lines;
}

/** The first line's words: "Delivery", "Special delivery", "Scenic tour", ... */
function payLabel(job) {
  if (job.skill) return SKILL_PAY_LABELS[job.skill.kind];
  return job.special ? 'Special delivery' : 'Delivery';
}

/**
 * What the fuel line charges: the fuel's price, but never more than the slip's other lines and the money in hand
 * (`moneyUsd`; unknown: no limit) can pay, so money never goes below zero and the slip shows what was charged.
 */
export function fuelChargeUsd(fuelKg, earnedUsd, moneyUsd) {
  const cost = fuelCostUsd(fuelKg);
  if (!Number.isFinite(moneyUsd)) return cost;
  return Math.min(cost, Math.max(0, earnedUsd + Math.max(0, moneyUsd)));
}

/**
 * The pay slip for delivering `job`. facts: { title, grade (the last landing's, or null), rewound (the
 * job was flown with a rewind), streak (deliveries in a row before this one), fuelKg (put in since the
 * last slip), skillScore (a skill job's score, 0..100 or null; skill-model.js), moneyUsd (the money in hand: the
 * fuel is charged only as far as the slip and the money go; optional) }.
 * -> { jobId, title, lines: [{ id, label, usd }], totalUsd }. The lines add up to the total. Line ids: pay,
 * weather (job.bonus), landing (or skill, for a skill job), streak, fuel.
 */
export function deliverySlip(job, facts) {
  const lines = [{ id: 'pay', label: payLabel(job), usd: job.pay }].concat(bonusLines(job, facts));
  if (facts.fuelKg >= FUEL_SHOWN_KG) {
    const charged = fuelChargeUsd(facts.fuelKg, sumLines(lines), facts.moneyUsd);
    lines.push({ id: 'fuel', label: 'Fuel, ' + Math.round(facts.fuelKg) + ' kg', usd: -charged });
  }
  return { jobId: job.id, title: facts.title, lines, totalUsd: sumLines(lines) };
}

/** The total of a slip's lines. */
export function sumLines(lines) {
  let total = 0;
  for (const line of lines) total += line.usd;
  return total;
}
