// Where the sun's shadow picture lies: a box seen from the sun that covers a circle of ground, placed so that it
// only ever moves by whole texels of the picture. A shadow's edge then stands still while the camera flies on. Pure.

export const SHADOW_RELIEF_M = 60;        // ground and roofs inside the circle may lie this far above or below its middle
export const SHADOW_CASTER_M = 400;       // nothing higher than this above the ground throws a shadow into the circle
const MAX_TOWARD_SUN_M = 9000;            // with the sun on the horizon a high caster is very far off: no farther than this
const AWAY_SPARE_M = 20;
const ANCHOR_GRID_M = 512;                // the texel grid is counted from a point on this grid near the circle
const ANCHOR_KEEP_M = 384;                // and from the same point until the circle's middle is this far from it

/**
 * Fits the box. sun: { x, y, z }, the unit vector toward the sun (y > 0). (fx, fy, fz): the middle of the circle,
 * on the ground. rangeM: the circle's diameter. mapSize: texels along a side of the picture. Fills and returns
 * `out`: { x, y, z } the box's middle; halfW, halfH its half sizes across the light (metres); towardM, awayM how
 * far it reaches from its middle toward the sun and away from it; texelW, texelH one texel in metres across the
 * light. The box's axes: z toward the sun, x level and square to it, y square to both (what a camera looking
 * down the light with "up" as world up has).
 *
 * The texels are counted from an anchor near the circle (anchorX, anchorZ, kept in `out` from call to call), not
 * from the world's origin: the sun turns a little every second, the grid turns with it about the point it is
 * counted from, and 100 km from the origin that swung every shadow edge by metres each time. About an anchor
 * within half a kilometre it is centimetres. When the circle has moved on and a new anchor is taken, the grid hops
 * once, by less than a texel.
 */
export function fitShadowBox(out, sun, fx, fy, fz, rangeM, mapSize) {
  const level = Math.hypot(sun.x, sun.z);
  // the light's "right": level, square to the sun (any level direction when the sun stands overhead)
  const rx = level > 1e-6 ? sun.z / level : 1, rz = level > 1e-6 ? -sun.x / level : 0;
  // its "up": toward the sun crossed with right
  const ux = sun.y * rz, uy = sun.z * rx - sun.x * rz, uz = -sun.y * rx;
  const half = rangeM / 2;
  const halfW = half;
  // the circle lies nearly edge-on to a low sun: the box is as flat as the circle looks from there, plus the relief
  const halfH = half * sun.y + SHADOW_RELIEF_M * level;
  const texelW = 2 * halfW / mapSize, texelH = 2 * halfH / mapSize;
  if (!(Math.abs(fx - out.anchorX) <= ANCHOR_KEEP_M && Math.abs(fz - out.anchorZ) <= ANCHOR_KEEP_M)) {
    out.anchorX = Math.round(fx / ANCHOR_GRID_M) * ANCHOR_GRID_M;
    out.anchorZ = Math.round(fz / ANCHOR_GRID_M) * ANCHOR_GRID_M;
  }
  const ax = fx - out.anchorX, az = fz - out.anchorZ;
  const alongRight = Math.round((ax * rx + az * rz) / texelW) * texelW;
  const alongUp = Math.round((ax * ux + fy * uy + az * uz) / texelH) * texelH;
  const alongSun = ax * sun.x + fy * sun.y + az * sun.z;
  out.x = out.anchorX + rx * alongRight + ux * alongUp + sun.x * alongSun;
  out.y = uy * alongUp + sun.y * alongSun;
  out.z = out.anchorZ + rz * alongRight + uz * alongUp + sun.z * alongSun;
  out.halfW = halfW;
  out.halfH = halfH;
  out.texelW = texelW;
  out.texelH = texelH;
  out.towardM = half * level + Math.min(SHADOW_CASTER_M / Math.max(sun.y, 1e-3), MAX_TOWARD_SUN_M);
  out.awayM = half * level + SHADOW_RELIEF_M * sun.y + AWAY_SPARE_M;
  return out;
}

/** How long a shadow a thing of `heightM` throws on level ground with the sun at height `sunY` (the sine), up to `longestM`. */
export function shadowLengthM(sunY, heightM, longestM) {
  return Math.min(heightM / Math.max(sunY, 1e-3) * Math.sqrt(Math.max(0, 1 - sunY * sunY)), longestM);
}
