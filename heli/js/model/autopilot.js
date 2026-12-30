// Flying there by itself: what "Fly there" on the map starts. The helicopter turns for a point, or for where it will
// meet a drone, keeps clear of everything on the way, and gives the controls back when it is there. Moving the stick
// takes them back; climbing, firing and the rest are the player's all along. Pure: heli.auto is plain data.
import { AIR, AUTOPILOT, HELI, WORLD } from './config.js';
import { clamp, angleDelta, lerp } from './rng.js';
import { headingOf } from './weapons.js';
import { worldOf } from './world.js';
import { threatRings } from './ground-ai.js';
import { goalPoint } from './spawn.js';
import { isBeyond, waitFor } from './front-border.js';

const WAIT_M = 500;                    // this near the point it waits at, it hovers
const goalOf = (state, ent) => (ent.goalAsset.startsWith('guard:') ? goalPoint(state, ent.goalAsset) : ent.goalAsset.startsWith('base:') ? state.bases.find(base => base.id === ent.goalAsset.slice(5)) : state.assets.find(asset => asset.id === ent.goalAsset));

/**
 * Where a helicopter at `speedMs` meets an aircraft that flies its route to its goal: { x, z, t, ok, late }. late: it
 * is at its goal before that; then x, z is the goal and t the seconds it still needs to it. Null for one whose way is
 * not known (a patrol, one without a goal): that one is only known by its course.
 */
export function meetOnRoute(state, ent, speedMs) {
  const goal = ent.goalAsset && !ent.loop ? goalOf(state, ent) : null;
  if (!goal) return null;
  const { heli } = state, pace = Math.max(1, ent.speed || Math.hypot(ent.vx, ent.vz));
  const line = [...ent.route.slice(ent.ai.wp || 0, -1), goal];
  let x = ent.x, z = ent.z, t = 0;
  for (const point of line) {
    const legM = Math.hypot(point.x - x, point.z - z), legS = legM / pace, steps = Math.max(1, Math.ceil(legS / AUTOPILOT.LOOK_STEP_S));
    for (let i = 1; i <= steps; i++) {
      const share = i / steps, px = lerp(x, point.x, share), pz = lerp(z, point.z, share), at = t + legS * share;
      if (Math.hypot(px - heli.x, pz - heli.z) <= speedMs * at) return { x: px, z: pz, t: at, ok: true, late: false };
    }
    x = point.x;
    z = point.z;
    t += legS;
  }
  // (a spotter circles over what it came for: it is still there later)
  if (AIR[ent.kind].spotter) return { x: goal.x, z: goal.z, t: Math.hypot(goal.x - heli.x, goal.z - heli.z) / speedMs, ok: true, late: false };
  return { x: goal.x, z: goal.z, t, ok: false, late: true };
}

/** Starts it for { x, z, name } or a contact { ent, name }; null stops it. Before the lift-off it waits for that. */
export function flyThere(state, point) {
  const { heli } = state;
  heli.auto = null;
  if (!point || !heli.alive || (heli.engineOut && !heli.landed)) return;
  heli.landing = false;
  heli.auto = { x: point.x, z: point.z, id: point.ent || 0, name: point.name || '', lookT: 0, pushT: 0, floorY: -Infinity, lostT: 0, late: false };
}
function giveBack(state, what) {
  const { heli } = state;
  state.events.push({ type: 'auto', what, name: heli.auto.name });
  heli.auto = null;
}
/** The top of what stands on the next stretch of the way, and the ground there. */
function lookDown(state, map) {
  const { heli } = state, world = worldOf(map), sin = Math.sin(heli.yaw), cos = Math.cos(heli.yaw), r = AUTOPILOT.LOOK_R_M;
  let floor = -Infinity;
  for (let ahead = 0; ahead <= AUTOPILOT.LOOK_AHEAD_M; ahead += r * 1.6) {
    const x = heli.x + sin * ahead, z = heli.z - cos * ahead, ground = map.heightAt(x, z);
    floor = Math.max(floor, ground + AUTOPILOT.LOWEST_M, world.topIn(state, x, z, r, AUTOPILOT.LOWEST_M) + AUTOPILOT.OVER_M);
  }
  return floor;
}
/**
 * In the endless world: 'front' with the enemy's ground a little way ahead, 'defence' with the reach of air defence that
 * is known there, else ''. The way out of either is flown.
 */
