// The speeds this aircraft should fly, for its flaps and mass: the stall, the slowest safe speed, the final
// approach and the touchdown. All grow with the square root of the mass, like the stall (lift = weight).
// Pure: no DOM, no BABYLON, no sim.
import {
  APPROACH_SPEED_KT,
  CLIMB_SPEED_KT,
  LANDING_SPEED_KT,
  REFERENCE_MASS_KG,
  SPEED_SAFE_KT,
  STALL_ADVICE_KT,
  STALL_KT_BY_FLAPS,
  STALL_MARGIN_KT,
  TOUCHDOWN_BAND_KT,
} from './config.js';

/** How much the speeds grow at this mass: sqrt(mass / reference); 1 when the mass is not known. */
export function massFactor(massKg) {
  const mass = massKg > 0 ? massKg : REFERENCE_MASS_KG;
  return Math.sqrt(mass / REFERENCE_MASS_KG);
}

function notchOf(flaps) {
  return Math.max(0, Math.min(STALL_KT_BY_FLAPS.length - 1, Math.round(flaps) || 0));
}

/** 1 g stall speed in kt for a flap notch and mass (config STALL_KT_BY_FLAPS). */
export function stallSpeedKt(flaps, massKg) {
  return STALL_KT_BY_FLAPS[notchOf(flaps)] * massFactor(massKg);
}

/** The slowest speed to fly with these flaps: the advice (60 kt, scaled) but never less than the stall plus a margin. */
export function minFlyingSpeedKt(flaps, massKg) {
  const advice = Math.round(STALL_ADVICE_KT * massFactor(massKg));
  const margin = Math.ceil(stallSpeedKt(flaps, massKg) + STALL_MARGIN_KT);
  return Math.max(advice, margin);
}

/** Landing school's final approach speed with flaps 30, scaled with the mass. */
export function approachSpeedKt(massKg) {
  return Math.round(APPROACH_SPEED_KT * massFactor(massKg));
}

/** The best climb speed, scaled with the mass. */
export function climbSpeedKt(massKg) {
  return Math.round(CLIMB_SPEED_KT * massFactor(massKg));
}

/** Touchdown airspeed with flaps 30: { low, high } around the help text's 60 kt, scaled with the mass. */
export function touchdownBandKt(massKg) {
  const centre = LANDING_SPEED_KT * massFactor(massKg);
  return { low: Math.round(centre - TOUCHDOWN_BAND_KT), high: Math.round(centre + TOUCHDOWN_BAND_KT) };
}

/** Fastest touchdown that is not "too fast": the flight log's free limit, or the top of the band when heavier. */
export function touchdownLimitKt(massKg) {
  return Math.max(SPEED_SAFE_KT, touchdownBandKt(massKg).high);
}
