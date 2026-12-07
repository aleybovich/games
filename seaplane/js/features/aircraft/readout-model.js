// Turns quantities into the short texts the HUD shows. Pure: no DOM, no THREE, no sim.

const MINUTES_PER_HOUR = 60;
const METRES_PER_KM = 1000;
const DISTANCE_STEP_M = 10;
const NO_VALUE = '--';

/** Rounds a distance to the 10 m steps the HUD shows. Infinity stays Infinity. */
export function roundDistanceM(metres) {
  if (!Number.isFinite(metres)) return metres;
  return Math.round(metres / DISTANCE_STEP_M) * DISTANCE_STEP_M;
}

/** '45 min', '2 h 05'; '--' when there is no meaningful figure. */
export function formatEndurance(minutes) {
  if (!Number.isFinite(minutes) || minutes < 0) return NO_VALUE;
  const whole = Math.floor(minutes);
  if (whole < MINUTES_PER_HOUR) return whole + ' min';
  const hours = Math.floor(whole / MINUTES_PER_HOUR);
  const rest = whole % MINUTES_PER_HOUR;
  return hours + ' h ' + String(rest).padStart(2, '0');
}

/** A distance as { value, unit }: metres below a kilometre, then kilometres with one decimal. */
export function distanceParts(metres) {
  if (!Number.isFinite(metres)) return { value: NO_VALUE, unit: '' };
  if (metres < METRES_PER_KM) return { value: String(Math.round(metres)), unit: 'm' };
  return { value: (metres / METRES_PER_KM).toFixed(1), unit: 'km' };
}

/** '270 m', '1.2 km', '--'. */
export function formatDistance(metres) {
  const parts = distanceParts(metres);
  return parts.unit ? parts.value + ' ' + parts.unit : parts.value;
}

/** The line under the take-off run, "of 900 m": the water ahead, with a plus sign when no shore was found. */
export function formatWaterAhead(metres, capped) {
  const parts = distanceParts(metres);
  return 'of ' + parts.value + (capped ? '+' : '') + ' ' + parts.unit;
}

/** What the engine box says about why the engine is not running. */
export function engineReasonText(reason) {
  if (reason === 'fuel') return 'no fuel';
  if (reason === 'shutdown') return 'stopped';
  if (reason === 'pilot') return 'press START';
  return reason || 'failure';
}

/**
 * Which boxes of the aircraft panel show. facts: { real, cargoKg, engineRunning, takeoffWanted }
 * (real: the Fuel & weight setting is Real; takeoffWanted: on the water and slow).
 * Returns { fuel, load, status } with status 'hidden' | 'takeoff' | 'engine', written into `out`.
 * At Off with nothing in the hold only an engine failure shows: the HUD is the original one.
 */
export function panelContent(facts, out) {
  const result = out || { fuel: false, load: false, status: 'hidden' };
  const hasCargo = facts.cargoKg > 0;
  const weightMatters = facts.real || hasCargo;
  result.fuel = !!facts.real;
  result.load = weightMatters;
  if (!facts.engineRunning) result.status = 'engine';
  else if (weightMatters && facts.takeoffWanted) result.status = 'takeoff';
  else result.status = 'hidden';
  return result;
}
