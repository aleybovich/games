// Take-off performance: estimated run, headwind component, water available ahead and the
// margin between them. Pure: no DOM, no THREE, no sim. The terrain is passed in as a function.
//
// The run estimate is a small physical model fitted to runs measured in the real flight physics
// (tools/calibrate-takeoff.mjs measures them and prints the comparison; see config.js):
//   - the run grows a little faster than the mass (the lift-off speed grows with its square root) ...
//   - ... and with the thrust margin: (thrust limit - mass) shrinks as the floats sit deeper and
//     the drag grows, which makes heavy take-offs disproportionately long;
//   - a headwind lowers the ground speed needed at lift-off, a tailwind raises it.
import {
  LIFTOFF_AIRSPEED_MS,
  MIN_WATER_DEPTH_M,
  TAKEOFF_MARGIN_MARGINAL,
  TAKEOFF_MARGIN_OK,
  TAKEOFF_EXTRA_POWER_SHARE,
  TAKEOFF_REF_MASS_KG,
  TAKEOFF_HEADWIND_EXPONENT,
  TAKEOFF_MASS_EXPONENT,
  TAKEOFF_REF_RUN_M,
  TAKEOFF_TAILWIND_EXPONENT,
  TAKEOFF_WIND_FACTOR_MAX,
  TAKEOFF_WIND_FACTOR_MIN,
  THRUST_LIMIT_MASS_KG,
  WATER_RESCAN_MOVE_M,
  WATER_RESCAN_TURN_DEG,
  WATER_SCAN_MAX_M,
  WATER_SCAN_STEP_M,
} from './config.js';

const DEG_TO_RAD = Math.PI / 180;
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

/**
 * Headwind component in m/s (negative = tailwind) for an aircraft on `headingDeg`.
 * (windX, windZ) is the velocity of the air in world axes: +x east, -z north.
 */
export function headwindMs(windX, windZ, headingDeg) {
  const heading = headingDeg * DEG_TO_RAD;
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  return -(windX * forwardX + windZ * forwardZ);
}

/**
 * Open water straight ahead, in metres: the distance along `headingDeg` from (x, z) to the first
 * sounding shallower than the floats need. heightAt(x, z) is the terrain height (negative = sea bed).
 * Returns { distanceM, capped }; capped means no shore was found within the scan range.
 */
export function waterAhead(heightAt, x, z, headingDeg, out) {
  const result = out || { distanceM: 0, capped: false };
  const heading = headingDeg * DEG_TO_RAD;
  const stepX = Math.sin(heading) * WATER_SCAN_STEP_M;
  const stepZ = -Math.cos(heading) * WATER_SCAN_STEP_M;
  const steps = Math.round(WATER_SCAN_MAX_M / WATER_SCAN_STEP_M);
  for (let i = 1; i <= steps; i++) {
    if (heightAt(x + stepX * i, z + stepZ * i) > -MIN_WATER_DEPTH_M) {
      result.distanceM = (i - 1) * WATER_SCAN_STEP_M;
      result.capped = false;
      return result;
    }
  }
  result.distanceM = WATER_SCAN_MAX_M;
  result.capped = true;
  return result;
}

/** Smallest angle between two headings, degrees. */
function headingDifferenceDeg(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * The complete take-off read-out for an aircraft sitting on the water: estimated run, water
 * ahead and the margin between them. The water scan is repeated only when the aircraft has
 * moved or turned, so asking every frame is cheap.
 * update(facts) takes { x, z, headingDeg, massKg, flapNotch, powerScale, headwindMs } and returns
 * { runM, waterM, capped, margin, headwindMs, massKg, flapNotch }: the same object every time.
 */
export function createTakeoffOutlook(heightAt) {
  const scan = { distanceM: 0, capped: false };
  const scannedAt = { x: NaN, z: NaN, headingDeg: NaN };
  const outlook = { runM: Infinity, waterM: 0, capped: false, margin: 'short', headwindMs: 0, massKg: 0, flapNotch: 0 };

  function scanIsStale(facts) {
    const moved = Math.hypot(facts.x - scannedAt.x, facts.z - scannedAt.z);
    if (!(moved <= WATER_RESCAN_MOVE_M)) return true; // also true before the first scan (NaN)
    return headingDifferenceDeg(facts.headingDeg, scannedAt.headingDeg) > WATER_RESCAN_TURN_DEG;
  }

  function rescan(facts) {
    waterAhead(heightAt, facts.x, facts.z, facts.headingDeg, scan);
    scannedAt.x = facts.x;
    scannedAt.z = facts.z;
    scannedAt.headingDeg = facts.headingDeg;
  }

  function update(facts) {
    if (scanIsStale(facts)) rescan(facts);
    outlook.runM = estimateTakeoffRunM(facts);
    outlook.waterM = scan.distanceM;
    outlook.capped = scan.capped;
    outlook.margin = takeoffMargin(outlook.runM, scan.distanceM, scan.capped);
    outlook.headwindMs = facts.headwindMs;
    outlook.massKg = facts.massKg;
    outlook.flapNotch = facts.flapNotch;
    return outlook;
  }

  return { update };
}

/**
 * 'ok' | 'marginal' | 'short': does the water ahead hold the take-off run?
 * When the scan found no shore (capped) the water is at least `waterM` long: enough for any run
 * shorter than that, unknown for a longer one.
 */
export function takeoffMargin(runM, waterM, capped) {
  if (!Number.isFinite(runM)) return 'short';
  if (capped) return runM <= waterM ? 'ok' : 'marginal';
  if (waterM >= runM * TAKEOFF_MARGIN_OK) return 'ok';
  if (waterM >= runM * TAKEOFF_MARGIN_MARGINAL) return 'marginal';
  return 'short';
}
