// The small drones of the front in the endless world: flown by somebody who watches through its camera, on a cable of glass
// fibre, so that no jammer helps. They are after what stands still. Landed near the front for long, the player is warned, and
// a little later one comes; up and away, a helicopter is faster than it is. In the ledger, plain data:
//
//   state.front.fpv  { flown (it has been in the air since it last stood here for long), standS (seconds on the ground within
//                    their reach), near (whether this spot is, or null: not looked at yet), told, sent, x, z (where it last stood, or null) }
//
// The drone itself is one of state.ents, kind 'fpv': it can be shot down like the others.
import { AIR, FPV } from './config.js';
import { angleDelta, clamp } from './rng.js';
import { radio, spawnAir } from './spawn.js';
import { awaitsFuel } from './tanker.js';
import { hurtHeli } from './weapons.js';

export const newFpv = () => ({ flown: false, standS: 0, near: null, told: false, sent: false, x: null, z: null });
const TURN = 2 * Math.PI;
/** The way to the nearest ground they hold within reach of (x, z), or null: { x, z } of one metre. */
function towardsThem(map, x, z) {
  for (let d = FPV.LOOK_M; d <= FPV.REACH_M; d += FPV.LOOK_M) {
    for (let k = 0; k < 32; k++) {
      const a = k / 32 * TURN, sin = Math.sin(a), cos = Math.cos(a);
      if (map.isOccupied(x + sin * d, z + cos * d) && !map.isWater(x + sin * d, z + cos * d)) return { x: sin, z: cos };
    }
  }
  return null;
}
/** Who cannot leave, or has switched the threats off, is left alone, also by one that is on its way. */
const leftAlone = state => !FPV.TIMES[state.options.threats] || awaitsFuel(state) || state.heli.fuelL <= 0;
/** Whether the player stands where one is about to come, or is coming. */
export const isHunted = state => Boolean(state.heli.landed && state.front.fpv && state.front.fpv.told && state.front.fpv.near !== false) && !leftAlone(state)
  && (!state.front.fpv.sent || state.ents.some(ent => ent.alive && ent.kind === 'fpv'));
/** Another helicopter, or hours later: nothing of the last hunt is left. */
export function endFpv(state) {
  state.ents = state.ents.filter(ent => ent.kind !== 'fpv');
  state.front.fpv = newFpv();
}
/** Once a second. */
export function tickFpv(state, map, dt) {
  const { heli, front } = state, times = FPV.TIMES[state.options.threats];
  if (!heli.alive) return;
  // (hopping up and down again does not start it anew; going somewhere else does, however low)
  const { x, z } = front.fpv, elsewhere = x === null ? !heli.landed : Math.hypot(heli.x - x, heli.z - z) > FPV.SPOT_M;
  if (elsewhere || (!heli.landed && heli.agl >= FPV.UP_M)) front.fpv = { ...newFpv(), flown: true };
  const { fpv } = front;
  if (heli.landed && (fpv.x !== heli.x || fpv.z !== heli.z)) Object.assign(fpv, { x: heli.x, z: heli.z, near: null });
  // (who has only just begun is left alone too)
  if (!heli.landed || !fpv.flown || fpv.sent || leftAlone(state)) return;
  if (fpv.near === null) fpv.near = Boolean(towardsThem(map, heli.x, heli.z));
  if (!fpv.near) return;
  fpv.standS += dt;
  if (!fpv.told && fpv.standS >= times.WARN_S) {
    fpv.told = true;
    state.events.push({ type: 'alarm', here: true });
    radio(state, 'Control: small drones are hunting near the front, and you have stood there for long. Lift off now!', 'control', true);
  } else if (fpv.told && fpv.standS >= times.WARN_S + FPV.COMES_S) {
    fpv.sent = true;
    const way = towardsThem(map, heli.x, heli.z) || { x: 0, z: 1 }, x = heli.x + way.x * FPV.FROM_M, z = heli.z + way.z * FPV.FROM_M;
    const ent = spawnAir(state, map, 'fpv', x, z, FPV.ALT_M, Math.atan2(-way.x, way.z), '');
    Object.assign(ent.ai, { gx: heli.x, gz: heli.z, told: true });
    ent.seen = true;
    radio(state, 'Control: one of them is coming for you. Up, and away from the front!', 'control', true);
  }
}
/** One step of it: over to the helicopter and down on it. One that is up and moving it cannot follow for long. */
export function stepFpv(state, map, ent, dt) {
  if (leftAlone(state)) { ent.alive = false; ent.ai.mode = 'gone'; return; }
  const { heli } = state, { ai } = ent, spec = AIR.fpv;
  const slow = heli.alive && (heli.landed || (Math.abs(heli.speed) < FPV.SLOW_MS && heli.agl < FPV.UP_M));
  if (slow && !ai.over) { ai.gx = heli.x; ai.gz = heli.z; }
  const dx = ai.gx - ent.x, dz = ai.gz - ent.z, flat = Math.hypot(dx, dz), ground = map.heightAt(ent.x, ent.z);
  const goalY = slow && !ai.over ? heli.y + 1 : map.heightAt(ai.gx, ai.gz);
  if (flat < FPV.DIVE_M) ai.mode = 'dive';
  const want = ai.mode === 'dive' ? goalY : Math.max(ground, map.heightAt(ai.gx, ai.gz)) + FPV.ALT_M;
  // (coming down on the straight line to it)
  const level = ai.mode === 'dive' ? spec.speedMs * flat / Math.max(1, Math.hypot(flat, want - ent.y)) : spec.speedMs;
  const climb = ai.mode === 'dive' ? clamp((want - ent.y) * level / Math.max(1, flat), -spec.speedMs, spec.speedMs) : clamp(want - ent.y, -FPV.CLIMB_MS, FPV.CLIMB_MS);
  ent.yaw = (ent.yaw + clamp(angleDelta(ent.yaw, Math.atan2(dx, -dz)), -FPV.TURN_RAD_S * dt, FPV.TURN_RAD_S * dt) + TURN) % TURN;
  ent.speed = level;
  ent.vx = Math.sin(ent.yaw) * level;
  ent.vz = -Math.cos(ent.yaw) * level;
  ent.vy = climb;
  ent.x += ent.vx * dt;
  ent.y += ent.vy * dt;
  ent.z += ent.vz * dt;
  const near = heli.alive && Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z) < FPV.NEAR_M + spec.speedMs * dt;
  if (near || ent.y < map.heightAt(ent.x, ent.z) + 0.5 || (ai.mode === 'dive' && flat < 1.5) || ai.t > FPV.LIFE_S) burst(state, ent);
}
/** It goes off, wherever it is. */
export function burst(state, ent) {
  const { heli } = state, away = Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z);
  ent.alive = false;
  ent.ai.mode = 'gone';
  state.events.push({ type: 'explode', x: ent.x, y: ent.y, z: ent.z, size: 5, kind: 'ground' });
  if (away < FPV.BLAST_M) hurtHeli(state, FPV.DAMAGE * (1 - 0.6 * away / FPV.BLAST_M), 'fpv');
}
