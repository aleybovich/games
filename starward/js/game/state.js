// Everything that is true right now and is not saved: the mode, the current system's objects, the ships in it.
// `game.S` is the saved career (model/career.js).
import { THREE } from '../engine/three.js';
import { genGalaxy } from '../model/galaxy.js';
import { shipStats } from '../model/equipment.js';

export const game = {
  mode: 'title',            // title | flight | docked | dead
  paused: false,
  time: 0,                  // seconds of game time, for blinking lights and flicker
  S: null,                  // the career
  settings: null,
  cruise: false, autopilot: false,
  hyper: null,              // { phase: 'count' | 'tunnel', t, dest, dist, galactic, free }
  deepRecharge: 0, deepDest: null,
  policeAggro: false,
  world: { group: null, station: null, planet: null, sun: null, sys: null, deep: false, moons: [], belt: null, event: null },
  market: null, offers: [],
  npcs: [], bolts: [], missiles: [], cans: [], pending: [],
  spawnTimer: 10,
  guided: false,          // the station's guidance beam has the ship
  player: {
    obj: new THREE.Object3D(), model: null, engines: null,
    speed: 0, throttle: 0, rot: new THREE.Vector3(), prev: new THREE.Vector3(),
    heat: 0, over: false, cd: 0, gun: 0,
    lastHit: 9, grace: 0, shake: 0, kick: 0,
    target: null, targetTimer: 0,
    view: 'cockpit',        // cockpit | chase | rear
    missileCd: 0, ecmCd: 0, temp: 0, heatDamage: 0, lowAltitude: false,
    boost: 1, boosting: false,
    hitMarker: 0,           // seconds left to show the hit marker
  },
  input: { keys: {}, sx: 0, sy: 0, stick: false, fire: false, mouseFire: false, mx: 0, my: 0, mouseOn: false, overUI: false, boost: false },
};

export const galaxyNow = () => genGalaxy(game.S.gal);
export const systemNow = () => galaxyNow().systems[game.S.sys];
export const stats = () => shipStats(game.S.up);
export const inTunnel = () => !!(game.hyper && game.hyper.phase === 'tunnel');
/** True while the player can be shot at. */
export const flying = () => game.mode === 'flight' && !inTunnel();
