// What the pilot is told about a float and a dock where somebody waits for it (the mechanic, passengers, dock hands,
// survivors): one rule for all of them. A float against the deck, or held there by the line (alongside: it may ride a
// little off the fenders), asks nothing. Lying a few metres off where the pilot cannot bring it in, a line from the
// dock draws it in (the missions service's line(): 'coming' while the one who throws it goes to the edge, then
// 'drawing'); too far for a line ('tooFar'), the pilot is told what else there is. Otherwise: "Lay a float against
// the dock: 3 m to go". Pure.

/** The line from the dock, as the missions service's scenes say it (missions/shared/draw-in-model.js LINE). */
export const DOCK_LINE = Object.freeze({ NONE: 'none', COMING: 'coming', DRAWING: 'drawing', TOO_FAR: 'tooFar' });

/** Said when a line cannot reach and nobody else says what to do (the engine is held, or a rough engine rests). */
const TOO_FAR_WORDS = 'Too far from the dock for a line: bring the aircraft in once the engine runs again';

/**
 * state: { landing ({ ok, gapM } of the float nearest the deck, or null), alongside (a float lies against it, held
 * there), line (DOCK_LINE, or left out) }. words: { forWhom (' for the mechanic', or left out), coming ('The mechanic is
 * coming down to throw you a line'), pulling ('The mechanic is pulling you in with a line'), tooFar (what to do when a
 * line cannot reach) }. -> '' (nothing to ask), or the words without a full stop.
 */
export function floatWords(state, words = {}) {
  if (!state) return '';
  if (state.line === DOCK_LINE.COMING) return (words.coming || 'A line is coming from the dock') + ': hold still';
  if (state.line === DOCK_LINE.DRAWING) return (words.pulling || 'A line from the dock is pulling you in') + ': hold still';
  if (state.line === DOCK_LINE.TOO_FAR) return words.tooFar || TOO_FAR_WORDS;
  const landing = state.landing;
  if (!landing || landing.ok || state.alongside) return '';
  return 'Lay a float against the dock' + (words.forWhom || '') + ': ' + Math.max(1, Math.round(landing.gapM)) + ' m to go';
}

/**
 * Is a line from the dock on its way or drawing the aircraft in (line: DOCK_LINE)? Then the people at the dock speak
 * first: the pilot is to hold still, whatever else there is to say.
 */
export function lineAtWork(line) {
  return line === DOCK_LINE.COMING || line === DOCK_LINE.DRAWING;
}

/** The scene's state for floatWords: { landing, alongside, line } read from a missions scene (any of them left out). */
export function sceneFloat(scene) {
  return {
    landing: scene.landing ? scene.landing() : null,
    alongside: scene.alongside ? scene.alongside() : false,
    line: scene.line ? scene.line() : DOCK_LINE.NONE,
  };
}
