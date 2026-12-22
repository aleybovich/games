// The career's saved state, the sites part: which cabins have been discovered. Pure.
// Saved under store key `career` as { v: 1, sites: { "<cabin id>": { discovered: true, discoveredAt } } }
// (PLAN 1.2, "Persistence": only discovered or served sites are stored; everything else, the names
// included, comes back from the deterministic world). The work loop keeps its own part in the same
// object (`work`, work-model.js); restoring keeps what it does not know.
import { SAVE_VERSION } from './config.js';
import { parseCabinId } from './names-model.js';

/** A fresh state: nothing discovered yet. */
export function createSites() {
  return { v: SAVE_VERSION, sites: {} };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** One saved site, cleaned, or null when it cannot be used (not a cabin id, not an object). */
function restoreSite(id, saved) {
  if (!parseCabinId(id) || !isPlainObject(saved)) return null;
  const site = Object.assign({}, saved, { discovered: saved.discovered === true });
  if (site.discovered) site.discoveredAt = Number.isFinite(saved.discoveredAt) ? saved.discoveredAt : 0;
  return site;
}

/**
 * The state from what the store gave back (anything: missing, damaged, an older version). Damaged
 * sites are dropped one by one; unknown top-level fields are kept for the pieces that wrote them.
 */
export function restoreSites(saved) {
  const state = createSites();
  if (!isPlainObject(saved)) return state;
  Object.assign(state, saved, { v: SAVE_VERSION, sites: {} });
  const sites = isPlainObject(saved.sites) ? saved.sites : {};
  for (const id of Object.keys(sites)) {
    const site = restoreSite(id, sites[id]);
    if (site) state.sites[id] = site;
  }
  return state;
}

/** The JSON-safe object to save (a deep copy, so later changes to the state do not leak into it). */
export function serializeSites(state) {
  return JSON.parse(JSON.stringify(state));
}

export function isDiscovered(state, id) {
  const site = state.sites[id];
  return !!site && site.discovered === true;
}

/** Marks a cabin discovered at time `now` (ms since 1970). Returns false when it already was. */
export function markDiscovered(state, id, now) {
  if (!parseCabinId(id) || isDiscovered(state, id)) return false;
  state.sites[id] = Object.assign({}, state.sites[id], { discovered: true, discoveredAt: now });
  return true;
}

/**
 * Takes a discovery back (a rewind to before the cabin was found): the site is no longer discovered. Returns false
 * when it was not.
 */
export function undiscover(state, id) {
  if (!isDiscovered(state, id)) return false;
  delete state.sites[id];
  return true;
}

/** Ids of the discovered cabins, in the order they were found (oldest first). */
export function discoveredIds(state) {
  const ids = Object.keys(state.sites).filter(id => isDiscovered(state, id));
  return ids.sort((a, b) => state.sites[a].discoveredAt - state.sites[b].discoveredAt);
}

export function discoveredCount(state) {
  return discoveredIds(state).length;
}
