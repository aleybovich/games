// The circuit as a sequence of phases, from flaps out on the water to stopped after the landing. Pure.
//
// Both lessons share it: Watch adds the autopilot (autopilot-model.js), which flies each phase's targets;
// Guided adds the coaching (coach-model.js), which compares what the pilot does with them. Each phase gives
//   - the targets: which leg to follow, speed and how it is held (pitch or power), power, flaps, height;
//   - its exit: the condition that moves on to the next phase, measured on the flight itself, so the machine
//     follows a pilot who flies the circuit a little differently;
//   - the cues: one line said on entry (what is done now, and why), and a few more when something happens.
//
// `flight` is a plain object filled by the task each frame (school-task.js readFlight): x, z, along, cross
// (circuit frame, circuit-model.js), heightM, kt, vsMs, pitchDeg, bankDeg, headingDeg, trackDeg, gsMs,
// flaps, flapPos, throttle, onWater, airTimeS, waterTimeS, stall, windX, windZ, pitchRateRad.

import { angleDiffDeg, pathHeightM, spokenHeading, turnRadiusM } from './circuit-model.js';

export const PHASE_IDS = Object.freeze([
  'prepare', 'takeoff', 'rotate', 'climb', 'crosswind', 'downwind', 'abeam', 'base', 'final', 'flare', 'rollout', 'stopped',
  'goaround',
]);

/** Phases flown in the air on the circuit: landing on the water from any of them ends in the rollout. */
const CIRCUIT_PHASES = Object.freeze(['climb', 'crosswind', 'downwind', 'abeam', 'base', 'final', 'goaround']);

/** Phases where the climb to circuit height and the level-off happen. */
const CLIMBING_PHASES = Object.freeze(['climb', 'crosswind', 'downwind', 'goaround']);

/* ---------------- the lines said ---------------- */

const turnWord = circuit => (circuit.side === 'right' ? 'right' : 'left');
const legHeading = (circuit, legId) => spokenHeading(circuit.legs[legId].bearingDeg);
const feet = (cfg, metres) => Math.round((metres * cfg.UNITS.FT_PER_M) / 50) * 50;

/**
 * Every cue: `phase` it belongs to, `entry` (said on entering the phase) or `when(flight, circuit, machine, cfg)`,
 * and the words for each lesson: watch (what the autopilot does) and guided (what to do). Words are
 * functions of (circuit, cfg) so headings and numbers come from the circuit and the config.
 */
