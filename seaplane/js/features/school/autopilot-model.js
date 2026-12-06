// The instructor's hands: flies a phase's targets (phase-model.js) with the same controls a pilot has,
// { pitch, roll, yaw, throttle, flaps } (docs/ARCHITECTURE.md 3), smoothly. Pure.
//
// - Lateral: follow the leg's line. The track to fly turns toward the line in proportion to the distance off it
//   (the line-up law); the heading to fly allows for the wind (the crab); the bank to that heading is limited and
//   rolls in at a steady rate. On the water the rudder keeps the nose on the line.
// - Vertical: on the water and at rotation an attitude; in the climb the attitude that holds the climb speed;
//   on a path (level, descending, final) the vertical speed that keeps to the path; the flare aims for a sink
//   that shrinks with the height.
// - Power: fixed (full, idle) or holding the speed, from a feed-forward value; the lever moves at a steady rate.
//
// `f` is the flight object of phase-model.js; `t` the targets. Angles in the flight object are in degrees.

import { angleDiffDeg, joinTrackDeg } from './circuit-model.js';

const D2R = Math.PI / 180;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const toward = (from, to, step) => (to > from ? Math.min(to, from + step) : Math.max(to, from - step));

/** A fresh autopilot. Prime it with the flight before it first flies (primeAutopilot). */
export function createAutopilot() {
  return {
    bankDeg: 0,
    throttle: 0,
    vsIntegral: 0,
    powerIntegral: 0,
    climbIntegralDeg: 0,
    attitudeIntegral: 0,
    /** the vertical speed aimed for on a path (m/s), moving gently toward the one wanted */
    vsAim: 0,
    /** the airspeed last step and its smoothed rate of change (kt/s) */
    lastKt: 0,
    ktRate: 0,
    vertical: null,
    speedBy: null,
    /** what it decided last step, for the coach pad and tests */
    headingDeg: 0,
    trackDeg: 0,
  };
}

/** Takes over from the flight as it is: no jump in bank or power, integrators empty. */
export function primeAutopilot(ap, f) {
  ap.bankDeg = f.onWater ? 0 : f.bankDeg;
  ap.throttle = f.throttle;
  ap.vsIntegral = 0;
  ap.powerIntegral = 0;
  ap.climbIntegralDeg = 0;
  ap.attitudeIntegral = 0;
  ap.vsAim = f.vsMs;
  ap.lastKt = f.kt;
  ap.ktRate = 0;
  ap.vertical = null;
  ap.speedBy = null;
  return ap;
}

/** The heading (degrees) that makes good a ground track in a wind: the crab angle into it. */
export function crabHeadingDeg(trackDeg, airspeedMs, windX, windZ) {
  const tr = trackDeg * D2R;
  const rightX = Math.cos(tr);
  const rightZ = Math.sin(tr);
  const across = windX * rightX + windZ * rightZ; // wind blowing toward the right of the track
  if (airspeedMs < 5) return trackDeg;
  const crab = Math.asin(clamp(-across / airspeedMs, -0.6, 0.6)) / D2R;
  return (trackDeg + crab + 360) % 360;
}

function lateral(ap, f, t, circuit, dt, cfg, out) {
  const a = cfg.AUTOPILOT;
  const leg = circuit.legs[t.leg];
  if (t.lateral === 'water') {
    ap.trackDeg = joinTrackDeg(leg, f.x, f.z, a.INTERCEPT_FINAL_DEG_PER_M, 10);
    ap.headingDeg = ap.trackDeg;
    ap.bankDeg = 0;
    out.roll = 0;
    out.yaw = clamp(-angleDiffDeg(f.headingDeg, ap.headingDeg) * a.WATER_YAW_PER_DEG, -1, 1);
    return;
  }
  ap.trackDeg = joinTrackDeg(leg, f.x, f.z, t.interceptDegPerM, t.interceptMaxDeg);
  ap.headingDeg = crabHeadingDeg(ap.trackDeg, f.kt / cfg.UNITS.KT_PER_MS, f.windX, f.windZ);
  const wanted = clamp(angleDiffDeg(ap.headingDeg, f.headingDeg) * a.BANK_PER_HEADING_DEG, -t.bankMaxDeg, t.bankMaxDeg);
  ap.bankDeg = toward(ap.bankDeg, wanted, a.BANK_RATE_DEG_S * dt);
  out.roll = ap.bankDeg / a.ROLL_FULL_BANK_DEG;
  out.yaw = 0;
}

function holdAttitude(f, attitudeDeg, a) {
  return clamp((attitudeDeg - f.pitchDeg) * D2R * a.ATTITUDE_GAIN, -a.ATTITUDE_INPUT_MAX, a.ATTITUDE_INPUT_MAX);
}

