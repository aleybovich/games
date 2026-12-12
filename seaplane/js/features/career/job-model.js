// Jobs: drawing one for a board, and the words on its card, objective and slip. Pure.
// A job is plain data (it is saved while accepted):
// { id, kind: 'supply' | 'passengers', origin: site, dest: site, distanceKm, kg, seats, goods, label,
//   special, newPlace, pay }
// where a site is { id, name, x, z } (x, z: the berth) and kg is the whole load (passengers: seats times
// PASSENGER_KG). pay is the number on the card (pay-model.js jobPay). label is the cargo label on the
// aircraft. Once accepted it also carries { grade, rewound } and, after a landing, landingScore (work-model.js).
// A special job (skill-model.js) also has a `skill` part; an outpost pier and a fire are berthless destinations.
import {
  BOARD_PASSENGER_SHARE,
  KIND_GOODS,
  KIND_PASSENGERS,
  PASSENGER_CARGO_LABEL,
  PASSENGER_KG,
  PASSENGER_KINDS,
  SKILL_LABELS,
  SPECIAL_GOODS,
  SPECIAL_PASSENGERS,
  SUPPLY_CARGO_LABEL,
  SUPPLY_GOODS,
  SUPPLY_MIN_KG,
  SUPPLY_STEP_KG,
} from './config.js';
import { jobPay } from './pay-model.js';
import { pick, randomInt } from './rand-model.js';

const METRES_PER_KM = 1000;
const KIND_TITLES = { supply: 'Supplies', passengers: 'Passengers' };

/** Direct distance between two sites' berths in km, to one decimal (as the card shows it, and as it is paid). */
export function distanceKm(from, to) {
  return Math.round(Math.hypot(to.x - from.x, to.z - from.z) / (METRES_PER_KM / 10)) / 10;
}

/** A copy of a site with only what a job keeps. */
function siteOf(site) {
  return { id: site.id, name: site.name, x: site.x, z: site.z };
}

/** A supply load from SUPPLY_MIN_KG up to what the aircraft carries, in steps. */
function drawSupplyLoad(rand, capacity, special, destKind) {
  const steps = Math.max(0, Math.floor((capacity.cargoKg - SUPPLY_MIN_KG) / SUPPLY_STEP_KG));
  const kg = SUPPLY_MIN_KG + randomInt(rand, 0, steps) * SUPPLY_STEP_KG;
  return { kg, seats: 0, goods: pick(rand, special ? SPECIAL_GOODS : KIND_GOODS[destKind] || SUPPLY_GOODS) };
}

/** One passenger up to a full cabin: "an angler", "3 anglers"; a special party goes by its name ("a film crew"). */
function drawPassengerLoad(rand, capacity, special, destKind) {
  const seats = randomInt(rand, 1, Math.max(1, capacity.seats));
  const kind = pick(rand, special ? SPECIAL_PASSENGERS : KIND_PASSENGERS[destKind] || PASSENGER_KINDS);
  const many = special ? kind[1] : seats + ' ' + kind[1];
  return { kg: seats * PASSENGER_KG, seats, goods: seats === 1 ? kind[0] : many };
}

/**
 * A job drawn with `rand` (a seeded generator: the same seed, the same job). posting: { id, origin,
 * dest, capacity: { cargoKg, seats } of the aircraft, special, newPlace (dest not found yet), payFactor }.
 */
export function drawJob(rand, posting) {
  const kind = rand() < BOARD_PASSENGER_SHARE ? 'passengers' : 'supply';
  const load = kind === 'passengers'
    ? drawPassengerLoad(rand, posting.capacity, posting.special, posting.dest.kind)
    : drawSupplyLoad(rand, posting.capacity, posting.special, posting.dest.kind);
  const job = {
    id: posting.id,
    kind,
    origin: siteOf(posting.origin),
    dest: siteOf(posting.dest),
    distanceKm: distanceKm(posting.origin, posting.dest),
    kg: load.kg,
    seats: load.seats,
    goods: load.goods,
    label: kind === 'passengers' ? PASSENGER_CARGO_LABEL : SUPPLY_CARGO_LABEL,
    special: !!posting.special,
    newPlace: !!posting.newPlace,
    pay: 0,
  };
  job.pay = jobPay(job, posting.payFactor);
  return job;
}

/** "Supplies · Heron Arm", "Scenic tour · Heron Arm": the objective's title and the slip's heading. */
export function jobTitle(job) {
  const kind = job.skill ? SKILL_LABELS[job.skill.kind] : KIND_TITLES[job.kind];
  return (kind || KIND_TITLES.supply) + ' · ' + job.dest.name;
}

/** "Groceries, 220 kg" or "2 anglers": what is aboard, in words (a water bomber job carries nothing: "Water"). */
export function cargoText(job) {
  return job.kind === 'passengers' || !(job.kg > 0) ? job.goods : job.goods + ', ' + Math.round(job.kg) + ' kg';
}
