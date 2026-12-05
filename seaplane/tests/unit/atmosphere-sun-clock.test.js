import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK, DAY_LENGTH_OPTIONS, MOON, PHASE, SUN, TIME_HOURS } from '../../js/features/atmosphere/config.js';
import { createSunPath } from '../../js/features/atmosphere/sun-model.js';
import {
  advanceHours, formatClock, hoursUntil, isDark, minutesToDark, phaseOf, rateForDayLength, wrapHours,
} from '../../js/features/atmosphere/clock-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/env.js');
const CORE_SUN = api.createEnv().sky.sunDir;
const path = createSunPath(CORE_SUN, SUN);
const LIMITS = { dark: CLOCK.darkBelowSunHeight, horizon: PHASE.horizonBelow, lowSun: PHASE.lowSunBelow };

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label || 'value'}: ${actual} is not within ${tolerance} of ${expected}`);
}

function angleBetweenDeg(a, b) {
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z));
  return Math.acos(Math.min(1, Math.max(-1, dot))) * 180 / Math.PI;
}

/* ---- the sun's path ---- */

test('at noon the sun stands exactly where the core has it', () => {
  const noon = path.sunAt(SUN.noonH, {});
  const length = Math.hypot(CORE_SUN.x, CORE_SUN.y, CORE_SUN.z);
  near(noon.x, CORE_SUN.x / length, 1e-12, 'x');
  near(noon.y, CORE_SUN.y / length, 1e-12, 'y');
  near(noon.z, CORE_SUN.z / length, 1e-12, 'z');
  near(path.sunHeight(SUN.noonH), noon.y, 1e-12, 'height');
});

test('sun and moon directions are unit vectors and agree with their heights at every hour', () => {
  for (let hours = 0; hours < 24; hours += 0.25) {
    const sun = path.sunAt(hours, {});
    const moon = path.moonAt(hours, {});
    near(Math.hypot(sun.x, sun.y, sun.z), 1, 1e-12, 'sun length');
    near(Math.hypot(moon.x, moon.y, moon.z), 1, 1e-12, 'moon length');
    near(sun.y, path.sunHeight(hours), 1e-12, 'sun height');
    near(moon.y, path.moonHeight(hours), 1e-12, 'moon height');
  }
});

test('the sun rises in the east, is highest at noon and sets in the west, on the horizon at both ends of the day', () => {
  assert.equal(path.sunriseH, SUN.noonH - SUN.halfDayH);
  assert.equal(path.sunsetH, SUN.noonH + SUN.halfDayH);
  near(path.sunHeight(path.sunriseH), 0, 1e-12, 'sunrise');
  near(path.sunHeight(path.sunsetH), 0, 1e-12, 'sunset');
  assert.ok(path.sunAt(path.sunriseH, {}).x > 0.5, 'rises in the east');
  assert.ok(path.sunAt(path.sunsetH, {}).x < -0.5, 'sets in the west');
  for (let hours = 0; hours < 24; hours += 0.5) {
    assert.ok(path.sunHeight(hours) <= path.sunHeight(SUN.noonH) + 1e-12, 'never higher than at noon');
  }
  assert.ok(path.sunHeight(0) < MOON.takesOverBelowSunHeight, 'midnight is deep night');
});

test('the sun moves evenly: a quarter of a degree per game minute, never a jump', () => {
  let before = path.sunAt(0, {});
  for (let minute = 1; minute <= 24 * 60; minute++) {
    const now = path.sunAt(minute / 60, {});
    assert.ok(angleBetweenDeg(before, now) < 0.26, `the sun jumps at minute ${minute}`);
    before = now;
  }
});

test('the moon is full: opposite the sun, up all night, well clear of the horizon when it takes over', () => {
  for (let hours = 0; hours < 24; hours += 0.5) {
    near(angleBetweenDeg(path.sunAt(hours, {}), path.moonAt(hours, {})), 180, 1e-3, 'opposite');
    if (path.sunHeight(hours) < MOON.takesOverBelowSunHeight) {
      assert.ok(path.moonHeight(hours) > 0.15, `the moon is up at ${hours} h`);
    }
  }
});

test('hourOfSunHeight finds the hour of a sun height, morning and evening', () => {
  for (const height of [0.3, 0.14, 0, CLOCK.darkBelowSunHeight, MOON.takesOverBelowSunHeight]) {
    const evening = path.hourOfSunHeight(height, true);
    const morning = path.hourOfSunHeight(height, false);
    assert.ok(evening > SUN.noonH && morning < SUN.noonH);
    near(path.sunHeight(evening), height, 1e-9, 'evening');
    near(path.sunHeight(morning), height, 1e-9, 'morning');
  }
  assert.equal(path.hourOfSunHeight(2, true), SUN.noonH, 'higher than the sun gets: noon');
});

test('a sun straight overhead at noon still gives a path', () => {
  const overhead = createSunPath({ x: 0, y: 1, z: 0 }, SUN);
  near(overhead.sunAt(12, {}).y, 1, 1e-12);
  assert.ok(Number.isFinite(overhead.sunAt(7, {}).x));
});

test('the times of the setting are what their names say', () => {
  assert.equal(TIME_HOURS.midday, SUN.noonH);
  assert.equal(phaseOf(path.sunHeight(TIME_HOURS.midday), true, LIMITS), 'day');
  assert.ok(TIME_HOURS.morning < SUN.noonH && path.sunHeight(TIME_HOURS.morning) > 0.2, 'morning: the sun is well up');
  near(path.sunHeight(TIME_HOURS.golden), 0.14, 0.03, 'golden hour: the sun about 8 degrees up');
  near(path.sunHeight(TIME_HOURS.dusk), 0, 0.03, 'dusk: the sun on the horizon');
  assert.equal(phaseOf(path.sunHeight(TIME_HOURS.dusk), true, LIMITS), 'dusk');
  assert.ok(path.sunHeight(TIME_HOURS.night) < MOON.takesOverBelowSunHeight - 0.06, 'night: full moonlight');
  assert.ok(path.moonHeight(TIME_HOURS.night) > 0.2, 'night: the moon is high');
});

/* ---- the clock ---- */

test('hours wrap into 0..24', () => {
  assert.equal(wrapHours(25), 1);
  assert.equal(wrapHours(-1), 23);
  assert.equal(wrapHours(24), 0);
  assert.equal(wrapHours(12.5), 12.5);
  assert.equal(hoursUntil(22, 2), 4);
  assert.equal(hoursUntil(2, 22), 20);
});

test('the clock advances by the rate, faster by the night factor, and goes round', () => {
  near(advanceHours(12, 3600, 24, 1), 12, 1e-9, 'a whole day in an hour at rate 24');
  near(advanceHours(12, 60, 24, 1), 12.4, 1e-9, 'a minute at rate 24');
  near(advanceHours(23.9, 60, 24, 3), 1.1, 1e-9, 'past midnight, three times faster');
  assert.equal(advanceHours(8, 60, 0, 1), 8, 'rate 0 stands still');
});

test('the Day length options give whole days in that many minutes', () => {
  for (const option of DAY_LENGTH_OPTIONS) {
    near(advanceHours(0, option.value * 60 / 2, rateForDayLength(option.value), 1), 12, 1e-9, option.label);
  }
});

test('minutesToDark counts real minutes to the end of twilight', () => {
  const darkFrom = path.hourOfSunHeight(CLOCK.darkBelowSunHeight, true);
  const darkUntil = path.hourOfSunHeight(CLOCK.darkBelowSunHeight, false);
  assert.ok(darkFrom > path.sunsetH && darkFrom < path.sunsetH + 1.5, 'dark comes within an hour and a half of sunset');
  assert.equal(isDark(23, darkFrom, darkUntil), true);
  assert.equal(isDark(2, darkFrom, darkUntil), true);
  assert.equal(isDark(12, darkFrom, darkUntil), false);
  assert.equal(minutesToDark(23, 24, darkFrom, darkUntil), 0);
  assert.equal(minutesToDark(12, 0, darkFrom, darkUntil), Infinity, 'a clock that stands by day never gets dark');
  near(minutesToDark(12, 24, darkFrom, darkUntil), (darkFrom - 12) * 60 / 24, 1e-9);
  near(minutesToDark(darkFrom - 1, 1, darkFrom, darkUntil), 60, 1e-6, 'real time at rate 1');
  assert.ok(minutesToDark(5, 24, darkFrom, darkUntil) > minutesToDark(12, 24, darkFrom, darkUntil), 'dawn is further from dark than noon');
});

test('phases follow the sun through the day', () => {
  const seen = [];
  for (let hours = 0; hours < 24; hours += 0.1) {
    const name = phaseOf(path.sunHeight(hours), hours >= SUN.noonH, LIMITS);
    if (seen[seen.length - 1] !== name) seen.push(name);
  }
  assert.deepEqual(seen, ['night', 'dawn', 'morning', 'day', 'golden', 'dusk', 'night']);
});

test('the clock reads as HH:MM, in steps when asked', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(18.5), '18:30');
  assert.equal(formatClock(9 + 7 / 60), '09:07');
  assert.equal(formatClock(9 + 7 / 60, 5), '09:05');
  assert.equal(formatClock(23.999, 5), '23:55');
  assert.equal(formatClock(24.25), '00:15');
});
