// Complete: what is left of a scene at a dock (people stepping between a deck and a float, freight carried, the
// mechanic's work) played to its end at once. Nothing is put in its final place by hand: the scene's own model is
// stepped on, with the aircraft lying where it lies, until it says it is done, so the end is the one the pilot would
// have seen by waiting (who is aboard, what is stacked, what is mended), only sooner. Pure.
import { FINISH } from '../config.js';

/**
 * playToEnd(step, ended, cfg) -> true when the end was reached. step(dt): one step of the scene's time; ended(): it
 * is over, or cannot go on (the float no longer lies against the deck: the rest waits for the pilot, as it would
 * have). Never more than cfg.MAX_S of the scene's time.
 */
export function playToEnd(step, ended, cfg = FINISH) {
  for (let playedS = 0; playedS < cfg.MAX_S && !ended(); playedS += cfg.STEP_S) step(cfg.STEP_S);
  return ended();
}
