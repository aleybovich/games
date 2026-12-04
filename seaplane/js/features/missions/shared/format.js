// Words and numbers for objectives and result screens. Pure.
import { UNITS } from '../config.js';

const SECONDS_PER_MINUTE = 60;
const METRES_PER_KM = 1000;
/** distances from this far on are given in kilometres (m) */
const KM_FROM_M = 950;

/** 125 -> "2:05" */
export function formatTime(seconds) {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  const rest = whole % SECONDS_PER_MINUTE;
  return minutes + ':' + String(rest).padStart(2, '0');
}

/** A vertical speed (m/s, negative = down) as a sink rate in ft/min, always positive: "320 fpm". */
export function formatSink(vsMs) {
  return Math.round(Math.max(0, -vsMs) * UNITS.FPM_PER_MS) + ' fpm';
}

/** 640 -> "640 m", 2380 -> "2.4 km" */
export function formatDistance(metres) {
  if (metres >= KM_FROM_M) return (metres / METRES_PER_KM).toFixed(1) + ' km';
  return Math.round(metres) + ' m';
}

/** "B (81)" from a landing { grade, score }; "320 fpm" when there is no grade. */
export function formatLanding(landing) {
  if (!landing) return '—';
  if (landing.grade) return landing.grade + ' (' + Math.round(landing.score) + ')';
  return formatSink(landing.vs);
}
