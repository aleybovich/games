// The F-16 of the endless world: when Control sees something fast coming over, a jet drone or a cruise missile, one may be up
// for it. It comes in over the edge of the map on the side of its airfield (the region's `homeSide`, north if it says
// nothing), lets its missiles go from far off, and flies home there. Plain data in the ledger:
//
//   state.front.guard.f16  { on (it is over the map), home (it is leaving), x, y, z, vx, vy, vz, yaw, roll, left (missiles), dueH
//                          (the hour from which one is ready again), fireT (when it may fire again) }
// The dice are thrown once for each group (ai.asked of all its drones).
//
// Its missiles fly with the others in guard.air (guard.js: fly). It is no target: what shoots at us does not reach that high.
import { GUARD } from './config.js';
import { HALF_H_M, HALF_W_M } from './geo.js';
import { current } from './region.js';
import { angleDelta, approach, clamp, nextRandom } from './rng.js';
import { radio } from './spawn.js';

// one step from the middle of the map toward home, east and south, and the heading of that way
const [HOME_E, HOME_S] = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[current().homeSide || 'north'];
const HOME_YAW = Math.atan2(HOME_E, -HOME_S);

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
  // over its own edge, abreast of the place they are going for
  const x = HOME_E ? HOME_E * (HALF_W_M + spec.FAR_M) : clamp(ent.ai.gx, -HALF_W_M * 0.8, HALF_W_M * 0.8);
  const z = HOME_S ? HOME_S * (HALF_H_M + spec.FAR_M) : clamp(ent.ai.gz, -HALF_H_M * 0.8, HALF_H_M * 0.8);
  Object.assign(f16, newFighter(f16.dueH), { on: true, x, y: spec.ALT_M, z, yaw: (HOME_YAW + Math.PI) % (2 * Math.PI) });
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
  const want = f16.home ? HOME_YAW : mark ? Math.atan2(mark.x - f16.x, -(mark.z - f16.z)) : f16.yaw, off = angleDelta(f16.yaw, want);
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
  // (on its way home only the edge it goes to counts: it may leave the map over another one first)
  if (current().homeSide && f16.home) {
    if ((HOME_E ? f16.x * HOME_E - HALF_W_M : f16.z * HOME_S - HALF_H_M) > spec.FAR_M) landFighter(front);
  } else if (Math.abs(f16.x) > HALF_W_M + spec.FAR_M || Math.abs(f16.z) > HALF_H_M + spec.FAR_M + 1) landFighter(front);
}
