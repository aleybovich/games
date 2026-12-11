// Take-off performance: the estimated run from rest to lift-off. Pure: no DOM, no THREE, no sim.
// The short lake mission plans its load and its way out with it (aircraft service estimateRun()).
//
// The run estimate is a small physical model fitted to runs measured in the real flight physics
// (see config.js for the fit and its errors):
//   - the run grows a little faster than the mass (the lift-off speed grows with its square root) ...
//   - ... and with the thrust margin: (thrust limit - mass) shrinks as the floats sit deeper and
//     the drag grows, which makes heavy take-offs disproportionately long;
//   - a headwind lowers the ground speed needed at lift-off, a tailwind raises it.
import {
  LIFTOFF_AIRSPEED_MS,
  TAKEOFF_EXTRA_POWER_SHARE,
  TAKEOFF_REF_MASS_KG,
  TAKEOFF_HEADWIND_EXPONENT,
  TAKEOFF_MASS_EXPONENT,
  TAKEOFF_REF_RUN_M,
  TAKEOFF_TAILWIND_EXPONENT,
  TAKEOFF_WIND_FACTOR_MAX,
  TAKEOFF_WIND_FACTOR_MIN,
  THRUST_LIMIT_MASS_KG,
} from './config.js';

const MAX_FLAP_NOTCH = TAKEOFF_REF_RUN_M.length - 1;

function flapIndex(flapNotch) {
  const notch = Math.round(flapNotch);
  if (!(notch > 0)) return 0; // also catches NaN
  return notch < MAX_FLAP_NOTCH ? notch : MAX_FLAP_NOTCH;
}

/** A lift scale as given, or 1 (the standard wing) when it is missing or not a positive number. */
function liftOr1(liftScale) {
  return liftScale > 0 ? liftScale : 1;
}

/**
 * Airspeed (m/s) at which the floats leave the water at this mass and flap notch. A wing with more
 * lift (liftScale above 1, aircraft.fit) flies at a speed lower by its square root.
 */
export function liftoffAirspeedMs(massKg, flapNotch, liftScale) {
  return LIFTOFF_AIRSPEED_MS[flapIndex(flapNotch)] * Math.sqrt(massKg / TAKEOFF_REF_MASS_KG / liftOr1(liftScale));
}

/**
 * Take-off run in still air, metres. Infinity when the engine cannot get this weight off the water.
 * The run goes with the square of the lift-off speed, so a wing with liftScale times the lift needs
 * the run divided by it.
 */
export function stillAirRunM(massKg, flapNotch, powerScale, liftScale) {
  const power = powerScale == null ? 1 : powerScale;
  const effective = power > 1 ? 1 + (power - 1) * TAKEOFF_EXTRA_POWER_SHARE : power;
  const thrustMarginKg = effective * THRUST_LIMIT_MASS_KG - massKg;
  if (!(thrustMarginKg > 0)) return Infinity; // also catches NaN and a stopped engine
  const massRatio = massKg / TAKEOFF_REF_MASS_KG;
  const refMarginKg = THRUST_LIMIT_MASS_KG - TAKEOFF_REF_MASS_KG;
  const run = TAKEOFF_REF_RUN_M[flapIndex(flapNotch)] * Math.pow(massRatio, TAKEOFF_MASS_EXPONENT) * (refMarginKg / thrustMarginKg);
  return run / liftOr1(liftScale);
}

/** Factor a headwind (m/s, negative = tailwind) applies to the still-air run. */
export function windRunFactor(headwindMs, liftoffMs) {
  const wind = Number.isFinite(headwindMs) ? headwindMs : 0;
  const groundSpeedShare = 1 - wind / liftoffMs;
  if (groundSpeedShare <= 0) return TAKEOFF_WIND_FACTOR_MIN;
  const exponent = wind >= 0 ? TAKEOFF_HEADWIND_EXPONENT : TAKEOFF_TAILWIND_EXPONENT;
  const factor = Math.pow(groundSpeedShare, exponent);
  return Math.min(TAKEOFF_WIND_FACTOR_MAX, Math.max(TAKEOFF_WIND_FACTOR_MIN, factor));
}

/**
 * Estimated distance from standstill to lift-off, in metres, for a full-power take-off with the
 * nose held up. input: { massKg, flapNotch, headwindMs, powerScale, liftScale (optional, 1) }.
 * Infinity = will not fly.
 */
export function estimateTakeoffRunM(input) {
  const still = stillAirRunM(input.massKg, input.flapNotch, input.powerScale, input.liftScale);
  if (!Number.isFinite(still)) return Infinity;
  return still * windRunFactor(input.headwindMs, liftoffAirspeedMs(input.massKg, input.flapNotch, input.liftScale));
}
