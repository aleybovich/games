// The Waves setting in the running game: Easy is the original sea whatever the wind,
// Real follows the wind (or rolls a sea of the day when the wind is off).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const ORIGINAL_SEA = { swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 };
const SEA_WORDS = /^(Smooth sea|Light swell|Moderate swell|Heavy swell|Rough sea)$/;

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page-side: picks a level of a setting ('wind' or 'waves') by clicking its button. */
function clickLevel([settingId, label]) {
  const buttons = [...document.querySelectorAll(`#settings [data-setting="${settingId}"] .seg button`)];
  buttons.find(button => button.textContent === label).click();
  const wind = window.SeaplaneSim.service('wind');
  return { wind: wind.level(), waves: wind.waves() };
}

/** Page-side: the sea values and the water height at a grid of points around the start. */
function readSea() {
  const sim = window.SeaplaneSim;
  const heights = [];
  for (let x = -300; x <= 300; x += 75) {
    for (let z = -300; z <= 300; z += 75) heights.push(sim.world.waveAt(x, z));
  }
  return { sea: { ...sim.env.sea }, heights, highest: Math.max(...heights.map(Math.abs)) };
}

function readBanner() {
  const banner = document.getElementById('banner');
  return {
    shown: !banner.hidden,
    title: document.getElementById('banner-t').textContent,
    text: document.getElementById('banner-s').textContent,
  };
}

const setLevel = (settingId, label) => game.evaluate(clickLevel, [settingId, label]);

test('Waves sits next to Wind in the settings, Easy by default, and leaves the sea to the core', async () => {
  const found = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const rows = [...document.querySelectorAll('#settings .setting')].map(row => row.dataset.setting);
    const row = document.querySelector('#settings [data-setting="waves"]');
    return {
      rows,
      labels: [...row.querySelectorAll('.seg button')].map(button => button.textContent),
      pressed: [...row.querySelectorAll('.seg button')].map(button => button.getAttribute('aria-pressed')),
      waves: sim.service('wind').waves(),
      sea: { ...sim.env.sea },
    };
  });
  const windRow = found.rows.indexOf('wind');
  assert.deepEqual(found.rows.slice(windRow, windRow + 2), ['wind', 'waves']);
  assert.deepEqual(found.labels, ['Easy', 'Real']);
  assert.deepEqual(found.pressed, ['true', 'false']);
  assert.equal(found.waves, 'easy');
  assert.deepEqual(found.sea, ORIGINAL_SEA);

  // with both settings at their defaults the feature writes nothing: a value set by someone else stays
  await game.startTask('free', { seed: 2 });
  await game.evaluate(() => {
    window.SeaplaneSim.env.sea.swellScale = 2.5;
  });
  await game.advance(5);
  assert.equal((await game.evaluate(readSea)).sea.swellScale, 2.5);
  await game.evaluate(() => {
    window.SeaplaneSim.env.sea.swellScale = 1;
  });
});

test('Easy: exactly the original wave heights, with or without wind', async () => {
  await game.startTask('free', { seed: 2 });
  const original = await game.evaluate(readSea);
  assert.ok(original.highest > 0.2, 'there is a swell');
  assert.deepEqual((await setLevel('wind', 'Real')).wind, 'real');
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 22, fromDeg: 270, gustKt: 28 }));
  const windy = await game.evaluate(readSea);
  assert.deepEqual(windy.heights, original.heights, 'a strong wind does not change the Easy sea');
  assert.equal(windy.sea.swellScale, 1);
  assert.equal(windy.sea.chop, 1);
  assert.equal(windy.sea.whitecaps, 0);
  await game.advance(60);
  const later = await game.evaluate(readSea);
  assert.equal(later.sea.swellScale, 1, 'and it stays that way');
  assert.ok(Math.abs(later.sea.windDirX - 1) < 1e-9 && Math.abs(later.sea.windDirZ) < 1e-9, 'the wind direction is on the water');
  const banner = await game.evaluate(readBanner);
  assert.ok(!/swell|sea/i.test(banner.title + banner.text), 'the standard sea is not news');
});

