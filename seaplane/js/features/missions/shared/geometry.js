// Plane geometry on the world's axes (+x east, -z north). Pure.
// Headings are radians clockwise from north unless a name ends in Deg.

export const DEG = Math.PI / 180;
export const TWO_PI = Math.PI * 2;

export function clamp(value, low, high) {
  if (value < low) return low;
  if (value > high) return high;
  return value;
}

export function lerp(from, to, t) {
  return from + (to - from) * t;
}

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(angle) {
  let wrapped = angle % TWO_PI;
  if (wrapped > Math.PI) wrapped -= TWO_PI;
  if (wrapped <= -Math.PI) wrapped += TWO_PI;
  return wrapped;
}

/** Horizontal distance between two points with x and z. */
export function distance2d(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Heading (radians, clockwise from north, 0..2PI) from one point toward another. */
export function headingBetween(from, to) {
  const heading = Math.atan2(to.x - from.x, -(to.z - from.z));
  return heading < 0 ? heading + TWO_PI : heading;
}

/** Unit vector { x, z } along a heading. */
export function headingVector(heading) {
  return { x: Math.sin(heading), z: -Math.cos(heading) };
}

/** The point `distance` metres from `origin` along `heading`. */
export function offsetPoint(origin, heading, distance) {
  return {
    x: origin.x + Math.sin(heading) * distance,
    z: origin.z - Math.cos(heading) * distance,
  };
}

/** Heading in whole degrees 1..360, as pilots say it. */
export function headingToDeg(heading) {
  const deg = Math.round(wrapAngle(heading) / DEG);
  const positive = ((deg % 360) + 360) % 360;
  return positive === 0 ? 360 : positive;
}

/** A point at a uniformly random bearing and a random distance between minR and maxR. */
export function randomPointInRing(origin, minR, maxR, rand) {
  const heading = rand() * TWO_PI;
  const radius = minR + rand() * (maxR - minR);
  return offsetPoint(origin, heading, radius);
}

/** Picks one element of a non-empty list with rand() in [0, 1). */
export function pick(list, rand) {
  return list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
}
