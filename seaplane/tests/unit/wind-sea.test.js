import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WAVES_LEVEL, LEVEL_EASY, LEVEL_OFF, LEVEL_REAL, SEA, WAVES_OPTIONS } from '../../js/features/wind/config.js';
import { seededRandom } from '../../js/features/wind/conditions-model.js';
import {
  easeSea, interpolateTable, rollSeaWindKt, seaIsDriven, seaName, seaTarget, writeWindDirection,
} from '../../js/features/wind/sea-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/env.js');

function target(level, windKt) {
  return seaTarget(level, windKt, {});
}

test('the original sea in config is the core default; the levels are Easy (default) and Real', () => {
  assert.deepEqual({ ...SEA.original }, api.createEnv().sea);
  assert.equal(DEFAULT_WAVES_LEVEL, LEVEL_EASY);
  assert.deepEqual(WAVES_OPTIONS.map(option => option.value), [LEVEL_EASY, LEVEL_REAL]);
});

test('a level the setting does not have (a stored "off" from an earlier build) counts as Easy', () => {
  assert.deepEqual(target(LEVEL_OFF, 20), target(LEVEL_EASY, 20));
});

test('Easy is exactly the original sea whatever the wind', () => {
  for (const windKt of [0, 10, 25]) {
    assert.deepEqual(target(LEVEL_EASY, windKt), { swellScale: 1, chop: 1, whitecaps: 0 });
  }
});

test('Real follows the wind: low and smooth in a calm, the original sea near 10 kt, rough and white in a blow', () => {
  const calm = target(LEVEL_REAL, 0);
  const breeze = target(LEVEL_REAL, 10);
  const blow = target(LEVEL_REAL, 22);
  assert.ok(calm.swellScale > 0 && calm.swellScale <= 0.25, `calm swell ${calm.swellScale}`);
  assert.ok(calm.chop <= 0.15, 'glassy');
  assert.equal(calm.whitecaps, 0);
  assert.equal(breeze.swellScale, 1);
  assert.equal(breeze.whitecaps, 0, 'a light breeze ripples the water but breaks no crests');
  assert.ok(blow.swellScale >= 1.6 && blow.swellScale <= 2, `clearly rougher, not a storm: ${blow.swellScale}`);
  assert.ok(blow.whitecaps > 0.7);
  assert.ok(blow.chop > breeze.chop && breeze.chop > calm.chop);
});

// The wind bands of PLAN 1.1, as a pilot reads them off the water (the look-book presets wind-calm .. wind-strong
// show them): every speed inside a band gives a sea inside these limits.
const BANDS = [
  { name: 'calm', minKt: 0, maxKt: 3, chop: [0.1, 0.3], whitecaps: [0, 0] },
  { name: 'light', minKt: 4, maxKt: 10, chop: [0.4, 1.1], whitecaps: [0, 0] },
  { name: 'moderate', minKt: 11, maxKt: 16, chop: [1.1, 1.5], whitecaps: [0.1, 0.35] },
  { name: 'fresh', minKt: 17, maxKt: 21, chop: [1.45, 1.75], whitecaps: [0.4, 0.7] },
  { name: 'strong', minKt: 22, maxKt: 40, chop: [1.7, 2], whitecaps: [0.75, 1] },
];
const STREAKS_FROM_WHITECAPS = 0.45; // the water shader blows foam into streaks from this amount (js/core/water.js)

test('each wind band has its own sea: glassy, rippled, scattered whitecaps, many with streaks, foam everywhere', () => {
  for (const band of BANDS) {
    for (let windKt = band.minKt; windKt <= band.maxKt; windKt += 0.25) {
      const sea = target(LEVEL_REAL, windKt);
      const where = `${band.name} at ${windKt} kt`;
      assert.ok(sea.chop >= band.chop[0] - 1e-9 && sea.chop <= band.chop[1] + 1e-9, `${where}: chop ${sea.chop}`);
      assert.ok(sea.whitecaps >= band.whitecaps[0] - 1e-9 && sea.whitecaps <= band.whitecaps[1] + 1e-9, `${where}: whitecaps ${sea.whitecaps}`);
    }
  }
  assert.ok(target(LEVEL_REAL, 16).whitecaps < STREAKS_FROM_WHITECAPS, 'no streaks in a moderate breeze');
  assert.ok(target(LEVEL_REAL, 18).whitecaps > STREAKS_FROM_WHITECAPS, 'streaks along the wind in a fresh one');
});

test('the chop never falls to a mirror (a hard sun disc on High) and stops at the rough end of the shader', () => {
  for (let windKt = 0; windKt <= 60; windKt += 0.5) {
    const sea = target(LEVEL_REAL, windKt);
    assert.ok(sea.chop >= 0.1 && sea.chop <= 2, `chop ${sea.chop} at ${windKt} kt`);
  }
  assert.equal(target(LEVEL_REAL, 0).chop, 0.1);
  assert.equal(target(LEVEL_REAL, 60).whitecaps, 1);
});

