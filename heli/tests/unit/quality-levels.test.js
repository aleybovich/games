// The levels of the picture (model/quality-levels.js): the ladder a device gets, where it starts, what is kept
// between sessions; and the Graphics setting that old saves carry (model/career.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, BASE_ID, HIGH_FROM_ID, MAX_RATIO, PICTURE_KEY, buildLadder, stepFor, boundsFor, firstGuess, startStep, ladderKey, loadPicture, savePicture, levelWords,
} from '../../js/model/quality-levels.js';
import { DEFAULT_SETTINGS, SETTINGS_KEY, SETTINGS_VERSION, loadSettings, saveSettings } from '../../js/model/career.js';

const memory = (entries = {}) => {
  const kept = new Map(Object.entries(entries));
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); } };
};
const PHONE = { ratio: 3, hdr: true, groundLever: true };
const IPHONE = { touch: true, cores: 4, memoryGb: 0, hdr: true, software: false, width: 402, height: 874 };
const ANDROID_MID = { touch: true, cores: 8, memoryGb: 4, hdr: true, software: false, width: 393, height: 873 };
const pixels = level => level.ratio * level.ratio;
/** A rough cost of a level: more of anything is never cheaper. */
const weight = level => [pixels(level), level.ground, level.shadows.mapSize * (level.shadows.soft ? 2 : 1), level.shadows.rangeM, level.bloom ? 1 : 0, level.fxaa ? 1 : 0];

test('every level up has at least as much of everything, and more of something', () => {
  for (let id = 1; id < LEVELS.length; id++) {
    const below = weight(LEVELS[id - 1]), here = weight(LEVELS[id]);
    assert.ok(here.every((value, i) => value >= below[i]), `level ${id + 1} gives nothing up that level ${id} has`);
    assert.ok(here.some((value, i) => value > below[i]), `level ${id + 1} adds something`);
  }
  assert.equal(LEVELS[LEVELS.length - 1].ratio, MAX_RATIO);
  assert.equal(LEVELS[0].ratio, 1);
});

test('a phone with a fine screen gets every level; the pixel ratio is the strongest lever and has the most steps', () => {
  const ladder = buildLadder(PHONE);
  assert.equal(ladder.length, LEVELS.length);
  const ratios = new Set(ladder.map(level => level.ratio));
  assert.deepEqual([...ratios], [1, 1.1, 1.3, 1.5, 1.75, 2]);
  // from the lightest to the full picture the pixels alone are four times as many
  assert.equal(pixels(ladder[ladder.length - 1]) / pixels(ladder[0]), 4);
});

test('a device gets no step that changes nothing for it', () => {
  // a desktop screen with one device pixel a pixel: every ratio is 1
  const flat = buildLadder({ ratio: 1, hdr: true, groundLever: true });
  assert.ok(flat.every(level => level.ratio === 1));
  assert.deepEqual(flat.map(level => level.id), [0, 1, 2, 3, 6, 7]);
  // no float picture: no glow anywhere, and still every step differs from the one under it
  const plain = buildLadder({ ratio: 3, hdr: false, groundLever: true });
  assert.ok(plain.every(level => !level.bloom));
  assert.equal(plain.length, LEVELS.length);
  // the ground's detail is not a lever yet: the two levels that differ only in it are one
  const noGround = buildLadder({ ratio: 3, hdr: true, groundLever: false });
  assert.ok(noGround.every(level => level.ground === 1));
  assert.equal(noGround.length, LEVELS.length - 1);
  // a screen finer than 1 but not 2
  const mid = buildLadder({ ratio: 1.5, hdr: true, groundLever: true });
  assert.equal(Math.max(...mid.map(level => level.ratio)), 1.5);
  for (const ladder of [flat, plain, noGround, mid]) {
    for (let i = 1; i < ladder.length; i++) assert.notDeepEqual({ ...ladder[i], id: 0, build: '' }, { ...ladder[i - 1], id: 0, build: '' });
  }
});

