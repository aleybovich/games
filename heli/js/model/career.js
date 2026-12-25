// What survives closing the game: missions flown, kills painted on the fuselage, the settings. Pure (storage is passed in).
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
export const totalKills = career => Object.values(career.kills).reduce((sum, n) => sum + n, 0);

/**
 * Settings. Nothing that makes flying harder is forced on: each danger has its own switch (the repo's rule).
 *   quality     'high' | 'low'
 *   threats     'off' | 'easy' | 'real'   enemy air defence and armed drones
 *   fuel        'off' | 'game' | 'real'   off: never runs out; game: three times life's burn; real: life's burn
 *   aim         'full' | 'light'          full: the gun and the lock pick the target for you
 *   invert      true: pulling the stick back speeds up (off by default)
 *   leftHand    true: fire buttons on the left, lift on the right
 */
export const DEFAULT_SETTINGS = { sound: true, quality: 'high', threats: 'easy', fuel: 'game', aim: 'full', invert: false, leftHand: false, hourOverride: -1 };
export function loadSettings(storage, touch) {
  let saved = {};
  try { saved = JSON.parse(storage.getItem(SETTINGS_KEY)) || {}; } catch (error) { saved = {}; }
  const settings = { ...DEFAULT_SETTINGS, quality: touch ? 'low' : 'high', ...saved };
  return settings;
}
export function saveSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (error) { /* play on */ }
}