export const CUES = Object.freeze([
  { id: 'flaps-takeoff', phase: 'prepare', entry: true,
    watch: () => 'Flaps 15 for take-off', guided: () => 'Set flaps 15 for take-off' },
  { id: 'full-power', phase: 'takeoff', entry: true,
    watch: () => 'Full power', guided: () => 'Full power, keep it straight' },
  { id: 'on-step', phase: 'takeoff', when: f => f.kt >= 30,
    watch: () => 'On the step: keep it straight', guided: () => 'On the step: keep it straight' },
  { id: 'rotate', phase: 'rotate', entry: true,
    watch: (c, cfg) => 'Rotate at ' + cfg.SPEEDS.ROTATE_KT + ' kt', guided: (c, cfg) => cfg.SPEEDS.ROTATE_KT + ' kt: ease the nose up' },
  { id: 'climb', phase: 'climb', entry: true,
    watch: (c, cfg) => 'Climbing to ' + feet(cfg, c.heightM) + ' ft at ' + cfg.SPEEDS.CLIMB_KT + ' kt',
    guided: (c, cfg) => 'Climb straight ahead at ' + cfg.SPEEDS.CLIMB_KT + ' kt' },
  { id: 'flaps-up', phase: 'climb', when: (f, c, m, cfg) => f.heightM >= cfg.HEIGHTS.FLAPS_UP_M,
    watch: (c, cfg) => 'Flaps up at ' + feet(cfg, cfg.HEIGHTS.FLAPS_UP_M) + ' ft, climb on at ' + cfg.SPEEDS.CLIMB_CLEAN_KT + ' kt',
    guided: (c, cfg) => 'Flaps up now, climb at ' + cfg.SPEEDS.CLIMB_CLEAN_KT + ' kt' },
  { id: 'crosswind', phase: 'crosswind', entry: true,
    watch: c => 'Turning ' + turnWord(c) + ' onto crosswind',
    guided: c => 'Turn ' + turnWord(c) + ' to ' + legHeading(c, 'crosswind') + ' for crosswind' },
  { id: 'level-off', phase: null, level: true,
    watch: () => 'Level off, power to cruise',
    guided: (c, cfg) => feet(cfg, c.heightM) + ' ft: level off, power to about ' + Math.round(cfg.AUTOPILOT.POWER_LEVEL * 100) + '%' },
  { id: 'downwind', phase: 'downwind', entry: true,
    watch: (c, cfg) => 'Downwind at ' + feet(cfg, c.heightM) + ' ft, ' + cfg.SPEEDS.DOWNWIND_KT + ' kt',
    guided: c => 'Turn ' + turnWord(c) + ' to ' + legHeading(c, 'downwind') + ' for downwind' },
  { id: 'abeam', phase: 'abeam', entry: true,
    watch: () => 'Abeam the landing spot: power back, flaps 15', guided: () => 'Abeam the landing spot: power back, flaps 15' },
  { id: 'base', phase: 'base', entry: true,
    watch: () => 'Turn base now', guided: c => 'Turn base now: ' + turnWord(c) + ' to ' + legHeading(c, 'base') },
  { id: 'flaps-30', phase: 'base', when: (f, c, m, cfg) => flaps30Allowed(f, c, m, cfg),
    watch: (c, cfg) => 'Flaps 30, hold ' + cfg.SPEEDS.APPROACH_KT + ' kt', guided: (c, cfg) => 'Flaps 30, hold ' + cfg.SPEEDS.APPROACH_KT + ' kt' },
  { id: 'final', phase: 'final', entry: true,
    watch: () => 'Turn final, line up', guided: c => 'Turn final to ' + legHeading(c, 'final') + ', line up' },
  { id: 'lined-up', phase: 'final', when: (f, c, m, cfg) => linedUp(f, c, m, cfg),
    watch: (c, cfg) => 'Lined up: ' + cfg.SPEEDS.APPROACH_KT + ' kt down the glide path',
    guided: (c, cfg) => 'Lined up. Hold ' + cfg.SPEEDS.APPROACH_KT + ' kt, about 500 ft/min down' },
  { id: 'flare', phase: 'flare', entry: true,
    watch: () => 'Flare: ease the nose up', guided: () => 'Power to idle. Flare: ease the nose up' },
  { id: 'touchdown', phase: 'rollout', entry: true,
    watch: () => 'Touchdown', guided: () => 'Touchdown' },
  { id: 'slow-down', phase: 'rollout', when: (f, c, m) => m.timeS >= 2.5,
    watch: () => 'Power idle, stick back: let her slow down', guided: () => 'Power idle, stick back: let her slow down' },
  { id: 'stopped', phase: 'stopped', entry: true,
    watch: () => 'Stopped. That was the whole circuit', guided: () => 'Stopped. Well flown' },
  { id: 'go-around', phase: 'goaround', entry: true,
    watch: () => 'Go around: full power, climb straight ahead', guided: () => 'Go around: full power, climb straight ahead' },
]);

const CUE_INDEX = Object.freeze(Object.fromEntries(CUES.map((cue, i) => [cue.id, i])));
const LEVEL_CUE = CUES[CUE_INDEX['level-off']];

/* ---------------- conditions shared by cues, exits and targets ---------------- */

/** Flaps 30 on base once the turn onto it is done: on its track, wings nearly level, slow enough. */
function flaps30Allowed(f, c, m, cfg) {
  return m.timeS >= 2 && f.kt < cfg.SPEEDS.FLAPS_30_BELOW_KT && Math.abs(f.bankDeg) < 10
    && Math.abs(angleDiffDeg(f.trackDeg, c.legs.base.bearingDeg)) < 2 * cfg.PHASES.ON_TRACK_DEG;
}

