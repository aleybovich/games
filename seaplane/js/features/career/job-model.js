// Jobs: drawing one for a board, and the words on its card, objective and slip. Pure.
// A job is plain data (it is saved while accepted):
// { id, kind: 'supply' | 'passengers', origin: site, dest: site, distanceKm, kg, seats, goods,
//   label, fixed, pay, postedH, closesH }
// where a site is { id, name, x, z, waterM?, waterHeadingDeg? } (x, z: the berth; its straight water for
// the take-off check, W3) and kg is the whole load (passengers: seats times PASSENGER_KG). pay is at the
// Work economy the board showed (W3). label is the cargo label on the aircraft; passengers are `fixed`.
import {
  BOARD_PASSENGER_SHARE,
  PASSENGER_CARGO_LABEL,
  PASSENGER_KG,
  PASSENGER_KINDS,
  PASSENGER_MAX_SEATS,
  PASSENGER_MIN_SEATS,
  SUPPLY_CARGO_LABEL,
  SUPPLY_GOODS,
  SUPPLY_MAX_KG,
  SUPPLY_MIN_KG,
  SUPPLY_STEP_KG,
} from './config.js';
import { quotePay } from './pay-model.js';
import { pick, randomInt } from './rand-model.js';

const METRES_PER_KM = 1000;
const KIND_TITLES = { supply: 'Supplies', passengers: 'Passengers' };

/** Direct distance between two sites' berths in km, to one decimal (as the card shows it, and as it is paid). */
export function distanceKm(from, to) {
  return Math.round(Math.hypot(to.x - from.x, to.z - from.z) / (METRES_PER_KM / 10)) / 10;
}

/** A copy of a site with only what a job keeps: also its straight water when known (W3's take-off check). */
function siteOf(site) {
  const out = { id: site.id, name: site.name, x: site.x, z: site.z };
  if (Number.isFinite(site.waterM)) out.waterM = site.waterM;
  if (Number.isFinite(site.waterHeadingDeg)) out.waterHeadingDeg = site.waterHeadingDeg;
  return out;
}

function drawSupplyLoad(rand) {
  const steps = (SUPPLY_MAX_KG - SUPPLY_MIN_KG) / SUPPLY_STEP_KG;
  return { kg: SUPPLY_MIN_KG + randomInt(rand, 0, steps) * SUPPLY_STEP_KG, seats: 0, goods: pick(rand, SUPPLY_GOODS) };
}

function drawPassengerLoad(rand) {
  const seats = randomInt(rand, PASSENGER_MIN_SEATS, PASSENGER_MAX_SEATS);
  const kind = pick(rand, PASSENGER_KINDS);
  return { kg: seats * PASSENGER_KG, seats, goods: seats === 1 ? kind[0] : seats + ' ' + kind[1] };
}

/**
 * A job drawn with `rand` (a seeded generator: the same seed, the same job).
 * posting: { id, origin, destinations (non-empty), postedH, closesH }.
 */
export function drawJob(rand, posting) {
  const kind = rand() < BOARD_PASSENGER_SHARE ? 'passengers' : 'supply';
  const dest = pick(rand, posting.destinations);
  const load = kind === 'passengers' ? drawPassengerLoad(rand) : drawSupplyLoad(rand);
  const km = distanceKm(posting.origin, dest);
  return {
    id: posting.id,
    kind,
    origin: siteOf(posting.origin),
    dest: siteOf(dest),
    distanceKm: km,
    kg: load.kg,
    seats: load.seats,
    goods: load.goods,
    label: kind === 'passengers' ? PASSENGER_CARGO_LABEL : SUPPLY_CARGO_LABEL,
    fixed: kind === 'passengers',
    pay: quotePay(kind, km, load.kg, load.seats).totalUsd,
    postedH: posting.postedH,
    closesH: posting.closesH,
  };
}

/** "Supplies · Heron Arm": the objective's title and the slip's heading. */
export function jobTitle(job) {
  return (KIND_TITLES[job.kind] || KIND_TITLES.supply) + ' · ' + job.dest.name;
}

/** "220 kg" or "2 seats": the load column of a card. */
export function loadText(job) {
  if (job.kind === 'passengers') return job.seats + (job.seats === 1 ? ' seat' : ' seats');
  return job.kg + ' kg';
}

/** "Groceries, 220 kg" or "2 anglers, 170 kg": what is aboard, in words. */
export function cargoText(job) {
  return job.goods + ', ' + Math.round(job.kg) + ' kg';
}
