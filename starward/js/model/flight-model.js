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

/* ---------- steering with the mouse ---------- */
// The mouse moves a crosshair, and the ship turns to bring its nose onto it. The crosshair's offset from the nose
// (as the tangent of the angle, so 0.1 is about 6 degrees) asks for a turn: nothing inside `dead`, then in straight
// proportion up to the full rate at `full`. Past that it only gives direction. Up, down and sideways count the same.
/** The mouse is captured: the crosshair stays on the spot in space you put it on while the nose swings round to it. */
export const LOCKED_STEER = { dead: 0.008, full: 0.4 };
/** The pointer is free: the crosshair is the pointer, fixed on the screen, and the view turns under it. */
export const POINTER_STEER = { dead: 0.025, full: 0.52 };
export function mouseSteer(x, y, { dead, full } = LOCKED_STEER) {
  const reach = Math.hypot(x, y);
  if (reach <= dead) return { x: 0, y: 0 };
  const amount = Math.min(1, (reach - dead) / (full - dead));
  return { x: x / reach * amount, y: y / reach * amount };
}
/** How far off the nose the guns swing to follow the crosshair, and so how far the crosshair can go: radians. */
export const GIMBAL = 0.5;
/**
 * Moves the crosshair by a mouse movement. `x`, `y`: where it is, as tangents of the angle off the nose (right and
 * up are positive). `dx`, `dy`: the movement in pixels (down is positive, as the browser reports it). `viewHeight`:
 * the view's height in pixels and `fov` its vertical field of view in radians, so that the crosshair moves across
 * the screen exactly as far as a pointer would. It stops at the edge of the guns' reach.
 */
export function moveCrosshair(x, y, dx, dy, viewHeight, fov) {
  const perPixel = 2 * Math.tan(fov / 2) / viewHeight;
  let nx = x + dx * perPixel, ny = y - dy * perPixel;
  const reach = Math.hypot(nx, ny), limit = Math.tan(GIMBAL);
  if (reach > limit) { nx *= limit / reach; ny *= limit / reach; }
  return { x: nx, y: ny };
}

/* ---------- aim help for a thumb stick ---------- */
export const HELP_CONE = 0.6;       // rad: a target this near the nose gets help
export const HELP_FULL = 0.3;       // rad: inside this the help is at full strength
export const HELP_PULL = 0.35;      // the share of the ship's turn rate the help may use
export const HELP_GRIP = 0.4;       // how much of the stick is taken away with the nose on the target
export const HELP_RANGE = 3500;     // m
/**
 * A thumb stick cannot follow a ship crossing the view. With a hostile target near the nose, the ship turns itself
 * toward where the guns must point, and the stick is slowed so the nose stays there. `yaw`, `pitch`: the lead
 * point's angles off the nose in radians (right and up positive). Returns turn demands `x`, `y` (each a share of
 * the ship's turn rate, at most HELP_PULL together) and `grip`, the share of the stick to take away. Outside the
 * cone all are 0, and a full push on the stick always beats the pull.
 */
export function aimHelp(yaw, pitch) {
  const off = Math.hypot(yaw, pitch);
  if (off >= HELP_CONE || off < 1e-6) return { x: 0, y: 0, grip: off < 1e-6 ? HELP_GRIP : 0 };
  const strength = off <= HELP_FULL ? 1 : (HELP_CONE - off) / (HELP_CONE - HELP_FULL);
  const pull = Math.min(1, off * 4) * HELP_PULL * strength;   // gentle when nearly on, firm further out
  const grip = HELP_GRIP * Math.max(0, 1 - off / 0.25);
  return { x: yaw / off * pull, y: pitch / off * pull, grip };
}
