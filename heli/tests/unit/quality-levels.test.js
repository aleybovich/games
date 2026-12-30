// The levels of the picture (model/quality-levels.js): the ladder a device gets, where it starts, what is kept
// between sessions; and the Graphics setting that old saves carry (model/career.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, LEVERS, OPTIONAL_LEVERS, BASE_ID, HIGH_FROM_ID, HEAVY_FLOOR_ID, MAX_RATIO, PICTURE_KEY, buildLadder, stepFor, stepFrom, boundsFor, firstGuess,
  buildFor, planStart, ladderKey, loadPicture, savePicture, keepLevel, levelWords,
} from '../../js/model/quality-levels.js';
import { DEFAULT_SETTINGS, SETTINGS_KEY, SETTINGS_VERSION, loadSettings, saveSettings } from '../../js/model/career.js';

const memory = (entries = {}) => {
  const kept = new Map(Object.entries(entries));
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); } };
};
const PHONE = { ratio: 3, hdr: true, levers: OPTIONAL_LEVERS };
const IPHONE = { touch: true, cores: 4, hdr: true, software: false, width: 402, height: 874 };
const ANDROID = { touch: true, cores: 8, hdr: true, software: false, width: 393, height: 873 };
const LAPTOP = { touch: false, cores: 12, hdr: true, software: false, width: 1512, height: 982 };
const pixels = level => level.ratio * level.ratio;
/** A rough cost of a level, lever by lever: more of anything is never cheaper. */
const weight = level => LEVERS.flatMap(name => (name === 'shadows'
  ? [level.shadows.mapSize * (level.shadows.soft ? 2 : 1), level.shadows.rangeM]
  : [Number(level[name])]));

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
  const flat = buildLadder({ ratio: 1, hdr: true, levers: OPTIONAL_LEVERS });
  assert.ok(flat.every(level => level.ratio === 1));
  assert.deepEqual(flat.map(level => level.id), [0, 1, 2, 3, 4, 6, 7]);
  // no float picture: no glow anywhere, and still every step differs from the one under it
  const plain = buildLadder({ ratio: 3, hdr: false, levers: OPTIONAL_LEVERS });
  assert.ok(plain.every(level => !level.bloom));
  assert.equal(plain.length, LEVELS.length);
  // a build whose ground has no lever for its detail: every level has all of it
  const noGround = buildLadder({ ratio: 3, hdr: true, levers: OPTIONAL_LEVERS.filter(name => name !== 'ground') });
  assert.ok(noGround.every(level => level.ground === 1));
  assert.ok(noGround.some(level => level.clouds === 0), 'and the other levers are still there');
  // and with no optional lever at all, each has its top setting everywhere, and the two levels that differ only
  // in those are one
  const bare = buildLadder({ ratio: 3, hdr: true });
  for (const name of OPTIONAL_LEVERS) assert.ok(bare.every(level => level[name] === LEVELS[LEVELS.length - 1][name]), name);
  assert.equal(bare.length, LEVELS.length - 1);
  // a screen finer than 1 but not 2
  const mid = buildLadder({ ratio: 1.5, hdr: true, levers: OPTIONAL_LEVERS });
  assert.equal(Math.max(...mid.map(level => level.ratio)), 1.5);
  for (const ladder of [flat, plain, noGround, bare, mid]) {
    for (let i = 1; i < ladder.length; i++) assert.notDeepEqual({ ...ladder[i], id: 0 }, { ...ladder[i - 1], id: 0 });
  }
});

