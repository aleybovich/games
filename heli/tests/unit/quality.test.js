// The level of the picture as the game runs it (game/quality.js), with made-up devices in place of the engine: how
// a session starts, what it writes down, what the next one finds. A device here has a screen at 60 Hz and takes so
// long for a frame: its own sums, the scenery that was built (which no level changes) and the picture (which goes
// with the level).
import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../../js/game/state.js';
import { initQuality, warmLevels, setPreference, forceStep, paceFrame, pageHidden, pageShown } from '../../js/game/quality.js';
import { BASE_ID, HIGH_FROM_ID, HEAVY_FLOOR_ID, PICTURE_KEY, OPTIONAL_LEVERS, loadPicture } from '../../js/model/quality-levels.js';
import { GOVERNOR } from '../../js/model/governor.js';
import { DEFAULT_SETTINGS, SETTINGS_KEY, loadSettings, saveSettings } from '../../js/model/career.js';

const HZ60 = 1000 / 60;
const IPHONE = { touch: true, cores: 4, hdr: true, software: false, width: 402, height: 874, ratio: 3 };
const LAPTOP = { touch: false, cores: 12, hdr: true, software: false, width: 1512, height: 982, ratio: 2 };

const memory = () => {
  const kept = new Map();
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); }, kept };
};
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
/** The share of the full picture's frame time that a level's picture takes: pixels most of all. */
function share(level) {
  const shadows = level.shadows.mapSize === 0 ? 0 : level.shadows.mapSize <= 512 ? 0.03 : level.shadows.mapSize <= 1024 ? (level.shadows.soft ? 0.07 : 0.06) : 0.1;
  return 0.17 + 0.52 * (level.ratio / 2) ** 2 + 0.12 * level.ground + shadows + (level.bloom ? 0.04 : 0) + (level.fxaa ? 0.03 : 0);
}
const pilot = () => ({ heli: { firing: false, lock: 0, warn: { missiles: 0 }, landing: false, alive: true } });

/**
 * Starts the game on `hints` with what `storage` holds and, for `seconds`, flies a device that takes
 * { cpu, heavy, light, picture, stutter } ms (its sums, the full or the light scenery, the full picture). Returns how it
 * started and ended. `setting` presses a Graphics setting on the title first, as the player would.
 */
function session(storage, hints, device, { seconds = 300, setting = null, lasting = true } = {}) {
  game.settings = loadSettings(storage, hints.touch);
  if (setting) { game.settings.quality = setting; saveSettings(storage, game.settings); }
  game.mode = 'title'; game.paused = false; game.sim = null;
  const set = {}, random = seeded(3);
  const levers = { picture: level => { set.ratio = level.ratio; set.bloom = level.bloom; set.fxaa = level.fxaa; }, shadows: shadows => { set.shadows = shadows; } };
  for (const name of OPTIONAL_LEVERS) levers[name] = value => { set[name] = value; };
  initQuality({ device: hints, levers, everyPass: draw => draw(), storage, lasting });
  const picture = game.picture, governor = picture.governor;
  const out = {
    preference: picture.preference, build: picture.build, start: governor.level, startId: picture.ladder[governor.level].id,
    markedBeforeBuilding: loadPicture(storage).heavy || '', died: picture.died, set, slowSeconds: 0, changes: 0, blanks: 0,
  };
  warmLevels(() => {});
  if (seconds > 0) {
    game.mode = 'flight'; game.sim = pilot();
    const scenery = picture.build === 'high' ? device.heavy : device.light;
    let blank = false, frames = 0;
    for (let t = 0; t < seconds * 1000;) {
      const work = blank ? 3 : device.cpu + scenery + device.picture * share(picture.ladder[governor.level]) * (1 + 0.1 * (random() - 0.5));
      // (device.stutter(i): frames as long as that whatever is drawn, where they are longer than the picture's)
      const dt = Math.max(Math.ceil(work / HZ60 - 1e-9) * HZ60, device.stutter && !blank ? device.stutter(frames++) : 0);
      t += dt;
      if (dt > 20 && !blank) out.slowSeconds += dt / 1000;
      const before = governor.level;
      blank = paceFrame(dt, work);
      if (blank) out.blanks++;
      if (governor.level !== before) out.changes++;
      for (const name of ['ratio', 'bloom', 'fxaa', 'shadows', ...OPTIONAL_LEVERS]) {
        assert.equal(set[name], picture.ladder[governor.level][name], `${name} is what the level says, after every frame`);
      }
    }
  }
  out.end = governor.level; out.settled = governor.settled; out.heavy = picture.heavy; out.kept = loadPicture(storage);
  return out;
}

