// The things that can be wrong in the seconds before a crash, each measured against what is safe.
// A finding is { id, weight, text, safe, tip }: weight 0..2 says how far past the safe value it went
// (1: as bad as the flight log's worst), text is the measured value, safe what it should have been,
// tip one practical thing to do. Every function takes the facts (facts-model.js) and returns a
// finding or null when that thing was fine. Pure: no DOM, no THREE, no sim.
import {
  APPROACH_SINK_FPM,
  BANK_SAFE_DEG,
  BANK_SPIRAL_WORST_DEG,
  BANK_WORST_DEG,
  CLEARANCE_LOOKBACK_S,
  COLLISION_WORST_KT,
  DESCENT_NOTABLE_FPM,
  DIVE_WORST_FPM,
  GLIDE_SPEED_TEXT,
  GROUNDING_SPEED_KT,
  GROUND_RISE_NOTABLE_M,
  LANDING_FLAPS,
  LANDING_SPEED_KT,
  LOW_TURN_BANK_DEG,
  M_TO_FT,
  MAX_TAKEOFF_MASS_KG,
  PITCH_ADVICE,
  PITCH_DIG_IN_DEG,
  PITCH_SAFE_MIN_DEG,
  POWER_HIGH_SHARE,
  SLOW_POWER_SHARE,
  SINK_BREAK_FPM,
  SINK_SAFE_FPM,
  SPEED_SAFE_KT,
  SPEED_WORST_KT,
  STALL_ADVICE_KT,
  STALL_MIN_WARNING_S,
  STEEP_APPROACH_FPM,
  STEEP_BANK_DEG,
  TAILWIND_NOTABLE_KT,
  TAILWIND_WORST_KT,
  TERRAIN_CLEARANCE_FT,
  TERRAIN_LOOKBACK_S,
  WEIGHT,
} from './config.js';
import {
  formatBank,
  formatFeet,
  formatFlaps,
  formatFpm,
  formatPercent,
  formatPitch,
  formatSeconds,
  formatWhole,
} from './format-model.js';

/** How far value went past safe, as a share of the way to worst: 0 at safe, 1 at worst, at most WEIGHT.severityMax. */
export function severity(value, safe, worst) {
  const share = (value - safe) / (worst - safe);
  if (!(share > 0)) return 0; // also NaN
  return Math.min(share, WEIGHT.severityMax);
}

/** "Nose 6° down at the water", "Nose only 1° up at the water", "Nose level at the water". */
function noseAtWater(pitchDeg) {
  const degrees = Math.round(pitchDeg);
  if (degrees < 0) return 'Nose ' + -degrees + '° down at the water';
  if (degrees > 0) return 'Nose only ' + degrees + '° up at the water';
  return 'Nose level at the water';
}

function finding(id, weight, text, safe, tip) {
  return { id, weight, text, safe, tip };
}

/* ---- the touchdown ---- */

export function sinkFinding(facts) {
  if (!(facts.sinkFpm > SINK_SAFE_FPM)) return null;
  return finding('sink', severity(facts.sinkFpm, SINK_SAFE_FPM, SINK_BREAK_FPM),
    'Sink ' + formatFpm(facts.sinkFpm) + ' ft/min', 'keep it under ' + SINK_SAFE_FPM,
    'Start the flare earlier and keep a little power on.');
}

export function noseLowFinding(facts) {
  if (!(facts.pitchDeg < PITCH_SAFE_MIN_DEG)) return null;
  const tip = facts.pitchDeg < 0 ? 'Ease the stick back as the water comes up.' : 'Land on the heels of the floats.';
  return finding('nose', severity(PITCH_SAFE_MIN_DEG - facts.pitchDeg, 0, PITCH_SAFE_MIN_DEG - PITCH_DIG_IN_DEG),
    noseAtWater(facts.pitchDeg), 'flare to ' + PITCH_ADVICE, tip);
}

export function bankFinding(facts) {
  const bank = Math.abs(facts.bankDeg);
  if (!(bank > BANK_SAFE_DEG)) return null;
  return finding('bank', severity(bank, BANK_SAFE_DEG, BANK_WORST_DEG),
    'Bank ' + formatBank(facts.bankDeg) + ' at the water', 'wings level, under ' + BANK_SAFE_DEG + '°',
    'Level the wings before the floats touch.');
}

export function fastFinding(facts) {
  if (!(facts.speedKt > SPEED_SAFE_KT)) return null;
  return finding('fast', severity(facts.speedKt, SPEED_SAFE_KT, SPEED_WORST_KT),
    'Airspeed ' + formatWhole(facts.speedKt) + ' kt', 'land at about ' + LANDING_SPEED_KT,
    'Power back and slow down before final.');
}

