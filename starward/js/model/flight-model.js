// Rules of flight that are plain arithmetic: cruise speed, mass lock, sun heat, the afterburner tank. Pure.
import { clamp } from './rng.js';

export const MASS_LOCK_RANGE = 2400;        // m from a large body's surface
export const HOSTILE_LOCK_RANGE = 5000;     // m from a ship that is attacking you
const CRUISE_MIN = 1800;
const CRUISE_MAX = 90000;
const CRUISE_PER_METRE = 0.55;

/** Cruise speed rides the gravity well: faster the farther you are from anything big. */
export const cruiseSpeed = distanceToMass => clamp(distanceToMass * CRUISE_PER_METRE, CRUISE_MIN, CRUISE_MAX);

export function massLockReason(distanceToMass, hostileNear) {
  if (hostileNear) return 'hostiles';
  if (distanceToMass < MASS_LOCK_RANGE) return 'mass';
  return null;
}

export const HEAT_DAMAGE_FROM = 0.75;
export const SCOOP_RANGE = 1.6;             // star radii from the centre... measured from the surface, in radii
/** Cabin heat 0..1.2 from the distance to a star's surface. */
export const cabinHeat = (distanceToSurface, starRadius) => clamp(1 - distanceToSurface / (starRadius * 1.4), 0, 1.2);

export const BOOST_FACTOR = 1.75;           // afterburner top speed over normal
export const BOOST_REFILL = 0.22;           // tanks per second... of a full tank
/** Advances the afterburner tank (0..1). Returns the new level; `burning` drains it over `seconds`. */
export function boostTank(level, burning, dt, seconds) {
  return clamp(level + (burning ? -dt / seconds : dt * BOOST_REFILL), 0, 1);
}

/** Splits damage between a shield and a hull: returns { shield, hull, toHull }. */
export function absorb(shield, hull, amount) {
  const soaked = Math.min(Math.max(shield, 0), amount);
  const toHull = amount - soaked;
  return { shield: shield - soaked, hull: hull - toHull, toHull };
}

/** Where a contact at `local` (ship frame, -z ahead) sits on the scanner disc: x right, y the stalk foot (up is ahead), lift the stalk height. */
export function scannerBlip(local, range) {
  const distance = Math.hypot(local.x, local.y, local.z);
  if (distance > range) return null;
  return { x: local.x / range, y: local.z / range, lift: local.y / range };
}
