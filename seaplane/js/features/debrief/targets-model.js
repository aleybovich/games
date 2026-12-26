// "At impact": what the aircraft was doing, each figure next to what it should have been for that situation and
// marked ok, marginal or bad. The targets are the debrief's own limits (config.js: the flight log's landing grade,
// the physics, Landing school), scaled with the mass where the physics scales them (speeds-model.js).
//   a row: { id, label, value, target, status }   status: 'ok' | 'marginal' | 'bad' | 'info' (not judged)
// Pure: no DOM, no BABYLON, no sim.
import {
  BANK_SAFE_DEG,
  BANK_SPIRAL_WORST_DEG,
  BANK_WORST_DEG,
  BEST_GLIDE_KT,
  CLEARANCE_LOOKBACK_S,
  DESCENT_NOTABLE_FPM,
  DIVE_PITCH_DEG,
  DRIFT_SAFE_KT,
  DRIFT_WORST_KT,
  FLIGHT_SINK_SAFE_FPM,
  GROUNDING_SPEED_KT,
  COLLISION_WORST_KT,
  LANDING_FLAPS,
  LEVEL_FPM,
  LOW_TURN_BANK_DEG,
  MARGINAL_SEVERITY,
  MAX_LEVEL_SPEED_KT,
  MAX_TAKEOFF_MASS_KG,
  NOSE_HIGH_DEG,
  NOSE_HIGH_WORST_DEG,
  OVERSPEED_WORST_KT,
  PITCH_DIG_IN_DEG,
  PITCH_FLARE_DEG,
  PITCH_HIGH_WORST_DEG,
  PITCH_SAFE_MAX_DEG,
  PITCH_SAFE_MIN_DEG,
  POWER_FLARE_SHARE,
  POWER_HIGH_SHARE,
  SINK_BREAK_FPM,
  SINK_HARD_FPM,
  SINK_SAFE_FPM,
  SLOW_POWER_SHARE,
  SPEED_WORST_KT,
  STALL_RECOVERY_FT,
  STEEP_APPROACH_FPM,
  STEEP_BANK_DEG,
  TAILWIND_NOTABLE_KT,
  TAILWIND_WORST_KT,
  TERRAIN_CLEARANCE_FT,
} from './config.js';
import { severity } from './findings-model.js';
import {
  formatBankShort,
  formatFeet,
  formatFlaps,
  formatFpm,
  formatNose,
  formatPercent,
  formatWhole,
} from './format-model.js';
import { phaseOf } from './situation-model.js';
import { minFlyingSpeedKt, stallSpeedKt, touchdownBandKt, touchdownLimitKt } from './speeds-model.js';

export const STATUSES = ['ok', 'marginal', 'bad', 'info'];

function row(id, label, value, target, status) {
  return { id, label, value, target, status };
}

/** The status for a severity (findings-model.js): 0 ok, under MARGINAL_SEVERITY marginal, beyond that bad. */
export function statusOf(weight) {
  if (!(weight > 0)) return 'ok';
  return weight < MARGINAL_SEVERITY ? 'marginal' : 'bad';
}

/** The worse of two statuses ('info' counts as ok). */
function worse(a, b) {
  const rank = { info: 0, ok: 0, marginal: 1, bad: 2 };
  return rank[b] > rank[a] ? b : a;
}

/** "1,150 ft/min" down, "climbing 500 ft/min", or "level" for a climb too small to tell. */
function sinkValue(sinkFpm) {
  if (sinkFpm <= -LEVEL_FPM) return 'climbing ' + formatFpm(-sinkFpm) + ' ft/min';
  if (sinkFpm < 0) return 'level';
  return formatFpm(sinkFpm) + ' ft/min';
}

/* ---- touchdown on the water ---- */

