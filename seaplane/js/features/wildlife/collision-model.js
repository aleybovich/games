// Can the aircraft hit this, and is the aircraft in this vessel's way?
// Pure. The aircraft is an upright cylinder (config AIRCRAFT), a vessel or a surfaced whale
// is a box lying along its heading. Headings are radians clockwise from north.
import { AIRCRAFT, GIVE_WAY, WHALE_HIT_HALF_LENGTH_SHARE, WHALE_SOLID_M } from './config.js';

/**
 * Does a circle at (px, pz) touch a box centred at (boxX, boxZ) that lies along headingRad
 * with the given half length and half beam?
 */
export function circleHitsBox(px, pz, radiusM, boxX, boxZ, headingRad, halfLengthM, halfBeamM) {
  const dx = px - boxX;
  const dz = pz - boxZ;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  const along = dx * sin - dz * cos;
  const across = dx * cos + dz * sin;
  const overAlong = Math.max(0, Math.abs(along) - halfLengthM);
  const overAcross = Math.max(0, Math.abs(across) - halfBeamM);
  return overAlong * overAlong + overAcross * overAcross < radiusM * radiusM;
}

/** Height of the aircraft's floats above the mean water level. aircraft: { x, y, z }. */
export function floatHeight(aircraft) {
  return aircraft.y - AIRCRAFT.floatDepthM;
}

/** vessel: { x, z, heading, halfLengthM, halfBeamM, topM }. */
export function aircraftHitsVessel(aircraft, vessel) {
  if (floatHeight(aircraft) > vessel.topM) return false;
  return circleHitsBox(
    aircraft.x, aircraft.z, AIRCRAFT.radiusM,
    vessel.x, vessel.z, vessel.heading, vessel.halfLengthM, vessel.halfBeamM,
  );
}

/**
 * pose: from whale-model.js (bodyX, bodyZ, heading, backY); config: HUMPBACK or ORCA. The part
 * of the body around its middle can be hit while the back is out of the water, by floats that
 * are no higher than the back.
 */
export function aircraftHitsWhale(aircraft, pose, config) {
  if (pose.backY < WHALE_SOLID_M) return false;
  if (floatHeight(aircraft) > pose.backY) return false;
  return circleHitsBox(
    aircraft.x, aircraft.z, AIRCRAFT.radiusM,
    pose.bodyX, pose.bodyZ, pose.heading,
    config.lengthM * WHALE_HIT_HALF_LENGTH_SHARE, config.bodyRadiusM,
  );
}

/**
 * Is the point (px, pz) in the way of a vessel moving along travelHeadingRad? The box
 * starts at the vessel's middle and reaches its stopping distance plus a margin beyond the
 * bow; extraM widens it for something bigger than a point.
 * vessel: { x, z, speed, halfLengthM, halfBeamM, brakeMps2 }.
 */
export function isInTheWay(vessel, travelHeadingRad, px, pz, extraM) {
  const dx = px - vessel.x;
  const dz = pz - vessel.z;
  const sin = Math.sin(travelHeadingRad);
  const cos = Math.cos(travelHeadingRad);
  const ahead = dx * sin - dz * cos;
  if (ahead < 0) return false;
  const across = Math.abs(dx * cos + dz * sin);
  if (across > vessel.halfBeamM + GIVE_WAY.sideMarginM + extraM) return false;
  const stoppingM = (vessel.speed * vessel.speed) / (2 * vessel.brakeMps2);
  return ahead < vessel.halfLengthM + stoppingM + GIVE_WAY.aheadMarginM + extraM;
}

/** Is the aircraft low enough over the water for vessels to give way to it? */
export function aircraftIsOnTheWater(aircraft) {
  return floatHeight(aircraft) < GIVE_WAY.maxFloatHeightM;
}
