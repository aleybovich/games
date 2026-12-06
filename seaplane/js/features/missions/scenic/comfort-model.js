// Scenic flight: how a passenger feels about the flying. Comfort starts at 100 and is lost for
// load-factor excursions, steep banks, fast climbs and descents, jolts (sudden control inputs
// show up as fast rolling and pitching), stall warnings and a firm landing. Flying inside
// every limit loses nothing, so gentle flying keeps the full score. Pure.
import { COMFORT } from '../config.js';
import { DEG, clamp } from '../shared/geometry.js';

export const COMFORT_CAUSES = ['g', 'bank', 'vertical', 'jolts', 'stall', 'landing'];

const CAUSE_LABELS = {
  g: 'G-loads',
  bank: 'Steep banks',
  vertical: 'Climbs and dives',
  jolts: 'Jolts',
  stall: 'Stall scares',
  landing: 'Landing',
};

const CAUSE_HINTS = {
  g: 'Easy on the stick',
  bank: 'Shallower turns',
  vertical: 'Gentler climbs and descents',
  jolts: 'Smoother hands',
  stall: 'Too slow!',
  landing: 'Firm landing',
};

/** A fresh passenger: nothing lost yet. */
export function createComfort(cfg = COMFORT) {
  const lost = {};
  for (const cause of COMFORT_CAUSES) lost[cause] = 0;
  return {
    cfg,
    lost,
    /** the load factor as the passenger feels it (smoothed) */
    feltG: 1,
    /** points per second being lost right now, and the main cause of it (or null) */
    rate: 0,
    cause: null,
  };
}

function excess(value, limit) {
  return value > limit ? value - limit : 0;
}

/**
 * Points lost per second for one moment of flight, by cause.
 * sample: { g, bank (rad), vs (m/s), rollRate, pitchRate (rad/s), stall }
 * `out` is filled in and returned (keys as COMFORT_CAUSES; landing stays 0).
 */
export function comfortRates(sample, out, cfg = COMFORT) {
  out.g = excess(Math.abs(sample.g - 1), cfg.G_TOLERANCE) * cfg.G_POINTS_PER_G_S;
  out.bank = excess(Math.abs(sample.bank) / DEG, cfg.BANK_LIMIT_DEG) * cfg.BANK_POINTS_PER_DEG_S;
  const tooFastUp = excess(sample.vs, cfg.CLIMB_LIMIT_MS);
  const tooFastDown = excess(-sample.vs, cfg.SINK_LIMIT_MS);
  out.vertical = (tooFastUp + tooFastDown) * cfg.VERTICAL_POINTS_PER_MS_S;
  const rollJolt = excess(Math.abs(sample.rollRate) / DEG, cfg.ROLL_RATE_LIMIT_DEG_S);
  const pitchJolt = excess(Math.abs(sample.pitchRate) / DEG, cfg.PITCH_RATE_LIMIT_DEG_S);
  out.jolts = (rollJolt + pitchJolt) * cfg.JOLT_POINTS_PER_DEG;
  out.stall = sample.stall ? cfg.STALL_POINTS_PER_S : 0;
  out.landing = 0;
  return out;
}

/** Fills `out` (a sample for stepComfort) from the core's plane (g, bank, vs, angVel, stall) and returns it. */
export function samplePlane(plane, out) {
  out.g = plane.g;
  out.bank = plane.bank;
  out.vs = plane.vs;
  out.rollRate = plane.angVel.z;
  out.pitchRate = plane.angVel.x;
  out.stall = plane.stall;
  return out;
}

const scratchRates = {};
const scratchSample = { g: 1, bank: 0, vs: 0, rollRate: 0, pitchRate: 0, stall: false };

/** Smooths the load factor the way a body feels it: a single jolt of turbulence is not a pull-up. */
function feelG(comfort, g, dt) {
  const blend = clamp(dt / comfort.cfg.G_SMOOTHING_S, 0, 1);
  comfort.feltG += (g - comfort.feltG) * blend;
  return comfort.feltG;
}

function feltSample(comfort, sample, dt) {
  scratchSample.g = feelG(comfort, sample.g, dt);
  scratchSample.bank = sample.bank;
  scratchSample.vs = sample.vs;
  scratchSample.rollRate = sample.rollRate;
  scratchSample.pitchRate = sample.pitchRate;
  scratchSample.stall = sample.stall;
  return scratchSample;
}

/** Advances the passenger by dt seconds of airborne flight described by `sample`. Allocates nothing. */
export function stepComfort(comfort, sample, dt) {
  const rates = comfortRates(feltSample(comfort, sample, dt), scratchRates, comfort.cfg);
  let total = 0;
  let worst = null;
  let worstRate = 0;
  for (const cause of COMFORT_CAUSES) {
    const rate = rates[cause];
    if (rate <= 0) continue;
    comfort.lost[cause] += rate * dt;
    total += rate;
    if (rate > worstRate) {
      worstRate = rate;
      worst = cause;
    }
  }
  comfort.rate = total;
  comfort.cause = total > comfort.cfg.ALERT_POINTS_PER_S ? worst : null;
  return comfort;
}

/** Nothing is being lost right now (on the water, or just after lift-off). */
export function restComfort(comfort) {
  comfort.rate = 0;
  comfort.cause = null;
  comfort.feltG = 1;
  return comfort;
}

/** Points a landing with this score (0..100, as the flight log grades) costs the passenger. */
export function landingCost(landingScore, cfg = COMFORT) {
  return excess(cfg.LANDING_FREE_SCORE, landingScore) * cfg.LANDING_POINTS_PER_SCORE;
}

/** Charges a landing with the given score (0..100). Returns the points lost. */
export function landComfort(comfort, landingScore) {
  const points = landingCost(landingScore, comfort.cfg);
  comfort.lost.landing += points;
  return points;
}

export function totalLost(comfort) {
  let total = 0;
  for (const cause of COMFORT_CAUSES) total += comfort.lost[cause];
  return total;
}

/** The score, 0..100 (not rounded). */
export function comfortScore(comfort) {
  return clamp(comfort.cfg.START - totalLost(comfort), 0, comfort.cfg.START);
}

/** "Delighted" ... "Wants out" for a score. */
export function comfortMood(score, cfg = COMFORT) {
  for (const [lowest, name] of cfg.MOODS) {
    if (score >= lowest) return name;
  }
  return cfg.MOODS[cfg.MOODS.length - 1][1];
}

const GOOD_MOOD_INDEX = 1;
const CAUTION_MOOD_INDEX = 3;

/** 'good' | 'caution' | 'warn' for colouring the indicator. */
export function comfortLevel(score, cfg = COMFORT) {
  if (score >= cfg.MOODS[GOOD_MOOD_INDEX][0]) return 'good';
  if (score >= cfg.MOODS[CAUTION_MOOD_INDEX][0]) return 'caution';
  return 'warn';
}

/** A short word of advice for the main thing going wrong right now, or '' when all is well. */
export function comfortHint(comfort) {
  return comfort.cause ? CAUSE_HINTS[comfort.cause] : '';
}

const SHOWN_FROM_POINTS = 0.5;

/**
 * The result breakdown: [label, points lost (rounded)] for every cause that cost at least
 * half a point, biggest first.
 */
export function comfortBreakdown(comfort) {
  return COMFORT_CAUSES
    .map(cause => [CAUSE_LABELS[cause], comfort.lost[cause]])
    .filter(entry => entry[1] >= SHOWN_FROM_POINTS)
    .sort((a, b) => b[1] - a[1])
    .map(entry => [entry[0], Math.round(entry[1])]);
}
