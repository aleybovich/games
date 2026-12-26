// Turns quantities into the short texts the HUD shows. Pure: no DOM, no BABYLON, no sim.

const MINUTES_PER_HOUR = 60;
const NO_VALUE = '--';

/** '45 min', '2 h 05'; '--' when there is no meaningful figure. */
export function formatEndurance(minutes) {
  if (!Number.isFinite(minutes) || minutes < 0) return NO_VALUE;
  const whole = Math.floor(minutes);
  if (whole < MINUTES_PER_HOUR) return whole + ' min';
  const hours = Math.floor(whole / MINUTES_PER_HOUR);
  const rest = whole % MINUTES_PER_HOUR;
  return hours + ' h ' + String(rest).padStart(2, '0');
}

/** What the engine box says about why the engine is not running. */
export function engineReasonText(reason) {
  if (reason === 'fuel') return 'no fuel';
  if (reason === 'shutdown') return 'stopped';
  if (reason === 'pilot') return 'press START';
  return reason || 'failure';
}

/**
 * Which boxes of the aircraft panel show. facts: { real, cargoKg, engineRunning, rough }
 * (real: the Fuel & weight setting is Real; rough: the engine runs rough).
 * Returns { fuel, load, status } with status 'hidden' | 'engine' | 'rough', written into `out`.
 * At Off with nothing in the hold only an engine failure shows: the HUD is the original one.
 */
export function panelContent(facts, out) {
  const result = out || { fuel: false, load: false, status: 'hidden' };
  result.fuel = !!facts.real;
  result.load = !!facts.real || facts.cargoKg > 0;
  result.status = !facts.engineRunning ? 'engine' : facts.rough ? 'rough' : 'hidden';
  return result;
}
