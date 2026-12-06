// Search and rescue: what the stranded people are doing, and how they hold themselves doing it. A small state
// machine for the whole party (waving while they wait, jumping when the aircraft comes close, coming aboard, gone,
// coming ashore at the pier, waving their thanks) and the pose of one figure at a time in each of those: joint
// angles for a figure made of pivots (figure-view.js). Pure: no THREE, nothing allocated per frame.
import { RESCUE } from '../config.js';
import { TWO_PI, clamp } from '../shared/geometry.js';

export const PHASE = Object.freeze({
  WAVE: 'wave',
  CHEER: 'cheer',
  BOARD: 'board',
  ABOARD: 'aboard',
  ASHORE: 'ashore',
  THANKS: 'thanks',
});

/** The poses a figure can hold (writePose). */
export const POSE = Object.freeze({
  WAVE: 'wave',
  CHEER: 'cheer',
  RUN: 'run',
  SWIM: 'swim',
  CLIMB: 'climb',
  WALK: 'walk',
  THANKS: 'thanks',
});

const LEG_M = 0.92; // hip to sole: what a crouch lowers the hips by, per (1 - cos) of the bend
const TEMPO_MIN = 0.88;
const TEMPO_SPREAD = 0.3;

/* ---------- the party ---------- */

/**
 * createCrowd(count, rand) -> { phase, sinceS, moveS, staggerS, members: [{ offset, tempo }] }
 * offset (radians) and tempo keep the figures out of step with each other.
 */
export function createCrowd(count, rand, cfg = RESCUE) {
  const members = [];
  for (let i = 0; i < count; i++) members.push({ offset: rand() * TWO_PI, tempo: TEMPO_MIN + rand() * TEMPO_SPREAD });
  return { phase: PHASE.WAVE, sinceS: 0, moveS: 0, staggerS: cfg.BOARD_STAGGER_S, members };
}

function enter(crowd, phase) {
  crowd.phase = phase;
  crowd.sinceS = 0;
}

/** Waving, or jumping while the aircraft is near: near and far differ, so they do not flicker at the edge. */
function waitingPhase(phase, planeDistanceM, cfg) {
  if (phase === PHASE.WAVE && planeDistanceM <= cfg.CHEER_NEAR_M) return PHASE.CHEER;
  if (phase === PHASE.CHEER && planeDistanceM > cfg.CHEER_FAR_M) return PHASE.WAVE;
  return phase;
}

/** How long the whole party takes over a move in which each sets off a little after the one before (s). */
export function moveSeconds(crowd) {
  return crowd.moveS + crowd.staggerS * Math.max(0, crowd.members.length - 1);
}

/** One step of the party's time. planeDistanceM: how far the aircraft is from them. */
export function stepCrowd(crowd, dt, planeDistanceM, cfg = RESCUE) {
  crowd.sinceS += dt;
  if (crowd.phase === PHASE.WAVE || crowd.phase === PHASE.CHEER) {
    const next = waitingPhase(crowd.phase, planeDistanceM, cfg);
    if (next !== crowd.phase) enter(crowd, next);
    return;
  }
  if (crowd.sinceS < moveSeconds(crowd)) return;
  if (crowd.phase === PHASE.BOARD) enter(crowd, PHASE.ABOARD);
  if (crowd.phase === PHASE.ASHORE) enter(crowd, PHASE.THANKS);
}

/** They set off for the aircraft, distanceM away: a sprint and a swim, never long. */
export function startBoarding(crowd, distanceM, cfg = RESCUE) {
  crowd.moveS = clamp(distanceM / cfg.BOARD_SPEED_MS, cfg.BOARD_MIN_S, cfg.BOARD_MAX_S);
  enter(crowd, PHASE.BOARD);
}

/** They climb out at the pier: each takes moveS over the ladder and the walk to their place. */
export function startAshore(crowd, moveS) {
  crowd.moveS = moveS;
  enter(crowd, PHASE.ASHORE);
}

/** How far member `index` has got through the move of the phase, 0..1. */
export function memberProgress(crowd, index) {
  if (crowd.moveS <= 0) return 1;
  return clamp((crowd.sinceS - index * crowd.staggerS) / crowd.moveS, 0, 1);
}

export function isAboard(crowd) {
  return crowd.phase === PHASE.ABOARD;
}

/** Is anybody to be seen? Not once everyone is in the cabin. */
export function isVisible(crowd) {
  return crowd.phase !== PHASE.ABOARD;
}

/**
 * The pose a figure holds: by the party's phase and, on the move, by where the figure is (swimming: out of its
 * depth; climbing: on the pier's ladder).
 */
