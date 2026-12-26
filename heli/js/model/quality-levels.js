// The levels of the picture, from the lightest to the full one, and which a device starts at. The governor
// (model/governor.js) moves between them one at a time; game/quality.js hands a level's levers to the engine. Pure.
//
// Each level up adds what gives the most to the eye for the frame time it costs. Read from the top down it is the
// order things are given up in: pixels first (the strongest lever by far: the cost of the whole frame goes with
// their number, and on a phone's fine screen the eye misses them least), then the far and soft shadows and the
// glow, then more pixels, down to the picture the game always had on a phone (BASE_ID). Only under that go the
// ground's fine detail, the last pixels, and last of all the shadows and the smoothed edges.

/** The picture is never drawn with more pixels than this for each CSS pixel, however fine the screen. */
export const MAX_RATIO = 2;
export const PICTURE_KEY = 'shahedhunter.picture.v1';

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
 *   shadows    for engine/shadow.js: setShadows
 *   bloom      the glow round what is brighter than white (needs a float picture: gfx.hdr)
 *   fxaa       smoothed edges
 *   build      what is built once at the start and cannot change in flight (the ground's grid, how many trees and
 *              houses stand and how far): the game is built for the level it starts at
 */
export const LEVELS = [
  { ratio: 1.0, ground: 0, shadows: NO_SHADOWS, bloom: false, fxaa: false, build: 'low' },
  { ratio: 1.0, ground: 0, shadows: NEAR_SHADOWS, bloom: false, fxaa: true, build: 'low' },
  { ratio: 1.1, ground: 0, shadows: HARD_SHADOWS, bloom: false, fxaa: true, build: 'low' },
  { ratio: 1.1, ground: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: true, build: 'low' },
  { ratio: 1.3, ground: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: true, build: 'low' },
  { ratio: 1.5, ground: 1, shadows: HARD_SHADOWS, bloom: false, fxaa: true, build: 'high' },
  { ratio: 1.5, ground: 1, shadows: SOFT_SHADOWS, bloom: true, fxaa: true, build: 'high' },
  { ratio: 1.5, ground: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true, build: 'high' },
  { ratio: 1.75, ground: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true, build: 'high' },
  { ratio: 2.0, ground: 1, shadows: FAR_SHADOWS, bloom: true, fxaa: true, build: 'high' },
];
/**
 * The picture the game had on every phone before there were levels (the old 'low': 1.1 pixels, the whole ground,
 * hard shadows to 310 m), with smoothed edges added. It is what Low holds, and nothing a phone ran smoothly then is
 * given up before the picture is down to it.
 */
export const BASE_ID = 3;
/** High keeps to the levels from here up: everything on, and only pixels to give. */
export const HIGH_FROM_ID = 7;

const sameLevers = (a, b) => a.ratio === b.ratio && a.ground === b.ground && a.shadows === b.shadows && a.bloom === b.bloom && a.fxaa === b.fxaa;

/**
 * The levels as this device can show them: the ratio no finer than the screen, no glow without a float picture, the
 * ground's detail only where the engine has the lever. A level that comes out the same as the one under it is left
 * out, so every step of the ladder is a step in the picture.
 *   device: { ratio: the screen's devicePixelRatio, hdr, groundLever }
 */
