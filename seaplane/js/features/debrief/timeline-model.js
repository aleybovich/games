// "What happened": three or four key moments of the last seconds before the impact, picked from the record
// (sampled at 4 Hz): where the window starts, the biggest change, the flare or level-off, and the impact.
//   a moment: { id, atS, when, text }   atS: seconds before the impact (0 for the impact itself)
//   e.g. { id: 'change', atS: 6, when: '−6 s', text: 'dived: 105 kt, sink 1,800 ft/min, 300 ft up' }
// Pure: no DOM, no BABYLON, no sim. Samples are those of record-model.js, oldest first, the impact last.
import {
  CHANGE_BANK_DEG,
  CHANGE_POWER_SHARE,
  CHANGE_SINK_FPM,
  CHANGE_SPEED_KT,
  DIVE_PITCH_DEG,
  FLARE_LOOKBACK_S,
  FLARE_SINK_DROP_FPM,
  GROUND_RISE_NOTABLE_M,
  LEVEL_FPM,
  TIMELINE_BANK_DEG,
  TIMELINE_MIN_GAP_S,
  TIMELINE_SPAN_S,
} from './config.js';
import {
  formatBankShort,
  formatBefore,
  formatFeet,
  formatFlaps,
  formatNose,
  formatPercent,
  formatVertical,
  formatWhole,
} from './format-model.js';

/** How much each kind of change weighs against the others when picking the biggest. */
const CHANGE_RANK = { ground: 1.6, flaps: 0.8, power: 0.6 };
/** The dive or sink is shown in the middle of the stretch where the sink was at least this share of its deepest. */
const SINK_PEAK_SHARE = 0.8;
/** Rising ground is shown from where it had risen this share of a notable rise. */
const GROUND_RISE_SHOWN_SHARE = 1 / 3;
/** The order in which moments are kept when two fall too close together. */
const KEEP_ORDER = ['impact', 'change', 'flare', 'start', 'next'];
/** At most this many moments; a second change fills in only when fewer would be shown. */
const MAX_MOMENTS = 4;
const MIN_MOMENTS = 3;

function sinkOf(sample) {
  return -sample.vsFpm;
}

/** The samples in the window before the impact (the impact is the last sample). */
export function timelineWindow(series) {
  if (!series.length) return [];
  const impactT = series[series.length - 1].t;
  return series.filter(sample => sample.t >= impactT - TIMELINE_SPAN_S - 1e-6);
}

function extreme(samples, read, sign) {
  let best = null;
  for (const sample of samples) {
    if (!best || sign * read(sample) > sign * read(best)) best = sample;
  }
  return best;
}

function candidate(kind, sample, score, event) {
  return { kind, sample, score, event };
}

/* ---- the changes worth a moment of their own ---- */

function stallChange(middle) {
  const first = middle.find(sample => sample.stall && !sample.onWater);
  return first ? candidate('stall', first, Infinity, 'stall warning') : null;
}

/** What a growing sink was: a dive (faster, or nose down and not slower), the nose dropping, or just more sink. */
function sinkWords(shown, start) {
  const gained = shown.iasKt - start.iasKt;
  if (gained >= CHANGE_SPEED_KT) return 'dived';
  if (shown.pitchDeg <= DIVE_PITCH_DEG / 2) return gained >= 0 ? 'dived' : 'nose dropped';
  return 'sink built up';
}

/** The middle of the stretch where the sink was near its deepest: a moment that shows the dive, not its start. */
function midPeak(samples, deepest) {
  const near = samples.filter(sample => sinkOf(sample) >= SINK_PEAK_SHARE * sinkOf(deepest));
  return near[Math.floor((near.length - 1) / 2)] || deepest;
}

function sinkChange(middle, start) {
  const deepest = extreme(middle, sinkOf, 1);
  const grew = deepest ? sinkOf(deepest) - sinkOf(start) : 0;
  if (!(grew >= CHANGE_SINK_FPM)) return null;
  const shown = midPeak(middle, deepest);
  return candidate('sink', shown, grew / CHANGE_SINK_FPM, sinkWords(shown, start));
}

