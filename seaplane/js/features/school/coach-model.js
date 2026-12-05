// Coaching in Guided: what the pilot is doing against the phase's targets (phase-model.js), as short
// corrections in order of importance. Pure.
//
// A fault counts only once it has lasted HOLD_S (a gust or the middle of a turn is not a fault). The rules are
// in priority order: the safety of the aircraft first (stall, too slow, steep bank), then the power and flaps
// the phase asks for, then speed, height, line-up and track. coachAdvice lists the faults that count now,
// most important first; the caption model (caption-model.js) decides which one is said and how often.

import { angleDiffDeg, joinTrackDeg, offLineM, spokenHeading } from './circuit-model.js';

const FLAP_WORDS = ['up', '15', '30'];

const airborne = f => !f.onWater;
const levelPath = (t, c) => t.vertical === 'path' && t.vsRefMs === 0 && t.heightM === c.heightM;
const feet = (cfg, metres) => Math.round((metres * cfg.UNITS.FT_PER_M) / 50) * 50;

function stallLimitKt(f, cfg) {
  const s = cfg.SPEEDS;
  return s.STALL_KT_BY_FLAPS[Math.max(0, Math.min(2, Math.round(f.flapPos)))] + s.STALL_MARGIN_KT;
}

function wantedTrackDeg(f, t, c) {
  return joinTrackDeg(c.legs[t.leg], f.x, f.z, t.interceptDegPerM, t.interceptMaxDeg);
}

function flapsText(t, f) {
  if (t.flaps === 0) return 'Flaps up now';
  if (t.flaps < f.flaps) return 'Flaps back to ' + FLAP_WORDS[t.flaps];
  return 'Flaps ' + FLAP_WORDS[t.flaps] + ' now';
}

/**
 * The rules, most important first: { id, holdS (optional, else HOLD_S), when(f, t, m, c, cfg), text(f, t, m, c, cfg) }.
 * f: the flight; t: the targets; m: the phase machine; c: the circuit; cfg: the feature config.
 */
export const RULES = Object.freeze([
  { id: 'stall', holdS: 0.3,
    when: (f, t, m) => airborne(f) && f.stall && m.phase !== 'flare',
    text: () => 'Stall warning: lower the nose, add power' },
  { id: 'too-slow', holdS: 0.8,
    when: (f, t, m, c, cfg) => airborne(f) && m.phase !== 'flare' && m.phase !== 'rotate' && f.kt < stallLimitKt(f, cfg),
    text: () => 'Too slow: lower the nose and add power' },
  { id: 'steep-bank', holdS: 0.8,
    when: (f, t, m, c, cfg) => airborne(f) && Math.abs(f.bankDeg) > cfg.COACH.BANK_STEEP_DEG,
    text: (f, t, m, c, cfg) => 'Too steep: ease the bank back to ' + cfg.AUTOPILOT.BANK_MAX_DEG + '°' },
  { id: 'full-power',
    when: (f, t, m, c, cfg) => t.power === 1 && m.phase !== 'prepare' && f.throttle < cfg.COACH.FULL_POWER,
    text: () => 'Full power' },
  { id: 'idle-power',
    when: (f, t, m, c, cfg) => t.power === 0 && (m.phase === 'flare' || m.phase === 'rollout') && f.throttle > cfg.COACH.IDLE_POWER,
    text: () => 'Power to idle' },
  { id: 'flaps',
    when: (f, t) => t.flaps !== f.flaps,
    text: (f, t) => flapsText(t, f) },
  { id: 'fast',
    when: (f, t, m, c, cfg) => airborne(f) && t.speedBy !== null && f.kt > t.speedKt + cfg.COACH.FAST_KT,
    text: (f, t) => (t.speedBy === 'pitch' ? 'A bit fast: raise the nose a little' : 'A bit fast: ease the throttle back') },
  { id: 'slow',
    when: (f, t, m, c, cfg) => airborne(f) && t.speedBy !== null && f.kt < t.speedKt - cfg.COACH.SLOW_KT,
    text: (f, t) => (t.speedBy === 'pitch' ? 'A bit slow: lower the nose a little' : 'A bit slow: add a little power') },
  { id: 'low',
    when: (f, t, m, c, cfg) => airborne(f) && t.vertical === 'path' && f.heightM < t.heightM - cfg.COACH.LOW_M,
    text: (f, t, m, c, cfg) => (levelPath(t, c) ? 'Below ' + feet(cfg, c.heightM) + ' ft: climb back up' : 'Too low: add a little power') },
  { id: 'high',
    when: (f, t, m, c, cfg) => airborne(f) && t.vertical === 'path' && f.heightM > t.heightM + cfg.COACH.HIGH_M,
    text: (f, t, m, c, cfg) => (levelPath(t, c) ? 'Above ' + feet(cfg, c.heightM) + ' ft: ease down' : 'Too high: power back a little') },
  { id: 'line-up',
    when: (f, t, m, c, cfg) => airborne(f) && m.phase === 'final' && m.timeS > 4 && Math.abs(offLineM(c.legs.final, f.x, f.z)) > cfg.COACH.OFF_LINE_M,
    text: (f, t, m, c) => (offLineM(c.legs.final, f.x, f.z) > 0
      ? "Line up: you're right of the centreline"
      : "Line up: you're left of the centreline") },
  { id: 'track',
    when: (f, t, m, c, cfg) => airborne(f) && t.lateral === 'air' && m.phase !== 'flare' && m.timeS > cfg.COACH.TRACK_GRACE_S
      && Math.abs(angleDiffDeg(wantedTrackDeg(f, t, c), f.trackDeg)) > cfg.COACH.OFF_TRACK_DEG,
    text: (f, t, m, c) => {
      const wanted = wantedTrackDeg(f, t, c);
      return 'Turn ' + (angleDiffDeg(wanted, f.trackDeg) > 0 ? 'right' : 'left') + ' to ' + spokenHeading(wanted);
    } },
]);

/** Per-rule timers: how long each fault has lasted (s). */
export function createCoach() {
  return { heldS: RULES.map(() => 0), active: [] };
}

export function resetCoach(coach) {
  for (let i = 0; i < coach.heldS.length; i++) coach.heldS[i] = 0;
  coach.active.length = 0;
  return coach;
}

/**
 * Updates the timers and lists the faults that count now, most important first: coach.active, an array of
 * rules (reused). Read a rule's words with adviceText.
 */
export function coachAdvice(coach, f, t, machine, circuit, dt, cfg) {
  coach.active.length = 0;
  for (let i = 0; i < RULES.length; i++) {
    const rule = RULES[i];
    coach.heldS[i] = rule.when(f, t, machine, circuit, cfg) ? coach.heldS[i] + dt : 0;
    if (coach.heldS[i] >= (rule.holdS != null ? rule.holdS : cfg.COACH.HOLD_S)) coach.active.push(rule);
  }
  return coach.active;
}

/** The words of an active rule now. */
export function adviceText(rule, f, t, machine, circuit, cfg) {
  return rule.text(f, t, machine, circuit, cfg);
}
