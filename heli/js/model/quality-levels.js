// The levels of the picture, from the lightest to the full one, and how a device starts: at which level, and with
// which scenery. The governor (model/governor.js) moves between the levels one at a time; game/quality.js hands a
// level's levers to the engine. Pure.
//
// Two things make a frame heavy, and they are kept apart. The LEVEL is everything that can change between two
// frames (pixels, shadows, the glow, the ground's detail): the governor finds it. The SCENERY ("build": 'low' the
// light one, 'high' the full one with three times the trees and houses and a finer ground grid) is built once at the
// start and cannot be left in flight, so it is never tried on a guess where a wrong guess costs a whole session:
// see planStart.
//
// Each level up adds what gives the most to the eye for the frame time it costs. Read from the top down it is the
// order things are given up in: pixels first (the strongest lever by far: the cost of the whole frame goes with
// their number, and on a phone's fine screen the eye misses them least), then the far and soft shadows and the
// glow, then more pixels and with the last of them the smoothed edges, down to the picture the game always had on
// a phone (BASE_ID), exactly. Only under that go the fine detail of the ground and of the water and the far clouds,
// the last pixels, and last of all the shadows.

/** The picture is never drawn with more pixels than this for each CSS pixel, however fine the screen. */
export const MAX_RATIO = 2;
export const PICTURE_KEY = 'shahedhunter.picture.v2';

// shadows: texels a side of the sun's picture (0: none), the diameter of the ground that has shadows, four looks or one
const NO_SHADOWS = { mapSize: 0, rangeM: 0, soft: false };
const NEAR_SHADOWS = { mapSize: 512, rangeM: 360, soft: false };
const HARD_SHADOWS = { mapSize: 1024, rangeM: 620, soft: false };
const SOFT_SHADOWS = { mapSize: 1024, rangeM: 620, soft: true };
const FAR_SHADOWS = { mapSize: 2048, rangeM: 900, soft: true };

/**
 * The levels, lightest first. A level is its levers:
 *   ratio      pixels drawn for each CSS pixel, along one side (never more than the screen has)
 *   ground     the ground shader's detail: 0 lite, 1 full (engine/terrain.js: setGroundDetail, where it exists)
 *   water      the water's detail: 0 plain (one pattern of waves, a plain mirror of the sky, a band of foam and of
 *              shallows), 1 full (engine/water.js: setWaterDetail)
 *   clouds     how much cloud is drawn: 0 half the reach and half the puffs, 1 all (engine/clouds.js: setCloudDetail)
 *   shadows    for engine/shadow.js: setShadows
 *   bloom      the glow round what is brighter than white (needs a float picture: gfx.hdr)
 *   fxaa       smoothed edges
 */
export const LEVELS = [
  { ratio: 1.0, ground: 0, water: 0, clouds: 0, shadows: NO_SHADOWS, bloom: false, fxaa: false },
  { ratio: 1.0, ground: 0, water: 0, clouds: 0, shadows: NEAR_SHADOWS, bloom: false, fxaa: false },
  { ratio: 1.1, ground: 0, water: 0, clouds: 0, shadows: HARD_SHADOWS, bloom: false, fxaa: false },
  { ratio: 1.1, ground: 1, water: 1, clouds: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: false },
  { ratio: 1.3, ground: 1, water: 1, clouds: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: true },
  { ratio: 1.5, ground: 1, water: 1, clouds: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: true },
  { ratio: 1.5, ground: 1, water: 1, clouds: 1, shadows: SOFT_SHADOWS, bloom: true, fxaa: true },
  { ratio: 1.5, ground: 1, water: 1, clouds: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true },
  { ratio: 1.75, ground: 1, water: 1, clouds: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true },
  { ratio: 2.0, ground: 1, water: 1, clouds: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true },
];
/** Every lever of a level, by its name in LEVELS. */
export const LEVERS = ['ratio', 'ground', 'water', 'clouds', 'shadows', 'bloom', 'fxaa'];
/**
 * The levers that belong to a module which may not have them: game/quality.js is handed each as a function of the
 * same name, and on a device (or in a build) without one every level has the lever's top setting.
 */
