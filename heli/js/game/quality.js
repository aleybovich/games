// The level of the picture and the scenery: how the game starts (model/quality-levels.js: planStart), the governor
// that moves the level while the game is flying (model/governor.js), what is remembered between sessions, and the
// one place that hands a level's levers to the engine (applyLevel). It knows the engine only by the functions
// main.js hands it, so all of it runs in a test without a renderer.
import {
  OPTIONAL_LEVERS, BASE_ID, HEAVY_FLOOR_ID, buildLadder, boundsFor, stepFor, stepFrom, buildFor, planStart, loadPicture, savePicture, keepLevel,
} from '../model/quality-levels.js';
import { GOVERNOR, VERDICT, createGovernor, governorFrame, startFlight, resumeFlight, setBounds, forceLevel, barLevel, capped } from '../model/governor.js';
import { saveSettings } from '../model/career.js';
import { game, flying } from './state.js';
import { storage as gameStorage, lasting as gameStorageLasts } from './storage.js';

const WARM_SHADOWS = { mapSize: 512, rangeM: 360, soft: false };    // for the one frame that compiles the shadow pass
const WORK_SMOOTH = 0.1;              // the read-out's "work" is an average over about ten frames
const HELD_MS = 30000;                // the full scenery has held when the picture has flown this long with it, at its floor or over

let device = null;                    // what the device says about itself (model/quality-levels.js: firstGuess)
let levers = null;                    // the engine's: { picture, shadows, and each of OPTIONAL_LEVERS there is }
let everyPass = null;                 // gfx.js: withEveryPass
let storage = gameStorage;
let lasting = gameStorageLasts;        // false: what is written is gone when the page starts again
let ladder = null, governor = null;
let record = null;                    // what is kept between sessions (model/quality-levels.js: loadPicture)
let engineBuilt = false;              // the ground and the shadows exist: their levers may be moved
let flownSim = null, wasFlying = false;
let kept = -1, keptCeiling = false;   // the level last written into the record
let away = false;                     // the page is hidden, and the full scenery's "trying" has been taken back meanwhile

/**
 * The one place a level reaches the engine: every lever, every time, whoever asked (the governor, the player's
 * setting, a test). Call between two frames. A lever already where the level wants it costs nothing.
 */
export function applyLevel() {
  const level = ladder[governor.level];
  levers.picture(level);
  if (!engineBuilt) return;
  levers.shadows(level.shadows);
  for (const name of OPTIONAL_LEVERS) if (levers[name]) levers[name](level[name]);
}

const write = () => savePicture(storage, record);

/**
 * What the full scenery has shown, written down as soon as it is known. Under Auto it has failed when the picture
 * cannot hold its floor with it (a screen held to 30 says nothing either way); it has held after half a minute of
 * judged flying at the floor or over, with the last second not failing.
 */
function keepScenery() {
  const picture = game.picture;
  if (picture.build !== 'high' || governor.frozen) return;
  const floor = picture.preference === 'auto' ? stepFrom(ladder, HEAVY_FLOOR_ID) : governor.min;
  let heavy = record.heavy;
  if (picture.preference === 'auto' && governor.settled < floor && !capped(governor)) heavy = 'failed';
  else if (heavy === 'trying' && governor.clockMs >= HELD_MS && governor.settled >= floor && governor.verdict !== VERDICT.FAIL && governor.verdict !== VERDICT.BAD) heavy = 'held';
  if (heavy === record.heavy) return;
  record.heavy = heavy;
  picture.heavy = heavy;
  picture.next = buildFor(picture.preference, device, heavy);
  write();
}

/**
 * The level settled on, kept for the scenery it was settled with. Not where the player holds one level (Low), and
 * not while the scenery is not the one the setting means (it changes at the next start): neither says what the
 * device holds.
 */
function keepSettled() {
  const picture = game.picture;
  if (governor.frozen || governor.min === governor.max || picture.build !== picture.next) return;
  const ceiling = governor.settled < governor.max && governor.fails[governor.settled + 1] > 0;
  if (governor.settled === kept && ceiling === keptCeiling) return;
  kept = governor.settled;
  keptCeiling = ceiling;
  keepLevel(record, ladder, picture.build, kept, ceiling);
  write();
}

/**
 * The page is hidden (another app, the tab closed, the page started again): it is leaving in good order, so a full
 * scenery that has not yet held is not left marked as being tried. A page that is killed never gets here, and its
 * mark is what the next start finds.
 */
