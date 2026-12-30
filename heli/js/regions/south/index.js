// The southern front. Keep the box and grid in step with tools/bake-map.py.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { SUPPLY_ROADS } from './supply-roads.js';

export const south = {
  id: 'south',
  label: 'South',
  firstBase: 'farp-chornobaivka',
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
