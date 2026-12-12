// A rescue run: survivors to pick up and put ashore. Pure. Plain data, saved with the journey:
//   { count, at, aboard, drop, done }
//   at:   where they are: { kind: 'boat', x, z } adrift in a skiff, or { kind: 'deck', name, x, z (the dock's
//         berth), deck (the dock's deck, as the missions service takes it) } on a cabin's dock
//   drop: the dock they are brought to: { id, name, x, z (its berth), deck }
// The same run is a paid job when the call reaches a dock (skill-model.js rescueJob) and a voluntary, unpaid one
// when it is heard in flight (work.call, events-wiring.js). This file plans runs from the docks around and says what
// a run asks for next; the people themselves are the missions feature's (survivors-wiring.js).
import { RESCUE_BOAT_MAX, RESCUE_DROP_MAX_M, RESCUE_MAX_M, RESCUE_MAX_PEOPLE, RESCUE_MIN_M, RESCUE_VILLAGE_REACH, SURVIVOR_KG } from './config.js';

function away(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Docks people can stand on (a dock with a deck; a moored boat has none), nearest to `point` first. */
function decksNear(docks, point) {
  return docks.filter(dock => dock.deck).sort((a, b) => away(a, point) - away(b, point));
}

/**
 * The dock survivors at `point` are brought to: the nearest dock with a deck, or a village up to
 * RESCUE_VILLAGE_REACH times as far (people are brought to people); never `not` (the dock they are on). Null when
 * no dock is within RESCUE_DROP_MAX_M.
 */
export function dropFor(docks, point, notId) {
  const near = decksNear(docks, point).filter(dock => dock.id !== notId && away(dock, point) <= RESCUE_DROP_MAX_M);
  if (!near.length) return null;
  const reach = away(near[0], point) * RESCUE_VILLAGE_REACH;
  const village = near.find(dock => dock.kind === 'village' && away(dock, point) <= reach);
  const dock = village || near[0];
  return { id: dock.id, name: dock.name, x: dock.x, z: dock.z, deck: dock.deck };
}

/** A cabin dock with people on it, in reach of `from`: one of `docks` (not home, not a village, not `notIds`), or null. */
export function deckInReach(docks, from, notIds, rand) {
  const free = docks.filter(dock => {
    const far = away(dock, from);
    return dock.deck && dock.deck.shape === 'cabin' && dock.kind !== 'village' && notIds.indexOf(dock.id) < 0 && far >= RESCUE_MIN_M && far <= RESCUE_MAX_M;
  });
  if (!free.length) return null;
  const dock = free[Math.min(free.length - 1, Math.floor(rand() * free.length))];
  return { kind: 'deck', id: dock.id, name: dock.name, x: dock.x, z: dock.z, deck: dock.deck };
}

/**
 * A run. at: { kind: 'boat', x, z } or a deckInReach(); docks: the docks around ([{ id, name, x, z, kind, deck }]);
 * rand: 0..1. -> the run, or null when there is no dock to bring them to.
 */
export function planRun(at, docks, rand) {
  const drop = dropFor(docks, at, at.kind === 'deck' ? at.id : null);
  if (!drop) return null;
  const most = at.kind === 'boat' ? RESCUE_BOAT_MAX : RESCUE_MAX_PEOPLE;
  const count = 1 + Math.min(most - 1, Math.floor(rand() * most));
  return { count, at, aboard: false, drop, done: false };
}

/** "2 people", "1 person". */
export function peopleText(count) {
  return count === 1 ? '1 person' : count + ' people';
}

/** What the job card and the slip call them: "2 survivors". */
export function runGoods(run) {
  return run.count === 1 ? 'a survivor' : run.count + ' survivors';
}

/** "2 people adrift", "3 people stranded at Heron Cove". */
export function runText(run) {
  const people = peopleText(run.count);
  return run.at.kind === 'boat' ? people + ' adrift' : people + ' stranded at ' + run.at.name;
}

/** Where a run asks the aircraft to go next: { x, z, label, step: 'pickup' | 'dest' }. */
export function runStop(run) {
  if (!run.aboard) return { x: run.at.x, z: run.at.z, label: run.at.kind === 'boat' ? 'Survivors' : run.at.name, step: 'pickup' };
  return { x: run.drop.x, z: run.drop.z, label: run.drop.name, step: 'dest' };
}

/**
 * The run under way in a journey (work-model.js): a call taken in flight (unpaid), else the rescue job in the slot
 * (paid). -> { run, paid }, or null.
 */
export function activeRun(work) {
  if (work.call && work.call.state === 'taken') return { run: work.call.run, paid: false };
  const skill = work.job && work.job.skill;
  return skill && skill.kind === 'rescue' ? { run: skill.run, paid: true } : null;
}

/** The weight of the survivors aboard now (kg). */
export function runLoadKg(run) {
  return run && run.aboard && !run.done ? run.count * SURVIVOR_KG : 0;
}

/** The logbook's line: "2 survivors, skiff to Heron Harbour". */
export function runLogText(run) {
  return runGoods(run).replace(/^a /, '1 ') + ', ' + (run.at.kind === 'boat' ? 'skiff' : run.at.name) + ' to ' + run.drop.name;
}

function isPlace(value) {
  return value !== null && typeof value === 'object' && Number.isFinite(value.x) && Number.isFinite(value.z);
}

/** Is a saved run one that can be flown? */
export function validRun(run) {
  if (!run || typeof run !== 'object' || !(run.count >= 1) || !(run.count <= RESCUE_MAX_PEOPLE)) return false;
  if (!isPlace(run.at) || (run.at.kind !== 'boat' && !(run.at.kind === 'deck' && run.at.deck))) return false;
  return isPlace(run.drop) && typeof run.drop.name === 'string' && !!run.drop.deck;
}