export const OPTIONAL_LEVERS = ['ground', 'water', 'clouds'];
/**
 * The picture the game had on every phone before there were levels, exactly (the old 'low': 1.1 pixels, the whole
 * ground, hard shadows to 310 m, edges not smoothed). It is where a phone starts and what Low holds: nothing is
 * added to what a phone ran smoothly then, and nothing of it is given up before the picture is down to it. The
 * smoothed edges come with the next step of pixels.
 */
export const BASE_ID = 3;
/** High keeps to the levels from here up: everything on, and only pixels to give. */
export const HIGH_FROM_ID = 7;
/**
 * The full scenery is worth having only where the picture holds this level with it (1.5 pixels, the whole ground,
 * hard shadows): a device that cannot is better off with the light scenery and more of everything else.
 */
export const HEAVY_FLOOR_ID = 5;

const sameLevers = (a, b) => LEVERS.every(name => a[name] === b[name]);

/**
 * The levels as this device can show them: the ratio no finer than the screen, no glow without a float picture, an
 * optional lever only where the engine has it. A level that comes out the same as the one under it is left out, so
 * every step of the ladder is a step in the picture.
 *   device: { ratio: the screen's devicePixelRatio, hdr, levers: the names of the optional levers there are }
 */
export function buildLadder(device) {
  const top = Math.min(MAX_RATIO, Math.max(1, device.ratio || 1));
  const full = LEVELS[LEVELS.length - 1], has = device.levers || [];
  const ladder = [];
  for (let id = 0; id < LEVELS.length; id++) {
    const level = { ...LEVELS[id], id };
    level.ratio = Math.min(level.ratio, top);
    level.bloom = level.bloom && !!device.hdr;
    for (const name of OPTIONAL_LEVERS) if (!has.includes(name)) level[name] = full[name];
    if (ladder.length && sameLevers(level, ladder[ladder.length - 1])) continue;
    ladder.push(level);
  }
  return ladder;
}

/** The highest step of the ladder that is no heavier than row `id` of LEVELS. */
export function stepFor(ladder, id) {
  let step = 0;
  for (let i = 0; i < ladder.length; i++) if (ladder[i].id <= id) step = i;
  return step;
}

/** The lowest step of the ladder that is no lighter than row `id` of LEVELS (the top step where none is). */
export function stepFrom(ladder, id) {
  for (let i = 0; i < ladder.length; i++) if (ladder[i].id >= id) return i;
  return ladder.length - 1;
}

/**
 * Where the governor may move for a preference: 'auto' the whole ladder; 'low' the one level the game always had
 * on a phone, held; 'high' the levels with everything on.
 */
export function boundsFor(ladder, preference) {
  const top = ladder.length - 1;
  if (preference === 'low') {
    const base = stepFor(ladder, BASE_ID);
    return { min: base, max: base };
  }
  if (preference === 'high') return { min: stepFrom(ladder, HIGH_FROM_ID), max: top };
  return { min: 0, max: top };
}

// ---- the start

const GUESS = {
  DESKTOP: 9, DESKTOP_FEW_CORES: 7, MANY_CORES: 8,
  DESKTOP_PIXELS: 6e6,            // and no desktop starts with more pixels than this to fill, whatever the screen
};

/**
 * The step a device starts at before anything is measured. hints: { touch, cores, hdr, software (no graphics chip:
 * drawn by the processor), width, height (the window, CSS pixels) }.
 * A touch device starts at the picture phones always had, whatever it says about itself: it is known to run, a
 * phone that can do more shows it within a minute (the governor takes a level every nine seconds), and a guess
 * that is too high costs more than it gains. So does anything without a graphics chip or a float picture. A
 * desktop starts near the top: its pixels are few for its chip, and a wrong guess there is put right in seconds.
 */
export function firstGuess(ladder, hints) {
  if (hints.touch || hints.software || !hints.hdr) return stepFor(ladder, BASE_ID);
  const cores = hints.cores || 0;
  const guessed = stepFor(ladder, cores >= GUESS.MANY_CORES || cores === 0 ? GUESS.DESKTOP : GUESS.DESKTOP_FEW_CORES);
  const pixels = i => (hints.width || 0) * (hints.height || 0) * ladder[i].ratio * ladder[i].ratio;
  // too many pixels for a first guess: down to the highest step with few enough
  let step = guessed;
  while (step > 0 && pixels(step) > GUESS.DESKTOP_PIXELS) step--;
  // (where no step has few enough, the highest of those with the fewest: fewer cannot be had)
  while (step < guessed && pixels(step + 1) === pixels(step)) step++;
  return step;
}