test('the tables are well formed: speeds rise, values never fall', () => {
  for (const name of ['swellScaleByKt', 'chopByKt', 'whitecapsByKt']) {
    const table = SEA[name];
    for (let i = 1; i < table.length; i++) {
      assert.ok(table[i][0] > table[i - 1][0], `${name}: speeds rise at point ${i}`);
      assert.ok(table[i][1] >= table[i - 1][1], `${name}: values never fall at point ${i}`);
    }
  }
});

test('Real never gets calmer as the wind rises, and stays within bounds', () => {
  let previous = target(LEVEL_REAL, 0);
  for (let windKt = 0.5; windKt <= 45; windKt += 0.5) {
    const now = target(LEVEL_REAL, windKt);
    const ROUNDING = 1e-12;
    assert.ok(now.swellScale >= previous.swellScale - ROUNDING, `swell at ${windKt} kt`);
    assert.ok(now.chop >= previous.chop - ROUNDING, `chop at ${windKt} kt`);
    assert.ok(now.whitecaps >= previous.whitecaps - ROUNDING, `whitecaps at ${windKt} kt`);
    assert.ok(now.swellScale <= 2 && now.whitecaps <= 1);
    previous = now;
  }
});

test('interpolateTable joins the points with straight lines and is flat beyond the ends', () => {
  const table = [[0, 1], [10, 3], [20, 4]];
  assert.equal(interpolateTable(table, -5), 1);
  assert.equal(interpolateTable(table, 0), 1);
  assert.equal(interpolateTable(table, 5), 2);
  assert.equal(interpolateTable(table, 10), 3);
  assert.equal(interpolateTable(table, 15), 3.5);
  assert.equal(interpolateTable(table, 99), 4);
});

test('the sea of the day without wind: flat, slight and moderate days occur with the stated odds, repeatably', () => {
  const total = SEA.rollBands.reduce((sum, band) => sum + band.weight, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  const rand = seededRandom(6);
  const days = [];
  for (let i = 0; i < 4000; i++) days.push(rollSeaWindKt(rand));
  for (const band of SEA.rollBands) {
    const seen = days.filter(kt => kt >= band.minKt && kt <= band.maxKt).length / days.length;
    assert.ok(Math.abs(seen - band.weight) < 0.03, `${band.name}: ${seen}, configured ${band.weight}`);
  }
  const scales = days.map(kt => target(LEVEL_REAL, kt).swellScale);
  assert.ok(Math.min(...scales) < 0.3, 'flat calm days');
  assert.ok(Math.max(...scales) > 1.2 && Math.max(...scales) <= 1.4, `no more than a moderate swell: ${Math.max(...scales)}`);
  assert.equal(rollSeaWindKt(seededRandom(9)), rollSeaWindKt(seededRandom(9)));
});

test('the sea follows its target smoothly: no jump in a step, most of the way after a minute', () => {
  const sea = { swellScale: 0.2, chop: 0.1, whitecaps: 0 };
  const rough = target(LEVEL_REAL, 22);
  let largestStep = 0;
  for (let step = 0; step < 60 * 60; step++) {
    const before = sea.swellScale;
    easeSea(sea, rough, 1 / 60);
    largestStep = Math.max(largestStep, sea.swellScale - before);
  }
  assert.ok(largestStep < 0.002, `largest change in a frame ${largestStep}`);
  assert.ok(sea.swellScale > 0.2 + (rough.swellScale - 0.2) * 0.85 && sea.swellScale < rough.swellScale);
  assert.ok(sea.whitecaps > 0.5 && sea.chop > 1);
  const settled = { swellScale: 1, chop: 1, whitecaps: 0 };
  easeSea(settled, target(LEVEL_EASY, 20), 1 / 60);
  assert.deepEqual(settled, { swellScale: 1, chop: 1, whitecaps: 0 }, 'a sea at its target stays exactly there');
});

test('the wind direction on the water: a unit vector toward where the air goes, nothing in a calm', () => {
  const out = {};
  writeWindDirection(270, 12, out); // from the west: the air goes east
  assert.ok(Math.abs(out.windDirX - 1) < 1e-12 && Math.abs(out.windDirZ) < 1e-12);
  writeWindDirection(0, 12, out); // from the north: the air goes south (+z)
  assert.ok(Math.abs(out.windDirX) < 1e-12 && Math.abs(out.windDirZ - 1) < 1e-12);
  writeWindDirection(45, 5, out);
  assert.ok(Math.abs(Math.hypot(out.windDirX, out.windDirZ) - 1) < 1e-12);
  assert.deepEqual(writeWindDirection(45, 1, out), { windDirX: 0, windDirZ: 0 });
});

test('the feature leaves the sea alone only with the wind off and Waves on Easy', () => {
  assert.equal(seaIsDriven(LEVEL_OFF, LEVEL_EASY), false);
  assert.equal(seaIsDriven(LEVEL_OFF, LEVEL_REAL), true);
  assert.equal(seaIsDriven(LEVEL_EASY, LEVEL_EASY), true, 'the wind direction is shown on the water');
});

test('the sea in words', () => {
  assert.equal(seaName(0.2), 'smooth sea');
  assert.equal(seaName(0.6), 'light swell');
  assert.equal(seaName(1), 'moderate swell');
  assert.equal(seaName(1.4), 'heavy swell');
  assert.equal(seaName(1.9), 'rough sea');
});