export function poseKind(phase, swimming, climbing) {
  if (phase === PHASE.BOARD) return swimming ? POSE.SWIM : POSE.RUN;
  if (phase === PHASE.ASHORE) return climbing ? POSE.CLIMB : POSE.WALK;
  if (phase === PHASE.CHEER) return POSE.CHEER;
  if (phase === PHASE.THANKS) return POSE.THANKS;
  return POSE.WAVE;
}

/* ---------- one figure's pose ---------- */

/**
 * A pose: angles in radians, lengths in metres. Arms: raise is out to the side and up (0 hanging, PI straight up),
 * fwd swings forward, elbow bends the forearm inward, elbowFwd forward. Legs: leg swings the thigh forward, knee
 * bends the shin back. hop lifts the whole figure, drop lowers the hips (a crouch), lean pitches the body forward
 * about the hips, sway rolls it.
 */
export function createPose() {
  return {
    hop: 0, drop: 0, lean: 0, sway: 0,
    raiseL: 0, raiseR: 0, fwdL: 0, fwdR: 0, elbowL: 0, elbowR: 0, elbowFwdL: 0, elbowFwdR: 0,
    legL: 0, legR: 0, kneeL: 0, kneeR: 0,
  };
}

function clearPose(pose) {
  for (const key in pose) pose[key] = 0;
  return pose;
}

function crouch(pose, bend) {
  pose.legL = bend;
  pose.legR = bend;
  pose.kneeL = bend * 2;
  pose.kneeR = bend * 2;
  pose.drop = LEG_M * (1 - Math.cos(bend));
}

const WAVE = Object.freeze({ rate: 5.4, raise: 2.5, sweep: 0.42, elbow: 0.5, elbowSweep: 0.4, sway: 0.07, bounce: 0.12 });

/** Both arms overhead, sweeping from side to side together, the body swaying with them. */
function wave(pose, timeS, member) {
  const beat = timeS * WAVE.rate * member.tempo + member.offset;
  const sweep = Math.sin(beat);
  pose.raiseL = WAVE.raise + WAVE.sweep * sweep;
  pose.raiseR = WAVE.raise - WAVE.sweep * sweep;
  pose.elbowL = WAVE.elbow + WAVE.elbowSweep * Math.sin(beat - 0.7);
  pose.elbowR = WAVE.elbow - WAVE.elbowSweep * Math.sin(beat - 0.7);
  pose.sway = WAVE.sway * sweep;
  crouch(pose, WAVE.bounce * Math.abs(Math.cos(beat)));
}

const CHEER = Object.freeze({
  periodS: 0.66, crouchShare: 0.3, heightM: 0.42, crouch: 0.62, tuck: 0.55,
  raiseLow: 1.9, raiseHigh: 2.95, shake: 0.34, shakeRate: 17, elbow: 0.35,
});

/** Where a jump cycle is: 0..1, the first crouchShare of it on the ground. */
function jumpCycle(timeS, member) {
  const turns = (timeS * member.tempo) / CHEER.periodS + member.offset / TWO_PI;
  return turns - Math.floor(turns);
}

/** Jumping on the spot, arms thrown up at the top and shaking: a crouch, the leap, a tuck in the air. */
function cheer(pose, timeS, member) {
  const cycle = jumpCycle(timeS, member);
  const grounded = cycle < CHEER.crouchShare;
  const air = grounded ? 0 : (cycle - CHEER.crouchShare) / (1 - CHEER.crouchShare);
  const up = grounded ? 0 : 4 * air * (1 - air);
  if (grounded) crouch(pose, CHEER.crouch * Math.sin(Math.PI * cycle / CHEER.crouchShare));
  else crouch(pose, CHEER.tuck * up * 0.5);
  pose.drop = grounded ? pose.drop : 0;
  pose.hop = CHEER.heightM * up;
  const shake = CHEER.shake * Math.sin(timeS * CHEER.shakeRate + member.offset);
  const raise = CHEER.raiseLow + (CHEER.raiseHigh - CHEER.raiseLow) * (grounded ? 0.35 : 0.35 + 0.65 * up);
  pose.raiseL = raise + shake;
  pose.raiseR = raise - shake;
  pose.elbowL = CHEER.elbow;
  pose.elbowR = CHEER.elbow;
  pose.lean = grounded ? 0.18 * Math.sin(Math.PI * cycle / CHEER.crouchShare) : -0.06 * up;
}

