// Where the sun and the moon stand at an hour of the game clock. Pure: no DOM, no BABYLON, no sim.
//
// The sun travels a tilted circle around a pole, as the real one does. The circle is built from
// two things: the direction of the sun at noon (the core's default sun, so that noon is the
// original picture) and how long the day lasts. Its height is A + B * cos(hourAngle).
// World axes: +x east, +y up, -z north.

const HOUR_ANGLE_RAD_PER_H = Math.PI / 12; // the sky turns once in 24 hours
const HALF_DAY_MIN_H = 1; // keeps the geometry sane for odd inputs
const HALF_DAY_MAX_H = 11;

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function normalised(v) {
  const length = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

/** The compass direction under the noon sun, as a unit vector on the ground (north when the sun is overhead). */
function horizontalOf(noon) {
  const length = Math.hypot(noon.x, noon.z);
  if (length < 1e-6) return { x: 0, z: -1 };
  return { x: noon.x / length, z: noon.z / length };
}

/**
 * createSunPath(noonDir, { noonH, halfDayH }) -> {
 *   sunAt(hours, out), moonAt(hours, out)   unit vectors toward them, written to out { x, y, z }
 *   sunHeight(hours), moonHeight(hours)     their y: the sine of the elevation
 *   hourOfSunHeight(height, evening)        the hour the sun passes that height (clamped to noon / midnight)
 *   sunriseH, sunsetH, noonH
 * }
 * The moon is a full moon: opposite the sun, so it rises as the sun sets and is highest at midnight.
 */
export function createSunPath(noonDir, options) {
  const noon = normalised(noonDir);
  const noonH = options.noonH;
  const halfDayH = clamp(options.halfDayH, HALF_DAY_MIN_H, HALF_DAY_MAX_H);
  // height = A + B cos(hourAngle): the noon height at hour angle 0, zero at sunrise and sunset
  const swing = noon.y / (1 - Math.cos(halfDayH * HOUR_ANGLE_RAD_PER_H)); // B
  const offset = noon.y - swing; // A
  // A = sin(lat) sin(decl), B = cos(lat) cos(decl): the latitude and the sun's declination of this sky
  const noonFromPole = Math.acos(clamp(offset + swing, -1, 1)); // lat - decl
  const midnightFromPole = Math.acos(clamp(swing - offset, -1, 1)); // lat + decl
  const latitude = (noonFromPole + midnightFromPole) / 2;
  const declination = (midnightFromPole - noonFromPole) / 2;
  const sinLat = Math.sin(latitude);
  const cosLat = Math.cos(latitude);
  const toNoon = horizontalOf(noon);
  // the pole the sky turns around, the highest point of the circle's plane (toward the noon sun),
  // and the horizontal direction the sun travels in (morning on one side, evening on the other)
  const pole = { x: -cosLat * toNoon.x, y: sinLat, z: -cosLat * toNoon.z };
  const high = { x: sinLat * toNoon.x, y: cosLat, z: sinLat * toNoon.z };
  const along = { x: toNoon.z, z: -toNoon.x };

  function hourAngle(hours) {
    return (hours - noonH) * HOUR_ANGLE_RAD_PER_H;
  }

  function onCircle(angle, decl, out) {
    const sinDecl = Math.sin(decl);
    const cosDecl = Math.cos(decl);
    const c = Math.cos(angle) * cosDecl;
    const s = Math.sin(angle) * cosDecl;
    out.x = sinDecl * pole.x + c * high.x + s * along.x;
    out.y = sinDecl * pole.y + c * high.y;
    out.z = sinDecl * pole.z + c * high.z + s * along.z;
    return out;
  }

  function sunAt(hours, out) {
    return onCircle(hourAngle(hours), declination, out);
  }

  function moonAt(hours, out) {
    return onCircle(hourAngle(hours) + Math.PI, -declination, out);
  }

  function sunHeight(hours) {
    return offset + swing * Math.cos(hourAngle(hours));
  }

  function moonHeight(hours) {
    return -offset - swing * Math.cos(hourAngle(hours));
  }

  function hourOfSunHeight(height, evening) {
    const angleH = Math.acos(clamp((height - offset) / swing, -1, 1)) / HOUR_ANGLE_RAD_PER_H;
    return evening ? noonH + angleH : noonH - angleH;
  }

  return {
    sunAt,
    moonAt,
    sunHeight,
    moonHeight,
    hourOfSunHeight,
    noonH,
    sunriseH: noonH - halfDayH,
    sunsetH: noonH + halfDayH,
  };
}
