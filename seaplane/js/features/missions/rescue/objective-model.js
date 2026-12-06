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

function pickUpStep(state, out) {
  out.title = TITLE + ' · pick up';
  const text = !state.onWater
    ? 'In sight! Land on the water near them.'
    : state.nearPickup ? 'Taxi slowly up to them and stop.' : 'Taxi to them and stop alongside.';
  out.text = text + timeLeftWords(state.timeS);
}

function searchStep(state, out) {
  if (state.found) pickUpStep(state, out);
  else if (state.tookOff) flyOutStep(state, out);
  else tipStep(state, out);
}

function boardingStep(state, out) {
  out.title = TITLE + ' · pick up';
  out.text = 'Hold still: they are coming aboard.';
}

function deliverStep(state, out) {
  out.title = TITLE + ' · to the pier';
  if (!state.onWater) out.text = state.nearPier ? 'Land on the water in front of the pier.' : 'All aboard. Fly them to the pier.';
  else if (state.nearPier) out.text = 'Taxi slowly alongside the pier and stop.';
  else out.text = state.flownSincePickup ? 'Taxi to the pier and stop alongside.' : 'All aboard! Take off for the pier.';
}

function ashoreStep(state, out) {
  out.title = TITLE + ' · safe';
  out.text = 'Safe ashore. They wave their thanks.';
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
 * nearPier, flownSincePickup, timeS }.
 */
export function writeObjective(state, out) {
  STEPS[state.step](state, out);
  return out;
}
