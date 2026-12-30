// The Donbas front, from the Dnipro to Donetsk. Keep the box and grid in step with tools/bake-map-donbas.py.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { words } from './words.js';
import { SUPPLY_ROADS } from './supply-roads.js';

// The landmarks that js/model/town.js has a building for. An unknown kind stops the game when the towns are laid out: put
// 'dam', 'menorah', 'towers' and 'square' here once it knows them.
const DRAWN = ['cathedral', 'theatre', 'station', 'mast'];

export const donbas = {
  id: 'donbas',
  label: 'Donbas',
  firstBase: 'farp-mezhova',
  homeSide: 'west',            // our jets come from there: the whole west edge of the box is ours
  words,
  places: { ...places, LANDMARKS: places.LANDMARKS.filter(place => DRAWN.includes(place.kind)), ENEMY_SITES: [] },      // (the single missions' sites: the south alone has those)
  guards: GUARDS,
  supplyRoads: SUPPLY_ROADS,
  box: { lon0: 34.9, lon1: 38.2, lat0: 47.55, lat1: 49.05 },
  gridW: 2048, gridH: 1024,
  worldWM: 244372, worldHM: 166747,
  heightBaseM: 10,             // taken off every height when they were baked
  heightStepsPerM: 128,        // the land spans 352 m: steps of 1/256 m would not hold it
  pictures: {
    height: 'data/donbas/height.png', cover1: 'data/donbas/cover1.png',
    cover2: 'data/donbas/cover2.png', aux: 'data/donbas/aux.png',
  },
  lines: 'data/donbas/lines.json',
  towns: 'data/donbas/towns.bin',
};
