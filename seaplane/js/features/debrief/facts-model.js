// What the record of the last seconds says about a crash: the moment of impact plus a few figures from the
// seconds before it (stall warnings, the steepest bank, the final approach, the ground below).
// Pure: no DOM, no BABYLON, no sim. Samples are those of record-model.js.
import {
  APPROACH_FROM_S,
  APPROACH_MIN_SAMPLES,
  APPROACH_TO_S,
  BANK_LOOKBACK_S,
  CLEARANCE_LOOKBACK_S,
  DESCENT_LOOKBACK_S,
  RECORD_EVERY_S,
  STALL_LOOKBACK_S,
  TERRAIN_LOOKBACK_S,
} from './config.js';
import { stallSpeedKt } from './speeds-model.js';

export { stallSpeedKt };

/** How the core's (and features') crash reasons read, first match wins. Anything else is 'unknown'. */
const REASON_KINDS = [
  { hint: 'hard landing', kind: 'hard-landing' },
  { hint: 'dug in', kind: 'nose-down' },
  { hint: 'nose-down touchdown', kind: 'nose-down' },
  { hint: 'propeller struck the water', kind: 'nose-water' },
  { hint: 'nosed into the water', kind: 'nose-water' },
  { hint: 'wingtip caught the water', kind: 'wingtip-water' },
  { hint: 'ran aground', kind: 'aground' },
  { hint: 'struck the bottom', kind: 'bottom' },
  { hint: 'wingtip hit the terrain', kind: 'wingtip-terrain' },
  { hint: 'wingtip hit a tree', kind: 'wingtip-terrain' },
  { hint: 'hit a tree', kind: 'terrain' },
  { hint: 'struck the dock', kind: 'dock' },
  // the rest of what stands still and is solid (js/core/landmark-view.js, js/core/cabin-view.js); an anchored
  // fishing boat ("Struck the fishing boat") reads as a boat, below
  ...['the lighthouse', 'rocks', 'ice', 'the wreck', 'the cannery', 'a building', 'the logging camp', 'the research station']
    .map(what => ({ hint: 'struck ' + what, kind: 'obstacle' })),
  { hint: 'terrain', kind: 'terrain' },
  { hint: 'fishing boat', kind: 'boat' },
  { hint: 'boat', kind: 'boat' },
  { hint: 'ferry', kind: 'ferry' },
  { hint: 'whale', kind: 'whale' },
];

