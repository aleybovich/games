// Smooth flying as a passenger feels it, for flights other than the scenic mission (the work mode's scenic tour):
// the scenic flight's comfort model (scenic/comfort-model.js), started from any score so a flight resumed after
// a reload carries on where it was. Pure.
import { COMFORT } from '../config.js';
import { clamp } from '../shared/geometry.js';
import {
  comfortHint, comfortMood, comfortScore, createComfort, landComfort, restComfort, samplePlane, stepComfort,
} from '../scenic/comfort-model.js';

/** A passenger aboard with `startScore` (0..100) of comfort left. */
export function createSmoothness(startScore = COMFORT.START, cfg = COMFORT) {
  const start = Number.isFinite(startScore) ? startScore : cfg.START;
  return {
    comfort: createComfort(cfg),
    /** points lost before this passenger was followed (a resumed flight) */
    carried: clamp(cfg.START - start, 0, cfg.START),
    sample: { g: 1, bank: 0, vs: 0, rollRate: 0, pitchRate: 0, stall: false },
  };
}

/**
 * Follows dt seconds of flight. plane: the core's plane ({ onWater, airTime, g, bank, vs, angVel, stall }).
 * Scored only while airborne past the grace after lift-off, as in the scenic flight. Allocates nothing.
 */
export function feelPlane(smooth, plane, dt) {
  const airborne = !plane.onWater && plane.airTime > smooth.comfort.cfg.AIRBORNE_GRACE_S;
  if (airborne) stepComfort(smooth.comfort, samplePlane(plane, smooth.sample), dt);
  else restComfort(smooth.comfort);
  return smooth;
}

/** A landing with this score (0..100, the flight log's): returns the comfort it cost. */
export function smoothLanding(smooth, landingScore) {
  return landComfort(smooth.comfort, landingScore);
}

/** The comfort left, 0..100 (not rounded). */
export function smoothScore(smooth) {
  const cfg = smooth.comfort.cfg;
  return clamp(comfortScore(smooth.comfort) - smooth.carried, 0, cfg.START);
}

/** { score (rounded), mood ("Content"), hint ("Shallower turns", or '' while all is well) }. */
export function smoothReport(smooth) {
  const score = smoothScore(smooth);
  return { score: Math.round(score), mood: comfortMood(score, smooth.comfort.cfg), hint: comfortHint(smooth.comfort) };
}