/** A stride: legs and arms swinging against each other, knees lifting; `gait` sets how big and how fast. */
function stride(pose, timeS, member, gait) {
  const beat = timeS * gait.rate * member.tempo + member.offset;
  const swing = Math.sin(beat);
  pose.legL = gait.leg * swing;
  pose.legR = -gait.leg * swing;
  pose.kneeL = gait.knee * Math.max(0, Math.cos(beat)) + gait.kneeRest;
  pose.kneeR = gait.knee * Math.max(0, -Math.cos(beat)) + gait.kneeRest;
  pose.fwdL = -gait.arm * swing;
  pose.fwdR = gait.arm * swing;
  pose.elbowFwdL = gait.elbow;
  pose.elbowFwdR = gait.elbow;
  pose.lean = gait.lean;
  pose.hop = gait.bounce * Math.abs(swing);
}

const RUN = Object.freeze({ rate: 13, leg: 0.85, knee: 1.25, kneeRest: 0.2, arm: 0.95, elbow: 1.35, lean: 0.26, bounce: 0.09 });
const WALK = Object.freeze({ rate: 7.5, leg: 0.46, knee: 0.6, kneeRest: 0.06, arm: 0.42, elbow: 0.35, lean: 0.05, bounce: 0.03 });
const SWIM = Object.freeze({ rate: 8.5, lean: 1.2, kick: 0.26, kickRate: 2.4, knee: 0.2, trail: 0.12 });

/** A crawl: the body flat in the water, the arms going over one after the other, the legs kicking. */
function swim(pose, timeS, member) {
  const beat = timeS * SWIM.rate * member.tempo + member.offset;
  pose.lean = SWIM.lean;
  pose.fwdL = beat % TWO_PI;
  pose.fwdR = (beat + Math.PI) % TWO_PI;
  pose.legL = SWIM.kick * Math.sin(beat * SWIM.kickRate) + SWIM.trail;
  pose.legR = -SWIM.kick * Math.sin(beat * SWIM.kickRate) + SWIM.trail;
  pose.kneeL = SWIM.knee;
  pose.kneeR = SWIM.knee;
}

const CLIMB = Object.freeze({ rate: 9, reach: 2.3, pull: 0.55, elbow: 0.7, leg: 0.75, knee: 1.0, lean: 0.12 });

/** Up a ladder: hands reaching for the next rung in turn, knees coming up after them. */
function climb(pose, timeS, member) {
  const beat = timeS * CLIMB.rate * member.tempo + member.offset;
  const pull = Math.sin(beat);
  pose.fwdL = CLIMB.reach + CLIMB.pull * pull;
  pose.fwdR = CLIMB.reach - CLIMB.pull * pull;
  pose.elbowFwdL = CLIMB.elbow * (1 - pull) / 2;
  pose.elbowFwdR = CLIMB.elbow * (1 + pull) / 2;
  pose.legL = CLIMB.leg * Math.max(0, -pull);
  pose.legR = CLIMB.leg * Math.max(0, pull);
  pose.kneeL = CLIMB.knee * Math.max(0, -pull);
  pose.kneeR = CLIMB.knee * Math.max(0, pull);
  pose.lean = CLIMB.lean;
}

const THANKS = Object.freeze({ rate: 6.2, raise: 2.7, sweep: 0.4, elbow: 0.45, rest: 0.12, hopEvery: 0.33, hopM: 0.16 });

/** Safe ashore: one arm up and waving (every other figure both), a little hop of joy now and then. */
function thanks(pose, timeS, member) {
  const beat = timeS * THANKS.rate * member.tempo + member.offset;
  const sweep = Math.sin(beat);
  const both = member.tempo > TEMPO_MIN + TEMPO_SPREAD / 2;
  pose.raiseR = THANKS.raise - THANKS.sweep * sweep;
  pose.elbowR = THANKS.elbow - 0.3 * Math.sin(beat - 0.7);
  pose.raiseL = both ? THANKS.raise + THANKS.sweep * sweep : THANKS.rest;
  pose.elbowL = both ? THANKS.elbow + 0.3 * Math.sin(beat - 0.7) : 0.15;
  pose.sway = 0.05 * sweep;
  const joy = Math.max(0, Math.sin(beat * THANKS.hopEvery));
  pose.hop = THANKS.hopM * joy * joy * joy * Math.abs(Math.sin(beat));
}

const WRITERS = Object.freeze({
  [POSE.WAVE]: wave,
  [POSE.CHEER]: cheer,
  [POSE.RUN]: (pose, timeS, member) => stride(pose, timeS, member, RUN),
  [POSE.WALK]: (pose, timeS, member) => stride(pose, timeS, member, WALK),
  [POSE.SWIM]: swim,
  [POSE.CLIMB]: climb,
  [POSE.THANKS]: thanks,
});

/** Writes the pose of `kind` at timeS for a member ({ offset, tempo }) into `pose` (createPose) and returns it. */
export function writePose(kind, timeS, member, pose) {
  clearPose(pose);
  (WRITERS[kind] || wave)(pose, timeS, member);
  return pose;
}
