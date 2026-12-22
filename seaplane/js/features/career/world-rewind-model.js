// The work game's journey as rewind state (ARCHITECTURE 4.6 *Rewind*, 4.18 *A rewind takes the whole world back*):
// what `sim.addRewindState` takes, made of the versions of state-versions-model.js. A snapshot of the rewind history
// holds the version of the journey of its moment (a reference: nothing is copied while the journey stays the same)
// and the few numbers that move in every frame. Going back makes the journey that version again, in the same object
// the whole work game holds. Pure: no DOM, no sim.
import { createVersions, readPaths, skipTree, writePaths } from './state-versions-model.js';

/**
 * The numbers of the journey that move all the time: Coast Air's played-time clock, the time flown toward the leg's
 * event, a distress call's offer running out, the sightseers' comfort. Kept with every snapshot.
 */
export const MOVING_PATHS = Object.freeze([['company', 'clockS'], ['event', 'flownS'], ['call', 'leftS'], ['job', 'skill', 'score']]);

/**
 * What the journey only copies from the flight each time it is saved (the pose, the fuel, the aircraft's trouble):
 * the flight goes back by itself and the journey reads them again, so a new pose is no new version.
 */
export const FLIGHT_PATHS = Object.freeze([['where'], ['fuelKg'], ['trouble']]);

/**
 * createWorldRewind(work, recording) -> { part, takeBack(), versionsMade() }
 *   work         the journey (work-model.js), changed in place by the game
 *   recording()  is the journey to be recorded now (the work game is the task)?
 *   part         { create, capture, restore } for sim.addRewindState
 *   takeBack()   what the last restore took back, once, or null when the history held nothing of the journey:
 *                { changed (the journey of that moment is another than the one before the rewind), moneyUsd (the
 *                money before the rewind less the money now), job (the job aboard before the rewind, or null),
 *                rewoundIds (work.rewoundIds before the rewind) }
 *   versionsMade()  versions made so far (how often the journey changed while it was recorded)
 */
export function createWorldRewind(work, recording) {
  const versions = createVersions(skipTree(MOVING_PATHS.concat(FLIGHT_PATHS)));
  let back = null;

  function create() {
    return { version: null, moving: new Array(MOVING_PATHS.length).fill(NaN) };
  }

  function capture(slot) {
    slot.version = recording() ? versions.take(work) : null;
    if (slot.version) readPaths(work, MOVING_PATHS, slot.moving);
  }

  function restore(slot) {
    if (!slot.version || !recording()) return;
    const before = { changed: versions.take(work) !== slot.version, moneyUsd: work.money, job: work.job, rewoundIds: work.rewoundIds };
    versions.restore(work, slot.version);
    writePaths(work, MOVING_PATHS, slot.moving);
    before.moneyUsd -= work.money;
    back = before;
  }

  function takeBack() {
    const out = back;
    back = null;
    return out;
  }

  return { part: { create, capture, restore }, takeBack, versionsMade: versions.made };
}