function touchdownSpeedRow(facts) {
  const band = touchdownBandKt(facts.massKg);
  const limit = touchdownLimitKt(facts.massKg);
  const speed = Math.round(facts.speedKt); // judged as shown
  let status = statusOf(severity(speed, limit, Math.max(SPEED_WORST_KT, limit + 1)));
  if (speed < Math.round(stallSpeedKt(facts.flaps, facts.massKg))) status = worse(status, 'marginal');
  return row('speed', 'Airspeed', formatWhole(facts.speedKt) + ' kt', band.low + '–' + band.high + ' kt, flaps 30', status);
}

function touchdownSinkRow(facts) {
  let status = 'ok';
  if (facts.sinkFpm > SINK_HARD_FPM) status = 'bad';
  else if (facts.sinkFpm > SINK_SAFE_FPM) status = 'marginal';
  return row('sink', 'Sink', sinkValue(facts.sinkFpm), 'under ' + SINK_SAFE_FPM, status);
}

function touchdownNoseRow(facts) {
  const low = severity(PITCH_SAFE_MIN_DEG - facts.pitchDeg, 0, PITCH_SAFE_MIN_DEG - PITCH_DIG_IN_DEG);
  const high = severity(facts.pitchDeg, PITCH_SAFE_MAX_DEG, PITCH_HIGH_WORST_DEG);
  return row('nose', 'Nose', formatNose(facts.pitchDeg),
    PITCH_FLARE_DEG + '° up (' + PITCH_SAFE_MIN_DEG + '–' + PITCH_SAFE_MAX_DEG + '°)', statusOf(Math.max(low, high)));
}

function touchdownBankRow(facts) {
  return row('bank', 'Bank', formatBankShort(facts.bankDeg), 'level, under ' + BANK_SAFE_DEG + '°',
    statusOf(severity(Math.abs(facts.bankDeg), BANK_SAFE_DEG, BANK_WORST_DEG)));
}

function driftRow(facts) {
  const drift = Math.abs(facts.driftKt);
  const side = facts.driftKt < 0 ? ' left' : ' right';
  return row('drift', 'Drift', Math.round(drift) === 0 ? 'none' : formatWhole(drift) + ' kt' + side,
    'under ' + DRIFT_SAFE_KT + ' kt', statusOf(severity(drift, DRIFT_SAFE_KT, DRIFT_WORST_KT)));
}

function landingFlapsRow(facts) {
  const notch = Math.round(facts.flaps);
  const status = notch >= LANDING_FLAPS ? 'ok' : notch === LANDING_FLAPS - 1 ? 'marginal' : 'bad';
  return row('flaps', 'Flaps', formatFlaps(notch).replace('flaps ', ''), '30', status);
}

function flarePowerRow(facts) {
  let status = 'ok';
  if (facts.throttle > POWER_HIGH_SHARE) status = 'bad';
  else if (facts.throttle > POWER_FLARE_SHARE) status = 'marginal';
  return row('power', 'Power', formatPercent(facts.throttle), 'idle in the flare', status);
}

/* ---- in the air ---- */

function airSpeedTarget(facts, situation, slowest) {
  if (situation === 'deadstick') return 'glide at ' + BEST_GLIDE_KT + ' kt';
  if (situation === 'dive') return 'under ' + MAX_LEVEL_SPEED_KT + ' kt';
  return slowest + ' kt or more';
}

/** An airspeed in flight against the slowest safe speed for the flaps and mass and the fastest level speed. */
function airSpeedStatus(speedKt, facts) {
  const speed = Math.round(speedKt); // judged as shown
  const slowest = minFlyingSpeedKt(facts.flaps, facts.massKg);
  const stall = stallSpeedKt(facts.flaps, facts.massKg);
  if (speed < slowest) return statusOf(severity(slowest - speed, 0, 2 * Math.max(1, slowest - stall)));
  if (speed > MAX_LEVEL_SPEED_KT) return statusOf(severity(speed, MAX_LEVEL_SPEED_KT, MAX_LEVEL_SPEED_KT + OVERSPEED_WORST_KT));
  return 'ok';
}