function linedUp(f, c, m, cfg) {
  return m.timeS >= 3 && Math.abs(f.cross) < cfg.PHASES.LINED_UP_M
    && Math.abs(angleDiffDeg(f.trackDeg, c.legs.final.bearingDeg)) < cfg.PHASES.ON_TRACK_DEG;
}

/** How far before a 90° turn onto the next leg to start it (m): the turn's radius plus the roll-in. */
export function turnLeadM(f, cfg) {
  const gs = Math.max(f.gsMs, 20);
  return turnRadiusM(gs, cfg.PHASES.TURN_BANK_DEG, cfg.UNITS.GRAVITY_MS2) + gs * cfg.PHASES.TURN_ROLL_IN_S;
}

function airborne(f, cfg) {
  return !f.onWater && f.airTimeS > 1 && f.heightM > cfg.HEIGHTS.AIRBORNE_M;
}

function landedOffPlan(f) {
  return f.onWater && f.waterTimeS > 1;
}

function goAroundNeeded(f, cfg) {
  const p = cfg.PHASES;
  if (f.heightM < p.GO_AROUND_HEIGHT_M) return false;
  if (f.along > p.GO_AROUND_PAST_M) return true;
  return f.along > -p.GO_AROUND_LATE_M && Math.abs(f.cross) > p.GO_AROUND_OFF_LINE_M;
}

/* ---------------- exits: the next phase, or null to stay ---------------- */

const EXITS = Object.freeze({
  prepare: (f, c, m, cfg) => ((f.flaps >= 1 && m.timeS >= cfg.PHASES.PREPARE_S) || f.throttle > 0.5 ? 'takeoff' : null),
  takeoff: (f, c, m, cfg) => {
    if (airborne(f, cfg)) return 'climb';
    return f.kt >= cfg.SPEEDS.ROTATE_KT ? 'rotate' : null;
  },
  rotate: (f, c, m, cfg) => (airborne(f, cfg) ? 'climb' : null),
  climb: (f, c, m, cfg) => (f.along >= c.upwindM - turnLeadM(f, cfg) ? 'crosswind' : null),
  crosswind: (f, c, m, cfg) => (f.cross >= c.widthM - turnLeadM(f, cfg) ? 'downwind' : null),
  downwind: f => (f.along <= 0 ? 'abeam' : null),
  abeam: (f, c, m, cfg) => (f.along <= -c.finalM + turnLeadM(f, cfg) ? 'base' : null),
  base: (f, c, m, cfg) => (f.cross <= turnLeadM(f, cfg) ? 'final' : null),
  final: (f, c, m, cfg) => {
    if (f.onWater) return 'rollout';
    if (goAroundNeeded(f, cfg)) return 'goaround';
    return f.heightM < cfg.HEIGHTS.FLARE_M ? 'flare' : null;
  },
  flare: (f, c, m, cfg) => {
    if (f.onWater) return 'rollout';
    return f.heightM > cfg.PHASES.GO_AROUND_HEIGHT_M && f.vsMs > 1 ? 'goaround' : null;
  },
  rollout: (f, c, m, cfg) => {
    if (!f.onWater && f.airTimeS > cfg.PHASES.BOUNCE_AIR_S) return 'flare';
    return m.timeS >= cfg.PHASES.ROLLOUT_MIN_S && f.gsMs < cfg.PHASES.STOPPED_MS ? 'stopped' : null;
  },
  stopped: () => null,
  goaround: (f, c, m, cfg) => (m.timeS >= cfg.PHASES.GO_AROUND_S && f.vsMs > 0 ? 'climb' : null),
});

/* ---------------- the machine ---------------- */

/** A new run of the circuit, starting with flaps out on the water. */
export function createPhaseMachine() {
  return {
    phase: 'prepare',
    timeS: 0,
    /** bit i set: CUES[i] was said in this pass through its phase */
    saidMask: 0,
    /** reached circuit height since the last take-off or go-around */
    levelled: false,
    /** cues due this step (reused array, emptied every step) */
    due: [],
    /** the phase was entered on this step (its entry cue is in `due`) */
    entered: true,
    goArounds: 0,
  };
}