export function steepApproachFinding(facts) {
  if (!(facts.approachSinkFpm > STEEP_APPROACH_FPM)) return null;
  return finding('steep', severity(facts.approachSinkFpm, APPROACH_SINK_FPM, 2 * STEEP_APPROACH_FPM - APPROACH_SINK_FPM),
    'Descending ' + formatFpm(facts.approachSinkFpm) + ' ft/min on final', 'about ' + APPROACH_SINK_FPM,
    'Start down earlier, on a shallower path.');
}

function landingFlaps(facts) {
  return facts.approachFlaps == null ? facts.flaps : Math.min(facts.approachFlaps, facts.flaps);
}

export function flapsFinding(facts) {
  const notch = landingFlaps(facts);
  if (!(notch < LANDING_FLAPS)) return null;
  return finding('flaps', notch === 0 ? WEIGHT.flapsUp : WEIGHT.flapsHalf,
    capitalise(formatFlaps(notch)) + ' to land', 'flaps 30',
    'Full flaps let you fly slower and sink less.');
}

export function powerFinding(facts) {
  if (!(facts.throttle > POWER_HIGH_SHARE)) return null;
  return finding('power', severity(facts.throttle, POWER_HIGH_SHARE / 2, 1),
    'Power ' + formatPercent(facts.throttle) + ' at the water', 'idle in the flare',
    'Close the throttle as you flare.');
}

export function tailwindFinding(facts) {
  const tailwind = -facts.headwindKt;
  if (!(tailwind >= TAILWIND_NOTABLE_KT)) return null;
  return finding('tailwind', severity(tailwind, 0, TAILWIND_WORST_KT),
    'Tailwind ' + formatWhole(tailwind) + ' kt', 'land into the wind',
    'Check the wind read-out and turn to face it.');
}

/* ---- in flight ---- */

export function hasStalled(facts) {
  return facts.stallWarningS >= STALL_MIN_WARNING_S;
}

export function stallFinding(facts) {
  if (!hasStalled(facts)) return null;
  const tip = 'At STALL: nose down and full power, then level off.';
  const stallKt = facts.stallSpeedKt;
  if (facts.minSpeedKt != null && stallKt != null && facts.minSpeedKt < stallKt + 3) {
    return finding('stall', 1, 'Airspeed fell to ' + formatWhole(facts.minSpeedKt) + ' kt',
      'stall is about ' + formatWhole(stallKt) + ' kt; keep ' + STALL_ADVICE_KT + ' or more', tip);
  }
  return finding('stall', 1, 'Stall warning for ' + formatSeconds(facts.stallWarningS),
    'keep ' + STALL_ADVICE_KT + ' kt or more and turn gently', tip);
}

/** Power left low while the airspeed ran down to the stall. */
export function slowPowerFinding(facts) {
  if (!(facts.slowThrottle != null && facts.slowThrottle < SLOW_POWER_SHARE && facts.minSpeedKt != null)) return null;
  return finding('slow-power', WEIGHT.slowPower,
    'Power ' + formatPercent(facts.slowThrottle) + ' at ' + formatWhole(facts.minSpeedKt) + ' kt', 'add power as the speed drops',
    'Nose sets the speed: lower it and add power.');
}

/** Power left on in a dive: the speed builds fast. */
export function divePowerFinding(facts) {
  if (!(facts.throttle > POWER_HIGH_SHARE)) return null;
  return finding('dive-power', severity(facts.throttle, POWER_HIGH_SHARE / 2, 1),
    'Power ' + formatPercent(facts.throttle) + ' in the dive, ' + formatWhole(facts.speedKt) + ' kt', 'power back when the nose is low',
    'Close the throttle, then ease out of the dive.');
}

export function steepBankFinding(facts) {
  const bank = Math.abs(facts.maxBankDeg);
  if (!(bank > STEEP_BANK_DEG)) return null;
  return finding('steep-bank', severity(bank, LOW_TURN_BANK_DEG, BANK_SPIRAL_WORST_DEG),
    'Bank ' + formatBank(facts.maxBankDeg), 'under ' + STEEP_BANK_DEG + '°, ' + LOW_TURN_BANK_DEG + '° low down',
    'Level the wings first, then raise the nose.');
}

export function diveFinding(facts) {
  return finding('dive', Math.max(0.5, severity(facts.sinkFpm, SINK_BREAK_FPM, DIVE_WORST_FPM)),
    'Sink ' + formatFpm(facts.sinkFpm) + ' ft/min, nose ' + formatPitch(facts.pitchDeg).replace('nose-', ''),
    'level off well above the water', 'Ease the nose up early and take off power.');
}

