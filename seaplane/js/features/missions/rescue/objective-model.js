// Search and rescue: what the objective panel says at each step, in words. Pure.
import { RESCUE } from '../config.js';
import { formatTime } from '../shared/format.js';
import { describeTip, shortTip } from './tip-model.js';

export const TITLE = 'Search and rescue';

/** The steps of the mission, in order. */
export const STEP = Object.freeze({
  SEARCH: 'search',
  BOARDING: 'boarding',
  DELIVER: 'deliver',
  ASHORE: 'ashore',
});

/** " 2:10 left." once the search is nearly called off, else ''. */
export function timeLeftWords(timeS, cfg = RESCUE) {
  const left = cfg.TIME_LIMIT_S - timeS;
  return left <= cfg.TIME_WARNING_S ? ' ' + formatTime(left) + ' left.' : '';
}

function whoWords(kind) {
  return kind === 'boat' ? 'the skiff' : 'the camp';
}

function signalWords(kind) {
  return kind === 'boat' ? 'a skiff and its flare' : 'smoke';
}

function tipStep(state, out) {
  out.title = TITLE + ' · the tip';
  out.text = describeTip(state.tip) + (state.exact ? ' Take off and follow the marker.' : ' Take off for the search area.');
}

function flyOutStep(state, out) {
  const left = timeLeftWords(state.timeS);
  if (state.exact) {
    out.title = TITLE + ' · fly out';
    out.text = 'Follow the marker to ' + whoWords(state.tip.kind) + ', ' + shortTip(state.tip) + '.' + left;
    return;
  }
  out.title = TITLE + ' · search';
  out.text = 'Look for ' + signalWords(state.tip.kind) + ' in the search area: ' + shortTip(state.tip) + '.' + left;
}

/** Stopped too far off for them to come out, the pilot is asked closer: people swim, a skiff is rowed. */
function closerWords(kind) {
  return kind === 'boat' ? 'Closer: taxi right up to the skiff and stop.' : 'Closer: taxi in toward the beach and stop.';
}

function pickUpWords(state) {
  if (!state.onWater) return 'In sight! Land on the water near them.';
  if (state.stoppedShort) return closerWords(state.tip.kind);
  return state.nearPickup ? 'Taxi slowly up to them and stop.' : 'Taxi to them and stop alongside.';
}

function pickUpStep(state, out) {
  out.title = TITLE + ' · pick up';
  out.text = pickUpWords(state) + timeLeftWords(state.timeS);
}

function searchStep(state, out) {
  if (state.found) pickUpStep(state, out);
  else if (state.tookOff) flyOutStep(state, out);
  else tipStep(state, out);
}

/** What the skiff's crew is doing, and what the pilot can do about it (people-model.js BOARDING). */
const SKIFF_WORDS = Object.freeze({
  coming: 'Engine stopped: they row over with a line for your float.',
  tooFast: 'Too fast for the skiff: let her lose her way, they cannot get a line across.',
  line: 'Line fast: they haul the skiff alongside your float.',
  climbing: 'Skiff alongside: they step onto the float and climb in.',
});

function boardingStep(state, out) {
  out.title = TITLE + ' · pick up';
  if (state.tip.kind !== 'boat') out.text = 'Hold still: they swim out and are coming aboard.';
  else out.text = SKIFF_WORDS[state.boarding] || SKIFF_WORDS.coming;
}

function deliverStep(state, out) {
  out.title = TITLE + ' · to the pier';
  if (!state.onWater) out.text = state.nearPier ? 'Land on the water in front of the pier.' : 'All aboard. Fly them to the pier.';
  else if (state.nearPier) out.text = 'Taxi slowly alongside the pier and stop with a float against it.';
  else out.text = state.flownSincePickup ? 'Taxi to the pier and stop alongside.' : 'All aboard! Take off for the pier.';
}

function ashoreStep(state, out) {
  if (state.gapM !== null) {
    out.title = TITLE + ' · to the pier';
    out.text = 'Come alongside: lay a float against the pier, ' + Math.max(1, Math.round(state.gapM)) + ' m to go.';
    return;
  }
  out.title = TITLE + ' · safe';
  out.text = state.ashore ? 'Safe ashore. They wave their thanks.' : 'Hold still: they step out onto the pier.';
}

const STEPS = Object.freeze({
  [STEP.SEARCH]: searchStep,
  [STEP.BOARDING]: boardingStep,
  [STEP.DELIVER]: deliverStep,
  [STEP.ASHORE]: ashoreStep,
});

/**
 * Writes the objective into out { title, text } and returns it. state: { step, tip (tip-model.js), exact (the
 * marker is on the party), found (in sight, or the marker has snapped onto them), tookOff, onWater, nearPickup,
 * stoppedShort (at rest near them, but too far off for them to come out), boarding (how the boarding stands:
 * people-model.js BOARDING), nearPier, flownSincePickup, gapM (at the
 * pier: metres between the nearest float and the deck while nobody can step out, else null), ashore (they all stand
 * on the pier), timeS }.
 */
export function writeObjective(state, out) {
  STEPS[state.step](state, out);
  return out;
}
