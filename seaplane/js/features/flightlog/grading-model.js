// Grades a water landing: score 0..100, letter, and one line a pilot can act on.
// Pure: no DOM, no BABYLON, no sim.
//
// facts (all from the touchdown and the seconds after it):
//   sinkFpm       hardest sink rate at water contact, ft/min, positive down
//   pitchDeg      nose attitude at touchdown, degrees, nose-up positive
//   bankDeg       bank at touchdown, degrees, right wing down positive
//   speedKt       airspeed at touchdown
//   driftKt       sideways speed over the water at touchdown (sign: positive to the right)
//   crosswindKt   crosswind component at touchdown, 0 when unknown (sign: positive from the left)
//   bounces       times the aircraft left the water again before it settled
//   crashed, crashReason, touchAndGo
import {
  BANK_FREE_DEG,
  BANK_MAX_POINTS,
  BANK_WORST_DEG,
  BOUNCE_MAX_POINTS,
  BOUNCE_POINTS,
  CROSSWIND_ALLOWANCE_MAX_KT,
  CROSSWIND_BANK_ALLOWANCE_DEG_PER_KT,
  CROSSWIND_DRIFT_ALLOWANCE_KT_PER_KT,
  CROSSWIND_NOTABLE_KT,
  DRIFT_FREE_KT,
  DRIFT_MAX_POINTS,
  DRIFT_WORST_KT,
  FAIL_GRADE,
  GRADE_STEPS,
  GREASER_MAX_SINK_FPM,
  PERFECT_SCORE,
  PITCH_ADVICE,
  PITCH_FLAT_FREE_DEG,
  PITCH_FLAT_MAX_POINTS,
  PITCH_FLAT_WORST_DEG,
  PITCH_HIGH_FREE_DEG,
  PITCH_HIGH_MAX_POINTS,
  PITCH_HIGH_WORST_DEG,
  SINK_FIRM_FPM,
  SINK_FREE_FPM,
  SINK_HARD_FPM,
  SINK_MAX_POINTS,
  SINK_WORST_FPM,
  SPEED_FREE_KT,
  SPEED_MAX_POINTS,
  SPEED_WORST_KT,
} from './config.js';

const TITLES = { A: 'Smooth landing', B: 'Good landing', C: 'Fair landing', D: 'Rough landing', F: 'Poor landing' };
const GREASER_TITLE = 'Greaser';
const CRASH_TITLE = 'Crashed';

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Points lost for `value`: none up to `free`, all of `maxPoints` from `worst` on, linear in
 * between. Works in both directions (worst may be below free).
 */
export function penalty(value, free, worst, maxPoints) {
  const share = (value - free) / (worst - free);
  if (!(share > 0)) return 0; // also catches NaN
  return share < 1 ? share * maxPoints : maxPoints;
}

function crosswindAllowance(crosswindKt, perKt) {
  const crosswind = Math.min(Math.abs(finiteOr(crosswindKt, 0)), CROSSWIND_ALLOWANCE_MAX_KT);
  return crosswind * perKt;
}