function speedChange(middle, start) {
  const slowest = extreme(middle, sample => sample.iasKt, -1);
  const fastest = extreme(middle, sample => sample.iasKt, 1);
  const lost = slowest ? start.iasKt - slowest.iasKt : 0;
  const gained = fastest ? fastest.iasKt - start.iasKt : 0;
  if (lost >= CHANGE_SPEED_KT && lost >= gained) return candidate('slow', slowest, lost / CHANGE_SPEED_KT, 'slowed');
  if (gained >= CHANGE_SPEED_KT) return candidate('fast', fastest, gained / CHANGE_SPEED_KT, 'sped up');
  return null;
}

function bankChange(middle, start) {
  const steepest = extreme(middle, sample => Math.abs(sample.bankDeg), 1);
  const grew = steepest ? Math.abs(steepest.bankDeg) - Math.abs(start.bankDeg) : 0;
  return grew >= CHANGE_BANK_DEG ? candidate('bank', steepest, grew / CHANGE_BANK_DEG, 'banked') : null;
}

function powerChange(middle, start) {
  const furthest = extreme(middle, sample => Math.abs(sample.throttle - start.throttle), 1);
  const moved = furthest ? furthest.throttle - start.throttle : 0;
  if (!(Math.abs(moved) >= CHANGE_POWER_SHARE)) return null;
  const event = furthest.throttle < 0.05 ? 'power to idle' : 'power ' + (moved > 0 ? 'up' : 'back') + ' to ' + formatPercent(furthest.throttle);
  return candidate('power', furthest, CHANGE_RANK.power * Math.abs(moved) / CHANGE_POWER_SHARE, event);
}

function flapsChange(middle, start) {
  const moved = middle.find(sample => Math.round(sample.flaps) !== Math.round(start.flaps));
  return moved ? candidate('flaps', moved, CHANGE_RANK.flaps, formatFlaps(moved.flaps)) : null;
}

/** The ground came up under the aircraft: the moment it began to rise, or the last one shown when it rose late. */
function groundChange(middle, start, impact) {
  if (!(impact.groundM - start.groundM >= GROUND_RISE_NOTABLE_M) || !middle.length) return null;
  const rising = middle.find(sample => !sample.onWater && sample.groundM - start.groundM >= GROUND_RISE_SHOWN_SHARE * GROUND_RISE_NOTABLE_M);
  return candidate('ground', rising || middle[middle.length - 1], CHANGE_RANK.ground, 'ground rising below');
}

/** The changes between the start of the window and the impact, biggest first: [{ kind, sample, score, event }].
 *  A stall warning always comes first: it is what the rest follows from. */
export function changes(window) {
  if (window.length < 3) return [];
  const start = window[0];
  const impact = window[window.length - 1];
  // a change must stand clear of the impact, or the impact's own moment would hide it
  const middle = window.slice(1, -1).filter(sample => sample.t <= impact.t - TIMELINE_MIN_GAP_S + 1e-6);
  const found = [stallChange(middle), sinkChange(middle, start), speedChange(middle, start), bankChange(middle, start),
    powerChange(middle, start), flapsChange(middle, start), groundChange(middle, start, impact)].filter(Boolean);
  return found.sort((a, b) => b.score - a.score);
}

/** The biggest change, or null. */
export function biggestChange(window) {
  return changes(window)[0] || null;
}

/* ---- the flare or level-off ---- */

/** In the last seconds the sink came down markedly from its deepest: the flare (low) or a level-off. null when not. */
export function flareMoment(window) {
  const impact = window[window.length - 1];
  const recent = window.slice(0, -1).filter(sample => sample.t >= impact.t - FLARE_LOOKBACK_S - 1e-6 && !sample.onWater);
  const deepest = extreme(recent, sinkOf, 1);
  if (!deepest) return null;
  const after = recent.filter(sample => sample.t > deepest.t);
  const eased = extreme(after, sinkOf, -1);
  if (!eased || sinkOf(deepest) - sinkOf(eased) < FLARE_SINK_DROP_FPM) return null;
  const event = sinkOf(eased) < LEVEL_FPM ? 'levelled at ' : 'flared at ';
  return candidate('flare', eased, 0, event + formatFeet(eased.aglFt) + ' ft');
}