test('Low is the picture a phone always had, held; High is the levels with everything on; Auto is the whole ladder', () => {
  const ladder = buildLadder(PHONE);
  assert.deepEqual(boundsFor(ladder, 'auto'), { min: 0, max: 9 });
  assert.deepEqual(boundsFor(ladder, 'low'), { min: BASE_ID, max: BASE_ID });
  assert.deepEqual(boundsFor(ladder, 'high'), { min: HIGH_FROM_ID, max: 9 });
  // the old 'low' was 1.1 pixels, the whole ground (the water with it) and all the clouds, hard shadows of 1024 texels over 620 m, no
  // glow and no smoothed edges: Low is that exactly, so a phone that ran it starts on nothing heavier
  const low = ladder[BASE_ID];
  assert.deepEqual({ ...low, id: 0 }, { id: 0, ratio: 1.1, ground: 1, water: 1, clouds: 1, shadows: { mapSize: 1024, rangeM: 620, soft: false }, bloom: false, fxaa: false });
  // the smoothed edges come with the next pixels, and are not what is given up last
  assert.ok(ladder[BASE_ID + 1].fxaa && ladder[BASE_ID + 1].ratio > low.ratio);
  for (let i = 0; i < BASE_ID; i++) assert.ok(!ladder[i].fxaa);
  // and coming down from the top, the ground's detail is not given up before the pixels are down to that
  for (const level of ladder) if (level.ratio > low.ratio) assert.equal(level.ground, 1);
  // High never gives up the shadows, the glow, the smooth edges or the ground's detail: only pixels, and on a
  // phone it starts where the old High was (1.5 pixels)
  for (let i = HIGH_FROM_ID; i <= 9; i++) assert.ok(ladder[i].bloom && ladder[i].fxaa && ladder[i].ground === 1 && ladder[i].shadows.soft && ladder[i].ratio >= 1.5);
  assert.equal(ladder[planStart(ladder, 'high', IPHONE, {}).step].ratio, 1.5);
  assert.equal(ladder[planStart(ladder, 'high', LAPTOP, {}).step].ratio, 2);
  const flat = buildLadder({ ratio: 1, hdr: true, levers: OPTIONAL_LEVERS });
  assert.deepEqual(boundsFor(flat, 'high'), { min: 6, max: 6 });
  assert.deepEqual(boundsFor(flat, 'low'), { min: 3, max: 3 });
  // without the ground's lever the level under Low's is the same picture: Low is that one
  const noGround = buildLadder({ ratio: 3, hdr: true, levers: [] });
  assert.equal(noGround[boundsFor(noGround, 'low').max].ratio, 1.1);
});

test('a touch device starts at the picture phones always had, with the light scenery; a desktop starts near the top', () => {
  const ladder = buildLadder(PHONE);
  const idOf = hints => ladder[firstGuess(ladder, hints)].id;
  // whatever a phone says about itself: what it is known to run, and from there it climbs
  for (const hints of [IPHONE, ANDROID, { ...ANDROID, cores: 4 }, { ...IPHONE, width: 1024, height: 1366 }]) {
    assert.equal(idOf(hints), BASE_ID);
    assert.equal(buildFor('auto', hints, ''), 'low', 'and never the full scenery unasked');
    assert.equal(buildFor('auto', hints, 'held'), 'low');
    const plan = planStart(ladder, 'auto', hints, {});
    assert.deepEqual(plan, { preference: 'auto', build: 'low', step: BASE_ID, bar: false, heavy: '', died: false });
  }
  assert.equal(idOf({ ...LAPTOP, hdr: false }), BASE_ID, 'no float picture: an old or odd graphics chip');
  assert.equal(idOf({ ...LAPTOP, software: true }), BASE_ID, 'no graphics chip at all');
  assert.equal(buildFor('auto', { ...LAPTOP, software: true }, ''), 'low');
  // a desktop is not timid: its chip is strong for its pixels, and a wrong guess is put right in seconds
  assert.equal(idOf(LAPTOP), 9, 'a laptop with a fine screen');
  assert.equal(idOf({ ...LAPTOP, cores: 4, width: 1280, height: 720 }), 7);
  assert.equal(buildFor('auto', LAPTOP, ''), 'high');
  // a very large window starts with fewer pixels for each of its own
  const wide = firstGuess(ladder, { ...LAPTOP, width: 2560, height: 1440 });
  assert.ok(2560 * 1440 * pixels(ladder[wide]) <= 6e6 && ladder[wide].ratio < 2);
  // a big desktop window where every level has the same pixels: no step down helps, so none is taken
  const flat = buildLadder({ ratio: 1, hdr: true, levers: OPTIONAL_LEVERS });
  assert.equal(firstGuess(flat, { ...LAPTOP, width: 3840, height: 2160 }), flat.length - 1);
  // the player's word is the player's word
  assert.equal(buildFor('high', IPHONE, 'failed'), 'high');
  assert.equal(buildFor('low', LAPTOP, 'held'), 'low');
});

