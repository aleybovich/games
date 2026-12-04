// The work mode's game clock (PLAN 1.2 rule 4). Pure. The clock is one number, the game hours since
// the career began, so it saves as it is, goes back with a rewind and orders every board posting.
// Nothing is paid or charged by it. A later `atmosphere` service can set the sun from hourOfDay().
import { CLOCK_RATE, CLOCK_START_HOUR } from './config.js';

const SECONDS_PER_HOUR = 3600;
const HOURS_PER_DAY = 24;

/** Game hours that pass in `simSeconds` of flight at `rate` game seconds per simulated second. */
export function gameHoursFor(simSeconds, rate = CLOCK_RATE) {
  if (!(simSeconds > 0)) return 0; // also catches NaN
  return (simSeconds * rate) / SECONDS_PER_HOUR;
}

/** The clock after `simSeconds` more of flight. */
export function advanceClock(clockH, simSeconds, rate = CLOCK_RATE) {
  return clockH + gameHoursFor(simSeconds, rate);
}

/** Hour of day, 0 <= h < 24, of a clock that started at `startHour`. */
export function hourOfDay(clockH, startHour = CLOCK_START_HOUR) {
  const hour = (startHour + clockH) % HOURS_PER_DAY;
  return hour < 0 ? hour + HOURS_PER_DAY : hour;
}

/** Whole days since the career began (the clock rolled past midnight that often). */
export function dayNumber(clockH, startHour = CLOCK_START_HOUR) {
  return Math.floor((startHour + clockH) / HOURS_PER_DAY);
}