export function pageHidden() {
  if (!record || record.heavy !== 'trying') return;
  away = true;
  record.heavy = '';
  write();
}
/** And it is back. */
export function pageShown() {
  if (!away) return;
  away = false;
  if (record.heavy !== '') return;
  record.heavy = 'trying';
  write();
}

/**
 * Right after the renderer is made, before anything is built: works out the levels this device has, how the game
 * starts (model/quality-levels.js: planStart) and sets the picture's own levers.
 *   found.device     { ratio, hdr, software, touch, cores, width, height }
 *   found.levers     { picture: gfx.js's setPicture, shadows: shadow.js's setShadows, and the optional ones by name
 *                    where their module has them (ground: terrain.js's setGroundDetail, water: water.js's
 *                    setWaterDetail, clouds: clouds.js's setCloudDetail) }
 *   found.everyPass  gfx.js's withEveryPass
 *   found.storage    where to remember, and found.lasting, whether that outlives the page (the game's own unless a
 *                    test says otherwise)
 * Afterwards game.picture says what was decided; game.picture.build is the scenery to build.
 */
export function initQuality(found) {
  device = found.device;
  levers = found.levers;
  everyPass = found.everyPass;
  storage = found.storage || gameStorage;
  lasting = found.storage ? found.lasting !== false : gameStorageLasts;
  engineBuilt = false; flownSim = null; wasFlying = false; away = false;
  ladder = buildLadder({ ratio: device.ratio, hdr: device.hdr, levers: OPTIONAL_LEVERS.filter(name => typeof levers[name] === 'function') });
  record = loadPicture(storage);
  const plan = planStart(ladder, game.settings.quality, device, record);
  if (plan.preference !== game.settings.quality) {
    // High led to a page that was killed: the setting itself goes back to Auto, or the next start would do it again
    game.settings.quality = plan.preference;
    saveSettings(storage, game.settings);
  }
  // what is known of the full scenery is written down before it is built: if building it kills the page, the next
  // start knows
  if (plan.heavy !== (record.heavy || '')) { record.heavy = plan.heavy; write(); }
  const { min, max } = boundsFor(ladder, plan.preference);
  governor = createGovernor({ levels: ladder.length, level: plan.step, min, max, base: stepFor(ladder, BASE_ID) });
  // the level over last time's was tried then and failed: it waits a while before it is tried again
  if (plan.bar) barLevel(governor, plan.step + 1, GOVERNOR.RETRY_MS * 2);
  kept = -1; keptCeiling = false;
  game.picture = {
    ladder, governor, preference: plan.preference,
    build: plan.build,                // the scenery that is built: 'low' the light one, 'high' the full one
    next: plan.build,                 // the scenery the setting means: what the next start builds
    heavy: plan.heavy,                // what is known of the full scenery here: '', 'trying', 'held', 'failed'
    died: plan.died,                  // the last page was killed with the full scenery
    lasting,                          // false: settings are forgotten when the page starts again
  };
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
  if (ladder[governor.level].shadows.mapSize === 0) levers.shadows(WARM_SHADOWS);
  everyPass(draw);
  applyLevel();
}

/**
 * The player's Graphics setting changed. Returns 'restart' when the page should start again to build the scenery
 * the setting means (only where `canRestart`: on the title, with a page that can), else 'now': the governor keeps
 * to the new range from this frame on, and the scenery, where it differs, changes at the next start.
 * Where nothing outlives the page (a private window, a frame that is refused storage) it never asks for a new
 * start: the page would come back having forgotten the setting. The levels change at once, and the scenery stays.
 */
export function setPreference(preference, canRestart = false) {
  const picture = game.picture;
  picture.preference = preference;
  picture.next = buildFor(preference, device, record.heavy);
  if (canRestart && lasting && picture.next !== picture.build) return 'restart';
  const { min, max } = boundsFor(ladder, preference);
  setBounds(governor, min, max);
  applyLevel();
  kept = -1;
  keepSettled();
  return 'now';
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
  keepScenery();
  keepSettled();
  return governor.blank;
}

if (typeof document !== 'undefined' && typeof addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? pageHidden() : pageShown()));
  addEventListener('pagehide', pageHidden);
  addEventListener('pageshow', pageShown);
}
