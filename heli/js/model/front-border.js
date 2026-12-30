// The line on the map, for the pilot of the endless world: a word before it is crossed. Nearly everything that shoots at
// the helicopter stands on the ground behind it, so drones are met on our side. Pure.
//
//   front.border  { told: state.t of the last word on it, times: how often }
import { WORLD } from './config.js';
import { radio, threatsOff } from './spawn.js';

export const newBorder = () => ({ told: -1e6, times: 0 });
/** Whether an aircraft of theirs is still over their own ground while the helicopter is on our side: it will come. */
export const isBeyond = (state, map, ent) => ent.cls === 'air' && Boolean(ent.goalAsset) && map.isOccupied(ent.x, ent.z) && !map.isOccupied(state.heli.x, state.heli.z);
/** Once a second. */
export function tickBorder(state, map) {
  const { heli, front } = state, { border } = front;
  if (!heli.alive || heli.landed || map.isOccupied(heli.x, heli.z)) return;
  const ahead = heli.speed * WORLD.BORDER_S;
  if (!map.isOccupied(heli.x + Math.sin(heli.yaw) * ahead, heli.z - Math.cos(heli.yaw) * ahead) || state.t - border.told < WORLD.BORDER_AGAIN_S) return;
  border.told = state.t;
  border.times += 1;
  radio(state, border.times > WORLD.BORDER_LONG || threatsOff(state) ? 'Control: the front is just ahead of you.'
    : 'Control: the front is just ahead. Behind it missile teams on the ground shoot at you. Turn back and let the drones come to you, or go in very low with flares ready.', 'control', true);
}
/**
 * Where to wait for a drone that is still over their ground: a little past the point where its way comes over to our
 * side for good, out of the reach of the air defence that is known (rings: ground-ai.js, threatRings). Null when it
 * does not come over.
 */
export function waitFor(map, ent, goal, rings = []) {
  const line = [...ent.route.slice(ent.ai.wp || 0, -1), goal];
  let x = ent.x, z = ent.z, out = null;
  for (const point of line) {
    const legM = Math.hypot(point.x - x, point.z - z), steps = Math.max(1, Math.ceil(legM / 500));
    for (let i = 1; i <= steps; i++) {
      const px = x + (point.x - x) * i / steps, pz = z + (point.z - z) * i / steps;
      if (map.isOccupied(px, pz)) out = null;
      else if (!out) out = { x: px, z: pz, beyondM: 0 };
      else if (out.beyondM < WORLD.WAIT_BEHIND_M || rings.some(ring => Math.hypot(out.x - ring.x, out.z - ring.z) < ring.rangeM)) Object.assign(out, { x: px, z: pz, beyondM: out.beyondM + legM / steps });
    }
    x = point.x;
    z = point.z;
  }
  return out;
}