/**
 * The scenery a preference means on this device. `heavy` is what is known of the full scenery here (planStart).
 * Low is the light one and High the full one, because the player said so. Auto has the full one only on a desktop
 * with a graphics chip, and not where it has failed before: on a touch device it is never built unasked, since it
 * cannot be left in flight and no level of the picture makes up for it.
 */
export function buildFor(preference, hints, heavy) {
  if (preference === 'low') return 'low';
  if (preference === 'high') return 'high';
  return hints.touch || hints.software || !hints.hdr || heavy === 'failed' ? 'low' : 'high';
}

/**
 * How the game starts: { preference, build, step, bar, heavy, died }.
 *   saved    what loadPicture() gave: { heavy, key, low: { step, ceiling }, high: { step, ceiling } }
 *   heavy    what is known of the full scenery on this device, to be written down BEFORE it is built:
 *            'trying' (it is being built or flown and has not yet held), 'held', 'failed', '' (never tried)
 *   died     the last page began the full scenery and was never heard of again: it was killed building or drawing
 *            it. That counts as failed, and a High that leads there is given back to Auto (`preference` says so).
 *   step     the level settled on last time WITH THIS SCENERY on the same ladder, else the first guess (Auto), the
 *            one level (Low), or for High the top of its range, on a touch device the bottom of it (1.5 pixels, as
 *            High always was there; it climbs if that holds)
 *   bar      the step over it failed last time: it waits before it is tried again
 * What one scenery showed says nothing about the other: each keeps its own level.
 */
export function planStart(ladder, preference, hints, saved) {
  const record = saved || {};
  const died = record.heavy === 'trying';
  let heavy = died ? 'failed' : record.heavy || '';
  if (died && preference === 'high') preference = 'auto';
  const build = buildFor(preference, hints, heavy);
  if (build === 'high' && heavy !== 'held') heavy = 'trying';
  const { min, max } = boundsFor(ladder, preference);
  const kept = record.key === ladderKey(ladder) ? record[build] : null;
  const known = !!kept && Number.isInteger(kept.step) && preference !== 'low';
  const first = preference === 'auto' ? firstGuess(ladder, hints) : hints.touch ? min : max;
  const step = Math.max(min, Math.min(max, known ? kept.step : first));
  return { preference, build, step, bar: known && !!kept.ceiling && kept.step === step, heavy, died };
}

// ---- what is kept between sessions

/** Two ladders with the same key have the same steps. */
export function ladderKey(ladder) {
  return ladder.map(level => level.id).join('.') + '@' + ladder[ladder.length - 1].ratio;
}

/** What was kept: { heavy, key, low, high } (see planStart), or {} when nothing was or it cannot be read. */
export function loadPicture(storage) {
  try {
    const kept = JSON.parse(storage.getItem(PICTURE_KEY));
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
  } catch (error) { return {}; }
}
export function savePicture(storage, record) {
  try { storage.setItem(PICTURE_KEY, JSON.stringify(record)); } catch (error) { /* play on */ }
}
/**
 * Writes the level settled on with scenery `build` into `record`. `ceiling`: the step over it was tried and
 * failed. A record of another ladder (another screen) loses its levels, and keeps what it knows of the scenery.
 */
export function keepLevel(record, ladder, build, step, ceiling) {
  const key = ladderKey(ladder);
  if (record.key !== key) { record.key = key; delete record.low; delete record.high; }
  record[build] = { step, ceiling: !!ceiling };
}

// ---- words

/** A level in a few plain words, for the settings screen and the read-out. */
export function levelWords(level) {
  const shadows = level.shadows;
  const words = [`${Math.round(level.ratio * 100) / 100}× pixels`];
  words.push(level.ground ? 'fine ground' : 'plain ground');
  if (!level.water) words.push('plain water');
  if (!level.clouds) words.push('fewer clouds');
  words.push(shadows.mapSize === 0 ? 'no shadows' : `${shadows.soft ? 'soft' : 'hard'} shadows to ${shadows.rangeM / 2} m`);
  if (level.bloom) words.push('glow');
  words.push(level.fxaa ? 'smooth edges' : 'raw edges');
  return words.join(', ');
}