/** Phase index (for saving with a rewind) and back. */
export function phaseIndex(id) {
  return PHASE_IDS.indexOf(id);
}

export function phaseAt(index) {
  return PHASE_IDS[index] || 'prepare';
}

function clearCuesOf(machine, phase) {
  for (let i = 0; i < CUES.length; i++) {
    if (CUES[i].phase === phase) machine.saidMask &= ~(1 << i);
  }
}

function say(machine, index) {
  machine.saidMask |= 1 << index;
  machine.due.push(CUES[index]);
}

function enter(machine, phase) {
  machine.phase = phase;
  machine.timeS = 0;
  machine.entered = true;
  clearCuesOf(machine, phase);
  if (phase === 'goaround') {
    machine.levelled = false;
    machine.goArounds++;
  }
  for (let i = 0; i < CUES.length; i++) {
    if (CUES[i].phase === phase && CUES[i].entry) say(machine, i);
  }
}

/** Puts the machine into a phase from outside (a rewind, a start), saying its entry cue again. */
export function jumpToPhase(machine, phase) {
  machine.due.length = 0;
  enter(machine, phase);
}

function sayDueCues(machine, f, circuit, cfg) {
  for (let i = 0; i < CUES.length; i++) {
    const cue = CUES[i];
    if (cue.phase !== machine.phase || !cue.when || machine.saidMask & (1 << i)) continue;
    if (cue.when(f, circuit, machine, cfg)) say(machine, i);
  }
}

/** How far below circuit height to begin the level-off (m): the climb eases off gradually. */
export function levelLeadM(f, cfg) {
  const climb = Math.max(0, f.vsMs);
  const easing = (climb * climb) / (2 * cfg.AUTOPILOT.VS_SLEW_MS2);
  return Math.max(cfg.CIRCUIT.LEVEL_LEAD_M, easing * cfg.CIRCUIT.LEVEL_LEAD_FACTOR);
}

function checkLevelOff(machine, f, circuit, cfg) {
  if (machine.levelled || CLIMBING_PHASES.indexOf(machine.phase) < 0 || machine.phase === 'goaround') return;
  if (f.heightM < circuit.heightM - levelLeadM(f, cfg)) return;
  machine.levelled = true;
  machine.due.push(LEVEL_CUE);
}

/**
 * One step of the machine: moves on when the phase's exit condition holds and collects the cues due
 * (machine.due, emptied first; the entry cue of a new phase comes first). Returns the machine.
 */
export function stepPhase(machine, f, circuit, dt, cfg) {
  machine.due.length = 0;
  machine.entered = false;
  machine.timeS += dt;
  let next = EXITS[machine.phase](f, circuit, machine, cfg);
  if (!next && CIRCUIT_PHASES.indexOf(machine.phase) >= 0 && machine.phase !== 'final' && landedOffPlan(f)) next = 'rollout';
  if (next) enter(machine, next);
  checkLevelOff(machine, f, circuit, cfg);
  sayDueCues(machine, f, circuit, cfg);
  return machine;
}

/** The words of a cue for a lesson ('watch' or 'guided'). */
export function cueText(cue, lesson, circuit, cfg) {
  return (lesson === 'watch' ? cue.watch : cue.guided)(circuit, cfg);
}

/* ---------------- targets ---------------- */

/** An empty targets object, filled by phaseTargets every step. */
export function createTargets() {
  return {
    leg: 'upwind',
    /** 'water' (steer with the rudder) or 'air' (bank to a heading) */
    lateral: 'water',
    bankMaxDeg: 0,
    interceptDegPerM: 0,
    interceptMaxDeg: 0,
    /** the speed to hold (kt) and how: 'pitch', 'power', or null (not held) */
    speedKt: 0,
    speedBy: null,
    /** a fixed power (0..1), or null when the power holds the speed (powerBase is then its starting point) */
    power: 0,
    powerBase: 0,
    flaps: 0,
    /** 'water' | 'rotate' | 'climb' | 'path' | 'flare' | 'rollout' */
    vertical: 'water',
    /** the height to be at on a path (m) and the vertical speed of that path here (m/s) */
    heightM: 0,
    vsRefMs: 0,
    /** where the next turn is, for the HUD's target marker: circuit frame (along, cross) and height */
    nextAlong: 0,
    nextCross: 0,
    nextHeightM: 0,
  };
}

