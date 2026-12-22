// Which landmarks the pilot has found: the saved state and the rule for a find. Pure.
// Saved as { v: 1, found: { "<id>": { at, site? } } }; a landmark's id is its chunk, "cx,cz". Everything else about
// a landmark (its kind, place and name) comes back from the deterministic world. A settlement sighted from the air
// (a village, a station, a camp, an anchored boat: a cabin site, whose id is its chunk too, and no chunk holds
// both) is kept in the same list with site: true.
import { SAVE_VERSION } from './config.js';

const ID_PATTERN = /^-?\d+,-?\d+$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A fresh state: nothing found. */
export function createFinds() {
  return { v: SAVE_VERSION, found: {} };
}

/** The state from what the store gave back (anything: missing, damaged). Entries that cannot be used are dropped. */
export function restoreFinds(saved) {
  const state = createFinds();
  if (!isPlainObject(saved) || !isPlainObject(saved.found)) return state;
  for (const id of Object.keys(saved.found)) {
    const entry = saved.found[id];
    if (!ID_PATTERN.test(id) || !isPlainObject(entry)) continue;
    state.found[id] = { at: Number.isFinite(entry.at) ? entry.at : 0 };
    if (entry.site === true) state.found[id].site = true;
  }
  return state;
}

/** The JSON-safe object to save. */
export function serializeFinds(state) {
  return JSON.parse(JSON.stringify(state));
}

export function isFound(state, id) {
  return Object.prototype.hasOwnProperty.call(state.found, id);
}

/**
 * Marks a landmark (site: true: a settlement) found at time `now` (ms since 1970). Returns false when it already
 * was, or the id is none.
 */
export function markFound(state, id, now, site) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id) || isFound(state, id)) return false;
  state.found[id] = site ? { at: now, site: true } : { at: now };
  return true;
}

/** Takes a find back (a rewind to before it): the landmark or settlement is not found. Returns false when it was not. */
export function unfind(state, id) {
  if (!isFound(state, id)) return false;
  delete state.found[id];
  return true;
}

/** True when the id is that of a settlement sighted, not of a landmark. */
export function isSite(state, id) {
  return isFound(state, id) && state.found[id].site === true;
}

/** Ids of the landmarks found, oldest find first. */
export function foundIds(state) {
  return Object.keys(state.found).sort((a, b) => state.found[a].at - state.found[b].at);
}

/** How many landmarks are found (settlements sighted are not counted). */
export function foundCount(state) {
  return Object.keys(state.found).filter(id => !state.found[id].site).length;
}

/**
 * What a saved record of finds holds, without loading it (the Settings tab's export and import show it): { found
 * (landmarks), sighted (settlements), lastAt (the time of the newest find, 0 for none), newer (written by a game with
 * a later format) }.
 */
export function savedFindsSummary(saved) {
  const state = restoreFinds(saved);
  const ids = Object.keys(state.found);
  let lastAt = 0;
  for (const id of ids) lastAt = Math.max(lastAt, state.found[id].at);
  const newer = isPlainObject(saved) && Number.isFinite(saved.v) && saved.v > SAVE_VERSION;
  return { found: foundCount(state), sighted: ids.length - foundCount(state), lastAt, newer };
}

/** Chunk coordinates of a landmark id, or null. */
export function parseLandmarkId(id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return null;
  const parts = id.split(',');
  return { cx: Number(parts[0]), cz: Number(parts[1]) };
}

/**
 * The landmarks of `landmarks` (records with id, x, y, z) not found yet that lie within radiusM of position
 * { x, y, z } (straight-line distance: from high above, a landmark is not found), nearest first.
 */
export function landmarksInRange(state, landmarks, position, radiusM) {
  const distance = landmark => Math.hypot(landmark.x - position.x, (landmark.y || 0) - (position.y || 0), landmark.z - position.z);
  return landmarks
    .filter(landmark => !isFound(state, landmark.id) && distance(landmark) <= radiusM)
    .sort((a, b) => distance(a) - distance(b));
}