test('each scenery keeps its own level: what one showed neither bars nor lowers the start with the other', () => {
  const ladder = buildLadder(PHONE), storage = memory();
  assert.deepEqual(loadPicture(storage), {});
  assert.deepEqual(loadPicture(memory({ [PICTURE_KEY]: '{broken' })), {});
  assert.deepEqual(loadPicture(memory({ [PICTURE_KEY]: '[1]' })), {});
  const record = loadPicture(storage);
  // a desktop whose full scenery fell to the bottom level and failed
  keepLevel(record, ladder, 'high', 0, true);
  record.heavy = 'failed';
  savePicture(storage, record);
  const saved = loadPicture(storage);
  assert.deepEqual(saved, { key: ladderKey(ladder), high: { step: 0, ceiling: true }, heavy: 'failed' });
  // the next start is light, at the guess: not at the bottom, and with nothing barred
  let plan = planStart(ladder, 'auto', LAPTOP, saved);
  assert.deepEqual(plan, { preference: 'auto', build: 'low', step: 9, bar: false, heavy: 'failed', died: false });
  // the level the light scenery settled on is what it starts at from then on, and the step over it waits
  keepLevel(saved, ladder, 'low', 6, true);
  plan = planStart(ladder, 'auto', LAPTOP, saved);
  assert.deepEqual([plan.build, plan.step, plan.bar], ['low', 6, true]);
  assert.deepEqual(saved.high, { step: 0, ceiling: true }, 'the other scenery\'s level is still there');
  // High is the full scenery because the player says so, inside its own range whatever was kept
  plan = planStart(ladder, 'high', LAPTOP, saved);
  assert.deepEqual([plan.build, plan.step, plan.bar, plan.heavy], ['high', HIGH_FROM_ID, false, 'trying']);
  // a phone: the light scenery's level, never the full scenery's
  plan = planStart(ladder, 'auto', IPHONE, { key: ladderKey(ladder), high: { step: 0, ceiling: true }, heavy: 'failed' });
  assert.deepEqual([plan.build, plan.step, plan.bar], ['low', BASE_ID, false]);
  plan = planStart(ladder, 'auto', IPHONE, { key: ladderKey(ladder), low: { step: 8, ceiling: false } });
  assert.deepEqual([plan.build, plan.step, plan.bar], ['low', 8, false]);
  // Low is its one level whatever was kept
  assert.equal(planStart(ladder, 'low', IPHONE, { key: ladderKey(ladder), low: { step: 9, ceiling: false } }).step, BASE_ID);
  // another ladder (another screen): the kept levels do not count, and what is known of the scenery still does
  const other = buildLadder({ ratio: 1.5, hdr: true, levers: OPTIONAL_LEVERS });
  plan = planStart(other, 'auto', LAPTOP, saved);
  assert.deepEqual([plan.build, plan.step, plan.bar], ['low', firstGuess(other, LAPTOP), false]);
  keepLevel(saved, other, 'low', 2, false);
  assert.deepEqual(saved, { key: ladderKey(other), low: { step: 2, ceiling: false }, heavy: 'failed' });
  // nonsense in what was kept is not a level
  assert.equal(planStart(ladder, 'auto', IPHONE, { key: ladderKey(ladder), low: { step: 'x' } }).step, BASE_ID);
  assert.equal(planStart(ladder, 'auto', IPHONE, { key: ladderKey(ladder), low: { step: 99 } }).step, 9);
  assert.equal(stepFor(ladder, 99), 9);
  assert.equal(stepFrom(ladder, HEAVY_FLOOR_ID), HEAVY_FLOOR_ID);
  assert.equal(stepFrom(ladder, 99), 9);
});