function airSpeedRow(facts, situation) {
  const slowest = minFlyingSpeedKt(facts.flaps, facts.massKg);
  return row('speed', 'Airspeed', formatWhole(facts.speedKt) + ' kt', airSpeedTarget(facts, situation, slowest),
    airSpeedStatus(facts.speedKt, facts));
}

/** After a stall: the lowest airspeed before it, which the impact speed (picked up in the fall) hides. */
function lowestSpeedRow(facts, situation) {
  if (situation !== 'stall' || facts.minSpeedKt == null) return null;
  const slowest = minFlyingSpeedKt(facts.flaps, facts.massKg);
  return row('lowest', 'Lowest speed', formatWhole(facts.minSpeedKt) + ' kt', slowest + ' kt or more',
    airSpeedStatus(facts.minSpeedKt, facts));
}

function airSinkRow(facts, situation) {
  if (situation === 'terrain') {
    let status = 'ok';
    if (facts.sinkFpm > SINK_BREAK_FPM) status = 'bad';
    else if (facts.sinkFpm > DESCENT_NOTABLE_FPM) status = 'marginal';
    return row('sink', 'Sink', sinkValue(facts.sinkFpm), 'level or climbing', status);
  }
  let status = 'ok';
  if (facts.sinkFpm > STEEP_APPROACH_FPM) status = 'bad';
  else if (facts.sinkFpm > FLIGHT_SINK_SAFE_FPM) status = 'marginal';
  return row('sink', 'Sink', sinkValue(facts.sinkFpm), 'under ' + FLIGHT_SINK_SAFE_FPM, status);
}

function airNoseRow(facts) {
  const lowest = DIVE_PITCH_DEG / 2;
  const down = severity(lowest - facts.pitchDeg, 0, lowest - DIVE_PITCH_DEG);
  const up = severity(facts.pitchDeg, NOSE_HIGH_DEG, NOSE_HIGH_WORST_DEG);
  return row('nose', 'Nose', formatNose(facts.pitchDeg), '−' + Math.abs(lowest) + ' to +' + NOSE_HIGH_DEG + '°',
    statusOf(Math.max(down, up)));
}

/** Bank: 30° at most low down (near the ground, or a crash into it), 45° higher up. */
function airBankRow(facts, situation) {
  const low = situation === 'terrain' || situation === 'deadstick' || (facts.clearanceFt != null && facts.clearanceFt < TERRAIN_CLEARANCE_FT);
  const limit = low ? LOW_TURN_BANK_DEG : STEEP_BANK_DEG;
  const bank = Math.abs(facts.bankDeg);
  return row('bank', 'Bank', formatBankShort(facts.bankDeg), 'under ' + limit + '°',
    statusOf(severity(bank, limit, BANK_SPIRAL_WORST_DEG)));
}

function clearanceTarget(situation) {
  return situation === 'stall' ? STALL_RECOVERY_FT : TERRAIN_CLEARANCE_FT;
}

/** Height above the ground or water a few seconds before the impact; null when the record is too short. */
function clearanceRow(facts, situation) {
  if (facts.clearanceFt == null) return null;
  const target = clearanceTarget(situation);
  const judged = situation === 'terrain' || situation === 'stall' || situation === 'flight';
  const status = judged ? statusOf(severity(target - facts.clearanceFt, 0, target)) : 'info';
  return row('height', 'Height −' + CLEARANCE_LOOKBACK_S + ' s', formatFeet(Math.max(0, facts.clearanceFt)) + ' ft',
    target + ' ft or more', status);
}

function airFlapsRow(facts, situation) {
  const target = situation === 'deadstick' ? 'up to glide' : situation === 'stall' ? '15 or 30' : '';
  return row('flaps', 'Flaps', formatFlaps(facts.flaps).replace('flaps ', ''), target, 'info');
}