/* ---- wording ---- */

function airborneFigures(sample) {
  const parts = [formatWhole(sample.iasKt) + ' kt', formatFeet(sample.aglFt) + ' ft up', formatVertical(sample.vsFpm, LEVEL_FPM)];
  if (Math.abs(sample.bankDeg) >= TIMELINE_BANK_DEG) parts.push('bank ' + formatBankShort(sample.bankDeg));
  return parts;
}

function waterFigures(sample) {
  return [formatWhole(sample.gsKt) + ' kt on the water', 'power ' + formatPercent(sample.throttle)];
}

function startFigures(sample) {
  if (sample.onWater) return waterFigures(sample);
  return airborneFigures(sample).concat([formatFlaps(sample.flaps), 'power ' + formatPercent(sample.throttle)]);
}

function impactFigures(sample) {
  if (sample.onWater && Math.abs(sample.vsFpm) < LEVEL_FPM) return waterFigures(sample);
  const parts = [formatWhole(sample.iasKt) + ' kt', formatVertical(sample.vsFpm, LEVEL_FPM), 'nose ' + formatNose(sample.pitchDeg)];
  if (Math.abs(sample.bankDeg) >= TIMELINE_BANK_DEG) parts.push('bank ' + formatBankShort(sample.bankDeg));
  return parts;
}

function flareFigures(sample) {
  return [formatWhole(sample.iasKt) + ' kt', formatVertical(sample.vsFpm, LEVEL_FPM), 'nose ' + formatNose(sample.pitchDeg)];
}

function momentFigures(id, sample) {
  if (id === 'start') return startFigures(sample);
  if (id === 'impact') return impactFigures(sample);
  if (id === 'flare') return flareFigures(sample);
  return sample.onWater ? waterFigures(sample) : airborneFigures(sample);
}

function moment(id, sample, impactT, event) {
  const atS = Math.max(0, impactT - sample.t);
  const figures = momentFigures(id, sample).join(', ');
  return { id, atS, when: id === 'impact' ? 'impact' : formatBefore(atS), text: event ? event + ': ' + figures : figures };
}

/* ---- picking ---- */

function tooClose(kept, item) {
  return kept.some(other => Math.abs(other.sample.t - item.sample.t) < TIMELINE_MIN_GAP_S);
}

/** The next change that stands clear of the moments kept so far, or null. */
function nextChange(found, kept) {
  return found.find(item => !tooClose(kept, item)) || null;
}

/**
 * The key moments, oldest first: the start of the window, the biggest change, the flare or level-off, the impact;
 * the next biggest change when that leaves fewer than three. A moment too close to a more important one is left out.
 * series: samples oldest first, the impact last.
 */
export function keyMoments(series) {
  const window = timelineWindow(series || []);
  if (!window.length) return [];
  const impact = window[window.length - 1];
  const found = changes(window);
  const picks = {
    impact: candidate('impact', impact, 0, ''),
    change: found[0] || null,
    flare: window.length > 2 ? flareMoment(window) : null,
    start: window.length > 1 ? candidate('start', window[0], 0, '') : null,
  };
  const kept = [];
  for (const id of KEEP_ORDER) {
    if (kept.length >= MAX_MOMENTS) break;
    const item = id === 'next' ? (kept.length < MIN_MOMENTS ? nextChange(found, kept) : null) : picks[id];
    if (item && !tooClose(kept, item)) kept.push(Object.assign({ id: id === 'next' ? 'change' : id }, item));
  }
  kept.sort((a, b) => a.sample.t - b.sample.t);
  return kept.map(item => moment(item.id, item.sample, impact.t, item.event));
}