test('the full scenery is marked before it is built, and a page that was killed with it does not lead back to it', () => {
  const ladder = buildLadder(PHONE);
  // a desktop under Auto: tried, and written down as being tried
  let plan = planStart(ladder, 'auto', LAPTOP, {});
  assert.deepEqual([plan.build, plan.heavy, plan.died], ['high', 'trying', false]);
  // the page was never heard of again (killed while loading, or in the first seconds): the mark is still there
  plan = planStart(ladder, 'auto', LAPTOP, { heavy: 'trying' });
  assert.deepEqual([plan.build, plan.heavy, plan.died], ['low', 'failed', true]);
  // and it is never tried again unasked
  plan = planStart(ladder, 'auto', LAPTOP, { heavy: 'failed' });
  assert.deepEqual([plan.build, plan.heavy, plan.died], ['low', 'failed', false]);
  // once it has held it is built without a mark
  plan = planStart(ladder, 'auto', LAPTOP, { heavy: 'held' });
  assert.deepEqual([plan.build, plan.heavy], ['high', 'held']);
  // High on a phone that kills the page: the setting goes back to Auto, or every start would end the same way
  plan = planStart(ladder, 'high', IPHONE, { heavy: 'trying' });
  assert.deepEqual(plan, { preference: 'auto', build: 'low', step: BASE_ID, bar: false, heavy: 'failed', died: true });
  // High chosen again after that is the player's word: tried again, marked again
  plan = planStart(ladder, 'high', IPHONE, { heavy: 'failed' });
  assert.deepEqual([plan.preference, plan.build, plan.heavy, plan.died], ['high', 'high', 'trying', false]);
});

test('the far clouds and the detail of the ground and of the water are given up together, under the picture phones always had', () => {
  const ladder = buildLadder(PHONE);
  assert.deepEqual(ladder.map(level => level.clouds), [0, 0, 0, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(ladder.map(level => level.ground), [0, 0, 0, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(ladder.map(level => level.water), [0, 0, 0, 1, 1, 1, 1, 1, 1, 1]);
  assert.ok(ladder[BASE_ID].clouds === 1 && ladder[BASE_ID].ground === 1 && ladder[BASE_ID].water === 1);
  // a build whose water has no lever has the full water at every level, and still the ground's lever
  const noWater = buildLadder({ ...PHONE, levers: OPTIONAL_LEVERS.filter(name => name !== 'water') });
  assert.ok(noWater.every(level => level.water === 1) && noWater.some(level => level.ground === 0));
});

test('a level says what it is in plain words', () => {
  const ladder = buildLadder(PHONE);
  assert.equal(levelWords(ladder[9]), '2× pixels, fine ground, soft shadows to 450 m, glow, smooth edges');
  assert.equal(levelWords(ladder[0]), '1× pixels, plain ground, plain water, fewer clouds, no shadows, raw edges');
  assert.equal(levelWords(ladder[2]), '1.1× pixels, plain ground, plain water, fewer clouds, hard shadows to 310 m, raw edges');
  assert.equal(levelWords(ladder[BASE_ID]), '1.1× pixels, fine ground, hard shadows to 310 m, raw edges');
  assert.equal(levelWords(ladder[BASE_ID + 1]), '1.3× pixels, fine ground, hard shadows to 310 m, smooth edges');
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
  assert.deepEqual({ ...phone, quality: 'low', v: undefined, perf: undefined, buildings: undefined, plants: undefined, detail: undefined, voice: undefined, raids: undefined }, { ...old, v: undefined, perf: undefined, buildings: undefined, plants: undefined, detail: undefined, voice: undefined, raids: undefined }, 'everything else is as it was saved');
  assert.equal(phone.perf, false);
  assert.equal(phone.voice, true, 'the radio is read aloud for everyone who never chose');
  // (a save from before the Buildings setting gets the models; a chosen Plain is kept; nonsense is the models)
  assert.equal(phone.buildings, 'detailed');
  assert.equal(load({ ...old, v: 2, buildings: 'plain' }, true).buildings, 'plain');
  assert.equal(load({ ...old, v: 2, buildings: 'huge' }, true).buildings, 'detailed');
  // (and the same of Plants)
  assert.equal(phone.plants, 'detailed');
  assert.equal(phone.detail, 'far', 'the models as far as they go, for everyone who never chose');
  assert.equal(load({ v: 2, detail: 'near' }, true).detail, 'near');
  assert.equal(load({ v: 2, detail: 'no' }, true).detail, 'far');
  assert.equal(load({ v: 2, plants: 'plain' }, true).plants, 'plain');
  assert.equal(load({ v: 2, plants: 'lush' }, true).plants, 'detailed');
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