function climbPitch(ap, f, t, dt, a) {
  const fast = f.kt - t.speedKt;
  ap.climbIntegralDeg = clamp(ap.climbIntegralDeg + fast * a.CLIMB_ATTITUDE_I * dt, -a.CLIMB_ATTITUDE_I_MAX_DEG, a.CLIMB_ATTITUDE_I_MAX_DEG);
  const attitude = clamp(a.CLIMB_ATTITUDE_DEG + fast * a.CLIMB_ATTITUDE_PER_KT + ap.climbIntegralDeg,
    a.CLIMB_ATTITUDE_MIN_DEG, a.CLIMB_ATTITUDE_MAX_DEG);
  const error = (attitude - f.pitchDeg) * D2R;
  ap.attitudeIntegral = clamp(ap.attitudeIntegral + error * a.ATTITUDE_I * dt, -a.ATTITUDE_I_MAX, a.ATTITUDE_I_MAX);
  return clamp(error * a.ATTITUDE_GAIN + ap.attitudeIntegral - f.pitchRateRad * a.PITCH_DAMPING, -a.ATTITUDE_INPUT_MAX, a.ATTITUDE_INPUT_MAX);
}

function pathPitch(ap, f, t, dt, a) {
  const wantedVs = t.vsRefMs + clamp((t.heightM - f.heightM) * a.PATH_VS_PER_M, -a.PATH_VS_MAX_MS, a.PATH_VS_MAX_MS);
  ap.vsAim = toward(ap.vsAim, wantedVs, a.VS_SLEW_MS2 * dt);
  const error = ap.vsAim - f.vsMs;
  ap.vsIntegral = clamp(ap.vsIntegral + error * a.VS_I * dt, -a.VS_I_MAX, a.VS_I_MAX);
  return clamp(error * a.VS_GAIN + ap.vsIntegral - f.pitchRateRad * a.PITCH_DAMPING, -a.PITCH_INPUT_MAX, a.PITCH_INPUT_MAX);
}

function flarePitch(f, a) {
  const wantedVs = a.FLARE_VS_MS + a.FLARE_VS_PER_M * Math.max(0, f.heightM);
  const law = (wantedVs - f.vsMs) * a.FLARE_VS_GAIN - f.pitchRateRad * a.PITCH_DAMPING;
  const pitch = clamp(Math.max(law, holdAttitude(f, a.FLARE_ATTITUDE_MIN_DEG, a)), 0, a.PITCH_INPUT_MAX);
  return f.pitchDeg > a.FLARE_ATTITUDE_MAX_DEG ? Math.min(pitch, 0) : pitch;
}

function vertical(ap, f, t, dt, cfg) {
  const a = cfg.AUTOPILOT;
  if (t.vertical !== ap.vertical) {
    ap.vertical = t.vertical;
    ap.vsIntegral = 0;
    ap.climbIntegralDeg = 0;
    ap.attitudeIntegral = 0;
    ap.vsAim = f.vsMs;
  }
  switch (t.vertical) {
    case 'water': return holdAttitude(f, a.RUN_ATTITUDE_DEG, a);
    case 'rotate': return holdAttitude(f, a.ROTATE_ATTITUDE_DEG, a);
    case 'climb': return climbPitch(ap, f, t, dt, a);
    case 'path': return pathPitch(ap, f, t, dt, a);
    case 'flare': return flarePitch(f, a);
    default: return a.ROLLOUT_STICK;
  }
}

function trackSpeedRate(ap, f, dt, a) {
  if (dt > 0) ap.ktRate += ((f.kt - ap.lastKt) / dt - ap.ktRate) * Math.min(1, dt / a.SPEED_RATE_SMOOTH_S);
  ap.lastKt = f.kt;
}

function power(ap, f, t, dt, cfg) {
  const a = cfg.AUTOPILOT;
  trackSpeedRate(ap, f, dt, a);
  if (t.speedBy !== ap.speedBy) {
    ap.speedBy = t.speedBy;
    ap.powerIntegral = 0;
  }
  let wanted = t.power;
  if (t.speedBy === 'power') {
    const slow = t.speedKt - f.kt;
    ap.powerIntegral = clamp(ap.powerIntegral + slow * a.POWER_I * dt, -a.POWER_I_MAX, a.POWER_I_MAX);
    wanted = clamp(t.powerBase + slow * a.POWER_PER_KT - ap.ktRate * a.POWER_PER_KT_S + ap.powerIntegral, a.POWER_MIN, 1);
  }
  ap.throttle = toward(ap.throttle, clamp(wanted == null ? ap.throttle : wanted, 0, 1), a.THROTTLE_RATE_S * dt);
  return ap.throttle;
}

/**
 * One step: the control command for the targets `t` given the flight `f`, written into `out`
 * ({ pitch, roll, yaw, throttle, flaps }) and returned.
 */
export function stepAutopilot(ap, f, t, circuit, dt, cfg, out) {
  lateral(ap, f, t, circuit, dt, cfg, out);
  out.pitch = vertical(ap, f, t, dt, cfg);
  out.throttle = power(ap, f, t, dt, cfg);
  out.flaps = t.flaps;
  return out;
}