test('Low is the picture a phone always had, held; High is the levels with everything on; Auto is the whole ladder', () => {
  const ladder = buildLadder(PHONE);
  assert.deepEqual(boundsFor(ladder, 'auto'), { min: 0, max: 9 });
  assert.deepEqual(boundsFor(ladder, 'low'), { min: BASE_ID, max: BASE_ID });
  assert.deepEqual(boundsFor(ladder, 'high'), { min: HIGH_FROM_ID, max: 9 });
  // the old 'low' was 1.1 pixels, the whole ground, hard shadows of 1024 texels over 620 m, no glow: Low is no less
  const low = ladder[BASE_ID];
  assert.ok(low.ratio >= 1.1 && low.ratio <= 1.15 && low.ground === 1 && low.fxaa && !low.bloom);
  assert.deepEqual(low.shadows, { mapSize: 1024, rangeM: 620, soft: false });
  // and coming down from the top, the ground's detail is not given up before the pixels are down to that
  for (const level of ladder) if (level.ratio > low.ratio) assert.equal(level.ground, 1);
  // High never gives up the shadows, the glow, the smooth edges or the ground's detail: only pixels, and on a
  // phone it starts where the old High was (1.5 pixels)
  for (let i = HIGH_FROM_ID; i <= 9; i++) assert.ok(ladder[i].bloom && ladder[i].fxaa && ladder[i].ground === 1 && ladder[i].shadows.soft && ladder[i].ratio >= 1.5);
  assert.equal(ladder[startStep(ladder, 'high', IPHONE, null)].ratio, 1.5);
  assert.equal(ladder[startStep(ladder, 'high', { ...IPHONE, touch: false }, null)].ratio, 2);
  const flat = buildLadder({ ratio: 1, hdr: true, groundLever: true });
  assert.deepEqual(boundsFor(flat, 'high'), { min: 5, max: 5 });
  assert.deepEqual(boundsFor(flat, 'low'), { min: 3, max: 3 });
  // without the ground's lever the level under Low's is the same picture: Low is that one
  const noGround = buildLadder({ ratio: 3, hdr: true, groundLever: false });
  assert.equal(noGround[boundsFor(noGround, 'low').max].ratio, 1.1);
});

test('the first guess is not timid', () => {
  const ladder = buildLadder(PHONE);
  const idOf = hints => ladder[firstGuess(ladder, hints)].id;
  assert.equal(idOf(IPHONE), 7, 'an iPhone: everything on at 1.5 pixels');
  assert.equal(idOf(ANDROID_MID), 5, 'a mid-range Android: the ground\'s detail and 1.5 pixels, without the far shadows and the glow');
  assert.equal(idOf({ ...ANDROID_MID, memoryGb: 8 }), 7, 'a strong Android');
  assert.equal(idOf({ ...ANDROID_MID, memoryGb: 2, cores: 4 }), 3, 'a weak one');
  assert.equal(idOf({ ...IPHONE, hdr: false }), BASE_ID, 'no float picture: an old or odd graphics chip');
  assert.equal(idOf({ ...IPHONE, software: true }), BASE_ID, 'no graphics chip at all');
  assert.equal(idOf({ touch: false, cores: 12, memoryGb: 8, hdr: true, width: 1512, height: 982 }), 9, 'a laptop with a fine screen');
  assert.equal(idOf({ touch: false, cores: 4, memoryGb: 8, hdr: true, width: 1280, height: 720 }), 7);
  // a tablet has four times a phone's pixels to fill: it starts with fewer for each
  const tablet = firstGuess(ladder, { ...IPHONE, width: 1024, height: 1366 });
  assert.ok(ladder[tablet].ratio < 1.5 && 1024 * 1366 * pixels(ladder[tablet]) <= 2.5e6);
  // a big desktop window where every level has the same pixels: no step down helps, so none is taken
  const flat = buildLadder({ ratio: 1, hdr: true, groundLever: true });
  assert.equal(firstGuess(flat, { touch: false, cores: 12, hdr: true, width: 3840, height: 2160 }), flat.length - 1);
});