test('a phone under Auto always has the light scenery, starts at the picture phones always had, and climbs', () => {
  // a phone the full scenery would be too much for at any level (17 ms of it), and that holds 1.5 pixels with the light one
  const phone = { cpu: 1, heavy: 16, light: 4, picture: 14 };
  const storage = memory();
  const runs = [];
  for (let k = 0; k < 4; k++) runs.push(session(storage, IPHONE, phone, { seconds: 300 }));
  for (const run of runs) {
    assert.equal(run.build, 'low');
    assert.ok(run.startId >= BASE_ID, `starts at level ${run.start + 1}`);
    assert.ok(run.slowSeconds < 25, `${run.slowSeconds.toFixed(0)} slow seconds of 300`);
    assert.equal(run.markedBeforeBuilding, '', 'the full scenery is not tried');
  }
  assert.equal(runs[0].startId, BASE_ID);
  assert.ok(runs[0].settled > runs[0].start, 'it climbed in its first flight');
  for (let k = 1; k < 4; k++) {
    assert.equal(runs[k].start, runs[k - 1].settled, 'and starts where it settled');
    assert.ok(Math.abs(runs[k].settled - runs[k - 1].settled) <= 1, 'the same level, session after session');
  }
  // a strong phone reaches the top of the ladder with the light scenery, in about a minute
  const strong = session(memory(), IPHONE, { cpu: 1, heavy: 5, light: 2, picture: 8 }, { seconds: 75 });
  assert.equal(strong.end, 9);
  assert.equal(strong.slowSeconds, 0);
  // a weak one, that cannot hold even what phones always had, comes down from it and stays down
  const weakStore = memory(), weakPhone = { cpu: 2, heavy: 30, light: 8, picture: 30 };
  const weak = [session(weakStore, IPHONE, weakPhone, { seconds: 120 }), session(weakStore, IPHONE, weakPhone, { seconds: 120 })];
  assert.ok(weak[0].settled < BASE_ID);
  assert.equal(weak[1].start, weak[0].settled, 'its own light sessions are what it goes by');
});

test('stutter that no level cures is not what a device is remembered by', () => {
  // a phone that holds level 6 and whose every other frame takes three refreshes whatever is drawn
  const phone = { cpu: 1, heavy: 16, light: 4, picture: 14, stutter: i => (i % 2 ? 51 : 17) };
  const storage = memory();
  const first = session(storage, IPHONE, phone, { seconds: 300 });
  assert.equal(first.startId, BASE_ID);
  assert.equal(first.end, first.start, 'back where it started');
  assert.equal(first.changes, 3, 'two steps down, given back at once');
  assert.equal(first.settled, first.start);
  assert.equal(session(storage, IPHONE, phone, { seconds: 0 }).startId, BASE_ID, 'and the next session starts there too');
  // a desktop with the full scenery on trial: the two steps for nothing do not count against the scenery
  const desktop = { cpu: 1, heavy: 3, light: 2, picture: 9, stutter: i => (i % 2 ? 51 : 17) };
  const store = memory();
  const tried = session(store, LAPTOP, desktop, { seconds: 120 });
  assert.equal(tried.build, 'high');
  assert.equal(tried.end, tried.start);
  assert.notEqual(tried.heavy, 'failed');
  pageHidden();                  // the page is closed in good order
  assert.equal(session(store, LAPTOP, desktop, { seconds: 0 }).build, 'high');
});

