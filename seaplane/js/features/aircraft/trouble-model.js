// Trouble with the aircraft: a rough engine and a fuel leak. Pure: no DOM, no BABYLON, no sim.
// A rough engine has lost about a third of its power and runs unevenly; it clears after half a minute on the water
// at idle or stopped; flown on for some minutes it stops, and starts again after that half minute on the water. A
// fuel leak multiplies the fuel flow while the engine runs; an engine stopped on the water with a leak is not
// started again until the leak is mended. Never both at once: one trouble at a time.
import { TROUBLE, TROUBLE_LEAK, TROUBLE_ROUGH } from './config.js';

/** No trouble. kind: null, 'rough' or 'leak'; the other fields belong to the kind. */
export function createTrouble() {
  return { kind: null, stopAtS: 0, ranS: 0, restS: 0, stopped: false, factor: 1 };
}

function clear(trouble) {
  trouble.kind = null;
  trouble.ranS = 0;
  trouble.restS = 0;
  trouble.stopped = false;
  trouble.factor = 1;
}

function between(low, high, roll) {
  return low + (high - low) * Math.max(0, Math.min(1, roll));
}

/** The engine goes rough. roll 0..1 decides how long it would run on. False (nothing changed) with trouble already. */
export function startRough(trouble, roll, cfg = TROUBLE) {
  if (trouble.kind) return false;
  clear(trouble);
  trouble.kind = TROUBLE_ROUGH;
  trouble.stopAtS = between(cfg.ROUGH_STOP_MIN_S, cfg.ROUGH_STOP_MAX_S, roll);
  return true;
}

/** A fuel line starts to leak. roll 0..1 decides how badly. False (nothing changed) with trouble already. */
export function startLeak(trouble, roll, cfg = TROUBLE) {
  if (trouble.kind) return false;
  clear(trouble);
  trouble.kind = TROUBLE_LEAK;
  trouble.factor = between(cfg.LEAK_MIN_FACTOR, cfg.LEAK_MAX_FACTOR, roll);
  return true;
}

/** Mended (a mechanic's work): no trouble any more. True when there was some. */
export function mend(trouble) {
  const had = Boolean(trouble.kind);
  clear(trouble);
  return had;
}

export const ROUGH_EVENT = Object.freeze({ NONE: null, CLEARED: 'cleared', STOP: 'stop', RESTED: 'rested' });

/**
 * dt seconds of a rough engine. facts: { running, onWater, rpm (sim.plane.rpm) }. -> ROUGH_EVENT: CLEARED (it runs
 * clean again: the trouble is over), STOP (it has been flown on too long: stop the engine now), RESTED (an engine
 * that stopped has had its rest on the water: it may be started, and the trouble is over), or NONE.
 */
export function stepRough(trouble, facts, dt, cfg = TROUBLE) {
  if (trouble.kind !== TROUBLE_ROUGH) return ROUGH_EVENT.NONE;
  const resting = facts.onWater && (!facts.running || facts.rpm <= cfg.ROUGH_IDLE_RPM);
  trouble.restS = resting ? trouble.restS + dt : 0;
  if (trouble.restS >= cfg.ROUGH_CLEAR_S) {
    const event = trouble.stopped ? ROUGH_EVENT.RESTED : ROUGH_EVENT.CLEARED;
    clear(trouble);
    return event;
  }
  if (trouble.stopped || !facts.running || resting) return ROUGH_EVENT.NONE;
  trouble.ranS += dt;
  if (trouble.ranS < trouble.stopAtS) return ROUGH_EVENT.NONE;
  trouble.stopped = true;
  return ROUGH_EVENT.STOP;
}

/** The share of its rated power the engine gives (1: all of it). */
export function powerFactor(trouble, cfg = TROUBLE) {
  return trouble.kind === TROUBLE_ROUGH ? cfg.ROUGH_POWER : 1;
}

/** How rough it sounds and looks, 0..1 (the tachometer, the note, the picture). */
export function roughness(trouble, running) {
  return trouble.kind === TROUBLE_ROUGH && running ? 1 : 0;
}

/** What the fuel flow is multiplied by (1: no leak). */
export function flowFactor(trouble) {
  return trouble.kind === TROUBLE_LEAK ? trouble.factor : 1;
}

/**
 * May the pilot start a stopped engine? Not on the water with a leak that is not mended; not a rough engine that
 * stopped and has not rested. -> null (yes), or the kind of trouble that forbids it.
 */
export function startForbidden(trouble, onWater) {
  if (trouble.kind === TROUBLE_LEAK && onWater) return TROUBLE_LEAK;
  if (trouble.kind === TROUBLE_ROUGH && trouble.stopped) return TROUBLE_ROUGH;
  return null;
}

/** The trouble as plain data (to save with a journey), or null without any. */
/** Makes `to` the trouble `from` is (a rewind keeps the trouble of each moment and puts it back). Allocates nothing. */
export function copyTrouble(from, to) {
  to.kind = from.kind;
  to.stopAtS = from.stopAtS;
  to.ranS = from.ranS;
  to.restS = from.restS;
  to.stopped = from.stopped;
  to.factor = from.factor;
  return to;
}

export function troubleRecord(trouble) {
  if (!trouble.kind) return null;
  return { kind: trouble.kind, stopAtS: trouble.stopAtS, ranS: trouble.ranS, stopped: trouble.stopped, factor: trouble.factor };
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** Puts back a saved trouble (anything else: no trouble). */
export function restoreTrouble(trouble, record, cfg = TROUBLE) {
  clear(trouble);
  if (!record || (record.kind !== TROUBLE_ROUGH && record.kind !== TROUBLE_LEAK)) return trouble;
  trouble.kind = record.kind;
  trouble.stopAtS = finite(record.stopAtS, cfg.ROUGH_STOP_MAX_S);
  trouble.ranS = Math.max(0, finite(record.ranS, 0));
  trouble.stopped = record.stopped === true;
  trouble.factor = Math.max(1, Math.min(cfg.LEAK_MAX_FACTOR, finite(record.factor, cfg.LEAK_MIN_FACTOR)));
  return trouble;
}