/** The points each factor costs: [{ factor, points }], only the factors that cost something. */
export function landingDeductions(facts) {
  const bankFree = BANK_FREE_DEG + crosswindAllowance(facts.crosswindKt, CROSSWIND_BANK_ALLOWANCE_DEG_PER_KT);
  const driftFree = DRIFT_FREE_KT + crosswindAllowance(facts.crosswindKt, CROSSWIND_DRIFT_ALLOWANCE_KT_PER_KT);
  const bank = Math.abs(finiteOr(facts.bankDeg, 0));
  const drift = Math.abs(finiteOr(facts.driftKt, 0));
  const bounces = Math.max(0, finiteOr(facts.bounces, 0));
  const all = [
    { factor: 'sink', points: penalty(facts.sinkFpm, SINK_FREE_FPM, SINK_WORST_FPM, SINK_MAX_POINTS) },
    { factor: 'flat', points: penalty(facts.pitchDeg, PITCH_FLAT_FREE_DEG, PITCH_FLAT_WORST_DEG, PITCH_FLAT_MAX_POINTS) },
    { factor: 'tail', points: penalty(facts.pitchDeg, PITCH_HIGH_FREE_DEG, PITCH_HIGH_WORST_DEG, PITCH_HIGH_MAX_POINTS) },
    { factor: 'bank', points: penalty(bank, bankFree, bankFree + BANK_WORST_DEG - BANK_FREE_DEG, BANK_MAX_POINTS) },
    { factor: 'speed', points: penalty(facts.speedKt, SPEED_FREE_KT, SPEED_WORST_KT, SPEED_MAX_POINTS) },
    { factor: 'drift', points: penalty(drift, driftFree, driftFree + DRIFT_WORST_KT - DRIFT_FREE_KT, DRIFT_MAX_POINTS) },
    { factor: 'bounce', points: Math.min(BOUNCE_MAX_POINTS, bounces * BOUNCE_POINTS) },
  ];
  return all.filter(deduction => deduction.points > 0);
}

/** Letter for a score. A crash is always the failing grade. */
export function gradeForScore(score, crashed) {
  if (crashed) return FAIL_GRADE;
  for (const step of GRADE_STEPS) {
    if (score >= step.minScore) return step.grade;
  }
  return FAIL_GRADE;
}

function worstDeduction(deductions) {
  let worst = null;
  for (const deduction of deductions) {
    if (!worst || deduction.points > worst.points) worst = deduction;
  }
  return worst;
}

function side(value, negative, positive) {
  return value < 0 ? negative : positive;
}

function countWord(count) {
  if (count === 1) return 'once';
  if (count === 2) return 'twice';
  return count + ' times';
}

function remark(saw, advice) {
  return { saw, advice };
}

function sinkRemark(facts) {
  const sink = Math.round(facts.sinkFpm);
  if (sink >= SINK_HARD_FPM) return remark('Hard: ' + sink + ' ft/min.', 'Start the flare earlier and keep a little power on.');
  if (sink >= SINK_FIRM_FPM) return remark('Firm: ' + sink + ' ft/min.', 'Hold the nose up and let it settle.');
  return remark('A touch firm: ' + sink + ' ft/min.', 'Hold it off a moment longer.');
}

function flatRemark(facts) {
  const pitch = Math.round(facts.pitchDeg);
  if (pitch < 0) {
    return remark('Nose-down touchdown (' + pitch + '°): the float bows can dig in.', 'Flare to ' + PITCH_ADVICE + '.');
  }
  return remark('Flat touchdown: nose only ' + pitch + '° up.', 'Land on the heels of the floats, ' + PITCH_ADVICE + '.');
}

function tailRemark(facts) {
  return remark('Tail-low: ' + Math.round(facts.pitchDeg) + '° nose-up.', 'Ease the flare; ' + PITCH_ADVICE + ' is plenty.');
}

function bankRemark(facts) {
  const float = side(facts.bankDeg, 'Left', 'Right');
  const bank = Math.round(Math.abs(facts.bankDeg));
  return remark(float + ' float first: ' + bank + '° of bank.', 'Level the wings before touchdown.');
}

function speedRemark(facts) {
  return remark('Fast: ' + Math.round(facts.speedKt) + ' kt.', 'Full flaps, power back, and hold it off until it stops flying.');
}

function driftRemark(facts) {
  const direction = side(facts.driftKt, 'left', 'right');
  const drift = Math.round(Math.abs(facts.driftKt));
  return remark('Sliding ' + direction + ' at ' + drift + ' kt.', 'Point the nose along your track before touchdown.');
}

function bounceRemark(facts) {
  return remark('Bounced ' + countWord(facts.bounces) + '.', 'Hold the nose attitude after touchdown; do not push forward.');
}