export function buildLadder(device) {
  const top = Math.min(MAX_RATIO, Math.max(1, device.ratio || 1));
  const ladder = [];
  for (let id = 0; id < LEVELS.length; id++) {
    const row = LEVELS[id];
    const level = { ...row, id, ratio: Math.min(row.ratio, top), ground: device.groundLever ? row.ground : 1, bloom: row.bloom && !!device.hdr };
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
  if (preference === 'high') {
    let min = top;
    for (let i = top; i >= 0; i--) if (ladder[i].id >= HIGH_FROM_ID) min = i;
    return { min, max: top };
  }
  return { min: 0, max: top };
}

// ---- the first guess

const GUESS = {
  SOFTWARE: BASE_ID, NO_FLOAT: BASE_ID,
  DESKTOP: 9, DESKTOP_FEW_CORES: 7, MANY_CORES: 8,
  // a phone that tells its memory is an Android: the memory and the cores say which kind
  PHONE_STRONG: 7, PHONE_MID: 5, PHONE_WEAK: BASE_ID,
  STRONG_GB: 8, STRONG_CORES: 8, MID_GB: 4, MID_CORES: 6,
  // one that does not is an iPhone or iPad (Safari says nothing about memory and little about cores): all of them
  // in use draw well, and the governor has the old ones down in seconds
  PHONE_UNKNOWN: 7,
  // and nobody starts with more pixels than this to fill, whatever the screen
  TOUCH_PIXELS: 2.5e6, DESKTOP_PIXELS: 6e6,
};

function guessId(hints) {
  if (hints.software) return GUESS.SOFTWARE;
  if (!hints.hdr) return GUESS.NO_FLOAT;
  const cores = hints.cores || 0, gb = hints.memoryGb || 0;
  if (!hints.touch) return cores >= GUESS.MANY_CORES || cores === 0 ? GUESS.DESKTOP : GUESS.DESKTOP_FEW_CORES;
  if (gb === 0) return GUESS.PHONE_UNKNOWN;
  if (gb >= GUESS.STRONG_GB && cores >= GUESS.STRONG_CORES) return GUESS.PHONE_STRONG;
  if (gb >= GUESS.MID_GB && cores >= GUESS.MID_CORES) return GUESS.PHONE_MID;
  return GUESS.PHONE_WEAK;
}

/**
 * The step a device starts at before anything is measured: not the bottom, but what cheap hints say it can
 * probably hold. hints: { touch, cores, memoryGb (0: not told), hdr, software (no graphics chip: drawn by the
 * processor), width, height (the window, CSS pixels) }
 */
export function firstGuess(ladder, hints) {
  const guessed = stepFor(ladder, guessId(hints));
  const budget = hints.touch ? GUESS.TOUCH_PIXELS : GUESS.DESKTOP_PIXELS;
  const pixels = i => (hints.width || 0) * (hints.height || 0) * ladder[i].ratio * ladder[i].ratio;
  // too many pixels for a first guess: down to the highest step with few enough
  let step = guessed;
  while (step > 0 && pixels(step) > budget) step--;
  // (where no step has few enough, the highest of those with the fewest: fewer cannot be had)
  while (step < guessed && pixels(step + 1) === pixels(step)) step++;
  return step;
}

// ---- what was settled on last time

/**
 * The step to start at. `saved` is what savePicture() kept last time (or null): it counts only for the same
 * ladder and the same preference. Otherwise 'auto' starts at the guess, and 'high' at the top of its range, or on a
 * phone at the bottom of it (1.5 pixels, as High always was there), from where it climbs if that holds.
 */
export function startStep(ladder, preference, hints, saved) {
  const { min, max } = boundsFor(ladder, preference);
  let step = preference === 'auto' ? firstGuess(ladder, hints) : hints.touch ? min : max;
  if (saved && saved.key === ladderKey(ladder) && saved.preference === preference && Number.isInteger(saved.step)) step = saved.step;
  return Math.max(min, Math.min(max, step));
}

/** Two ladders with the same key have the same steps. */
export function ladderKey(ladder) {
  return ladder.map(level => level.id).join('.') + '@' + ladder[ladder.length - 1].ratio;
}

export function loadPicture(storage) {
  try { return JSON.parse(storage.getItem(PICTURE_KEY)) || null; } catch (error) { return null; }
}
/** `ceiling`: the step over this one was tried and failed. */
export function savePicture(storage, ladder, preference, step, ceiling) {
  try { storage.setItem(PICTURE_KEY, JSON.stringify({ key: ladderKey(ladder), preference, step, ceiling: !!ceiling })); } catch (error) { /* play on */ }
}

// ---- words

/** A level in a few plain words, for the settings screen and the read-out. */
export function levelWords(level) {
  const shadows = level.shadows;
  const words = [`${Math.round(level.ratio * 100) / 100}× pixels`];
  words.push(level.ground ? 'fine ground' : 'plain ground');
  words.push(shadows.mapSize === 0 ? 'no shadows' : `${shadows.soft ? 'soft' : 'hard'} shadows to ${shadows.rangeM / 2} m`);
  if (level.bloom) words.push('glow');
  words.push(level.fxaa ? 'smooth edges' : 'raw edges');
  return words.join(', ');
}
