// The traffic pilot's hands: flies the targets of the plan (plan-model.js) with the controls a pilot has,
// { pitch, roll, yaw, throttle, flaps } (docs/ARCHITECTURE.md 3), and the trim wheel. Pure.
// The same control laws as Landing school's instructor (js/features/school/autopilot-model.js, not imported:
// features do not import each other), for a heading instead of a circuit leg, plus taxiing and auto-trim.
//
// - Lateral: in the air a bank toward the heading, limited and rolled in at a steady rate (full roll input
//   commands 60° of bank in the flight model); on the water the rudder keeps the nose on the heading.
// - Vertical: on the water and at rotation an attitude; in the climb the attitude that holds the climb speed;
//   on a path the vertical speed that keeps to the height (down at most t.vsDownMaxMs when set: a planned descending
//   turn); the flare a sink that shrinks with the height.
// - Power: fixed, holding the airspeed (feed-forward plus a PI law) or the taxi speed over the water.
// - Trim: the wheel follows a held pitch input, so the integrators need not hold it.
//
// `f` is a flight snapshot (flight-model.js readFlight); `t` the targets; angles in degrees unless named Rad.

import { angleDiffDeg, clamp } from './geo-model.js';

const D2R = Math.PI / 180;
const toward = (from, to, step) => (to > from ? Math.min(to, from + step) : Math.max(to, from - step));

/** A fresh autopilot. */
export function createAutopilot() {
  return {
    bankDeg: 0,
    throttle: 0,
    trim: 0,
    vsIntegral: 0,
    powerIntegral: 0,
    taxiIntegral: 0,
    climbIntegralDeg: 0,
    attitudeIntegral: 0,
    vsAim: 0,
    lastKt: 0,
    ktRate: 0,
    vertical: null,
    speedBy: null,
  };
}

/** Takes over a flight as it is: no jump in bank or power, integrators empty. */
export function primeAutopilot(ap, f) {
  ap.bankDeg = f.onWater ? 0 : f.bankDeg;
  ap.throttle = f.throttle;
  ap.vsIntegral = 0;
  ap.powerIntegral = 0;
  ap.taxiIntegral = 0;
  ap.climbIntegralDeg = 0;
  ap.attitudeIntegral = 0;
  ap.vsAim = f.vsMs;
  ap.lastKt = f.kt;
  ap.ktRate = 0;
  ap.vertical = null;
  ap.speedBy = null;
  return ap;
}

/** The bank (degrees) toward a heading: in proportion to the heading error, within bankMaxDeg. */
export function bankForHeadingDeg(headingNowDeg, headingDeg, bankMaxDeg, a) {
  return clamp(angleDiffDeg(headingDeg, headingNowDeg) * a.BANK_PER_HEADING_DEG, -bankMaxDeg, bankMaxDeg);
}

function lateral(ap, f, t, dt, a, out) {
  if (t.lateral === 'water' || f.onWater) {
    ap.bankDeg = 0;
    out.roll = 0;
    out.yaw = t.lateral === 'none' ? 0 : clamp(angleDiffDeg(t.headingDeg, f.headingDeg) * a.WATER_YAW_PER_DEG, -1, 1);
    return;
  }
  const wanted = bankForHeadingDeg(f.headingDeg, t.headingDeg, t.bankMaxDeg || a.BANK_MAX_DEG, a);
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

/** The vertical speed (m/s) to aim for on a path: its own plus a correction toward the height, limited. */
export function pathVsMs(t, f, a) {
  const down = t.vsDownMaxMs || a.PATH_VS_MAX_MS;
  return (t.vsRefMs || 0) + clamp((t.heightM - f.heightM) * a.PATH_VS_PER_M, -down, a.PATH_VS_MAX_MS);
}

function pathPitch(ap, f, t, dt, a) {
  ap.vsAim = toward(ap.vsAim, pathVsMs(t, f, a), a.VS_SLEW_MS2 * dt);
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

function vertical(ap, f, t, dt, a) {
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
    case 'rollout': return a.ROLLOUT_STICK;
    default: return 0;
  }
}

function trackSpeedRate(ap, f, dt, a) {
  if (dt > 0) ap.ktRate += ((f.kt - ap.lastKt) / dt - ap.ktRate) * Math.min(1, dt / a.SPEED_RATE_SMOOTH_S);
  ap.lastKt = f.kt;
}

function airPower(ap, f, t, dt, a) {
  const slow = t.speedKt - f.kt;
  ap.powerIntegral = clamp(ap.powerIntegral + slow * a.POWER_I * dt, -a.POWER_I_MAX, a.POWER_I_MAX);
  return clamp(t.powerBase + slow * a.POWER_PER_KT - ap.ktRate * a.POWER_PER_KT_S + ap.powerIntegral, a.POWER_MIN, 1);
}

function taxiPower(ap, f, t, dt, a) {
  const slow = t.taxiMs - f.gsMs;
  ap.taxiIntegral = clamp(ap.taxiIntegral + slow * a.TAXI_POWER_I * dt, -a.TAXI_POWER_I_MAX, a.TAXI_POWER_I_MAX);
  return clamp(slow * a.TAXI_POWER_PER_MS + ap.taxiIntegral, 0, a.TAXI_POWER_MAX);
}

function power(ap, f, t, dt, a) {
  trackSpeedRate(ap, f, dt, a);
  if (t.speedBy !== ap.speedBy) {
    ap.speedBy = t.speedBy;
    ap.powerIntegral = 0;
    ap.taxiIntegral = 0;
  }
  let wanted = t.power;
  if (t.speedBy === 'power') wanted = airPower(ap, f, t, dt, a);
  else if (t.speedBy === 'taxi') wanted = taxiPower(ap, f, t, dt, a);
  // taxiing the lever follows the law at once (small changes); in the air it moves at a steady rate
  const rate = t.speedBy === 'taxi' ? 1 : a.THROTTLE_RATE_S;
  ap.throttle = toward(ap.throttle, clamp(wanted == null ? ap.throttle : wanted, 0, 1), rate * dt);
  return ap.throttle;
}

/** The trim wheel follows the pitch input held in steady flight in the air; on the water it goes back to take-off trim. */
function trim(ap, f, t, pitch, dt, a) {
  const steady = !f.onWater && (t.vertical === 'path' || t.vertical === 'climb');
  if (steady) ap.trim += clamp(pitch * a.TRIM_PER_INPUT_S, -a.TRIM_RATE_S, a.TRIM_RATE_S) * dt;
  else if (f.onWater) ap.trim = toward(ap.trim, 0, a.TRIM_RATE_S * dt);
  ap.trim = clamp(ap.trim, -1, 1);
  return ap.trim;
}

/**
 * One step: the controls for the targets `t` given the flight `f`, written into `out`
 * ({ pitch, roll, yaw, throttle, flaps, trim }) and returned.
 */
export function stepAutopilot(ap, f, t, dt, a, out) {
  lateral(ap, f, t, dt, a, out);
  out.pitch = vertical(ap, f, t, dt, a);
  out.throttle = power(ap, f, t, dt, a);
  out.flaps = t.flaps;
  out.trim = trim(ap, f, t, out.pitch, dt, a);
  return out;
}
