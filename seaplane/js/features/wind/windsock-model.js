// How a windsock stands in the wind: which way it points and how far each band of it
// fills. Pure: no THREE, no sim. Angles are radians.
import { KT_PER_MS, WINDSOCK } from './config.js';

const RAD_PER_DEG = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/** Speed in knots of an air velocity (x, z) in m/s. */
export function speedKtOf(x, z) {
  return Math.hypot(x, z) * KT_PER_MS;
}

/** How full band `index` (0 at the post) is, 0 limp .. 1 standing out: one band per ktPerSegment of wind. */
export function bandFill(index, speedKt) {
  const t = clamp01(speedKt / WINDSOCK.ktPerSegment - index);
  return t * t * (3 - 2 * t);
}

/** How far band `index` hangs below the horizontal. The first band is held half open by the hoop. */
export function bandDroopRad(index, speedKt) {
  const limpDeg = index === 0 ? WINDSOCK.heldOpenDroopDeg : WINDSOCK.limpDroopDeg;
  return limpDeg * RAD_PER_DEG * (1 - bandFill(index, speedKt));
}

/**
 * Rotation about the vertical (as THREE's rotation.y) that points an object's local +x where
 * the air is going: (x, z) is the air velocity in world axes.
 */
export function yawDownwind(x, z) {
  return Math.atan2(-z, x);
}

/** The compass direction (degrees, 0 north, 90 east) a sock turned by yawDownwind's angle points to. */
export function compassOfYaw(yawRad) {
  const deg = 90 - yawRad / RAD_PER_DEG;
  return ((deg % 360) + 360) % 360;
}

/** Moves an angle a share (0..1) of the way toward a target, the short way round. */
export function easeAngle(current, target, share) {
  const difference = ((((target - current) % FULL_TURN) + FULL_TURN + Math.PI) % FULL_TURN) - Math.PI;
  return current + difference * clamp01(share);
}

/** Sideways wag of the sock in radians at time timeS: none when limp, little when half out, flutterDeg when full. */
export function flutterRad(speedKt, timeS) {
  const filled = clamp01(speedKt / (WINDSOCK.ktPerSegment * WINDSOCK.segments));
  return WINDSOCK.flutterDeg * RAD_PER_DEG * filled * filled * Math.sin(timeS * WINDSOCK.flutterPerS);
}

/**
 * The point aheadM in front and rightM to the right of a place { x, z, heading } (heading in
 * radians clockwise from north, north being -z): { x, z }.
 */
export function placeBeside(place, aheadM, rightM) {
  const sin = Math.sin(place.heading);
  const cos = Math.cos(place.heading);
  return {
    x: place.x + sin * aheadM + cos * rightM,
    z: place.z - cos * aheadM + sin * rightM,
  };
}