export function lowTurnFinding(facts) {
  const bank = Math.abs(facts.bankDeg);
  if (!(bank > LOW_TURN_BANK_DEG)) return null;
  return finding('low-turn', severity(bank, LOW_TURN_BANK_DEG, BANK_SPIRAL_WORST_DEG) + 0.5,
    'Bank ' + formatBank(facts.bankDeg) + ' close to the ground', 'under ' + LOW_TURN_BANK_DEG + '° low down',
    'Turn away early, with height to spare.');
}

/* ---- terrain ---- */

export function descentFinding(facts) {
  if (!(facts.descentFpm > DESCENT_NOTABLE_FPM)) return null;
  return finding('descent', severity(facts.descentFpm, 0, SINK_BREAK_FPM) + 0.3,
    'Descending ' + formatFpm(facts.descentFpm) + ' ft/min', 'stay ' + TERRAIN_CLEARANCE_FT + ' ft above the ground',
    'Level off as soon as the ground comes up.');
}

export function risingGroundFinding(facts) {
  if (!(facts.groundRiseM >= GROUND_RISE_NOTABLE_M)) return null;
  const climbFt = facts.climbM * M_TO_FT;
  const climb = climbFt >= 1 ? 'you climbed ' + formatFeet(climbFt) + ' ft' : 'you did not climb';
  return finding('rising', severity(facts.groundRiseM - Math.max(0, facts.climbM), 0, 100) + 0.3,
    'Ground rose ' + formatFeet(facts.groundRiseM * M_TO_FT) + ' ft in ' + TERRAIN_LOOKBACK_S + ' s; ' + climb,
    'climb before the ridge', 'Climb earlier at full power, or turn toward the water.');
}

export function clearanceFinding(facts) {
  if (!(facts.clearanceFt != null && facts.clearanceFt < TERRAIN_CLEARANCE_FT)) return null;
  return finding('clearance', severity(TERRAIN_CLEARANCE_FT - facts.clearanceFt, 0, TERRAIN_CLEARANCE_FT),
    formatFeet(Math.max(0, facts.clearanceFt)) + ' ft above the ground ' + CLEARANCE_LOOKBACK_S + ' s before', 'at least ' + TERRAIN_CLEARANCE_FT + ' ft',
    'Fly higher over the hills; follow the water.');
}

/* ---- on the water ---- */

export function shallowsFinding(facts) {
  return finding('shallows', Math.max(0.5, severity(facts.groundSpeedKt, GROUNDING_SPEED_KT, COLLISION_WORST_KT)),
    formatWhole(facts.groundSpeedKt) + ' kt into the shallows', 'under ' + GROUNDING_SPEED_KT + ' kt near the shore',
    'Keep clear of the shore; taxi slowly in shallow water.');
}

const COLLISION_TIPS = {
  boat: 'Keep a lookout; taxi slowly near boats.',
  ferry: 'Ferries cannot stop: give way and pass behind.',
  whale: 'Watch for whales and give them a wide berth.',
};

export function collisionFinding(facts) {
  const where = facts.onWater ? 'on the water' : 'in the air';
  return finding('collision', Math.max(0.5, severity(facts.groundSpeedKt, GROUNDING_SPEED_KT, COLLISION_WORST_KT)),
    formatWhole(facts.groundSpeedKt) + ' kt ' + where, 'under ' + GROUNDING_SPEED_KT + ' kt near boats',
    COLLISION_TIPS[facts.kind] || COLLISION_TIPS.boat);
}

/* ---- context ---- */

export function engineFinding(facts) {
  if (facts.engineOn) return null;
  const text = facts.engineReason === 'fuel' ? 'Engine stopped: out of fuel' : 'Engine off';
  return finding('engine', WEIGHT.engineOut, text, 'glide at ' + GLIDE_SPEED_TEXT, 'Pick your water early, within gliding range.');
}

export function heavyFinding(facts) {
  const limit = facts.maxTakeoffMassKg || MAX_TAKEOFF_MASS_KG;
  if (!(facts.massKg > limit)) return null;
  return finding('heavy', WEIGHT.heavyBase + (facts.massKg - limit) * WEIGHT.heavyPerKg,
    'Mass ' + formatWhole(facts.massKg) + ' kg', 'at most ' + formatWhole(limit) + ' kg',
    'Leave some cargo behind; a heavy aircraft stalls faster.');
}

/** The facts at impact in one line, for a crash whose reason is not known. */
export function impactFinding(facts) {
  const text = formatWhole(facts.speedKt) + ' kt, sink ' + formatFpm(Math.max(0, facts.sinkFpm)) + ' ft/min, '
    + formatPitch(facts.pitchDeg) + ', ' + bankPhrase(facts.bankDeg);
  return finding('impact', 0, text, '', '');
}

function bankPhrase(bankDeg) {
  const bank = formatBank(bankDeg);
  return bank === 'wings level' ? bank : 'bank ' + bank;
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
