// A Coast Air captain's aircraft wrecked in the world is lost (PLAN row 66, ARCHITECTURE 4.18.4, *A wreck is a loss*):
// the aircraft leaves the fleet, the captain goes, the leg under way is not paid, and the player is told. Pure: the
// wiring only reports the wreck the traffic told of (company-wiring.js, 'traffic:crash').
//
// A loss, saved with the company as `losses` (the last LOSS.KEPT): { n (its number), type, registration, captain (the
// name), cause ('wreck' | 'collision': it touched the player's aircraft), doing (what it was doing: DOING), place (the
// dock's name), unpaid (a job was under way and is not paid), atS (the company's clock), told (the player has had the
// HUD's card, or has seen the line in the Company view) }.
import { LOSS } from './company-config.js';
import { PLANES } from './hangar-config.js';
import { removeAircraft } from './hangar-model.js';

export const CAUSE = Object.freeze({ WRECK: 'wreck', COLLISION: 'collision' });

/** What the aircraft was doing when it was wrecked, and how the notes say it (`from`, `to`: which dock is named). */
const DOING = Object.freeze({
  moored: { at: 'from', words: place => 'at ' + place },
  'taxi-out': { at: 'from', words: place => 'taxiing out at ' + place },
  takeoff: { at: 'from', words: place => 'taking off from ' + place },
  flying: { at: 'to', words: place => 'on the way to ' + place },
  landing: { at: 'to', words: place => 'landing at ' + place },
  'taxi-in': { at: 'to', words: place => 'taxiing in at ' + place },
  arrived: { at: 'to', words: place => 'at ' + place },
});
const DOING_UNKNOWN = 'flying';

