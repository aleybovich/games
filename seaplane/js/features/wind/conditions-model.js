// The wind conditions of one flight: rolling them for a level, fixing them for a mission,
// and the coarse forecast a pilot is told. Pure: no DOM, no THREE, no sim.
//
// Conditions: { band, speedKt, fromDeg, gustKt, shiftDeg, speedDriftFraction, seed }
//   speedKt   mean speed            fromDeg  direction the wind comes from, 0..360
//   gustKt    speed in the gusts (never below speedKt)
//   shiftDeg, speedDriftFraction    how far the mean wanders during a long flight
//   seed      integer that fixes the gust pattern
import { CALM_BELOW_KT, FORECAST, GUST, LEVEL_BANDS } from './config.js';

const FULL_CIRCLE_DEG = 360;
const SEED_RANGE = 0x7fffffff;

/** Brings any angle into 0..360. */
export function normalizeDeg(deg) {
  return ((deg % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
}

/** A repeatable random source: seededRandom(7)() gives the same series every time (mulberry32). */
export function seededRandom(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Still air. */
export function calmConditions() {
  return { band: 'calm', speedKt: 0, fromDeg: 0, gustKt: 0, shiftDeg: 0, speedDriftFraction: 0, seed: 0 };
}

/** The band a random number r in 0..1 falls into, by the bands' weights. */
export function pickBand(bands, r) {
  let upTo = 0;
  for (const band of bands) {
    upTo += band.weight;
    if (r < upTo) return band;
  }
  return bands[bands.length - 1];
}

function between(min, max, r) {
  return min + (max - min) * r;
}

/**
 * New conditions for a flight at `level` ('easy' | 'challenging'; anything else is still air).
 * rand() must return numbers in 0..1; the same series gives the same conditions.
 */
export function rollConditions(level, rand) {
  const bands = LEVEL_BANDS[level];
  if (!bands) return calmConditions();
  const band = pickBand(bands, rand());
  const speedKt = between(band.minKt, band.maxKt, rand());
  const fromDeg = rand() * FULL_CIRCLE_DEG;
  const gustFraction = between(band.gustFractionMin, band.gustFractionMax, rand());
  const seed = Math.floor(rand() * SEED_RANGE);
  return {
    band: band.name,
    speedKt,
    fromDeg,
    gustKt: speedKt * (1 + gustFraction),
    shiftDeg: band.shiftDeg,
    speedDriftFraction: band.speedDriftFraction,
    seed,
  };
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Fixed conditions for a mission or a test: { speedKt, fromDeg, gustKt }. They do not drift.
 * gustKt defaults to the mean (a steady wind) and is kept between the mean and twice the mean.
 */
export function overrideConditions(spec, seed = 0) {
  const wanted = spec || {};
  const speedKt = Math.max(0, finiteOr(wanted.speedKt, 0));
  const gustCeilingKt = speedKt * (1 + GUST.maxOverrideFraction);
  const gustKt = Math.min(gustCeilingKt, Math.max(speedKt, finiteOr(wanted.gustKt, speedKt)));
  return {
    band: 'override',
    speedKt,
    fromDeg: normalizeDeg(finiteOr(wanted.fromDeg, 0)),
    gustKt,
    shiftDeg: 0,
    speedDriftFraction: 0,
    seed,
  };
}

function roundToStep(value, step) {
  return Math.round(value / step) * step;
}

/**
 * What a pilot is told before the flight: a direction to the nearest compass point and a
 * speed band. { calm, fromDeg, minKt, maxKt, gustKt } with gustKt null unless it is gusty.
 */
export function forecastOf(conditions) {
  const step = FORECAST.speedStepKt;
  const minKt = Math.floor(conditions.speedKt / step) * step;
  const maxKt = minKt + step;
  const gustKt = roundToStep(conditions.gustKt, step);
  const gusty = conditions.gustKt - conditions.speedKt >= FORECAST.gustyAboveKt && gustKt > maxKt;
  return {
    calm: conditions.speedKt < CALM_BELOW_KT,
    fromDeg: normalizeDeg(roundToStep(conditions.fromDeg, FULL_CIRCLE_DEG / FORECAST.compassPoints)),
    minKt,
    maxKt,
    gustKt: gusty ? gustKt : null,
  };
}
