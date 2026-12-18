// The station contract board: courier runs, bounties on named pilots, and supply orders. Pure.
import { mulberry32, hash2, pick } from './rng.js';
import { SYSTEMS_PER_GALAXY, sysDist, makeName, eventAt } from './galaxy.js';
import { GOODS, isContraband } from './economy.js';

const PARCELS = ['a sealed data core', 'medical isotopes', 'a diplomatic pouch', 'a crate of rare seeds', 'encrypted ledgers', 'a stasis-locked heirloom', 'prototype drive coils'];
const EPITHETS = ['the Butcher', 'Red Hand', 'Ninefingers', 'the Ghost', 'Old Iron', 'Quickdraw', 'the Saint', 'Blackwake'];
const OFFERS_PER_BOARD = 5;
const MAX_RANGE_LY = 24;
const MIN_RANGE_LY = 2;
const SUPPLY_GOODS = ['grain', 'medicine', 'machinery', 'alloys', 'electronics', 'textiles', 'ore'];

function pickDestination(rand, galaxy, here) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const candidate = galaxy.systems[Math.floor(rand() * SYSTEMS_PER_GALAXY)];
    const distance = sysDist(here, candidate);
    if (candidate !== here && distance < MAX_RANGE_LY && distance > MIN_RANGE_LY) return candidate;
  }
  return null;
}

/** The offers on a station's board on a day. The same station shows the same board all day. */
export function genOffers(galaxy, systemIndex, day, kills = 0) {
  const here = galaxy.systems[systemIndex];
  const rand = mulberry32(hash2(galaxy.index * 977 + systemIndex, day * 31 + 5));
  const richer = 1 + galaxy.index * 0.1; // later galaxies pay more and bite harder
  const offers = [];
  for (let k = 0; k < OFFERS_PER_BOARD; k++) {
    const dest = pickDestination(rand, galaxy, here);
    if (!dest) continue;
    const dist = sysDist(here, dest);
    const base = { id: `${galaxy.index}-${systemIndex}-${day}-${k}`, gal: galaxy.index, sys: dest.i, destName: dest.name, dist };
    const roll = rand();
    if (roll < 0.4) {
      offers.push({ ...base, type: 'courier', what: pick(rand, PARCELS), reward: Math.round((110 + dist * 30 + rand() * 90) * richer), deadline: day + Math.ceil(dist / 6) + 3 });
    } else if (roll < 0.7) {
      const goodId = pick(rand, SUPPLY_GOODS);
      const good = GOODS.find(g => g.id === goodId);
      const tonnes = 4 + Math.floor(rand() * 9);
      // pays well over market, and better still when the destination is in the news for wanting it
      const event = eventAt(galaxy.index, dest.i, day);
      const urgent = event && event.price[good.id] > 1 ? 1.4 : 1;
      if (isContraband(good, dest)) continue;
      offers.push({ ...base, type: 'supply', good: good.id, goodName: good.n, tonnes, reward: Math.round((good.b * tonnes * 1.9 + dist * 14) * urgent * richer), deadline: day + Math.ceil(dist / 5) + 5 });
    } else {
      offers.push({ ...base, type: 'bounty', name: makeName(rand, 2) + ' ' + pick(rand, EPITHETS), reward: Math.round((750 + rand() * 1100 + kills * 6) * (1 + galaxy.index * 0.15)) });
    }
  }
  return offers;
}

/** One line that says what a contract asks for. */
export function describeContract(contract, today) {
  if (contract.type === 'courier') return `Carry ${contract.what} to ${contract.destName}. Dock there by day ${contract.deadline} (today is day ${today}).`;
  if (contract.type === 'supply') return `Bring ${contract.tonnes} t of ${contract.goodName} to ${contract.destName} by day ${contract.deadline} (today is day ${today}). Buy it anywhere.`;
  return `A wanted pilot in a gilded Talon with escorts, last seen in ${contract.destName}. Jump there and destroy the target.`;
}

export function contractTitle(contract) {
  if (contract.type === 'courier') return `Courier run to ${contract.destName}`;
  if (contract.type === 'supply') return `Supply ${contract.tonnes} t ${contract.goodName} to ${contract.destName}`;
  return `Bounty: ${contract.name}`;
}

/** Contracts that have run out of time on `day` (bounties never expire). */
export function expiredContracts(missions, day) {
  return missions.filter(mission => mission.deadline != null && day > mission.deadline);
}

/**
 * Settles what docking at (gal, sys) completes. Mutates `career` (credits, cargo, missions) and
 * returns the list of { contract, paid } so the caller can announce them.
 */
export function settleOnDock(career) {
  const done = [];
  for (const mission of career.missions.slice()) {
    if (mission.gal !== career.gal || mission.sys !== career.sys) continue;
    if (mission.type === 'courier') done.push(mission);
    else if (mission.type === 'supply' && (career.cargo[mission.good] || 0) >= mission.tonnes) {
      career.cargo[mission.good] -= mission.tonnes;
      if (!career.cargo[mission.good]) delete career.cargo[mission.good];
      done.push(mission);
    }
  }
  for (const mission of done) {
    career.credits += mission.reward;
    career.earned += mission.reward;
    career.missions = career.missions.filter(other => other !== mission);
  }
  return done;
}