test('a desktop whose full scenery fits nowhere: tried once, never again, and no two sessions alike in turn', () => {
  const desktop = { cpu: 1, heavy: 16, light: 4, picture: 14 };
  const storage = memory();
  const runs = [];
  for (let k = 0; k < 5; k++) runs.push(session(storage, LAPTOP, desktop, { seconds: 300 }));
  assert.deepEqual(runs.map(run => run.build), ['high', 'low', 'low', 'low', 'low']);
  assert.equal(runs[0].markedBeforeBuilding, 'trying');
  assert.equal(runs[0].heavy, 'failed');
  assert.ok(runs[0].slowSeconds > 250, 'the one session that could not be saved');
  for (let k = 1; k < 5; k++) {
    assert.ok(runs[k].startId >= BASE_ID, `session ${k + 1} starts at level ${runs[k].start + 1}`);
    assert.ok(runs[k].slowSeconds < 25, `session ${k + 1}: ${runs[k].slowSeconds.toFixed(0)} slow seconds of 300`);
    assert.equal(runs[k].kept.heavy, 'failed');
  }
  assert.equal(runs[1].start, 9, 'the light scenery starts at the guess, not at where the full one ended');
  for (let k = 2; k < 5; k++) assert.equal(runs[k].start, runs[k - 1].settled);
  assert.ok(runs[4].settled >= HEAVY_FLOOR_ID);
  // the player can still have it: High is their word
  const asked = session(storage, LAPTOP, desktop, { seconds: 0, setting: 'high' });
  assert.equal(asked.build, 'high');
});

test('a desktop that holds the full scenery keeps it, and starts where it settled with it', () => {
  const storage = memory();
  const desktop = { cpu: 1, heavy: 6, light: 2, picture: 11 };
  const first = session(storage, LAPTOP, desktop, { seconds: 20 });
  assert.equal(first.build, 'high');
  assert.equal(first.kept.heavy, 'trying', 'twenty seconds are not proof');
  const second = session(storage, LAPTOP, desktop, { seconds: 0 });
  assert.equal(second.died, true, 'and a page that vanished then counts as killed');
  // the same, leaving in good order: tried again, and after half a minute it has held
  const fresh = memory();
  session(fresh, LAPTOP, desktop, { seconds: 20 });
  pageHidden();
  assert.equal(loadPicture(fresh).heavy, '');
  const again = session(fresh, LAPTOP, desktop, { seconds: 120 });
  assert.deepEqual([again.build, again.died, again.heavy], ['high', false, 'held']);
  assert.ok(again.settled >= HEAVY_FLOOR_ID);
  pageHidden();
  assert.equal(loadPicture(fresh).heavy, 'held', 'what has held stays held');
  const third = session(fresh, LAPTOP, desktop, { seconds: 60 });
  assert.deepEqual([third.build, third.start, third.markedBeforeBuilding], ['high', again.settled, 'held']);
});

