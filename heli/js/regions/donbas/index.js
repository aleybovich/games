// The Donbas front, from the Dnipro to Donetsk. Keep the box and grid in step with tools/bake-map-donbas.py.
import * as places from './places.js';
import { GUARDS } from './guards.js';
import { words } from './words.js';
import { SUPPLY_ROADS } from './supply-roads.js';

// The landmarks that js/model/town.js has a building for. An unknown kind stops the game when the towns are laid out: put
// 'dam', 'menorah', 'towers' and 'square' here once it knows them.
const DRAWN = ['cathedral', 'theatre', 'station', 'mast', 'mineHeadframe'];

/** The middle of the arc a dam is built on, `aheadM` in front of it. */
function arcMiddle(id, aheadM) {
  const { at, dam } = places.ASSETS.find(asset => asset.id === id), yaw = dam.headingDeg * Math.PI / 180;
  return { x: ((at[1] - 34.9) / 3.3 - 0.5) * 244372 + dam.eastM + Math.sin(yaw) * aheadM, z: (0.5 - (at[0] - 47.55) / 1.5) * 166747 + dam.southM - Math.cos(yaw) * aheadM };
}

export const donbas = {
  id: 'donbas',
  label: 'Donbas',
  firstBase: 'farp-mezhova',
  homeSide: 'west',            // our jets come from there: the whole west edge of the box is ours
  words,
  places: { ...places, LANDMARKS: places.LANDMARKS.filter(place => DRAWN.includes(place.kind)), ENEMY_SITES: [] },      // (the single missions' sites: the south alone has those)
  ruinedTowns: places.RUINED_TOWNS,
  guards: GUARDS,
  supplyRoads: SUPPLY_ROADS,
  box: { lon0: 34.9, lon1: 38.2, lat0: 47.55, lat1: 49.05 },
  gridW: 2048, gridH: 1024,
  worldWM: 244372, worldHM: 166747,
  heightBaseM: 10,             // taken off every height when they were baked
  heightStepsPerM: 128,        // the land spans 352 m: steps of 1/256 m would not hold it
  // The reservoir behind the dam at Zaporizhzhia: the ground comes down behind the wall (tools/bake-dam-donbas.py), and this ring
  // sector of water lies level over it. x, z: the middle of the dam's arc; innerM to outerM from there; halfDeg either way of
  // headingDeg; levelM on the map's heights.
  heldWater: [{ ...arcMiddle('zaporizhzhia-dam', 515), innerM: 577, outerM: 990, headingDeg: 33, halfDeg: 56, levelM: 41.4 }],
  pictures: {
    height: 'data/donbas/height.png', cover1: 'data/donbas/cover1.png',
    cover2: 'data/donbas/cover2.png', aux: 'data/donbas/aux.png',
  },
  lines: 'data/donbas/lines.json',
  towns: 'data/donbas/towns.bin',
};
