// "Next time": a short recipe (3 to 5 steps) for the situation the crash happened in (situation-model.js), filled
// with this flight's numbers: the speeds for its mass and flaps (speeds-model.js), the wind, the trim setting.
// The step that fixes the main cause is marked.
//   { situation, title, intro, steps: [{ id, text, focus }] }
// Pure: no DOM, no BABYLON, no sim.
import {
  APPROACH_FAST_MARGIN_KT,
  APPROACH_POWER_SHARE,
  APPROACH_SINK_FPM,
  BEST_GLIDE_KT,
  CLIMB_RATE_FPM,
  CRUISE_SPEED_TEXT,
  FAIR_GLIDE_RATIO,
  FINAL_START_FT,
  FLAPS_15_BELOW_KT,
  FLAPS_30_BELOW_KT,
  FLARE_HEIGHT_FT,
  GO_AROUND_GATE_FT,
  GROUNDING_SPEED_KT,
  HEAVY_NOTE_KG,
  LOW_TURN_BANK_DEG,
  PITCH_FLARE_DEG,
  PITCH_SAFE_MAX_DEG,
  REFERENCE_MASS_KG,
  SINK_SAFE_FPM,
  STALL_RECOVERY_FT,
  STEEP_APPROACH_FPM,
  STEEP_BANK_DEG,
  TAKEOFF_TRIM_KT,
  TERRAIN_CLEARANCE_FT,
  WATER_WIND_PUSH_KT,
} from './config.js';
import { formatFeet, formatFlaps, formatFpm, formatPercentNear, formatWhole, formatWind } from './format-model.js';
import {
  approachSpeedKt,
  climbSpeedKt,
  minFlyingSpeedKt,
  stallSpeedKt,
  touchdownBandKt,
} from './speeds-model.js';

const TITLES = {
  landing: 'How to land',
  stall: 'Staying clear of the stall',
  dive: 'Out of a dive',
  terrain: 'Clear of the ground',
  water: 'On the water',
  deadstick: 'Engine out: glide and land',
  flight: 'Flying it safely',
};

function step(id, text) {
  return { id, text, focus: false };
}

/* ---- this flight's figures in words ---- */

function isHeavy(facts) {
  return facts.massKg > REFERENCE_MASS_KG + HEAVY_NOTE_KG;
}

function massWords(facts) {
  return formatWhole(facts.massKg > 0 ? facts.massKg : REFERENCE_MASS_KG) + ' kg';
}

/** ", into the wind (from 240° at 12 kt)", or '' with the wind off or calm. */
function intoWind(facts) {
  if (!facts.wind || !(facts.wind.speedKt >= 1)) return '';
  return ', into the wind (' + formatWind(facts.wind) + ')';
}

/** How to make the aircraft keep a speed hands-off, for the trim setting. */
function trimWords(facts) {
  if (facts.trimMode === 'manual') return 'trim with ▲ ▼ or ] [ until it holds that hands-off';
  return 'hold the nose there a moment: Auto trim takes it over';
}

function stallInBankKt(stallKt, bankDeg) {
  return stallKt / Math.sqrt(Math.cos(bankDeg * Math.PI / 180));
}

/* ---- the recipes ---- */

function landingSteps(facts, ids) {
  const approach = approachSpeedKt(facts.massKg);
  const band = touchdownBandKt(facts.massKg);
  const heavy = isHeavy(facts) ? ' (at ' + massWords(facts) + ' a little more)' : '';
  const settle = ids.indexOf('stall') >= 0
    ? 'Flare from ' + FLARE_HEIGHT_FT + ' ft, not higher, and no more than ' + PITCH_SAFE_MAX_DEG + '° nose-up; let it settle at ' + band.low + '–' + band.high + ' kt.'
    : 'Hold it off; let it settle under ' + SINK_SAFE_FPM + ' ft/min at ' + band.low + '–' + band.high + ' kt.';
  const steps = [
    step('slow', 'By ' + formatFeet(FINAL_START_FT) + ' ft: flaps 15 below ' + FLAPS_15_BELOW_KT + ' kt, flaps 30 below '
      + FLAPS_30_BELOW_KT + ', slow to ' + approach + ' kt (' + trimWords(facts) + ').'),
    step('path', 'Power about ' + formatPercentNear(APPROACH_POWER_SHARE) + heavy + ', sink about ' + APPROACH_SINK_FPM
      + ' ft/min, wings level' + intoWind(facts) + '.'),
    step('flare', 'At ' + FLARE_HEIGHT_FT + ' ft: power to idle, ease the nose up to about ' + PITCH_FLARE_DEG + '°.'),
    step('settle', settle),
  ];
  if (ids.indexOf('fast') >= 0 || ids.indexOf('steep') >= 0) {
    steps.push(step('go-around', 'Faster than ' + (approach + APPROACH_FAST_MARGIN_KT) + ' kt or sinking over '
      + formatFpm(STEEP_APPROACH_FPM) + ' ft/min at ' + GO_AROUND_GATE_FT + ' ft? Go around: full power, climb, try again.'));
  }
  return steps;
}

