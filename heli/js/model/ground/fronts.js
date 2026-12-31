// The fronts of the war, in the order they are kept in a save. A region joins it with the lanes that tools/bake-lanes.mjs made and
// a row here; nothing in this folder counts on how many there are. Pure data, and the one place that imports a region's lanes:
// the war goes on in regions whose map is not loaded, so it cannot ask model/region.js.
import { readLanes } from './lanes.js';
import { LANES as south } from '../../regions/south/lanes.js';
import { LANES as kharkiv } from '../../regions/kharkiv/lanes.js';
import { LANES as donbas } from '../../regions/donbas/lanes.js';

const FILES = [south, kharkiv, donbas];
const opened = new Map();
export const FRONT_IDS = FILES.map(file => file.id);
/** A region's lanes, read once. */
export function lanesOf(id) {
  if (!opened.has(id)) {
    const file = FILES.find(one => one.id === id);
    if (!file) throw new Error('no lanes for the region ' + id);
    opened.set(id, readLanes(file));
  }
  return opened.get(id);
}
