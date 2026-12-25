// How the camera frames the flight: the resting field of view for a window of any shape, and where the chase camera
// puts the helicopter on the screen. Pure, so that the layout of the flight screen (hud-layout.js) can keep every
// instrument and button off the helicopter and a unit test can check it. engine/gfx.js takes its field of view from
// here, the layout takes the helicopter's place from here and game/camera.js aims by these numbers at the place the
// layout settled on, so the picture and the layout cannot drift apart.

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
  // the chase camera is behind the helicopter's origin and a little above it: low and well back, so that it looks
  // along the flight, the helicopter is a small part of the picture and the sky fills the rest
  BACK_M: 26,
  UP_M: 5.4,
  // where the helicopter's origin stands, as a share of the screen's height from the top: low, with the horizon
  // about the middle of the screen and the sky, where the hunting is, over it. That is as low as it goes: an upright
  // flight screen holds it just over the thumbs' buttons, which is higher on a short phone (model/hud-layout.js)
  HELI_Y_UPRIGHT: 0.66,
  HELI_Y_WIDE: 0.68,
};
// the helicopter without its rotor disc as that camera sees it, in metres at its origin's distance (at speed the
// camera pulls back and it looks smaller): across the stub wings; up the screen from its origin to the top of the
// tail rotor, with the nose down as it flies; and down the screen to the underside of the tail, which is the nearest
// part of it to the camera and so looks the largest
const SEEN_W_M = 8.8, SEEN_UP_M = 4.8, SEEN_DOWN_M = 4.6;

/** The pixels a metre at the helicopter's distance takes on a screen of W x H, the camera at rest. */
function seenPxPerM(W, H) {
  return H / (2 * Math.hypot(CHASE.BACK_M, CHASE.UP_M) * Math.tan(restFovDeg(W, H) * DEG / 2));
}

/** The lowest the chase camera puts the helicopter's origin, as a share of the screen's height from the top. */
export function chaseHeliShare(W, H) {
  return isUpright(W, H) ? CHASE.HELI_Y_UPRIGHT : CHASE.HELI_Y_WIDE;
}

/** The same share for a helicopter whose place must end at `bottomPx` from the top of the screen, or higher. */
export function chaseHeliShareOver(W, H, bottomPx) {
  return Math.min(chaseHeliShare(W, H), (bottomPx - SEEN_DOWN_M * seenPxPerM(W, H)) / H);
}

/**
 * How far below level the chase camera must look (radians) so that a point `dropRad` below level from its eye
 * stands at `share` of the screen's height, with a vertical field of view of `fovDeg`.
 */
export function chaseLookDown(dropRad, fovDeg, share) {
  return dropRad + Math.atan((0.5 - share) * 2 * Math.tan(fovDeg * DEG / 2));
}

/** Where that leaves the horizon of a level flight, the camera at rest: a share of the screen's height from the top. */
export function chaseHorizonShare(W, H, share = chaseHeliShare(W, H)) {
  const fov = restFovDeg(W, H);
  const down = chaseLookDown(Math.atan2(CHASE.UP_M, CHASE.BACK_M), fov, share);
  return 0.5 - Math.tan(down) / (2 * Math.tan(fov * DEG / 2));
}

/**
 * The helicopter's place on a screen of W x H in the chase view, its origin at `share` of the height: the box
 * { x, y, w, h } its body, wings and tail fill.
 */
export function chaseHeliBox(W, H, share = chaseHeliShare(W, H)) {
  const pxPerM = seenPxPerM(W, H);
  const w = SEEN_W_M * pxPerM, originY = H * share;
  return { x: W / 2 - w / 2, y: originY - SEEN_UP_M * pxPerM, w, h: (SEEN_UP_M + SEEN_DOWN_M) * pxPerM };
}
