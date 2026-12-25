// How the camera frames the flight: the resting field of view for a window of any shape, and where the chase camera
// puts the helicopter on the screen. Pure, so that the layout of the flight screen (hud-layout.js) can keep every
// instrument and button off the helicopter and a unit test can check it. engine/gfx.js takes its field of view from
// here and game/camera.js aims by these numbers, so the picture and the layout cannot drift apart.

export const BASE_FOV_DEG = 62;
const MIN_SIDEWAYS_FOV_DEG = 50;    // on an upright phone the view is widened to keep at least this much left to right
const MAX_FOV_DEG = 92;
const DEG = Math.PI / 180;

/** The resting field of view (vertical, degrees) for a window of W x H. */
export function restFovDeg(W, H) {
  const aspect = W / Math.max(1, H);
  if (aspect >= 1) return BASE_FOV_DEG;
  const needed = 2 * Math.atan(Math.tan(MIN_SIDEWAYS_FOV_DEG * DEG / 2) / aspect) / DEG;
  return Math.min(MAX_FOV_DEG, Math.max(BASE_FOV_DEG, needed));
}

/** A window taller than it is wide by more than a tenth is held upright: the flight screen takes its upright shape. */
export const isUpright = (W, H) => H > W * 1.1;

export const CHASE = {
  BACK_M: 24,                       // the chase camera behind the helicopter's origin
  UP_M: 6.2,                        // and above it
  // where the helicopter's origin stands, as a share of the screen's height from the top: upright it is above the
  // thumbs with the ground it flies over below and ahead of it; on a wide screen it sits lower, under a wide sky
  HELI_Y_UPRIGHT: 0.45,
  HELI_Y_WIDE: 0.6,
};
// the helicopter without its rotor disc as that camera sees it at rest (at speed the camera pulls back and it looks
// smaller), in metres at its origin's distance: across the stub wings, and from the rotor head (up the screen from
// its origin) to the end of the tail, which points at the camera and so looks larger (down the screen)
const SEEN_W_M = 8.8, SEEN_UP_M = 2.9, SEEN_DOWN_M = 4.8;

/** The share of the screen's height (from the top) at which the chase camera puts the helicopter's origin. */
export function chaseHeliShare(W, H) {
  return isUpright(W, H) ? CHASE.HELI_Y_UPRIGHT : CHASE.HELI_Y_WIDE;
}

/**
 * How far below level the chase camera must look (radians) so that a point `dropRad` below level from its eye
 * stands at `share` of the screen's height, with a vertical field of view of `fovDeg`.
 */
export function chaseLookDown(dropRad, fovDeg, share) {
  return dropRad + Math.atan((0.5 - share) * 2 * Math.tan(fovDeg * DEG / 2));
}

/** The helicopter's place on a screen of W x H in the chase view: the box { x, y, w, h } its body, wings and tail fill. */
export function chaseHeliBox(W, H) {
  const pxPerM = H / (2 * Math.hypot(CHASE.BACK_M, CHASE.UP_M) * Math.tan(restFovDeg(W, H) * DEG / 2));
  const w = SEEN_W_M * pxPerM, originY = H * chaseHeliShare(W, H);
  return { x: W / 2 - w / 2, y: originY - SEEN_UP_M * pxPerM, w, h: (SEEN_UP_M + SEEN_DOWN_M) * pxPerM };
}