/** The traffic pilot's phases (plan-model.js: the kind of its plan, then its phase) as what a captain was doing. */
const DOING_OF_PHASE = Object.freeze({
  ferry: Object.freeze({ moored: 'moored', taxi: 'taxi-out', lineup: 'taxi-out', takeoff: 'takeoff', climb: 'takeoff', cruise: 'flying' }),
  arrive: Object.freeze({ final: 'landing', flare: 'landing', rollout: 'landing', taxi: 'taxi-in', moored: 'arrived' }),
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function own(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** What a wrecked aircraft was doing, from the traffic's crash event ({ kind, phase }): a key of DOING. */
export function doingOf(event) {
  const phases = own(DOING_OF_PHASE, event.kind) ? DOING_OF_PHASE[event.kind] : null;
  return phases && own(phases, event.phase) ? phases[event.phase] : DOING_UNKNOWN;
}

/**
 * What is told of a wreck. event: the traffic's 'traffic:crash' ({ kind, phase, byPlayer, x, z }); from, to: the docks
 * ({ name, x, z }) of the flight the aircraft was on (the same dock twice for one moored with no flight). A collision
 * with the player is told by the nearer of the two docks, any other wreck by the dock it was leaving or coming to.
 * -> { cause, doing, place }.
 */
export function wreckFacts(event, from, to) {
  const doing = doingOf(event);
  if (!event.byPlayer) return { cause: CAUSE.WRECK, doing, place: (DOING[doing].at === 'from' ? from : to).name };
  const nearer = distance(event, from) <= distance(event, to) ? from : to;
  return { cause: CAUSE.COLLISION, doing, place: nearer.name };
}

function nextNumber(losses) {
  let most = 0;
  for (const loss of losses) most = Math.max(most, loss.n);
  return most + 1;
}

/** The job of the captain's leg under way that is not delivered yet (it will not be paid), or null. */
function unpaidJob(captain) {
  const leg = captain.leg;
  return leg && leg.kind === 'job' && leg.deliveredS == null ? leg.job : null;
}

/**
 * Captain `captainId`'s aircraft is wrecked (facts: wreckFacts): the aircraft leaves the fleet (hangar-model.js
 * removeAircraft: the others keep their ids and registrations), the captain goes and its place is free, and the loss
 * is noted. The leg under way is not paid, not even the part flown; its job stays taken (the claim is kept until its
 * slot posts the next card: a job with people who were in a wreck is not put back on a board). What was earned before
 * stays. The company and the hangar are changed in place. -> { captain, aircraft, job (the one not paid, or null),
 * loss }, or null: no such captain, or its aircraft is not one that can be lost.
 */
export function loseAircraft(company, hangar, captainId, facts) {
  const at = company.captains.findIndex(captain => captain.id === captainId);
  if (at < 0) return null;
  const captain = company.captains[at];
  const aircraft = removeAircraft(hangar, captain.aircraftId);
  if (!aircraft) return null;
  company.captains.splice(at, 1);
  const job = unpaidJob(captain);
  const loss = {
    n: nextNumber(company.losses), type: aircraft.type, registration: aircraft.registration, captain: captain.name,
    cause: facts.cause, doing: facts.doing, place: facts.place, unpaid: !!job, atS: company.clockS, told: false,
  };
  company.losses.push(loss);
  if (company.losses.length > LOSS.KEPT) company.losses.splice(0, company.losses.length - LOSS.KEPT);
  return { captain, aircraft, job, loss };
}

/* ---- telling the player ---- */

/** The first loss the player has not been told of, or null. */
export function untoldLoss(company) {
  return company.losses.find(loss => !loss.told) || null;
}

/** The player has been told of every loss (the Company view was opened: its lines say them). -> true when one was new. */
export function tellAll(company) {
  let changed = false;
  for (const loss of company.losses) {
    changed = changed || !loss.told;
    loss.told = true;
  }
  return changed;
}

/** The player dismisses the line of loss number `n` in the Company view: it is forgotten. -> true when it was there. */
export function dismissLoss(company, n) {
  const at = company.losses.findIndex(loss => loss.n === n);
  if (at < 0) return false;
  company.losses.splice(at, 1);
  return true;
}

/** The registrations of the aircraft lost and still listed: a new aircraft never takes one of them. */
export function lostRegistrations(company) {
  return company.losses.map(loss => loss.registration);
}

/* ---- the words ---- */

/** "Sea Eagle C-GFLA". */
function aircraftText(loss) {
  const plane = own(PLANES, loss.type) ? PLANES[loss.type] : null;
  return (plane ? plane.name : loss.type) + ' ' + loss.registration;
}

function doingWords(loss) {
  return DOING[own(DOING, loss.doing) ? loss.doing : DOING_UNKNOWN].words(loss.place);
}

const COLLISION_WORDS = 'in a collision with your aircraft near ';

/**
 * The note in the HUD: "Ragnhild wrecked Sea Eagle C-GFLA landing at Gannet Cove. The aircraft is lost and its job is
 * not paid." or "Ragnhild's Sea Eagle C-GFLA was wrecked in a collision with your aircraft near Gannet Cove. The
 * aircraft is lost."
 */
export function lostText(loss) {
  const what = loss.cause === CAUSE.COLLISION
    ? loss.captain + '\'s ' + aircraftText(loss) + ' was wrecked ' + COLLISION_WORDS + loss.place
    : loss.captain + ' wrecked ' + aircraftText(loss) + ' ' + doingWords(loss);
  return what + '. The aircraft is lost' + (loss.unpaid ? ' and its job is not paid.' : '.');
}

/**
 * The line in the Company view: "Lost: Sea Eagle C-GFLA, wrecked landing at Gannet Cove" or "Lost: Sea Eagle C-GFLA,
 * wrecked in a collision with your aircraft near Gannet Cove".
 */
export function lostLine(loss) {
  const how = loss.cause === CAUSE.COLLISION ? COLLISION_WORDS + loss.place : doingWords(loss);
  return 'Lost: ' + aircraftText(loss) + ', wrecked ' + how;
}

/* ---- the save ---- */

/** A saved loss as it can be kept, or null: a number not seen before, a registration, the rest with defaults. */
function restoreLoss(saved, kept) {
  if (!isPlainObject(saved) || !Number.isInteger(saved.n) || saved.n < 1 || kept.some(loss => loss.n === saved.n)) return null;
  if (typeof saved.registration !== 'string' || !saved.registration || typeof saved.type !== 'string') return null;
  return {
    n: saved.n, type: saved.type, registration: saved.registration, captain: typeof saved.captain === 'string' ? saved.captain : '',
    cause: saved.cause === CAUSE.COLLISION ? CAUSE.COLLISION : CAUSE.WRECK, doing: own(DOING, saved.doing) ? saved.doing : DOING_UNKNOWN,
    place: typeof saved.place === 'string' ? saved.place : '', unpaid: saved.unpaid === true,
    atS: Number.isFinite(saved.atS) ? Math.max(0, saved.atS) : 0, told: saved.told === true,
  };
}

/** The losses of a save (missing in a save before PLAN row 66: none), the last LOSS.KEPT of those that can be read. */
export function restoreLosses(saved) {
  const kept = [];
  for (const entry of Array.isArray(saved) ? saved : []) {
    const loss = restoreLoss(entry, kept);
    if (loss) kept.push(loss);
  }
  return kept.slice(-LOSS.KEPT);
}
