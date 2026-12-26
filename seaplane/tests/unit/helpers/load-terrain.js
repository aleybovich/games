// Loads the game's real terrain function and the cabin site search into the test process.
// Both are classic browser scripts without any DOM or BABYLON use of their own; util.js (their
// only dependency: clamp, smooth, the random generator) needs a stub for one media query.
import { loadClassicScripts } from './load-classic.js';

let loaded = null;

/** Returns { terrainHeight, createCabinSiteSearch }: the functions the game itself uses. */
export function loadTerrain() {
  if (loaded) return loaded;
  if (!globalThis.matchMedia) globalThis.matchMedia = () => ({ matches: false });
  loadClassicScripts('js/core/util.js', 'js/core/terrain.js', 'js/core/cabin-sites.js');
  loaded = {
    terrainHeight: globalThis.terrainHeight,
    createCabinSiteSearch: globalThis.createCabinSiteSearch,
  };
  return loaded;
}
