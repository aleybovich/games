// The level of the picture: which one the game starts at, the governor that moves it while the game is flying, and
// the one place that hands a level's levers to the engine (applyLevel). What a level is: model/quality-levels.js.
// When it changes: model/governor.js.
import { gfx, IS_TOUCH, setPicture, withEveryPass } from '../engine/gfx.js';
import { setShadows } from '../engine/shadow.js';
import { buildLadder, boundsFor, startStep, loadPicture, savePicture } from '../model/quality-levels.js';
import { GOVERNOR, createGovernor, governorFrame, startFlight, resumeFlight, setBounds, forceLevel, barLevel } from '../model/governor.js';
import { game, flying } from './state.js';
import { storage } from './storage.js';

const WARM_SHADOWS = { mapSize: 512, rangeM: 360, soft: false };    // for the one frame that compiles the shadow pass
const WORK_SMOOTH = 0.1;              // the read-out's "work" is an average over about ten frames

// levers that live in modules which may not have them (yet): each is a function, or null
const levers = { ground: null };
let ladder = null, governor = null;
let engineBuilt = false;              // the ground and the shadows exist: their levers may be moved
let flownSim = null, wasFlying = false;
let kept = -1, keptCeiling = false;   // what was last written to storage

/** What the device says about itself without being measured (model/quality-levels.js: firstGuess). */
function hints() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  return {
    touch: IS_TOUCH, cores: nav.hardwareConcurrency || 0, memoryGb: nav.deviceMemory || 0,
    hdr: gfx.hdr, software: gfx.software, width: innerWidth, height: innerHeight,
  };
}

/**
 * The one place a level reaches the engine: every lever, every time, whoever asked (the governor, the player's
 * setting, a test). Call between two frames. A lever already where the level wants it costs nothing.
 */
export function applyLevel() {
  const level = ladder[governor.level];
  setPicture(level);
  if (!engineBuilt) return;
  setShadows(level.shadows);
  if (levers.ground) levers.ground(level.ground);
}

function keep() {
  const ceiling = governor.settled < governor.max && governor.fails[governor.settled + 1] > 0;
  if (governor.frozen || (governor.settled === kept && ceiling === keptCeiling)) return;
  kept = governor.settled;
  keptCeiling = ceiling;
  savePicture(storage, ladder, game.picture.preference, kept, ceiling);
}

/**
 * Right after the renderer is made: works out the levels this device has, picks the one to start at (last time's,
 * or a guess from what the device says about itself) and sets the picture's own levers. `found` holds the levers
 * of other modules where they exist: { ground: terrain.js's setGroundDetail }.
 */
export function initQuality(found = {}) {
  levers.ground = typeof found.ground === 'function' ? found.ground : null;
  ladder = buildLadder({ ratio: gfx.deviceRatio, hdr: gfx.hdr, groundLever: !!levers.ground });
  const preference = game.settings.quality;
  const saved = loadPicture(storage);
  const step = startStep(ladder, preference, hints(), saved);
  const { min, max } = boundsFor(ladder, preference);
  governor = createGovernor({ levels: ladder.length, level: step, min, max });
  // the level over last time's was tried then and failed: it waits a while before it is tried again
  if (saved && saved.ceiling && saved.step === step) barLevel(governor, step + 1, GOVERNOR.RETRY_MS * 2);
  kept = step;
  keptCeiling = !!(saved && saved.ceiling);
  // the ground's grid and the trees are built once, for the level the game starts at
  gfx.quality = ladder[step].build;
  game.picture = { ladder, governor, preference, build: gfx.quality };
  applyLevel();
}

/**
 * Once the ground, the shadows and everything that is drawn exist: sets every lever, and draws one frame (`draw`)
 * behind the loading screen with all the passes and the shadows on, so that no level met later in flight has a
 * shader left to compile.
 */
export function warmLevels(draw) {
  engineBuilt = true;
  applyLevel();
  if (ladder[governor.level].shadows.mapSize === 0) setShadows(WARM_SHADOWS);
  withEveryPass(draw);
  applyLevel();
}

/** The player's Graphics setting changed in flight: the governor keeps to the new range from now on. */
export function setPreference(preference) {
  const { min, max } = boundsFor(ladder, preference);
  game.picture.preference = preference;
  setBounds(governor, min, max);
  applyLevel();
  kept = -1;
  keep();
}

/** Holds one step of the ladder whatever the frame rate (tests, and looking at a level); a negative step lets go. */
export function forceStep(step) {
  forceLevel(governor, step);
  applyLevel();
}

/** A change of picture is a small jolt: not while the pilot is shooting, locking on, being shot at or landing. */
function busy(sim) {
  const heli = sim.heli;
  return heli.firing || (heli.lock > 0 && heli.lock < 1) || heli.warn.missiles > 0 || heli.landing || !heli.alive;
}

/**
 * Every frame of the real-time loop, before it is drawn: `elapsedMs` since the frame before (as the browser gave
 * it), `workMs` the game's own share of that. Moves the level if the governor says so. Returns true when this
 * frame must not be drawn: the governor is timing the screen with nothing drawn (model/governor.js).
 */
export function paceFrame(elapsedMs, workMs) {
  if (!governor) return false;
  if (!flying()) {
    wasFlying = false;
    return false;
  }
  if (!wasFlying) {
    wasFlying = true;
    if (game.sim !== flownSim) startFlight(governor); else resumeFlight(governor);
    flownSim = game.sim;
  }
  const stats = governor.stats;
  stats.workMs += (workMs - stats.workMs) * WORK_SMOOTH;
  if (governorFrame(governor, elapsedMs, busy(game.sim)) !== 0) applyLevel();
  keep();
  return governor.blank;
}