test('Real with wind: the sea follows the wind, smoothly', async () => {
  assert.equal((await setLevel('waves', 'Real')).waves, 'real');
  await game.startTask('free', { seed: 2 });
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 0, fromDeg: 0 }));
  await game.advance(180);
  const calm = await game.evaluate(readSea);
  assert.ok(calm.sea.swellScale < 0.25, `calm: swell scale ${calm.sea.swellScale}`);
  assert.ok(calm.sea.chop < 0.2 && calm.sea.whitecaps < 0.01, 'glassy');
  assert.deepEqual([calm.sea.windDirX, calm.sea.windDirZ], [0, 0]);

  const rising = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('wind').override({ speedKt: 22, fromDeg: 270, gustKt: 28 });
    const scales = [sim.env.sea.swellScale];
    for (let t = 0; t < 180; t++) {
      sim.debug.advance(1);
      scales.push(sim.env.sea.swellScale);
    }
    return scales;
  });
  const steps = rising.slice(1).map((scale, i) => scale - rising[i]);
  assert.ok(Math.min(...steps) >= 0 && Math.max(...steps) < 0.08, `largest change in a second ${Math.max(...steps)}`);
  const rough = await game.evaluate(readSea);
  assert.ok(rough.sea.swellScale > 1.6 && rough.sea.swellScale <= 2, `strong wind: swell scale ${rough.sea.swellScale}`);
  assert.ok(rough.sea.whitecaps > 0.6);
  assert.ok(rough.highest > calm.highest * 4, `waves ${rough.highest} m against ${calm.highest} m in the calm`);
});

test('Real with wind: a flight starts with the sea of its wind, and the message says both', async () => {
  const flights = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const seen = [];
    for (let seed = 1; seed <= 16; seed++) {
      sim.debug.setTaskSeed(seed);
      await sim.startTask('free');
      seen.push({
        kt: sim.service('wind').report().speedKt,
        swellScale: sim.env.sea.swellScale,
        text: document.getElementById('banner-s').textContent,
      });
    }
    return seen;
  });
  const calmest = flights.reduce((a, b) => (a.kt < b.kt ? a : b));
  const windiest = flights.reduce((a, b) => (a.kt > b.kt ? a : b));
  assert.ok(calmest.swellScale < 0.4 && windiest.swellScale > 1.4, `${calmest.swellScale} .. ${windiest.swellScale}`);
  for (const flight of flights) assert.match(flight.text, /(sea|swell)\. Forecast only/);
});

test('Real without wind: a sea of the day, from flat calm to a moderate swell, the same for a seed', async () => {
  assert.equal((await setLevel('wind', 'Off')).wind, 'off');
  const flights = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const seen = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 3]) {
      sim.debug.setTaskSeed(seed);
      await sim.startTask('free');
      seen.push({ sea: { ...sim.env.sea }, title: document.getElementById('banner-t').textContent, wind: sim.plane.wind.length() });
    }
    return seen;
  });
  const scales = flights.map(flight => flight.sea.swellScale);
  assert.ok(Math.min(...scales) < 0.35, `calmest day ${Math.min(...scales)}`);
  assert.ok(Math.max(...scales) > 1 && Math.max(...scales) <= 1.4, `roughest day ${Math.max(...scales)}`);
  assert.equal(flights[16].sea.swellScale, flights[2].sea.swellScale, 'seed 3 twice');
  for (const flight of flights) {
    assert.match(flight.title, SEA_WORDS);
    assert.equal(flight.wind, 0, 'no wind');
    assert.deepEqual([flight.sea.windDirX, flight.sea.windDirZ], [0, 0]);
  }
});

test('the setting survives a reload; back on Easy with the wind off the sea is the original again', async () => {
  await game.reload();
  const stored = await game.evaluate(() => ({
    waves: window.SeaplaneSim.service('wind').waves(),
    stored: localStorage.getItem('ff.set.waves'),
    sea: { ...window.SeaplaneSim.env.sea },
  }));
  assert.equal(stored.waves, 'real');
  assert.equal(stored.stored, '"real"');
  assert.ok(stored.sea.swellScale < 1, 'Real is in force from the start');
  assert.equal((await setLevel('waves', 'Easy')).waves, 'easy');
  await game.startTask('free', { seed: 2 });
  await game.advance(2);
  const sea = await game.evaluate(readSea);
  assert.deepEqual(sea.sea, ORIGINAL_SEA);
  assert.equal((await game.evaluate(readBanner)).shown, false, 'nothing to tell on a standard day');
});

test('a stored level the setting no longer has falls back to Easy', async () => {
  await game.evaluate(() => localStorage.setItem('ff.set.waves', '"off"'));
  await game.reload();
  const found = await game.evaluate(() => ({
    waves: window.SeaplaneSim.service('wind').waves(),
    sea: { ...window.SeaplaneSim.env.sea },
  }));
  assert.equal(found.waves, 'easy');
  assert.deepEqual(found.sea, ORIGINAL_SEA);
});

test('no errors were logged', () => game.assertNoErrors());
