// Looking around: how far the player has turned the view away from its place behind the helicopter (or, in the front
// seat, from straight ahead). Pure angles; model/glass.js says which fingers turn it, game/camera.js stands by it.
//
// What is looked at moves with the fingers. Outside that is the helicopter: dragged right it turns to the right, so the eye swings
// round it to the left, at the distance it had, all the way round, and between about level and high above it. In the seat the head turns, as far as a head does.
// Let go, the view stays where it was put: no timer brings it back, only `easeLookBack` (the View button) or `clearLook`.
import { CHASE } from './framing.js';
import { clamp, angleDelta } from './rng.js';

export const LOOK = {
  YAW_PER_PX: 0.01,              // rad a px dragged sideways: across an upright phone is well over half a turn
  PITCH_PER_PX: 0.006,           // rad a px dragged up or down
  LOWEST_RAD: -0.03,             // the eye outside: from about level with the helicopter
  HIGHEST_RAD: 1.4,              // to 80 degrees above it, never over the top
  BACK_S: 0.5,                   // the way back takes this long
  ASIDE_RAD: 0.6,                // turned this far, the horizon no longer leans with the helicopter
  SEAT_SIDE_RAD: 2.1, SEAT_UP_RAD: 1.1, SEAT_DOWN_RAD: 0.7,    // how far the head turns
};
const CHASE_ELEVATION_RAD = Math.atan2(CHASE.UP_M, CHASE.BACK_M);

const smooth = t => t * t * (3 - 2 * t);

/** yaw: to the right of straight ahead, rad. pitch: outside, how much higher the eye stands; in the seat, how far up the head looks. */
export function createLook() {
  return { yaw: 0, pitch: 0, backS: -1, fromYaw: 0, fromPitch: 0 };      // backS: seconds into the way back, or -1
}
export const isTurned = look => look.yaw !== 0 || look.pitch !== 0;
/** Turned, and not already on its way back: the View button offers the way back. */
export const canEaseBack = look => isTurned(look) && look.backS < 0;

/** The fingers (or the mouse) moved by dx, dy px. Dragged right, the helicopter turns right, or from the seat the scene goes right; dragged down, the eye outside rises and the head in the seat looks up. */
export function dragLook(look, dx, dy, seat = false) {
  look.backS = -1;                                   // a new drag stops the way back where it is
  look.yaw += (seat ? -dx : dx) * LOOK.YAW_PER_PX;
  look.pitch += dy * LOOK.PITCH_PER_PX;
  if (seat) {
    look.yaw = clamp(look.yaw, -LOOK.SEAT_SIDE_RAD, LOOK.SEAT_SIDE_RAD);
    look.pitch = clamp(look.pitch, -LOOK.SEAT_DOWN_RAD, LOOK.SEAT_UP_RAD);
  } else {
    look.pitch = clamp(look.pitch, LOOK.LOWEST_RAD - CHASE_ELEVATION_RAD, LOOK.HIGHEST_RAD - CHASE_ELEVATION_RAD);
  }
}
/** Straight ahead again, at once. */
export function clearLook(look) {
  look.yaw = look.pitch = look.fromYaw = look.fromPitch = 0;
  look.backS = -1;
}
/** Starts the way back, the short way round. */
export function easeLookBack(look) {
  if (!canEaseBack(look)) return;
  look.fromYaw = look.yaw = angleDelta(0, look.yaw);
  look.fromPitch = look.pitch;
  look.backS = 0;
}
/** Once a drawn frame, dt real seconds: moves the view on its way back, if it is on it. */
export function stepLook(look, dt) {
  if (look.backS < 0) return;
  look.backS += dt;
  if (look.backS >= LOOK.BACK_S) {
    clearLook(look);
    return;
  }
  const left = 1 - smooth(look.backS / LOOK.BACK_S);
  look.yaw = look.fromYaw * left;
  look.pitch = look.fromPitch * left;
}

const eye = { back: 0, up: 0 };
/**
 * An eye `back` m behind and `up` m above the helicopter, raised by `pitch` at the same distance -> { back, up } (the
 * same object every call). An eye already outside the limits (it is, with the nose well down) is never pushed further out.
 */
export function raisedEye(back, up, pitch) {
  const length = Math.hypot(back, up), resting = Math.atan2(up, back);
  let elevation = resting + pitch;
  if (pitch < 0) elevation = Math.max(elevation, Math.min(resting, LOOK.LOWEST_RAD));
  else elevation = Math.min(elevation, Math.max(resting, LOOK.HIGHEST_RAD));
  eye.back = length * Math.cos(elevation);
  eye.up = length * Math.sin(elevation);
  return eye;
}
/** How far the view is turned away, 0 to 1. */
export function lookedAside(look) {
  return smooth(Math.min(1, Math.max(Math.abs(angleDelta(0, look.yaw)), Math.abs(look.pitch)) / LOOK.ASIDE_RAD));
}
