// Words and angles for the wind read-outs: the HUD chip and the start-of-flight message.
// Pure: no DOM, no sim.
import { BRIEFING, KT_PER_MS, LEVEL_CHALLENGING } from './config.js';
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

/** 'W 10–15 kt', or 'Calm': the forecast as given in Challenging. */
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
 * Rotation of the HUD arrow in degrees, 0..360 in steps of stepDeg. The arrow shows where
 * the air is going as seen from the cockpit: 0 points up the screen (a tailwind), 180 points
 * down at the pilot (a headwind), 90 means the wind pushes the aircraft to the right.
 */
export function arrowRotationDeg(fromDeg, headingDeg, stepDeg) {
  const relative = normalizeDeg(fromDeg + HALF_TURN_DEG - headingDeg);
  return normalizeDeg(Math.round(relative / stepDeg) * stepDeg);
}

function challengingBriefing(forecast) {
  if (forecast.calm) {
    return { title: 'Wind calm', text: 'Glassy water: height is hard to judge.', kind: 'info' };
  }
  const strong = forecast.maxKt > BRIEFING.strongFromKt;
  const gusts = forecast.gustKt ? `Gusts to ${forecast.gustKt} kt. ` : '';
  return {
    title: `Wind ${forecastText(forecast)}`,
    text: `${gusts}Forecast only: read the water and the windsock.`,
    kind: strong ? 'warn' : 'info',
  };
}

function easyBriefing(report) {
  if (report.calm) return { title: 'Wind calm', text: 'Hardly a breath of air.', kind: 'info' };
  return { title: `Wind ${liveText(report)}`, text: 'Light and steady. Take off and land into the wind.', kind: 'info' };
}

/**
 * The message at the start of a flight: { title, text, kind } for sim.ui.banner.
 * Challenging gets the forecast, Easy the wind as it is.
 */
export function briefing(level, forecast, report) {
  return level === LEVEL_CHALLENGING ? challengingBriefing(forecast) : easyBriefing(report);
}
