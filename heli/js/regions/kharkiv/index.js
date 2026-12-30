// The Kharkiv front, along the state border. Keep the box and grid in step with tools/bake-map-kharkiv.py.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { words } from './words.js';
import { SUPPLY_ROADS } from './supply-roads.js';

// The landmarks that js/model/town.js has a building for. An unknown kind stops the game when the towns are laid out: put
// 'derzhprom' here once it knows it.
const DRAWN = ['cathedral', 'theatre', 'station', 'mast'];

export const kharkiv = {
  id: 'kharkiv',
  label: 'Kharkiv',
  firstBase: 'farp-tsyrkuny',
  homeSide: 'west',            // our jets come from there: the whole west edge of the box is ours
  words,
  places: {
    ...places,
    LANDMARKS: places.LANDMARKS.filter(place => DRAWN.includes(place.kind)),
    ENEMY_SITES: [],           // (the single missions' sites: the south alone has those)
    ENTRIES: Object.fromEntries(Object.entries(places.ENTRIES).map(([name, entry]) => [name, entry.at])),
  },
  guards: GUARDS,
  supplyRoads: SUPPLY_ROADS,
  box: { lon0: 35.0, lon1: 38.4, lat0: 49.55, lat1: 50.8 },
  gridW: 2048, gridH: 1024,
  worldWM: 242405, worldHM: 138956,
  heightBaseM: 66,             // taken off every height when they were baked
  heightStepsPerM: 256,
  pictures: {
    height: 'data/kharkiv/height.png', cover1: 'data/kharkiv/cover1.png',
    cover2: 'data/kharkiv/cover2.png', aux: 'data/kharkiv/aux.png',
  },
  lines: 'data/kharkiv/lines.json',
  towns: 'data/kharkiv/towns.bin',
};