test('a page killed with the full scenery does not come back to it', () => {
  // killed while loading: nothing ran after the scenery was chosen
  let storage = memory();
  let first = session(storage, LAPTOP, null, { seconds: 0 });
  assert.deepEqual([first.build, first.markedBeforeBuilding], ['high', 'trying']);
  let next = session(storage, LAPTOP, null, { seconds: 0 });
  assert.deepEqual([next.build, next.died, next.kept.heavy], ['low', true, 'failed']);
  assert.equal(session(storage, LAPTOP, null, { seconds: 0 }).build, 'low', 'nor at the start after that');
  // killed in the first seconds of a flight
  storage = memory();
  session(storage, LAPTOP, { cpu: 1, heavy: 6, light: 2, picture: 11 }, { seconds: 5 });
  next = session(storage, LAPTOP, null, { seconds: 0 });
  assert.deepEqual([next.build, next.died], ['low', true]);
  // the page put away and brought back, and then killed in the background: that is not the scenery's doing
  storage = memory();
  session(storage, LAPTOP, null, { seconds: 0 });
  pageHidden();
  assert.equal(loadPicture(storage).heavy, '');
  pageShown();
  assert.equal(loadPicture(storage).heavy, 'trying', 'in view again, it is being tried again');
  pageHidden();
  next = session(storage, LAPTOP, null, { seconds: 0 });
  assert.deepEqual([next.build, next.died], ['high', false]);
  // High on a phone that cannot load it: the setting goes back to Auto, saved, and the start is the safe one
  storage = memory();
  first = session(storage, IPHONE, null, { seconds: 0, setting: 'high' });
  assert.deepEqual([first.build, first.markedBeforeBuilding, first.startId], ['high', 'trying', HIGH_FROM_ID]);
  next = session(storage, IPHONE, null, { seconds: 0 });
  assert.deepEqual([next.preference, next.build, next.startId, next.died], ['auto', 'low', BASE_ID, true]);
  assert.equal(JSON.parse(storage.getItem(SETTINGS_KEY)).quality, 'auto');
  assert.equal(game.settings.quality, 'auto');
});

test('every lever follows the level, whoever moved it: the governor, the setting, a hand', () => {
  const storage = memory();
  const run = session(storage, IPHONE, { cpu: 1, heavy: 5, light: 2, picture: 8 }, { seconds: 30 });
  const picture = game.picture, governor = picture.governor, set = run.set;
  const follows = () => {
    const level = picture.ladder[governor.level];
    assert.deepEqual(set, { ratio: level.ratio, bloom: level.bloom, fxaa: level.fxaa, shadows: level.shadows, ...Object.fromEntries(OPTIONAL_LEVERS.map(name => [name, level[name]])) });
  };
  follows();
  // High in flight: the levels with everything on, at once, shadows and all; the scenery at the next start
  assert.equal(setPreference('high'), 'now');
  assert.equal(picture.ladder[governor.level].id, HIGH_FROM_ID);
  assert.deepEqual([picture.preference, picture.build, picture.next], ['high', 'low', 'high']);
  follows();
  assert.equal(set.shadows.mapSize, 2048);
  // Low: the one level
  assert.equal(setPreference('low'), 'now');
  assert.equal(picture.ladder[governor.level].id, BASE_ID);
  assert.deepEqual([governor.min, governor.max, picture.next], [governor.level, governor.level, 'low']);
  follows();
  // back to Auto: it stays where it is and climbs from there
  assert.equal(setPreference('auto'), 'now');
  assert.equal(picture.ladder[governor.level].id, BASE_ID);
  assert.deepEqual([governor.min, governor.max], [0, 9]);
  // a level held by hand
  forceStep(0);
  follows();
  assert.equal(set.shadows.mapSize, 0);
  forceStep(-1);
  follows();
  // on the title, with a page that can start again: only where the scenery would differ
  assert.equal(setPreference('low', true), 'now', 'the same light scenery: no new start');
  assert.equal(setPreference('high', true), 'restart');
  assert.equal(setPreference('auto', true), 'now');
});