/** What happened and what to do about it, per factor: facts -> { saw, advice }. */
const REMARKS = {
  sink: sinkRemark,
  flat: flatRemark,
  tail: tailRemark,
  bank: bankRemark,
  speed: speedRemark,
  drift: driftRemark,
  bounce: bounceRemark,
};

function remarkFor(factor, facts) {
  return REMARKS[factor](facts);
}

function crosswindNote(facts) {
  const crosswind = Math.abs(finiteOr(facts.crosswindKt, 0));
  if (crosswind < CROSSWIND_NOTABLE_KT) return '';
  return ' Well held in a ' + Math.round(crosswind) + ' kt crosswind.';
}

function praiseFigures(facts) {
  return Math.round(facts.sinkFpm) + ' ft/min, nose ' + Math.round(facts.pitchDeg) + '° up.';
}

function praise(facts, greaser) {
  return (greaser ? 'Greaser: ' : 'Smooth: ') + praiseFigures(facts) + crosswindNote(facts);
}

/** Which fault a crash reason points at (the core's wording), so that the advice fits the crash. */
const CRASH_CAUSES = [
  { hint: 'hard landing', factor: 'sink' },
  { hint: 'dug in', factor: 'flat' },
  { hint: 'nosed', factor: 'flat' },
  { hint: 'propeller', factor: 'flat' },
  { hint: 'wingtip', factor: 'bank' },
];

function crashFactor(reason, worst) {
  const text = reason.toLowerCase();
  const cause = CRASH_CAUSES.find(candidate => text.indexOf(candidate.hint) >= 0);
  if (cause) return cause.factor;
  return worst ? worst.factor : null;
}

function crashFeedback(facts, worst) {
  const reason = facts.crashReason ? String(facts.crashReason).replace(/\.$/, '') : 'the aircraft was wrecked';
  const factor = crashFactor(reason, worst);
  const advice = factor ? ' ' + remarkFor(factor, facts).advice : '';
  return 'Crashed: ' + reason + '.' + advice;
}

/** The one line of feedback: the costliest fault, or praise when there is none. */
export function landingFeedback(facts, deductions, greaser) {
  const worst = worstDeduction(deductions);
  if (facts.crashed) return crashFeedback(facts, worst);
  if (!worst) return praise(facts, greaser);
  const remark = remarkFor(worst.factor, facts);
  return remark.saw + ' ' + remark.advice;
}

/** What happened, without the advice: the short line on the screen ("Firm: 380 ft/min."). The logbook keeps the feedback. */
export function landingNote(facts, deductions) {
  const worst = worstDeduction(deductions);
  if (facts.crashed) return crashFeedback(facts, worst);
  if (!worst) return praiseFigures(facts);
  return remarkFor(worst.factor, facts).saw;
}

function isGreaser(grade, facts) {
  return grade === GRADE_STEPS[0].grade && facts.sinkFpm <= GREASER_MAX_SINK_FPM && !facts.bounces;
}

function titleFor(grade, facts, greaser) {
  if (facts.crashed) return CRASH_TITLE;
  if (greaser) return GREASER_TITLE;
  return TITLES[grade];
}

/**
 * Grades a landing. Returns the facts plus
 * { score, grade, title, feedback, note, deductions: [{ factor, points }] }.
 */
export function gradeLanding(facts) {
  const deductions = landingDeductions(facts);
  let lost = 0;
  for (const deduction of deductions) lost += deduction.points;
  const crashed = !!facts.crashed;
  const score = crashed ? 0 : Math.max(0, Math.round(PERFECT_SCORE - lost));
  const grade = gradeForScore(score, crashed);
  const greaser = isGreaser(grade, facts);
  return Object.assign({}, facts, {
    crashed,
    score,
    grade,
    title: titleFor(grade, facts, greaser),
    feedback: landingFeedback(facts, deductions, greaser),
    note: landingNote(facts, deductions),
    deductions: deductions.map(deduction => ({ factor: deduction.factor, points: Math.round(deduction.points * 10) / 10 })),
  });
}