function stopsFor(state, map) {
  const { heli } = state, { auto } = heli, dx = auto.x - heli.x, dz = auto.z - heli.z, far = Math.hypot(dx, dz), share = Math.min(1, WORLD.FRONT_AHEAD_M / Math.max(1, far));
  const x = heli.x + dx * share, z = heli.z + dz * share;
  if (map.isOccupied(x, z) && (!map.isOccupied(heli.x, heli.z) || map.isOccupied(auto.x, auto.z))) return 'front';
  for (const ring of threatRings(state)) {
    const inside = (px, pz) => Math.hypot(px - ring.x, pz - ring.z) < ring.rangeM;
    if (inside(x, z) && (!inside(heli.x, heli.z) || inside(auto.x, auto.z))) return 'defence';
  }
  return '';
}
/** The drone is waited for on our side of the front; that is said once. */
function meetOnOurs(state, auto) {
  auto.waits = true;
  if (auto.told) return;
  auto.told = true;
  state.events.push({ type: 'auto', what: 'waits', name: auto.name });
}
/** Fills the stick as a pilot would, or gives the controls back. */
export function autoStick(state, map, dt, stick) {
  const { heli } = state, { auto } = heli;
  if (heli.engineOut) { heli.auto = null; return; }
  const pushed = Math.abs(stick.sx) > AUTOPILOT.CANCEL_STICK || Math.abs(stick.sy) > AUTOPILOT.CANCEL_STICK;
  auto.pushT = pushed ? auto.pushT + dt : 0;
  if (auto.pushT > AUTOPILOT.CANCEL_S) { giveBack(state, 'taken'); return; }
  const ent = auto.id ? state.ents.find(one => one.id === auto.id) : null;
  if (auto.id) {
    if (!ent || !ent.alive) { giveBack(state, 'gone'); return; }
    auto.lostT = ent.seen ? 0 : auto.lostT + dt;
    if (auto.lostT > AUTOPILOT.LOST_S) { giveBack(state, 'lost'); return; }
    if (ent.seen && Math.hypot(ent.x - heli.x, ent.z - heli.z) < AUTOPILOT.CONTACT_M && !(state.front && isBeyond(state, map, ent))) {
      heli.targetId = ent.id;
      giveBack(state, 'contact');
      return;
    }
  }
  auto.lookT -= dt;
  if (auto.lookT <= 0) {
    auto.lookT = AUTOPILOT.LOOK_S;
    auto.floorY = lookDown(state, map);
    if (ent && ent.seen) {
      const meet = meetOnRoute(state, ent, HELI.MAX_SPEED_MS) || straightMeet(heli, ent, HELI.MAX_SPEED_MS);
      auto.x = meet.x;
      auto.z = meet.z;
      auto.late = Boolean(meet.late);
      // in the endless world it is not met over their ground, nor in reach of what shoots from there: the helicopter
      // waits where it comes over to ours
      const rings = state.front && ent.goalAsset && !auto.late && !map.isOccupied(heli.x, heli.z) ? threatRings(state) : null;
      const waited = auto.waits;
      const unsafe = rings && ((waited && isBeyond(state, map, ent)) || map.isOccupied(meet.x, meet.z) || rings.some(ring => Math.hypot(meet.x - ring.x, meet.z - ring.z) < ring.rangeM));
      const wait = unsafe ? waitFor(map, ent, goalOf(state, ent), rings) : null;
      if (wait) { auto.x = wait.x; auto.z = wait.z; }
      auto.waits = false;
      if (wait) meetOnOurs(state, auto);
    }
    const stop = state.front ? stopsFor(state, map) : '';
    // (on its way to wait for a drone it does not go round: it hovers short of what is ahead, until the drone is over)
    auto.held = Boolean(stop && ent && ent.seen && (auto.waits || (state.front && isBeyond(state, map, ent))));
    if (auto.held) meetOnOurs(state, auto);
    if (stop && !auto.held) { giveBack(state, stop); return; }
  }
  const dx = auto.x - heli.x, dz = auto.z - heli.z, away = Math.hypot(dx, dz);
  if (away < AUTOPILOT.THERE_M && (!ent || auto.late)) { giveBack(state, 'there'); return; }
  // (there, it hovers with the nose to where the drone comes from)
  const off = auto.waits && (away < WAIT_M || auto.held) && ent ? angleDelta(heli.yaw, headingOf(ent.x - heli.x, ent.z - heli.z)) : away > 1 ? angleDelta(heli.yaw, headingOf(dx, dz)) : 0;
  // (it climbs to a drone that is higher at once, and comes down to a lower one when near; else it keeps its height, within reason)
  const near = ent && (ent.y > heli.y || Math.hypot(ent.x - heli.x, ent.z - heli.z) < AUTOPILOT.LEVEL_M);
  const cruise = clamp(heli.agl, AUTOPILOT.CRUISE_AGL_M, AUTOPILOT.HIGH_AGL_M) + map.heightAt(heli.x, heli.z);
  const wantY = Math.max(near ? Math.min(ent.y + AUTOPILOT.OVER_M, HELI.CEILING_M) : cruise, auto.floorY);
  let speed = ent ? HELI.MAX_SPEED_MS : HELI.CRUISE_SPEED_MS;
  if (Math.abs(off) > 0.7) speed = AUTOPILOT.TURN_MS;
  if (auto.waits) speed = Math.min(speed, away > WAIT_M && !auto.held ? away / 12 : 0);
  // well under what stands ahead, it climbs before it goes on
  if (auto.floorY - heli.y > AUTOPILOT.CLIMB_FIRST_M) speed = Math.min(speed, AUTOPILOT.CLIMB_MS);
  stick.sx = clamp(off * 2.5, -1, 1);
  stick.sy = clamp((speed - heli.speed) / 4, -1, 1);
  if (stick.lift === 0) stick.lift = clamp((wantY - heli.y) / 12, -0.6, 1);
}

/** Where a helicopter at `speed` meets something that flies straight on: { x, z, t, ok }. ok false: it cannot catch it. */
export function straightMeet(heli, ent, speed) {
  const rx = ent.x - heli.x, rz = ent.z - heli.z;
  const a = ent.vx * ent.vx + ent.vz * ent.vz - speed * speed;
  const b = 2 * (rx * ent.vx + rz * ent.vz);
  const c = rx * rx + rz * rz;
  let t = -1;
  if (Math.abs(a) < 1e-6) {
    t = b < 0 ? -c / b : -1;
  } else {
    const root = b * b - 4 * a * c;
    if (root >= 0) {
      const first = (-b - Math.sqrt(root)) / (2 * a), second = (-b + Math.sqrt(root)) / (2 * a);
      t = first > 0 && second > 0 ? Math.min(first, second) : Math.max(first, second);
    }
  }
  const ok = t > 0;
  if (!ok) t = 30;
  return { x: ent.x + ent.vx * t, z: ent.z + ent.vz * t, t, ok };
}
