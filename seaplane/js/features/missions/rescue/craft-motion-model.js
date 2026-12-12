// Search and rescue: how the aircraft is moving, as the people on the water see it. It is not asked: it is seen,
// from where the aircraft's frame (journey-model.js) was a step ago and where it is now, so a boat can row for where
// a drifting, weathervaning aircraft will be, and be hauled in to a float that is moving. Pure.
import { angleBetween } from './journey-model.js';

/** createMotion() -> the aircraft's motion: vx, vz (m/s over the ground at its origin) and w (radians/s about the vertical). */
export function createMotion() {
  return { vx: 0, vz: 0, w: 0, seen: false, x: 0, z: 0, yaw: 0 };
}

/** One look at the aircraft's frame, dt after the last: from now on the motion is what it did in between. */
export function trackMotion(motion, craft, dt) {
  if (motion.seen && dt > 0) {
    motion.vx = (craft.x - motion.x) / dt;
    motion.vz = (craft.z - motion.z) / dt;
    motion.w = angleBetween(motion.yaw, craft.yaw) / dt;
  }
  motion.seen = true;
  motion.x = craft.x;
  motion.z = craft.z;
  motion.yaw = craft.yaw;
  return motion;
}

/** Nobody has seen the aircraft for a while (it was away): its motion is not known. */
export function forgetMotion(motion) {
  motion.seen = false;
  motion.vx = 0;
  motion.vz = 0;
  motion.w = 0;
}

/** How fast a point of the aircraft's own axes (localX, localZ) goes over the ground: writes out.x, out.z (m/s). */
export function pointVelocity(craft, motion, localX, localZ, out) {
  out.x = motion.vx + (-localX * craft.sin + localZ * craft.cos) * motion.w;
  out.z = motion.vz + (-localX * craft.cos - localZ * craft.sin) * motion.w;
  return out;
}