test('where nothing outlives the page, a setting pressed on the title is not lost to a new start', () => {
  // a frame that is refused storage: every start finds nothing
  const hints = IPHONE, phone = { cpu: 1, heavy: 5, light: 2, picture: 8 };
  let run = session(memory(), hints, phone, { seconds: 0, lasting: false });
  assert.deepEqual([run.preference, run.build, run.startId], ['auto', 'low', BASE_ID], 'the start that needs no memory is the safe one');
  assert.equal(game.picture.lasting, false);
  // Low on the title: held from this frame on, with no new start to forget it in
  assert.equal(setPreference('low', true), 'now');
  const governor = game.picture.governor;
  assert.equal(game.picture.ladder[governor.level].id, BASE_ID);
  assert.deepEqual([governor.min, governor.max], [governor.level, governor.level]);
  // High on the title: its levels at once, on the scenery that is there
  assert.equal(setPreference('high', true), 'now');
  assert.equal(game.picture.ladder[governor.level].id, HIGH_FROM_ID);
  assert.deepEqual([game.picture.build, game.picture.next], ['low', 'high']);
  // with storage that lasts the same press asks for the new start
  run = session(memory(), hints, phone, { seconds: 0 });
  assert.equal(game.picture.lasting, true);
  assert.equal(setPreference('high', true), 'restart');
  // and a desktop without storage tries the full scenery each time, with no mark to find: nothing was kept
  const store = memory();
  run = session(store, LAPTOP, phone, { seconds: 0, lasting: false });
  assert.equal(run.build, 'high');
});

test('what is remembered is what the governor found with the scenery the setting means', () => {
  const storage = memory();
  const phone = { cpu: 1, heavy: 5, light: 2, picture: 13 };
  const auto = session(storage, IPHONE, phone, { seconds: 120 });
  assert.deepEqual(auto.kept.low, { step: auto.settled, ceiling: auto.settled < 9 });
  // Low holds one level: that says nothing about the device, and is not written over what Auto found
  const low = session(storage, IPHONE, phone, { seconds: 60, setting: 'low' });
  assert.equal(low.startId, BASE_ID);
  assert.equal(low.changes, 0);
  assert.deepEqual(low.kept.low, auto.kept.low);
  // High pressed in flight draws its levels on the light scenery until the next start: not written down either
  session(storage, IPHONE, phone, { seconds: 5, setting: 'auto' });
  setPreference('high');
  for (let i = 0; i < 600; i++) paceFrame(HZ60 * 2, 20);
  assert.deepEqual(loadPicture(storage).low, auto.kept.low);
  assert.equal(loadPicture(storage).high, undefined);
  // the ceiling found last time waits a minute in the next session
  const next = session(storage, IPHONE, phone, { seconds: 50, setting: 'auto' });
  assert.equal(next.start, auto.settled);
  assert.equal(next.changes, 0, `nothing tried in the first ${GOVERNOR.RETRY_MS * 2 / 1000} s`);
  assert.ok(storage.kept.has(PICTURE_KEY));
});

test('the governor hears only the flight, and waits for the pilot\'s hands', () => {
  const storage = memory();
  session(storage, IPHONE, { cpu: 1, heavy: 5, light: 2, picture: 8 }, { seconds: 0 });
  const governor = game.picture.governor;
  // on the title and in the pause menu frames are not counted, however slow
  for (let i = 0; i < 300; i++) assert.equal(paceFrame(100, 90), false);
  assert.equal(governor.clockMs, 0);
  game.mode = 'flight'; game.sim = pilot();
  for (let i = 0; i < 120; i++) paceFrame(HZ60, 5);
  const flown = governor.clockMs;
  assert.ok(flown > 0);
  game.paused = true;
  for (let i = 0; i < 300; i++) paceFrame(100, 90);
  assert.equal(governor.clockMs, flown);
  game.paused = false;
  // far too slow, and the pilot is shooting: three seconds of patience, then down all the same
  game.sim.heli.firing = true;
  const start = governor.level;
  let t = 0, first = 0;
  while (t < 20000) {
    const dt = governor.blank ? HZ60 : 50;
    t += dt;
    paceFrame(dt, 40);
    if (!first && governor.level < start) first = t;
  }
  assert.ok(first > 4000 && first < 9000, `the first step down after ${Math.round(first)} ms`);
  assert.equal(governor.level, 0, 'and then one every three seconds or so');
  assert.deepEqual(DEFAULT_SETTINGS.quality, 'auto');
});
