// The game clock: hours 0..24 that go round, how fast they run, what part of the day it is.
// Pure: no DOM, no BABYLON, no sim.

const HOURS_PER_DAY = 24;
const S_PER_H = 3600;
const MIN_PER_H = 60;

/** Any number of hours brought into 0 (inclusive) .. 24 (exclusive). */
export function wrapHours(hours) {
  const wrapped = hours % HOURS_PER_DAY;
  return wrapped < 0 ? wrapped + HOURS_PER_DAY : wrapped;
}

/** Hours from `fromH` forward to `toH` on the clock, 0 .. 24. */
export function hoursUntil(fromH, toH) {
  return wrapHours(toH - fromH);
}

/** Game hours per real hour for a day that takes `dayLengthMin` real minutes. */
export function rateForDayLength(dayLengthMin) {
  return HOURS_PER_DAY * MIN_PER_H / dayLengthMin;
}

/** The clock after `dtS` real seconds at `rate` game hours per real hour (`factor` speeds the night up). */
export function advanceHours(hours, dtS, rate, factor) {
  return wrapHours(hours + dtS * rate * factor / S_PER_H);
}

/** true when the clock is in the dark part of the night, which runs from darkFromH over midnight to darkUntilH. */
export function isDark(hours, darkFromH, darkUntilH) {
  return hours >= darkFromH || hours < darkUntilH;
}

/**
 * Real minutes until it is dark: 0 in the dark, Infinity while the clock stands still by day.
 * The night speed-up does not matter here: it starts after dark.
 */
export function minutesToDark(hours, rate, darkFromH, darkUntilH) {
  if (isDark(hours, darkFromH, darkUntilH)) return 0;
  if (!(rate > 0)) return Infinity;
  return hoursUntil(hours, darkFromH) / rate * MIN_PER_H;
}

/**
 * The part of the day by the sun's height and the side of noon:
 * 'night' | 'dawn' | 'morning' | 'day' | 'golden' | 'dusk'.
 * limits: { dark, horizon, lowSun } sun heights, rising in that order.
 */
export function phaseOf(sunHeight, afterNoon, limits) {
  if (sunHeight < limits.dark) return 'night';
  if (sunHeight < limits.horizon) return afterNoon ? 'dusk' : 'dawn';
  if (sunHeight < limits.lowSun) return afterNoon ? 'golden' : 'morning';
  return 'day';
}

/** "18:25"; with stepMin the minutes are rounded down to a multiple of it. */
export function formatClock(hours, stepMin) {
  const step = stepMin || 1;
  const totalMin = Math.floor(wrapHours(hours) * MIN_PER_H + 1e-6);
  const shownMin = Math.floor(totalMin / step) * step;
  const hh = String(Math.floor(shownMin / MIN_PER_H)).padStart(2, '0');
  const mm = String(shownMin % MIN_PER_H).padStart(2, '0');
  return `${hh}:${mm}`;
}
