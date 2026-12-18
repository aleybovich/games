// Everything that is true right now and is not saved: the mode, the current system's objects, the ships in it.
// `game.S` is the saved career (model/career.js).
import { THREE } from '../engine/three.js';
import { IS_TOUCH } from '../engine/gfx.js';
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
  // event, holder, siege and the two hostile flags come from the living galaxy (game/living.js: refreshSystem)
  world: { group: null, station: null, planet: null, sun: null, sys: null, deep: false, moons: [], belt: null, event: null, holder: null, siege: null, wardensHostile: false, navyHostile: false },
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
    aim: new THREE.Vector3(0, 0, -1),   // the crosshair's direction in the ship's own frame, while the mouse is captured
    aimReach: 1500,         // m: how far out the crosshair is drawn and the guns converge
    onTarget: false,        // the guns are held on the target's lead point (weapons.js: playerAim)
    hitMarker: 0,           // seconds left to show the hit marker
  },
  input: { keys: {}, sx: 0, sy: 0, stick: false, fire: false, mouseFire: false, mx: 0, my: 0, px: 0, py: 0, dx: 0, dy: 0, locked: false, lockRefused: false, everLocked: false, mouseOn: false, overUI: false, boost: false },
};

export const galaxyNow = () => genGalaxy(game.S.gal);
export const systemNow = () => galaxyNow().systems[game.S.sys];
export const stats = () => shipStats(game.S.up);
export const inTunnel = () => !!(game.hyper && game.hyper.phase === 'tunnel');
/** True while the player can be shot at. */
/**
 * True while the mouse is the crosshair: mouse flying on, and the mouse captured. Where the browser refuses capture
 * the free pointer does the job instead, while it is over the view and not over a button. A mouse that could be
 * captured but is not yet (the player has to click first) flies nothing: no half-state to get lost in.
 */
export const mouseAiming = () => !IS_TOUCH && game.settings.mouse
  && (game.input.locked || (game.input.lockRefused && game.input.mouseOn && !game.input.overUI));
/** True while the crosshair is held in space (the mouse is captured) rather than pinned to the pointer. */
export const aimHeld = () => game.input.locked && mouseAiming();
export const flying = () => game.mode === 'flight' && !inTunnel();