function setNext(t, along, cross, heightM) {
  t.nextAlong = along;
  t.nextCross = cross;
  t.nextHeightM = heightM;
}

function fixedPower(t, power) {
  t.power = power;
  t.speedBy = null;
}

function powerForSpeed(t, speedKt, base) {
  t.power = null;
  t.speedBy = 'power';
  t.speedKt = speedKt;
  t.powerBase = base;
}

/** Full power, the nose holding the climb speed: 70 kt with flaps, 80 kt clean. */
function climbAtSpeed(t, f, cfg) {
  t.power = 1;
  t.speedBy = 'pitch';
  t.speedKt = f.flaps > 0 ? cfg.SPEEDS.CLIMB_KT : cfg.SPEEDS.CLIMB_CLEAN_KT;
  t.vertical = 'climb';
}

function airLeg(t, leg, cfg, final) {
  const ap = cfg.AUTOPILOT;
  t.leg = leg;
  t.lateral = 'air';
  t.bankMaxDeg = final ? ap.BANK_MAX_FINAL_DEG : ap.BANK_MAX_DEG;
  t.interceptDegPerM = final ? ap.INTERCEPT_FINAL_DEG_PER_M : ap.INTERCEPT_DEG_PER_M;
  t.interceptMaxDeg = final ? ap.INTERCEPT_FINAL_MAX_DEG : ap.INTERCEPT_MAX_DEG;
}

function waterLeg(t, leg) {
  t.leg = leg;
  t.lateral = 'water';
  t.bankMaxDeg = 0;
}

/** Climbs to circuit height, then holds it at cruise power: the crosswind and downwind legs. */
function climbOrLevel(t, f, circuit, machine, cfg) {
  t.flaps = 0;
  if (!machine.levelled) {
    climbAtSpeed(t, f, cfg);
    return;
  }
  powerForSpeed(t, cfg.SPEEDS.DOWNWIND_KT, cfg.AUTOPILOT.POWER_LEVEL);
  t.vertical = 'path';
  t.heightM = circuit.heightM;
  t.vsRefMs = 0;
}

/** Descending along the circuit's path: its height here and how fast that path comes down at this ground speed. */
function descend(t, f, circuit, legId, gradient) {
  t.vertical = 'path';
  t.heightM = pathHeightM(circuit, legId, f.along, f.cross);
  t.vsRefMs = t.heightM < circuit.heightM ? -f.gsMs * gradient : 0;
}

/** Flaps 15 once slow enough for them; never takes flaps away. */
function flapsAtLeast(f, notch, limitKt) {
  return f.kt < limitKt ? Math.max(f.flaps, notch) : f.flaps;
}

