// Words and angles for the wind read-out on the HUD chip. Pure: no DOM, no sim.
import { KT_PER_MS } from './config.js';
import { normalizeDeg } from './conditions-model.js';

const COMPASS_NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const FULL_CIRCLE_DEG = 360;
const HALF_TURN_DEG = 180;
const DEG_PER_RAD = 180 / Math.PI;
const RANGE_DASH = '–';

/** 'W' for 270: the nearest of the eight compass points. */
export function compassName(deg) {
  const sector = FULL_CIRCLE_DEG / COMPASS_NAMES.length;
  const index = Math.round(normalizeDeg(deg) / sector) % COMPASS_NAMES.length;
  return COMPASS_NAMES[index];
}

/**
 * Speed and direction of an air velocity (x east, z south, in m/s): writes speedKt and
 * fromDeg (where the wind comes from) into out and returns it.
 */
export function windFromVector(x, z, out) {
  out.speedKt = Math.hypot(x, z) * KT_PER_MS;
  out.fromDeg = normalizeDeg(Math.atan2(x, -z) * DEG_PER_RAD + HALF_TURN_DEG);
  return out;
}

/** 'W 10–15 kt', or 'Calm': the forecast as given in Real. */
export function forecastText(forecast) {
  if (forecast.calm) return 'Calm';
  return `${compassName(forecast.fromDeg)} ${forecast.minKt}${RANGE_DASH}${forecast.maxKt} kt`;
}

/** 'W 6 kt', or 'Calm': the wind as it is now, for Easy. */
export function liveText(report) {
  if (report.calm) return 'Calm';
  return `${compassName(report.fromDeg)} ${Math.round(report.speedKt)} kt`;
}

/**
 * Rotation of the HUD arrow in degrees, 0..360, like a glass cockpit's wind vector: it shows where the air is
 * going as seen from the cockpit. 0 points up the screen (a tailwind, blowing where the nose points), 180 points
 * down at the pilot (a headwind), 90 means the wind comes from the left and pushes the aircraft to the right.
 */
export function arrowRotationDeg(fromDeg, headingDeg) {
  return normalizeDeg(fromDeg + HALF_TURN_DEG - headingDeg);
}

/**
 * Should the arrow be turned on the page? deg and shownDeg are rotations, or null for no arrow (calm air);
 * shownDeg is NaN before the first drawing. Only a turn of at least minTurnDeg counts, so the page is touched
 * a few times a second in a turn and not at all in straight flight.
 */
export function arrowNeedsTurn(shownDeg, deg, minTurnDeg) {
  if (deg === null || shownDeg === null || Number.isNaN(shownDeg)) return deg !== shownDeg;
  return Math.abs(((deg - shownDeg + FULL_CIRCLE_DEG + HALF_TURN_DEG) % FULL_CIRCLE_DEG) - HALF_TURN_DEG) >= minTurnDeg;
}