/** The kind of crash a reason names: 'hard-landing', 'nose-down', ..., or 'unknown'. */
export function crashKind(reason) {
  const text = String(reason || '').toLowerCase();
  const match = REASON_KINDS.find(entry => text.indexOf(entry.hint) >= 0);
  return match ? match.kind : 'unknown';
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** The samples from `fromS` to `toS` seconds before the impact at impactT (the impact sample included when toS is 0). */
function within(series, impactT, fromS, toS) {
  const first = impactT - fromS - 1e-6;
  const last = impactT - toS + 1e-6;
  return series.filter(sample => sample.t >= first && sample.t <= last);
}

function airborne(samples) {
  return samples.filter(sample => !sample.onWater);
}

function mean(samples, read) {
  if (!samples.length) return null;
  let sum = 0;
  for (const sample of samples) sum += read(sample);
  return sum / samples.length;
}

function lowest(samples, read) {
  let best = null;
  for (const sample of samples) {
    if (!best || read(sample) < read(best)) best = sample;
  }
  return best;
}

function nearestTo(samples, timeS) {
  return lowest(samples, sample => Math.abs(sample.t - timeS));
}

/** Stall warnings in the seconds before the impact, while flying: seconds of warning, the slowest moment, the first warning. */
function stallFigures(series, impactT) {
  const flying = airborne(within(series, impactT, STALL_LOOKBACK_S, 0));
  const warned = flying.filter(sample => sample.stall);
  const slowest = lowest(flying, sample => sample.iasKt);
  return {
    stallWarningS: warned.length * RECORD_EVERY_S,
    firstStallAglFt: warned.length ? warned[0].aglFt : null,
    minSpeedKt: slowest ? slowest.iasKt : null,
    slowThrottle: slowest ? slowest.throttle : null,
    stallSpeedKt: slowest ? stallSpeedKt(slowest.flaps, slowest.massKg) : null,
  };
}

/** The steepest bank (signed) while flying in the seconds before the impact. */
function steepestBankDeg(series, impactT) {
  const flying = airborne(within(series, impactT, BANK_LOOKBACK_S, 0));
  let steepest = 0;
  for (const sample of flying) {
    if (Math.abs(sample.bankDeg) > Math.abs(steepest)) steepest = sample.bankDeg;
  }
  return steepest;
}

/** The final approach (flare left out): mean sink and airspeed, the flaps at its end. null when too short. */
function approachFigures(series, impactT) {
  const flying = airborne(within(series, impactT, APPROACH_FROM_S, APPROACH_TO_S));
  if (flying.length < APPROACH_MIN_SAMPLES) return { approachSinkFpm: null, approachSpeedKt: null, approachFlaps: null };
  return {
    approachSinkFpm: mean(flying, sample => -sample.vsFpm),
    approachSpeedKt: mean(flying, sample => sample.iasKt),
    approachFlaps: flying[flying.length - 1].flaps,
  };
}

/** For flying into the ground: descent just before, how far the ground rose and the aircraft climbed, the clearance. */
function terrainFigures(series, impact) {
  const recent = within(series, impact.t, TERRAIN_LOOKBACK_S, 0);
  const lowGround = lowest(recent, sample => sample.groundM);
  const earliest = recent.length ? recent[0] : impact;
  const descent = mean(airborne(within(series, impact.t, DESCENT_LOOKBACK_S, 0)), sample => -sample.vsFpm);
  const before = nearestTo(within(series, impact.t, CLEARANCE_LOOKBACK_S + 1, CLEARANCE_LOOKBACK_S - 1), impact.t - CLEARANCE_LOOKBACK_S);
  return {
    descentFpm: descent,
    groundRiseM: lowGround ? Math.max(0, impact.groundM - lowGround.groundM) : 0,
    climbM: impact.altM - earliest.altM,
    clearanceFt: before ? before.aglFt : null,
    recordedS: impact.t - (series.length ? series[0].t : impact.t),
  };
}

/** The moment of impact, in the units of the debrief. */
function impactFigures(impact) {
  return {
    speedKt: finiteOr(impact.iasKt, 0),
    groundSpeedKt: finiteOr(impact.gsKt, 0),
    sinkFpm: -finiteOr(impact.vsFpm, 0),
    pitchDeg: finiteOr(impact.pitchDeg, 0),
    bankDeg: finiteOr(impact.bankDeg, 0),
    flaps: finiteOr(impact.flaps, 0),
    throttle: finiteOr(impact.throttle, 0),
    onWater: !!impact.onWater,
    aglFt: finiteOr(impact.aglFt, 0),
    massKg: finiteOr(impact.massKg, 0),
    engineOn: impact.engineOn !== false,
    headwindKt: finiteOr(impact.headwindKt, 0),
    driftKt: finiteOr(impact.driftKt, 0),
  };
}

/** The samples up to the impact, oldest first, the impact last (newer samples are left out). */
export function seriesUpTo(history, impact) {
  return (history || []).filter(sample => sample.t <= impact.t + 1e-6).concat([impact]);
}

/** What the pilot had set and was told: the wind (null when off), the trim setting, whether a rewind is on offer. */
function settingsFigures(extra) {
  const wind = extra.wind;
  return {
    wind: wind && Number.isFinite(wind.speedKt)
      ? { speedKt: wind.speedKt, fromDeg: finiteOr(wind.fromDeg, 0) }
      : null,
    trimMode: extra.trimMode === 'manual' ? 'manual' : 'auto',
    canRewind: extra.canRewind !== false,
  };
}

/**
 * Everything the analysis looks at.
 *   reason      the crash reason
 *   history     samples before the crash, oldest first (any length, also none)
 *   impact      a sample taken at the crash
 *   context     { touchdown: the crash came with a touchdown, engineReason, maxTakeoffMassKg,
 *                 wind: { speedKt, fromDeg } or null (Wind off), trimMode 'auto' | 'manual', canRewind } (all optional)
 */
export function crashFacts(reason, history, impact, context) {
  const extra = context || {};
  const series = seriesUpTo(history, impact);
  return Object.assign(
    { reason: String(reason || ''), kind: crashKind(reason), touchdown: !!extra.touchdown },
    impactFigures(impact),
    stallFigures(series, impact.t),
    { maxBankDeg: steepestBankDeg(series, impact.t) },
    approachFigures(series, impact.t),
    terrainFigures(series, impact),
    { engineReason: extra.engineReason || null, maxTakeoffMassKg: finiteOr(extra.maxTakeoffMassKg, null) },
    settingsFigures(extra),
  );
}
