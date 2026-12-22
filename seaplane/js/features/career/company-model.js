// Coast Air, the work game's own company (PLAN rows 55 and 60, ARCHITECTURE 4.18.4): captains who fly aircraft the
// player owns, take jobs off the same boards as the player and earn the player a share of their pay. Pure. One
// captain's state machine is captain-model.js; the shared board's taken cards board-claims-model.js.
//
// Time is played time: the company's clock (`clockS`) only goes forward, by the simulation time the work game flies
// (the wiring adds it step by step; nothing while the game is closed, paused, in a menu or on the crash screen; Turbo
// runs it as fast as the world), and back with a rewind: the whole company is the journey's, and the journey is rewind
// state (world-rewind-model.js), so the clock, the legs, the claims and the money paid go back together. Saved inside
// the journey as
// `work.company`:
// { v: 3, clockS, earnedUsd (the player's share of all captains' jobs, and of jobs given up part way), jobs (delivered),
//   captains: [captain-model.js], claims: board-claims-model.js, notice (a note to show once after the load, or null),
//   losses: [company-loss-model.js] (the aircraft captains wrecked, PLAN row 66; a save without them has none) }
// v 3 (PLAN row 64): a leg keeps its whole flight's length and marks (`flight`, `tourS`). A save of v 2 (PLAN row 60)
// is read as it is: a leg under way goes on by the timer it began with. A save of v 1 (PLAN row 55: pilots hired for
// a price on one route) is turned into captains by convertOldCompany.
import { CAPTAIN, COMPANY_NAME, PILOT_NAMES } from './company-config.js';
import { claimJob, createClaims, pruneClaims, releaseJob, restoreClaims } from './board-claims-model.js';
import { captainDock, changeDueS, createCaptain, restoreCaptain, settleCaptain, stopCaptain } from './captain-model.js';
import { restoreLosses } from './company-loss-model.js';
import { FLEET, PLANES } from './hangar-config.js';
import { addAircraft, aircraftById } from './hangar-model.js';
import { money } from './format-model.js';

export const COMPANY_VERSION = 3;
/** The saves read as captains: this version, and the one before whole flights (its legs have no `flight`). */
const CAPTAIN_VERSIONS = Object.freeze([2, COMPANY_VERSION]);
const CAPTAIN_ID_PREFIX = 'c';

