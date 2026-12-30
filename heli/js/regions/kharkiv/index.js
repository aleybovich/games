// The Kharkiv front.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { SUPPLY_ROADS } from './supply-roads.js';
import { words } from './words.js';

export const kharkiv = {
  id: 'kharkiv',
  label: 'Kharkiv',
  firstBase: 'farp-tsyrkuny',
  homeSide: 'west',
  heightBaseM: 66,
  places,
  guards: GUARDS,
  supplyRoads: SUPPLY_ROADS,
  words,
  box: { lon0: 35, lon1: 38.4, lat0: 49.55, lat1: 50.80 },
  gridW: 2048, gridH: 1024,
  worldWM: 242405, worldHM: 138956,
  pictures: {
    height: 'data/kharkiv/height.png', cover1: 'data/kharkiv/cover1.png',
    cover2: 'data/kharkiv/cover2.png', aux: 'data/kharkiv/aux.png',
  },
  lines: 'data/kharkiv/lines.json',
  towns: 'data/kharkiv/towns.bin',
};
