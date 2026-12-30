// The F-16 of the endless world: when Control sees something fast coming over, a jet drone or a cruise missile, one may be up
// for it. It comes in over the north edge of the map, lets its missiles go from far off, and flies home. Plain data in the ledger:
//
//   state.front.guard.f16  { on (it is over the map), home (it is leaving), x, y, z, vx, vy, vz, yaw, roll, left (missiles), dueH
//                          (the hour from which one is ready again), fireT (when it may fire again) }
// The dice are thrown once for each group (ai.asked of all its drones).
//
// Its missiles fly with the others in guard.air (guard.js: fly). It is no target: what shoots at us does not reach that high.
import { GUARD } from './config.js';
import { HALF_H_M, HALF_W_M } from './geo.js';
import { angleDelta, approach, clamp, nextRandom } from './rng.js';
import { radio } from './spawn.js';

export const newFighter = (dueH = 0) => ({ on: false, home: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, roll: 0, left: GUARD.f16.MAG, dueH, fireT: 0 });
/** Home again, and ready some hours later. */
export function landFighter(front) {
  if (front.guard.f16.on) front.guard.f16 = newFighter(front.hours + GUARD.f16.READY_H);
}
/** Once a second while it is on the ground. fast: what flies too fast for the rest of us and is on the radar. */
export function askFighter(state, fast) {
  const { front } = state, { f16 } = front.guard, spec = GUARD.f16;
  const ent = f16.on ? null : fast.find(one => !one.ai.asked);
  if (!ent) return;
  ent.ai.asked = true;
  if (ent.group) for (const one of state.ents) if (one.group === ent.group) one.ai.asked = true;
  if (front.hours < f16.dueH || nextRandom(state) >= spec.COMES) return;
  Object.assign(f16, newFighter(f16.dueH), { on: true, x: clamp(ent.ai.gx, -HALF_W_M * 0.8, HALF_W_M * 0.8), y: spec.ALT_M, z: -HALF_H_M - spec.FAR_M, yaw: Math.PI });
  radio(state, 'Control: jets coming. One of our F-16s is on its way for them.');
}
/** It flies on, and fires. taken(ent): somebody's missile is on its way there. fire(ent): one of its own leaves. */
export function stepFighter(state, fast, dt, taken, fire) {
  const { front } = state, { f16 } = front.guard, spec = GUARD.f16;
  if (!f16.on) return;
  let mark = null, least = Infinity;
  if (!f16.home) for (const ent of fast) {
    const away = Math.hypot(ent.x - f16.x, ent.z - f16.z);
    if (away < least && !taken(ent)) { least = away; mark = ent; }
  }
  // (with its own missiles still on their way it goes on as it is)
  if (!f16.left || !fast.length) f16.home = true;
  const want = f16.home ? 0 : mark ? Math.atan2(mark.x - f16.x, -(mark.z - f16.z)) : f16.yaw, off = angleDelta(f16.yaw, want);
  const rate = clamp(off * 0.5, -spec.TURN_RAD_S, spec.TURN_RAD_S);
  f16.yaw = (f16.yaw + rate * dt + 2 * Math.PI) % (2 * Math.PI);
  f16.roll = approach(f16.roll, clamp(rate / spec.TURN_RAD_S, -1, 1) * spec.BANK_RAD, dt);
  f16.vx = Math.sin(f16.yaw) * spec.FLIES_MS;
  f16.vz = -Math.cos(f16.yaw) * spec.FLIES_MS;
  f16.x += f16.vx * dt;
  f16.z += f16.vz * dt;
  if (mark && f16.left && state.t >= f16.fireT && least < spec.REACH_M && least > spec.LEAST_M && Math.abs(off) < spec.CONE_RAD) {
    f16.left -= 1;
    f16.fireT = state.t + spec.REST_S;
    fire(mark);
  }
  if (Math.abs(f16.x) > HALF_W_M + spec.FAR_M || Math.abs(f16.z) > HALF_H_M + spec.FAR_M + 1) landFighter(front);
}
