// The people of a passenger job (a plain passenger flight and a scenic tour; a rescue has its survivors,
// rescue-model.js): taken at a dock they still have to come aboard there, and the job's load is aboard only once the
// last of them is in. Saved with the job as `aboard`: false while they are on the dock; a job of an older version (no
// field) or one taken where nobody can be shown has them in at once. The people themselves are the missions
// feature's (passengers-wiring.js). Pure.
import { DOCK_LINE, floatWords } from './float-words-model.js';

/** Does the job carry people who walk on and off at its docks (not survivors: they are a rescue run of their own)? */
export function carriesPeople(job) {
  if (!job || job.kind !== 'passengers' || !(job.seats > 0)) return false;
  return !(job.skill && job.skill.kind === 'rescue');
}

/** Are the job's passengers still on the dock they were picked up at? */
export function waitingAtOrigin(job) {
  return carriesPeople(job) && job.aboard === false;
}

/** The weight of the job's load aboard now (kg): passengers count once they are in. */
export function loadAboardKg(job) {
  if (!job) return 0;
  return waitingAtOrigin(job) ? 0 : job.kg;
}

/** Where the job asks the aircraft to go while its passengers wait: the dock it was taken at. */
export function pickupStop(job) {
  return { x: job.origin.x, y: 0, z: job.origin.z, label: job.origin.name, step: 'pickup', index: 0, of: 1 };
}

/** The job just taken: its passengers come aboard where it was taken (true), or are in at once (false). */
export function markTaken(job, showable) {
  if (carriesPeople(job)) job.aboard = !showable;
  return job;
}

/** "Your 3 anglers are aboard", "Your doctor is aboard": the toast when the last one is in. */
export function aboardText(job) {
  const goods = job.goods.replace(/^(a|an) /, '');
  return (job.seats === 1 ? 'Your ' + goods + ' is aboard' : 'Your ' + goods + ' are aboard') + '. Now to ' + job.dest.name;
}

/**
 * A line from the dock: the passengers on the deck throw it (getting out: those already up on it). Coming: the first
 * of them is still on the way down to the deck.
 */
const LINE_WORDS = { coming: 'Your passengers are coming down to throw you a line', pulling: 'Your passengers are pulling you in with a line' };

/**
 * What the pilot is asked while people step between the dock and the aircraft. landing: how a float lies to the deck
 * ({ ok, gapM }, or null); getting: 'in' | 'out'; alongside: a float lies against it already (held there: they
 * keep going though it rides a little off the fenders); line: the line from the dock (float-words-model.js DOCK_LINE).
 * -> words, e.g. "Lay a float against the dock: 3 m to go" (the rule of every dock, float-words-model.js).
 */
export function dockWords(landing, getting, alongside, line = DOCK_LINE.NONE) {
  const asked = floatWords({ landing, alongside, line }, LINE_WORDS);
  if (asked) return asked;
  return getting === 'in' ? 'Hold still: your passengers are coming aboard' : 'Hold still: your passengers are getting out';
}

/**
 * The aircraft was put somewhere (a reload, a tow, a rewind) while the passengers waited on the dock: near the dock
 * (within nearM of its berth) they are there still and come aboard as before; anywhere else they came along and are
 * in. -> true when they are now aboard.
 */
export function boardedByMove(job, at, nearM) {
  if (!waitingAtOrigin(job)) return false;
  if (Math.hypot(at.x - job.origin.x, at.z - job.origin.z) <= nearM) return false;
  job.aboard = true;
  return true;
}