/** A company with no captain yet. */
export function createCompany() {
  return {
    v: COMPANY_VERSION, clockS: 0, earnedUsd: 0, jobs: 0, captains: [], claims: createClaims(), notice: null, losses: [],
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/* ---- the save ---- */

/** Is this a company saved with captains (this version, or the one before whole flights), read as it is? */
export function isCaptainSave(saved) {
  return isPlainObject(saved) && CAPTAIN_VERSIONS.includes(saved.v);
}

/**
 * The company from a save with captains: a captain whose aircraft the hangar does not own, flies, or another captain
 * has is dropped (and so is one past CAPTAIN.MAX), the rest kept.
 */
export function restoreCompany(saved, hangar) {
  const company = createCompany();
  if (!isCaptainSave(saved)) return company;
  company.clockS = Math.max(0, finiteOr(saved.clockS, 0));
  company.earnedUsd = Math.max(0, finiteOr(saved.earnedUsd, 0));
  company.jobs = Math.max(0, Math.floor(finiteOr(saved.jobs, 0)));
  company.claims = restoreClaims(saved.claims);
  company.notice = typeof saved.notice === 'string' && saved.notice ? saved.notice : null;
  company.losses = restoreLosses(saved.losses);
  for (const entry of Array.isArray(saved.captains) ? saved.captains : []) {
    const aircraft = hangar && isPlainObject(entry) ? aircraftById(hangar, entry.aircraftId) : null;
    const captain = restoreCaptain(entry, company.clockS, aircraft ? aircraft.type : 'beaver');
    if (!captain || company.captains.length >= CAPTAIN.MAX) continue;
    if (company.captains.some(c => c.id === captain.id || c.aircraftId === captain.aircraftId)) continue;
    if (!hangar || !aircraftById(hangar, captain.aircraftId) || hangar.flown === captain.aircraftId) continue;
    company.captains.push(captain);
  }
  return company;
}

/** Is this a company saved before captains (PLAN row 55, v 1: pilots hired on a route)? */
export function isOldCompany(saved) {
  return isPlainObject(saved) && !isCaptainSave(saved) && Array.isArray(saved.pilots);
}

/** The pilots of an old company that can be read: [{ name, registration }], in the order hired, three at most. */
export function oldPilots(saved) {
  if (!isOldCompany(saved)) return [];
  const out = [];
  for (const pilot of saved.pilots) {
    if (out.length >= CAPTAIN.OLD_HIRE_USD.length) break;
    if (!isPlainObject(pilot) || typeof pilot.name !== 'string' || typeof pilot.registration !== 'string' || !pilot.registration) continue;
    if (out.some(p => p.registration === pilot.registration)) continue;
    out.push({ name: pilot.name, registration: pilot.registration });
  }
  return out;
}

function listText(items) {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** The one note after the load that says what became of the pilots. */
function convertedNotice(kept, dropped, refundUsd) {
  const parts = [];
  if (kept.length) {
    parts.push(COMPANY_NAME + ' has changed: ' + (kept.length === 1 ? 'your pilot\'s Beaver ' : 'your pilots\' Beavers ')
      + listText(kept.map(p => p.registration)) + (kept.length === 1 ? ' is' : ' are') + ' now yours, flown by '
      + (kept.length === 1 ? 'captain ' : 'captains ') + listText(kept.map(p => p.name)) + '. You keep '
      + Math.round(CAPTAIN.SHARE * 100) + ' % of the pay of each job.');
  }
  if (dropped.length) {
    parts.push('The hangar holds ' + FLEET.MAX_AIRCRAFT + ' aircraft, so ' + listText(dropped.map(p => p.name)) + ' left.');
  }
  parts.push('Refunded: ' + money(refundUsd) + '.');
  return parts.join(' ');
}

/**
 * An old company (v 1) as captains: each pilot's Beaver becomes an aircraft of the fleet (it keeps its registration),
 * flown by that pilot as a captain from the home dock; the hire price paid comes back less the Beaver's price ($8,000,
 * $14,000, $21,000). A pilot past the fleet's limit leaves, and their whole hire price comes back. The run under way
 * is not paid. The hangar is changed in place. -> { company, refundUsd }; company.notice says it once.
 */
export function convertOldCompany(saved, hangar) {
  const company = createCompany();
  company.clockS = Math.max(0, finiteOr(saved.clockS, 0));
  company.earnedUsd = Math.max(0, finiteOr(saved.earnedUsd, 0));
  const pilots = oldPilots(saved);
  const kept = [];
  const dropped = [];
  let refundUsd = 0;
  pilots.forEach((pilot, i) => {
    const paidUsd = CAPTAIN.OLD_HIRE_USD[i];
    const aircraft = addAircraft(hangar, 'beaver', pilot.registration);
    if (!aircraft) {
      dropped.push(pilot);
      refundUsd += paidUsd;
      return;
    }
    kept.push(pilot);
    refundUsd += paidUsd - PLANES.beaver.priceUsd;
    company.captains.push(createCaptain(CAPTAIN_ID_PREFIX + (company.captains.length + 1), pilot.name, aircraft.id, null, company.clockS));
  });
  if (pilots.length) company.notice = convertedNotice(kept, dropped, refundUsd);
  return { company, refundUsd };
}

/* ---- captains ---- */

/** The captain flying aircraft `aircraftId`, or null. */
export function captainOfAircraft(company, aircraftId) {
  return company.captains.find(captain => captain.aircraftId === aircraftId) || null;
}

/** The ids of the aircraft captains fly. */
export function captainAircraftIds(company) {
  return company.captains.map(captain => captain.aircraftId);
}

/**
 * What stands in the way of giving aircraft `aircraftId` to a captain, or null: 'full' (CAPTAIN.MAX fly) | 'unknown'
 * (not owned) | 'flown' (the player flies it) | 'busy' (a captain has it).
 */
export function assignBlock(company, hangar, aircraftId) {
  if (company.captains.length >= CAPTAIN.MAX) return 'full';
  if (!aircraftById(hangar, aircraftId)) return 'unknown';
  if (hangar.flown === aircraftId) return 'flown';
  return captainOfAircraft(company, aircraftId) ? 'busy' : null;
}

function mixSeed(seed, n) {
  let h = Math.imul((seed >>> 0) ^ 0x7f4a7c15, 0x9e3779b1) ^ Math.imul(n + 0x165667b1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/** The name of the next captain: a pick by the journey's seed and the captains assigned so far, past the names flying. */
export function nextCaptainName(company, seed, assigned) {
  const taken = new Set(company.captains.map(c => c.name));
  const start = mixSeed(seed, assigned) % PILOT_NAMES.length;
  for (let i = 0; i < PILOT_NAMES.length; i++) {
    const name = PILOT_NAMES[(start + i) % PILOT_NAMES.length];
    if (!taken.has(name)) return name;
  }
  return PILOT_NAMES[start];
}

/** The lowest captain id not in use ('c1', 'c2', 'c3'): the order captains act in on the same tick. */
function nextCaptainId(company) {
  for (let n = 1; ; n++) {
    const id = CAPTAIN_ID_PREFIX + n;
    if (!company.captains.some(c => c.id === id)) return id;
  }
}

/**
 * Gives aircraft `aircraftId` to a new captain (the caller has checked assignBlock): it starts at `home` (the home
 * dock) and looks at its board at once. seed: the journey's; assigned: how many captains were ever assigned (for the
 * name). -> the captain.
 */
export function assignCaptain(company, aircraftId, home, seed, assigned) {
  const captain = createCaptain(nextCaptainId(company), nextCaptainName(company, seed, assigned), aircraftId, home, company.clockS);
  company.captains.push(captain);
  company.captains.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return captain;
}

/**
 * The player takes a captain's aircraft back: the captain leaves at once. A job under way and not delivered goes back
 * on its board (while its slot has not posted the next card) and the player keeps their share of the part
 * flown, added to the company's total. type: the aircraft's. -> { captain, job, shareUsd }, or null for no such captain.
 */
export function takeBack(company, captainId, type) {
  const at = company.captains.findIndex(c => c.id === captainId);
  if (at < 0) return null;
  const captain = company.captains[at];
  const stopped = stopCaptain(captain, type, company.clockS);
  if (stopped.job) releaseJob(company.claims, stopped.job.id);
  company.earnedUsd += stopped.shareUsd;
  company.captains.splice(at, 1);
  return { captain, job: stopped.job, shareUsd: stopped.shareUsd };
}

/** Captains whose dock is not set yet (an old save's) are put at `home`. */
export function placeAtHome(company, home) {
  const dock = captainDock(home);
  for (const captain of company.captains) if (!captain.dock) captain.dock = dock;
}

/* ---- the clock goes on ---- */

/**
 * The jobs the other captains fly empty to take (a ferry leg's `forJob`): a captain looking for a dock to ferry to
 * leaves them out, so two never ferry to the same dock for the same job. -> (jobId) -> reserved.
 */
function reservedBy(company, captain) {
  return jobId => company.captains.some(other => other !== captain && other.leg && other.leg.kind === 'ferry'
    && other.leg.deliveredS == null && other.leg.forJob === jobId);
}

/** One step never settles more than this many changes (a guard: a step is a fraction of a second, a change takes minutes). */
const MAX_CHANGES_PER_STEP = 3000;

/**
 * The captain whose next change is due first at the company's clock, the lowest id of those due at the same time; null
 * when none is due. sights: Map captain -> what the world shows of its leg under way (captain-model.js).
 */
function firstDue(company, world, sights) {
  let first = null;
  let firstS = Infinity;
  for (const captain of company.captains) {
    const dueS = changeDueS(captain, world.typeOf(captain), company.clockS, sights.get(captain) || null, world.holdMaxS);
    if (dueS < firstS) [first, firstS] = [captain, dueS];
  }
  return first;
}

/** What the world shows of each captain's leg under way as the step begins: Map captain -> sight (world.sightOf). */
function sightsNow(company, world) {
  const sights = new Map();
  if (world.sightOf) for (const captain of company.captains) sights.set(captain, world.sightOf(captain));
  return sights;
}

/** Adds what a captain delivered (the events from `from` on) to the company's totals. */
function countDelivered(company, out, from) {
  for (let i = from; i < out.length; i++) {
    if (out[i].kind !== 'delivered') continue;
    company.jobs += 1;
    company.earnedUsd += out[i].shareUsd;
  }
}

/** Forgets the taken cards that no choice still to come can meet: over before the choice horizon. */
function forgetOver(company, world) {
  if (!world.over) return;
  const horizonS = choiceHorizonS(company);
  pruneClaims(company.claims, id => !world.over(id, horizonS));
}

/**
 * The clock no choice still to come can be made for before: the company's clock, or the time an idle captain is due to
 * choose for (earlier than the clock while its choice waits for the background). A card over by then is of no more use.
 */
function choiceHorizonS(company) {
  let horizonS = company.clockS;
  for (const captain of company.captains) if (!captain.leg) horizonS = Math.min(horizonS, captain.waitUntilS);
  return horizonS;
}

/**
 * Played time goes on by dtS seconds and the captains act: legs end, jobs are delivered (the player's share added to
 * the company's total), new jobs are taken off the shared board (claimed: gone for all) and ferries begun; the taken
 * cards whose slot has posted again are forgotten. The changes are settled one at a time in the order of their played time (of
 * equal times the lowest captain id first), so the same played time gives the same legs however it is cut into
 * steps: a captain who was due to look at a board first takes its best card, in a frame, a Turbo frame or a long step
 * alike. While the choice that is due first waits for something not known yet (a route or a board worked out in the
 * background: captain-model.js RETRY_S), no later change is settled either: when it is known, every change is settled
 * for its own time, so how fast the background is changes nothing. world: { over(jobId, clockS) (has the card's
 * slot posted the next one by then: posting-model.js isOver; omitted: never), holdMaxS, typeOf(captain), sightOf(captain) (what the world shows of its leg, or omitted), docks, board(dock, atS),
 * found(id), routeKm(from, to), flightOf(from, to, type) (the whole flight of a leg: captain-model.js flightFor) }.
 * -> what happened, in order (captain-model.js stepCaptain).
 */
export function advanceCompany(company, dtS, world) {
  const out = [];
  if (!(dtS > 0)) return out;
  company.clockS += dtS;
  const claim = jobId => claimJob(company.claims, jobId);
  const sights = sightsNow(company, world);
  for (let i = 0; i < MAX_CHANGES_PER_STEP; i++) {
    const captain = firstDue(company, world, sights);
    if (!captain) break;
    const facts = Object.assign({}, world, { type: world.typeOf(captain), claim, reserved: reservedBy(company, captain) });
    const start = out.length;
    if (!settleCaptain(captain, company.clockS, facts, sights.get(captain) || null, out)) break;
    sights.delete(captain); // it told of the leg under way as the step began, not of what follows
    countDelivered(company, out, start);
  }
  forgetOver(company, world);
  return out;
}
