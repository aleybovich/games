// One shape for "how was that landing", whether the flight log graded it or not. Pure.
// With the flight log (docs/ARCHITECTURE.md 4.14) a landing carries its grade and score; without
// it the missions grade the touchdown by sink rate alone, so they work either way.
import { COMMON } from '../config.js';
import { clamp } from './geometry.js';

const FULL_SCORE = 100;

/** Score 0..100 from the sink rate alone (vs in m/s, negative = down). */
export function scoreFromSink(vsMs, cfg = COMMON) {
  const sink = Math.max(0, -vsMs);
  const share = (sink - cfg.FALLBACK_SINK_FREE_MS) / (cfg.FALLBACK_SINK_ZERO_MS - cfg.FALLBACK_SINK_FREE_MS);
  return FULL_SCORE * (1 - clamp(share, 0, 1));
}

/**
 * A landing from the flight log's landing:graded payload:
 * { score, grade, vs, x, z, crashed, touchAndGo, graded: true }
 */
export function landingFromGrade(graded, fpmPerMs) {
  return {
    score: graded.score,
    grade: graded.grade,
    vs: -graded.sinkFpm / fpmPerMs,
    x: graded.x,
    z: graded.z,
    crashed: Boolean(graded.crashed),
    touchAndGo: Boolean(graded.touchAndGo),
    graded: true,
  };
}

/** A landing from the core's touchdown event alone (no flight log): graded by sink rate. */
export function landingFromTouchdown(touch, cfg = COMMON) {
  return {
    score: scoreFromSink(touch.vs, cfg),
    grade: null,
    vs: touch.vs,
    x: touch.x,
    z: touch.z,
    crashed: false,
    touchAndGo: false,
    graded: false,
  };
}
