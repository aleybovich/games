// Small geometry on the water plane, world axes (+x east, -z north; headings clockwise from north, degrees). Pure.

const D2R = Math.PI / 180;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** The heading (degrees, 0..360) of the direction (dx, dz). */
export function bearingDeg(dx, dz) {
  return (Math.atan2(dx, -dz) / D2R + 360) % 360;
}

/** a - b as an angle, -180..180 (positive: a is to the right of b). */
export function angleDiffDeg(a, b) {
  return ((((a - b) % 360) + 540) % 360) - 180;
}

/** The unit direction of a heading: { x, z }. */
export function headingVector(headingDeg, out) {
  const h = headingDeg * D2R;
  const o = out || {};
  o.x = Math.sin(h);
  o.z = -Math.cos(h);
  return o;
}

/** How far (x, z) is to the right of the line through (ox, oz) along headingDeg (m; left negative). */
export function offLineM(ox, oz, headingDeg, x, z) {
  const h = headingDeg * D2R;
  return (x - ox) * Math.cos(h) + (z - oz) * Math.sin(h);
}

/** How far (x, z) is along the line through (ox, oz) along headingDeg (m; behind negative). */
export function alongLineM(ox, oz, headingDeg, x, z) {
  const h = headingDeg * D2R;
  return (x - ox) * Math.sin(h) - (z - oz) * Math.cos(h);
}

/** The point `along` metres along headingDeg from (x, z), and `right` metres to its right. */
export function pointFrom(x, z, headingDeg, along, right) {
  const h = headingDeg * D2R;
  const s = Math.sin(h);
  const c = Math.cos(h);
  const r = right || 0;
  return { x: x + s * along + c * r, z: z - c * along + s * r };
}

/** The track to fly to join and follow a line: turn toward it in proportion to the distance off it. */
export function joinLineDeg(ox, oz, headingDeg, x, z, gainDegPerM, maxDeg) {
  const off = offLineM(ox, oz, headingDeg, x, z);
  return (headingDeg - clamp(off * gainDegPerM, -maxDeg, maxDeg) + 360) % 360;
}

/** The heading (degrees) that makes good a ground track in a wind (wind toward windX, windZ): the crab into it. */
export function crabHeadingDeg(trackDeg, airspeedMs, windX, windZ) {
  if (!(airspeedMs > 5)) return trackDeg;
  const tr = trackDeg * D2R;
  const across = windX * Math.cos(tr) + windZ * Math.sin(tr);
  const crab = Math.asin(clamp(-across / airspeedMs, -0.6, 0.6)) / D2R;
  return (trackDeg + crab + 360) % 360;
}

export function distance2d(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}
