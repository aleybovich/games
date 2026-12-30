// The southern front. Keep the box and grid in step with tools/bake-map.py.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { words } from './words.js';
import { SUPPLY_ROADS } from './supply-roads.js';

export const south = {
  id: 'south',
  campaign: true,
  label: 'South',
  firstBase: 'farp-chornobaivka',
  ruin: [46.672, 32.720],      // the Antonivka bridge
  // South of the Dnipro lie the pine plantations on the left-bank sands (lon, lat).
  pines: [[31.40, 46.59], [32.30, 46.56], [32.62, 46.60], [33.37, 46.75], [33.60, 46.80]],
  oldTowns: [[46.4800, 30.7340, 2300], [46.9700, 31.9950, 1500], [46.6330, 32.6150, 1300], [46.1950, 30.3480, 600]],
  title: {
    from: [46.655, 31.935], to: [46.815, 31.925],    // up the Bug estuary
    hour: 19.55, speedMs: 45, heightM: 75,
  },
  words,
  places,
  guards: GUARDS,
  supplyRoads: SUPPLY_ROADS,
  box: { lon0: 30.3, lon1: 33.6, lat0: 46.0, lat1: 47.25 },
  gridW: 2048, gridH: 1024,
  worldWM: 252289, worldHM: 138956,
  pictures: {
    height: 'data/height.png', cover1: 'data/cover1.png',
    cover2: 'data/cover2.png', aux: 'data/aux.png',
  },
  lines: 'data/lines.json',
  towns: 'data/towns.bin',
};