const LANDING_FOCUS = { fast: 'slow', flaps: 'slow', steep: 'path', tailwind: 'path', bank: 'path', nose: 'flare',
  power: 'flare', sink: 'flare', stall: 'settle', engine: 'path' };

function stallSteps(facts, ids) {
  const flaps = facts.flaps;
  const stall = stallSpeedKt(flaps, facts.massKg);
  const climb = climbSpeedKt(facts.massKg);
  const steps = [
    step('speed', 'Keep ' + minFlyingSpeedKt(flaps, facts.massKg) + ' kt or more: the stall is about ' + formatWhole(stall)
      + ' kt with ' + formatFlaps(flaps) + ' at ' + massWords(facts) + '.'),
    step('power', 'As the speed drops, lower the nose a little and add power: the nose sets the speed.'),
    step('recover', 'At STALL: nose down, full power, wings level; ease out at ' + climb + ' kt. Below '
      + STALL_RECOVERY_FT + ' ft there is no room for this.'),
  ];
  if (ids.indexOf('steep-bank') >= 0 || Math.abs(facts.maxBankDeg) > LOW_TURN_BANK_DEG) {
    steps.push(step('turns', 'Turn gently: at ' + STEEP_BANK_DEG + '° of bank the stall is '
      + formatWhole(stallInBankKt(stall, STEEP_BANK_DEG)) + ' kt; ' + LOW_TURN_BANK_DEG + '° at most low down.'));
  } else {
    steps.push(step('trim', 'Trim for ' + climb + ' kt, not slower: ' + trimWords(facts) + '.'));
  }
  return steps;
}

function stallFocus(facts, ids) {
  if (ids.indexOf('slow-power') >= 0) return 'power';
  if (ids.indexOf('steep-bank') >= 0) return 'turns';
  const low = facts.firstStallAglFt != null && facts.firstStallAglFt < STALL_RECOVERY_FT;
  return low ? 'speed' : 'recover';
}

function diveSteps(facts) {
  const lossFtPerS = Math.max(0, facts.sinkFpm) / 60;
  const steps = [
    step('power', 'As soon as the nose drops and the speed builds: power to idle.'),
    step('level', 'Level the wings first (under ' + LOW_TURN_BANK_DEG + '°), then ease the nose up: pulling while banked tightens the spiral.'),
    step('pullout', 'Ease back to level flight at ' + CRUISE_SPEED_TEXT + '; near the water keep the sink under '
      + formatFpm(STEEP_APPROACH_FPM) + ' ft/min.'),
  ];
  if (lossFtPerS >= 1) {
    steps.push(step('height', 'At ' + formatFpm(facts.sinkFpm) + ' ft/min it loses ' + formatWhole(lossFtPerS)
      + ' ft every second: start the recovery high.'));
  }
  steps.push(step('trim', 'Keep the trim near take-off (about ' + TAKEOFF_TRIM_KT + ' kt hands-off); '
    + (facts.trimMode === 'manual' ? 'trim nose-up (▲ or ]) if it keeps speeding up.' : 'Auto trim keeps a push held for seconds, so let go of it early.')));
  return steps;
}

function diveFocus(facts, ids, causeId) {
  if (causeId === 'spiral' || ids.indexOf('steep-bank') >= 0) return 'level';
  if (ids.indexOf('dive-power') >= 0) return 'power';
  return 'pullout';
}

function climbWords(facts) {
  const climb = climbSpeedKt(facts.massKg);
  if (!isHeavy(facts)) return 'climb at ' + climb + ' kt, about ' + formatFpm(CLIMB_RATE_FPM) + ' ft/min';
  return 'climb at ' + climb + ' kt; at ' + massWords(facts) + ' it climbs less than ' + formatFpm(CLIMB_RATE_FPM) + ' ft/min, so start sooner';
}

function terrainSteps(facts) {
  return [
    step('height', 'Keep at least ' + TERRAIN_CLEARANCE_FT + ' ft above the ground or water, more ahead of ridges.'),
    step('climb', 'Ground rising ahead: full power early and ' + climbWords(facts) + '.'),
    step('turn', 'If it cannot out-climb the slope, turn early toward lower ground or water, ' + LOW_TURN_BANK_DEG + '° bank at most.'),
    step('route', 'Follow the water and the valleys; cross a ridge at an angle so you can turn away.'),
  ];
}

const TERRAIN_FOCUS = { rising: 'climb', heavy: 'climb', descent: 'height', clearance: 'height', 'low-turn': 'turn' };

