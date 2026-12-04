// Words and numbers for the work mode's cards, HUD and slips. Pure.

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const METRES_PER_KM = 1000;
/** Under an hour, "open" times are rounded to this many minutes (never shown as 0). */
const OPEN_MINUTES_STEP = 5;

/** "$1,240"; "-$50" below zero. Whole dollars. */
export function money(usd) {
  const whole = Math.round(Number(usd) || 0);
  const digits = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (whole < 0 ? '-$' : '$') + digits;
}

/** "+$255" / "-$40": a line of a pay slip. */
export function signedMoney(usd) {
  const whole = Math.round(Number(usd) || 0);
  return (whole < 0 ? '-' : '+') + money(Math.abs(whole));
}

/** "6.1 km" (one decimal). */
export function km(metres) {
  return (Math.max(0, metres) / METRES_PER_KM).toFixed(1) + ' km';
}

/** "08:40": a clock time from an hour of day (0..24). */
export function clockText(hourOfDay) {
  const totalMinutes = Math.floor(hourOfDay * MINUTES_PER_HOUR) % MINUTES_PER_DAY;
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
}

/**
 * How long a job stays on the board: "open 25 min" under an hour (5-minute steps, at least 5),
 * "open 2 h" or "open 1 h 30" from an hour (to the nearest half hour).
 */
export function openText(hoursLeft) {
  const minutes = Math.max(0, hoursLeft) * MINUTES_PER_HOUR;
  if (minutes < MINUTES_PER_HOUR) {
    const rounded = Math.max(OPEN_MINUTES_STEP, Math.round(minutes / OPEN_MINUTES_STEP) * OPEN_MINUTES_STEP);
    return rounded >= MINUTES_PER_HOUR ? 'open 1 h' : 'open ' + rounded + ' min';
  }
  const halfHours = Math.round(hoursLeft * 2);
  const hours = Math.floor(halfHours / 2);
  return 'open ' + hours + ' h' + (halfHours % 2 ? ' 30' : '');
}