test('the level settled on is kept for the same ladder and the same preference only', () => {
  const ladder = buildLadder(PHONE), storage = memory();
  assert.equal(loadPicture(storage), null);
  assert.equal(startStep(ladder, 'auto', IPHONE, null), 7);
  savePicture(storage, ladder, 'auto', 4, true);
  const saved = loadPicture(storage);
  assert.deepEqual(saved, { key: ladderKey(ladder), preference: 'auto', step: 4, ceiling: true });
  assert.equal(startStep(ladder, 'auto', IPHONE, saved), 4);
  assert.equal(startStep(ladder, 'low', IPHONE, saved), BASE_ID, 'Low is its one level');
  assert.equal(startStep(ladder, 'high', IPHONE, saved), 7);
  assert.equal(startStep(buildLadder({ ...PHONE, groundLever: false }), 'auto', IPHONE, saved), 6, 'another ladder: the guess again');
  assert.equal(startStep(ladder, 'auto', IPHONE, { ...saved, step: 'x' }), 7);
  assert.equal(startStep(ladder, 'high', IPHONE, { ...saved, preference: 'high', step: 1 }), 7, 'never outside the range');
  assert.equal(loadPicture(memory({ [PICTURE_KEY]: '{broken' })), null);
  assert.equal(stepFor(ladder, 99), 9);
});

test('a level says what it is in plain words', () => {
  const ladder = buildLadder(PHONE);
  assert.equal(levelWords(ladder[9]), '2× pixels, fine ground, soft shadows to 450 m, glow, smooth edges');
  assert.equal(levelWords(ladder[0]), '1× pixels, plain ground, no shadows, raw edges');
  assert.equal(levelWords(ladder[2]), '1.1× pixels, plain ground, hard shadows to 310 m, smooth edges');
});

test('Graphics is Auto for everyone who never chose, and old saves load', () => {
  const load = (saved, touch) => loadSettings(memory(saved === undefined ? {} : { [SETTINGS_KEY]: JSON.stringify(saved) }), touch);
  assert.equal(load(undefined, true).quality, 'auto');
  assert.equal(load(undefined, false).quality, 'auto');
  assert.equal(DEFAULT_SETTINGS.quality, 'auto');
  // a version 1 save always held the device's default: that was not a choice
  const old = { sound: false, quality: 'low', threats: 'real', fuel: 'off', aim: 'light', invert: true, leftHand: true, hourOverride: -1 };
  const phone = load(old, true);
  assert.equal(phone.quality, 'auto');
  assert.deepEqual({ ...phone, quality: 'low', v: undefined, perf: undefined }, { ...old, v: undefined, perf: undefined }, 'everything else is as it was saved');
  assert.equal(phone.perf, false);
  assert.equal(phone.v, SETTINGS_VERSION);
  assert.equal(load({ ...old, quality: 'high' }, false).quality, 'auto');
  // the other one of the two could only be chosen: it is kept
  assert.equal(load({ ...old, quality: 'high' }, true).quality, 'high');
  assert.equal(load({ ...old, quality: 'low' }, false).quality, 'low');
  // once saved by this version, what is saved is what was chosen
  const storage = memory();
  saveSettings(storage, { ...phone, quality: 'low' });
  assert.equal(loadSettings(storage, true).quality, 'low');
  saveSettings(storage, { ...phone, quality: 'auto' });
  assert.equal(loadSettings(storage, false).quality, 'auto');
  // nonsense is Auto, and a broken save is the defaults
  assert.equal(load({ v: 2, quality: 'ultra' }, true).quality, 'auto');
  assert.deepEqual(loadSettings(memory({ [SETTINGS_KEY]: '{broken' }), true), DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings(memory({ [SETTINGS_KEY]: '"text"' }), true), DEFAULT_SETTINGS);
});