function waterSteps(facts) {
  const steps = [
    step('slow', 'Near the shore, boats or shallow water: power to idle, under ' + GROUNDING_SPEED_KT + ' kt.'),
    step('room', 'Take off and land in open, deep water, well clear of the shore and boats.'),
    step('boats', 'Pass behind boats and ferries (a ferry cannot stop); give whales room.'),
  ];
  if (facts.wind && facts.wind.speedKt >= WATER_WIND_PUSH_KT) {
    steps.push(step('wind', 'Wind ' + formatWind(facts.wind) + ': at idle it pushes you downwind; keep a little power and steer.'));
  }
  return steps;
}

function waterFocus(facts) {
  return facts.kind === 'aground' || facts.kind === 'bottom' || facts.groundSpeedKt > GROUNDING_SPEED_KT ? 'slow' : 'boats';
}

function deadstickSteps(facts) {
  const band = touchdownBandKt(facts.massKg);
  return [
    step('glide', 'Nose down to ' + BEST_GLIDE_KT + ' kt at once, flaps up: ' + trimWords(facts) + '.'),
    step('pick', 'Pick water within about ' + Math.floor(FAIR_GLIDE_RATIO) + ' times your height' + intoWind(facts) + '.'),
    step('turns', 'Turn gently, ' + LOW_TURN_BANK_DEG + '° bank at most: every turn costs height.'),
    step('land', 'Over the water: flaps 30 late, hold ' + Math.round((band.low + band.high) / 2) + ' kt.'),
    step('flare', 'At ' + FLARE_HEIGHT_FT + ' ft ease the nose up to about ' + PITCH_FLARE_DEG + '°; let it settle under '
      + SINK_SAFE_FPM + ' ft/min.'),
  ];
}

function deadstickFocus(facts, ids) {
  if (ids.indexOf('stall') >= 0) return 'glide';
  if (ids.indexOf('rising') >= 0 || ids.indexOf('descent') >= 0 || ids.indexOf('clearance') >= 0) return 'pick';
  if (ids.indexOf('fast') >= 0 || ids.indexOf('flaps') >= 0) return 'land';
  if (ids.indexOf('sink') >= 0 || ids.indexOf('nose') >= 0 || ids.indexOf('bank') >= 0) return 'flare';
  return 'pick';
}

function flightSteps(facts) {
  const flaps = facts.flaps;
  return [
    step('speed', 'Keep ' + minFlyingSpeedKt(flaps, facts.massKg) + ' kt or more in the air: the stall is about '
      + formatWhole(stallSpeedKt(flaps, facts.massKg)) + ' kt with ' + formatFlaps(flaps) + ' at ' + massWords(facts) + '.'),
    step('height', 'Keep ' + TERRAIN_CLEARANCE_FT + ' ft above the ground; low down, bank ' + LOW_TURN_BANK_DEG + '° at most.'),
    step('land', 'To land: flaps 30, ' + approachSpeedKt(facts.massKg) + ' kt, about ' + APPROACH_SINK_FPM + ' ft/min' + intoWind(facts) + '.'),
    step('flare', 'At ' + FLARE_HEIGHT_FT + ' ft: power to idle, nose up to about ' + PITCH_FLARE_DEG + '°, settle under '
      + SINK_SAFE_FPM + ' ft/min.'),
  ];
}

/* ---- choosing ---- */

function firstMapped(ids, map) {
  for (const id of ids) if (map[id]) return map[id];
  return null;
}

function recipeSteps(situation, facts, ids) {
  if (situation === 'landing') return landingSteps(facts, ids);
  if (situation === 'stall') return stallSteps(facts, ids);
  if (situation === 'dive') return diveSteps(facts);
  if (situation === 'terrain') return terrainSteps(facts);
  if (situation === 'water') return waterSteps(facts);
  if (situation === 'deadstick') return deadstickSteps(facts);
  return flightSteps(facts);
}

function focusId(situation, facts, ids, causeId) {
  if (situation === 'landing') return firstMapped(ids, LANDING_FOCUS);
  if (situation === 'stall') return stallFocus(facts, ids);
  if (situation === 'dive') return diveFocus(facts, ids, causeId);
  if (situation === 'terrain') return firstMapped(ids, TERRAIN_FOCUS) || 'height';
  if (situation === 'water') return waterFocus(facts);
  if (situation === 'deadstick') return deadstickFocus(facts, ids);
  return null;
}

/**
 * The recipe for a situation. facts: the crash's facts (facts-model.js); causeId: the main cause's id or null;
 * findingIds: the ids of the lines shown, main cause first.
 */
export function recipeFor(situation, facts, causeId, findingIds) {
  const ids = findingIds || [];
  const steps = recipeSteps(situation, facts, ids);
  const focus = focusId(situation, facts, ids, causeId);
  for (const item of steps) item.focus = item.id === focus;
  return {
    situation,
    title: TITLES[situation] || TITLES.flight,
    intro: facts.canRewind === false ? 'Next time:' : 'Rewind 30 s and try:',
    steps,
  };
}
