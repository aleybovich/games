// Events on a work flight (PLAN 1.2): a distress call, a rough engine, a fuel leak. Pure.
// One seeded roll per flight leg decides whether the leg has an event and which: the same journey and leg, the same
// event, so a reload or a rewind does not roll again. A leg begins when the aircraft has left a berth and is in the
// air. Two quiet legs follow every event, and the first legs of a journey are quiet. Saved with the journey:
//   legs: legs begun; legOpen: a leg is under way (until the next berth); quietLegs: legs still without a roll
//   event: { kind, leg, atS, flownS, roll, fired } the event of this leg, or null. kind: 'call' (a distress call
//          heard in flight), 'dockCall' (one waiting at the next dock, as a paid job), 'rough', 'leak'. atS: it
//          comes after this many seconds in the air; flownS: seconds in the air so far; roll: 0..1 for its details.
//   call:  { state: 'offer' | 'taken', leftS, text, run } a distress call heard in flight (run: rescue-model.js)
import {
  EVENTS_DEFAULT, EVENT_DELAY_MAX_S, EVENT_DELAY_MIN_S, EVENT_QUIET_LEGS, EVENT_RATES, EVENT_SALT, EVENT_SHARES,
} from './config.js';
import { mixSeed, seededRandom } from './rand-model.js';
import { validRun } from './rescue-model.js';

export const EVENT_KINDS = EVENT_SHARES.map(share => share[0]);

/** The chance that a leg has an event at this Events setting (an unknown value: the default's). */
export function eventRate(level) {
  return level in EVENT_RATES ? EVENT_RATES[level] : EVENT_RATES[EVENTS_DEFAULT];
}

/** The kind a roll 0..1 picks by the shares. */
export function kindFor(roll) {
  let upTo = 0;
  for (const [kind, share] of EVENT_SHARES) {
    upTo += share;
    if (roll < upTo) return kind;
  }
  return EVENT_SHARES[EVENT_SHARES.length - 1][0];
}

/**
 * The event of leg number `leg` of the journey with `seed`, or null (most legs). level: the Events setting; facts:
 * { fuelReal (Fuel & weight is Real: without it a leak share is no event) }.
 */
export function rollLeg(seed, leg, level, facts) {
  const rand = seededRandom(mixSeed(seed, leg, EVENT_SALT));
  if (rand() >= eventRate(level)) return null;
  const kind = kindFor(rand());
  if (kind === 'leak' && !facts.fuelReal) return null;
  return { kind, leg, atS: EVENT_DELAY_MIN_S + rand() * (EVENT_DELAY_MAX_S - EVENT_DELAY_MIN_S), flownS: 0, roll: rand(), fired: false };
}

/**
 * A leg begins (the aircraft has left a berth): counts it and rolls its event, unless legs are still quiet. Writes
 * work.legs, legOpen, quietLegs and event; returns the event or null.
 */
export function beginLeg(work, level, facts) {
  work.legs += 1;
  work.legOpen = true;
  work.event = null;
  if (work.quietLegs > 0) {
    work.quietLegs -= 1;
    return null;
  }
  work.event = rollLeg(work.seed, work.legs, level, facts);
  if (work.event) work.quietLegs = EVENT_QUIET_LEGS;
  return work.event;
}

/** The aircraft sits at a berth: the leg is over. An event that never came (a short hop) is gone with it, but not a call waiting for a dock. */
export function endLeg(work) {
  work.legOpen = false;
  if (work.event && work.event.kind !== 'dockCall') work.event = null;
}

/** dt seconds in the air: -> true when the leg's in-flight event is due now (once). */
export function eventDue(event, dt) {
  if (!event || event.fired || event.kind === 'dockCall') return false;
  event.flownS += dt;
  if (event.flownS < event.atS) return false;
  event.fired = true;
  return true;
}

/* ---- saving ---- */

function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function restoreEvent(saved) {
  if (!plain(saved) || EVENT_KINDS.indexOf(saved.kind) < 0 || !Number.isFinite(saved.atS)) return null;
  return {
    kind: saved.kind,
    leg: Number.isFinite(saved.leg) ? saved.leg : 0,
    atS: saved.atS,
    flownS: Math.max(0, Number.isFinite(saved.flownS) ? saved.flownS : 0),
    roll: Math.min(1, Math.max(0, Number.isFinite(saved.roll) ? saved.roll : 0)),
    fired: saved.fired === true,
    dockId: typeof saved.dockId === 'string' ? saved.dockId : undefined,
    run: validRun(saved.run) ? saved.run : undefined,
  };
}

/** A saved call: one that was taken goes on; an offer not answered before the page closed has lapsed. */
export function restoreCall(saved) {
  if (!plain(saved) || saved.state !== 'taken' || !validRun(saved.run)) return null;
  return { state: 'taken', leftS: 0, text: String(saved.text || ''), run: saved.run };
}