const TARGETS = Object.freeze({
  prepare(t) {
    fixedPower(t, 0);
    t.flaps = 1;
    t.vertical = 'water';
  },
  takeoff(t) {
    fixedPower(t, 1);
    t.flaps = 1;
    t.vertical = 'water';
  },
  rotate(t, f, c, m, cfg) {
    fixedPower(t, 1);
    t.flaps = 1;
    t.vertical = 'rotate';
    if (!f.onWater) airLeg(t, 'upwind', cfg, true);
  },
  climb(t, f, c, m, cfg) {
    airLeg(t, 'upwind', cfg, true);
    climbOrLevel(t, f, c, m, cfg);
    if (!m.levelled && f.heightM < cfg.HEIGHTS.FLAPS_UP_M) t.flaps = Math.min(f.flaps, 1);
  },
  crosswind(t, f, c, m, cfg) {
    airLeg(t, 'crosswind', cfg, false);
    climbOrLevel(t, f, c, m, cfg);
    setNext(t, c.upwindM, c.widthM, c.heightM);
  },
  downwind(t, f, c, m, cfg) {
    airLeg(t, 'downwind', cfg, false);
    climbOrLevel(t, f, c, m, cfg);
    setNext(t, 0, c.widthM, c.heightM);
  },
  abeam(t, f, c, m, cfg) {
    airLeg(t, 'downwind', cfg, false);
    powerForSpeed(t, cfg.SPEEDS.DESCENT_KT, cfg.AUTOPILOT.POWER_DESCENT);
    t.flaps = flapsAtLeast(f, 1, cfg.SPEEDS.FLAPS_15_BELOW_KT);
    descend(t, f, c, 'downwind', c.descentTan);
    setNext(t, -c.finalM, c.widthM, pathHeightM(c, 'base', 0, c.widthM));
  },
  base(t, f, c, m, cfg) {
    airLeg(t, 'base', cfg, false);
    const flaps30 = f.flaps >= 2 || flaps30Allowed(f, c, m, cfg);
    powerForSpeed(t, flaps30 ? cfg.SPEEDS.APPROACH_KT : cfg.SPEEDS.DESCENT_KT, cfg.AUTOPILOT.POWER_APPROACH);
    t.flaps = flaps30 ? 2 : flapsAtLeast(f, 1, cfg.SPEEDS.FLAPS_15_BELOW_KT);
    descend(t, f, c, 'base', c.descentTan);
    setNext(t, -c.finalM, 0, pathHeightM(c, 'final', -c.finalM, 0));
  },
  final(t, f, c, m, cfg) {
    airLeg(t, 'final', cfg, true);
    if (Math.abs(angleDiffDeg(f.trackDeg, c.legs.final.bearingDeg)) > cfg.PHASES.ON_TRACK_DEG) t.bankMaxDeg = cfg.AUTOPILOT.BANK_MAX_DEG; // still turning onto final
    powerForSpeed(t, cfg.SPEEDS.APPROACH_KT, cfg.AUTOPILOT.POWER_APPROACH);
    t.flaps = flapsAtLeast(f, 2, cfg.SPEEDS.FLAPS_30_BELOW_KT);
    descend(t, f, c, 'final', c.glideTan);
    setNext(t, 0, 0, 0);
  },
  flare(t, f, c, m, cfg) {
    airLeg(t, 'final', cfg, true);
    t.bankMaxDeg = Math.min(t.bankMaxDeg, 8);
    fixedPower(t, f.heightM > cfg.AUTOPILOT.FLARE_IDLE_M ? cfg.AUTOPILOT.POWER_FLARE : 0);
    t.flaps = f.flaps;
    t.vertical = 'flare';
    setNext(t, 0, 0, 0);
  },
  rollout(t, f) {
    waterLeg(t, 'final');
    fixedPower(t, 0);
    t.flaps = f.flaps;
    t.vertical = 'rollout';
  },
  stopped(t, f) {
    waterLeg(t, 'final');
    fixedPower(t, 0);
    t.flaps = f.flaps;
    t.vertical = 'rollout';
  },
  goaround(t, f, c, m, cfg) {
    airLeg(t, 'upwind', cfg, true);
    climbAtSpeed(t, f, cfg);
    t.flaps = Math.min(f.flaps, 1);
    setNext(t, c.upwindM, 0, c.heightM);
  },
});

/** Fills `t` (createTargets) with what the current phase asks for. */
export function phaseTargets(machine, f, circuit, cfg, t) {
  waterLeg(t, 'upwind');
  setNext(t, circuit.upwindM, 0, circuit.heightM);
  t.speedKt = 0;
  t.heightM = 0;
  t.vsRefMs = 0;
  TARGETS[machine.phase](t, f, circuit, machine, cfg);
  return t;
}

/** True for the phases that end the lesson. */
export function isFinished(machine) {
  return machine.phase === 'stopped';
}