function airPowerRow(facts, situation) {
  if (situation === 'stall') {
    const slow = facts.slowThrottle != null ? facts.slowThrottle : facts.throttle;
    return row('power', 'Power', formatPercent(facts.throttle), 'full to recover', slow < SLOW_POWER_SHARE ? 'bad' : 'ok');
  }
  if (situation === 'dive') {
    let status = 'ok';
    if (facts.throttle > POWER_HIGH_SHARE) status = 'bad';
    else if (facts.throttle > POWER_FLARE_SHARE) status = 'marginal';
    return row('power', 'Power', formatPercent(facts.throttle), 'idle in a dive', status);
  }
  if (situation === 'terrain' && facts.groundRiseM > 0) {
    return row('power', 'Power', formatPercent(facts.throttle), 'full to climb', 'info');
  }
  return row('power', 'Power', formatPercent(facts.throttle), '', 'info');
}

/* ---- on the water ---- */

function waterSpeedRow(facts) {
  return row('speed', 'Speed', formatWhole(facts.groundSpeedKt) + ' kt', 'under ' + GROUNDING_SPEED_KT + ' kt near shore or boats',
    statusOf(severity(facts.groundSpeedKt, GROUNDING_SPEED_KT, COLLISION_WORST_KT)));
}

function waterPowerRow(facts) {
  return row('power', 'Power', formatPercent(facts.throttle), 'idle to taxi in', 'info');
}

/* ---- context: wind, mass, engine ---- */

function windValue(facts) {
  if (!(facts.wind.speedKt >= 1)) return 'calm';
  const along = Math.round(Math.abs(facts.headwindKt));
  if (along === 0) return 'across';
  return along + ' kt ' + (facts.headwindKt < 0 ? 'tailwind' : 'headwind');
}

/** Head- or tailwind, when the wind is on. A tailwind on landing is judged; elsewhere it is context. */
function windRow(facts, phase) {
  if (!facts.wind) return null;
  const tailwind = -facts.headwindKt;
  let status = 'info';
  if (phase === 'touchdown') {
    status = tailwind < TAILWIND_NOTABLE_KT ? 'ok' : statusOf(Math.max(0.01, severity(tailwind, 0, TAILWIND_WORST_KT)));
  }
  return row('wind', 'Wind', windValue(facts), phase === 'touchdown' ? 'into the wind' : '', status);
}

function massRow(facts) {
  const limit = facts.maxTakeoffMassKg || MAX_TAKEOFF_MASS_KG;
  if (!(facts.massKg > 0)) return null;
  return row('mass', 'Mass', formatWhole(facts.massKg) + ' kg', 'at most ' + formatWhole(limit), facts.massKg > limit ? 'bad' : 'ok');
}

function engineRow(facts) {
  if (facts.engineOn) return null;
  return row('engine', 'Engine', facts.engineReason === 'fuel' ? 'out of fuel' : 'off', '', 'info');
}

/* ---- the panel ---- */

function touchdownRows(facts) {
  return [touchdownSpeedRow(facts), touchdownSinkRow(facts), touchdownNoseRow(facts), touchdownBankRow(facts),
    driftRow(facts), landingFlapsRow(facts), flarePowerRow(facts)];
}

function airRows(facts, situation) {
  return [lowestSpeedRow(facts, situation), airSpeedRow(facts, situation), airSinkRow(facts, situation), airNoseRow(facts), airBankRow(facts, situation),
    clearanceRow(facts, situation), airFlapsRow(facts, situation), airPowerRow(facts, situation)];
}

function waterRows(facts) {
  return [waterSpeedRow(facts), waterPowerRow(facts)];
}

/** The "At impact" rows for the facts of a crash in a situation (situation-model.js), always some. */
export function impactRows(facts, situation) {
  const phase = phaseOf(facts, situation);
  let rows;
  if (phase === 'touchdown') rows = touchdownRows(facts);
  else if (phase === 'water') rows = waterRows(facts);
  else rows = airRows(facts, situation);
  return rows.concat([windRow(facts, phase), engineRow(facts), massRow(facts)]).filter(Boolean);
}
