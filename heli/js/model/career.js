// What survives closing the game: missions flown, kills painted on the fuselage, the settings. Pure (storage is passed in).
import { current } from './region.js';
const { id } = current();
export const FRONT_KEY = id === 'south' ? 'front' : 'front.' + id;
export const SAVE_VERSION = 1;
export const SAVE_KEY = 'shahedhunter.save.v1';
export const SETTINGS_KEY = 'shahedhunter.settings.v1';

export function newCareer() {
  return {
    v: SAVE_VERSION,
    done: {},            // mission id -> best score
    kills: {},           // entity kind -> how many, over all sorties (the kill marks on the nose)
    sorties: 0,
    tips: 0,
    [FRONT_KEY]: {},           // of those kills, the ones in the endless world as it stands (bookFront)
  };
}
export function reviveCareer(text) {
  if (!text) return null;
  let saved;
  try { saved = JSON.parse(text); } catch (error) { return null; }
  if (!saved || saved.v !== SAVE_VERSION || typeof saved.done !== 'object') return null;
  const fresh = newCareer();
  for (const key of Object.keys(fresh)) if (saved[key] === undefined) saved[key] = fresh[key];
  return saved;
}
export function loadCareer(storage) {
  try { return reviveCareer(storage.getItem(SAVE_KEY)) || newCareer(); } catch (error) { return newCareer(); }
}
export function saveCareer(storage, career) {
  try { storage.setItem(SAVE_KEY, JSON.stringify(career)); } catch (error) { /* private mode or full: play on unsaved */ }
}
/** Books a finished sortie: the best score for the mission and every kill. */
export function recordSortie(career, missionId, won, score, kills) {
  career.sorties += 1;
  if (won) career.done[missionId] = Math.max(career.done[missionId] || 0, score);
  for (const kind of Object.keys(kills)) career.kills[kind] = (career.kills[kind] || 0) + kills[kind];
}
/** A new world has booked nothing yet. all: the whole war begins anew, so no other front has either. */
export function forgetFronts(career, all) {
  if (all) for (const key of Object.keys(career)) if (key === 'front' || key.startsWith('front.')) delete career[key];
  career[FRONT_KEY] = {};
}
/** The endless world has no end to book at: what is new since the last time is counted in. */
export function bookFront(career, kills) {
  for (const kind of Object.keys(kills)) {
    const more = kills[kind] - (career[FRONT_KEY][kind] || 0);
    if (more <= 0) continue;
    career.kills[kind] = (career.kills[kind] || 0) + more;
    career[FRONT_KEY][kind] = kills[kind];
  }
}
export const totalKills = career => Object.values(career.kills).reduce((sum, n) => sum + n, 0);

/**
 * Settings. Nothing that makes flying harder is forced on: each danger has its own switch (the repo's rule).
 *   quality     'auto' | 'high' | 'low'   auto: the game finds the level of the picture the device holds (model/governor.js);
 *                                         low holds the light picture phones always had; high keeps to the top levels and
 *                                         builds the full scenery (model/quality-levels.js: boundsFor, buildFor)
 *   perf        true: the frame rate read-out is shown
 *   plants      'detailed' | 'plain'      detailed: the designer's trees, flowers and crops; plain: the game's own trees
 *                                         and painted fields as they always were, and no flowers or crop plants
 *   detail      'far' | 'near'            how far off the town's buildings are the owner's models (engine/scenery.js)
 *   threats     'off' | 'easy' | 'real'   enemy air defence and armed drones
 *   raids       'few' | 'normal' | 'many' how many drones come in the endless world
 *   fuel        'off' | 'game' | 'real'   off: never runs out; game: three times life's burn; real: life's burn
 *   aim         'full' | 'light'          full: the gun and the lock pick the target for you
 *   invert      true: pulling the stick back speeds up (off by default)
 *   leftHand    true: fire buttons on the left, lift on the right
 *   v           the version these were saved by (missing: 1)
 */
export const SETTINGS_VERSION = 2;
export const DEFAULT_SETTINGS = { v: SETTINGS_VERSION, sound: true, voice: true, quality: 'auto', buildings: 'detailed', detail: 'far', plants: 'detailed', perf: false, threats: 'easy', raids: 'normal', fuel: 'game', aim: 'full', invert: false, leftHand: false, hourOverride: -1 };
const QUALITIES = ['auto', 'high', 'low'];
const BUILDINGS = ['detailed', 'plain'];      // the town's buildings as the owner's models, or as the plain shapes
const DETAIL = ['far', 'near'];
const PLANTS = ['detailed', 'plain'];         // the trees, flowers and crops as the owner's models, or the plain trees and painted fields
/**
 * Version 1 had no Auto, and saved 'low' on a touch screen and 'high' elsewhere whether the player had chosen it or
 * not. The other one of the two can only have been chosen, and is kept; the device's own default becomes Auto.
 */
function fromVersion1(saved, touch) {
  const wasDefault = touch ? 'low' : 'high';
  if (saved.quality === wasDefault) delete saved.quality;
}
export function loadSettings(storage, touch) {
  let saved = {};
  try { saved = JSON.parse(storage.getItem(SETTINGS_KEY)) || {}; } catch (error) { saved = {}; }
  if (typeof saved !== 'object') saved = {};
  if (saved.v === undefined) fromVersion1(saved, touch);
  const settings = { ...DEFAULT_SETTINGS, ...saved, v: SETTINGS_VERSION };
  if (!QUALITIES.includes(settings.quality)) settings.quality = DEFAULT_SETTINGS.quality;
  if (!BUILDINGS.includes(settings.buildings)) settings.buildings = DEFAULT_SETTINGS.buildings;
  if (!DETAIL.includes(settings.detail)) settings.detail = DEFAULT_SETTINGS.detail;
  if (!PLANTS.includes(settings.plants)) settings.plants = DEFAULT_SETTINGS.plants;
  return settings;
}
export function saveSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (error) { /* play on */ }
}
