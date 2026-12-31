// The troops of the ground war near the helicopter (model/ground/: nearby) in the endless world. What they have and what can be locked
// and shot is one of state.ents, with the name the war knows it by (ai.war); everything else that stands there, theirs and ours, is
// only a list for the picture, worked out anew from the war every second and never saved. Pure.
//
//   map.trampledM(x, z): metres to the nearest place where they have trodden the crops down (under 0: in it), once there are any
//   troopsOf(map), or troopsFor(map, pose) for any moment -> { t, cleared: [{ id, x, z, s, c, long, wide }], list: [{ id, kind (a key of engine/models-units.js), x, z, yaw, vx, vz, state, burnt, side }] }
import { WORLD } from './config.js';
import { current } from './region.js';
import { COVER } from './mapdata.js';
import { BASES } from './places.js';
import { POSTS, isFought, rile } from './front-units.js';
import { killEntity } from './weapons.js';
import { addEntity } from './spawn.js';
import { clamp } from './rng.js';
import { hit, nearby } from './ground/index.js';
import { trenchOf } from './ground/rows.js';

const { id: here } = current();
const DEG = Math.PI / 180;
const TROOPS = { REACH_M: 6000, MOST: 26, FASTEST_MS: 14, SLOPE_M: 12, UNEVEN_M: 1.7, POST_M: 160, BASE_M: 700 };
/** Their things that are targets, by the model the war gives them: a tank, a carrier, a gun... */
const TARGETS = { 'tank-t72': 'tank', 'ifv-bmp': 'ifv', 'gun-pit': 'gunpit', 'mortar-pit': 'mortar', 'field-works nest': 'nest' };
const OURS = { 'tank-leopard': 'leopard', 'apc-m113': 'm113', 'gun-pit': 'gunpitus', 'mortar-pit': 'mortarus' };
const targetOf = one => TARGETS[one.kind === 'field-works' ? 'field-works ' + one.piece : one.kind];

/** The model of a thing that is only looked at. (A squad's walk is drawn by turns with a second model: + '2'.) */
export function modelOf(one) {
  const whose = one.side === 'us' ? 'us' : 'them';
  if (one.kind === 'trench-kit') return one.piece === 'dugout' ? 'dugout' + whose : 'trench' + whose + trenchOf(one.id).lay;
  if (one.kind === 'field-works') return one.piece + whose;
  if (one.kind === 'squad') return one.piece + whose;
  return OURS[one.kind];
}

// ---- where something can stand ----------------------------------------------------------------------------------

const clearOf = (list, x, z, m) => { for (const at of list) if (Math.abs(at.x - x) < m && Math.abs(at.z - z) < m) return false; return true; };
/** Dry, open and fairly level, and not where the game has something of its own. */
export function fitsOn(map) {
  const { coverAt, heightAt } = map, r = TROOPS.SLOPE_M;
  return (x, z) => coverAt(COVER.water, x, z) < 0.05 && coverAt(COVER.trees, x, z) < 0.3 && coverAt(COVER.built, x, z) < 0.15
    && Math.abs(heightAt(x + r, z) - heightAt(x - r, z)) < TROOPS.UNEVEN_M * 2 && Math.abs(heightAt(x, z + r) - heightAt(x, z - r)) < TROOPS.UNEVEN_M * 2
    && clearOf(POSTS, x, z, TROOPS.POST_M) && clearOf(BASES, x, z, TROOPS.BASE_M);
}

// ---- once a second ----------------------------------------------------------------------------------------------

const lists = new WeakMap(), NOBODY = { t: -1, list: [], cleared: [] };
export const troopsOf = map => lists.get(map) || NOBODY;

/** What was shot at since the last second is told to the war, by its name there. */
function tellHits(state) {
  const { front } = state;
  for (const ent of state.ents) {
    const name = ent.ai.war;
    if (!name || ent.ai.told === ent.hp) continue;
    const done = hit(front.ground, here, name, ent.alive ? ent.ai.told - ent.hp : 1e4, { x: ent.x, z: ent.z, headingDeg: (ent.yaw / DEG + 360) % 360 });
    ent.ai.told = ent.hp;
    if (done && done.destroyed) rile(front, ent.kind, ent);
  }
}
function placeTarget(state, map, one, kind) {
  const burnt = one.state === 'burnt', ent = addEntity(state, kind, 'ground', one.x, map.heightAt(one.x, one.z), one.z, one.headingDeg * DEG);
  ent.ai.mode = burnt ? 'wreck' : 'field';
  ent.ai.war = one.id;
  if (burnt) Object.assign(ent, { alive: false, hp: 0, burning: true, deadT: 99 });
  else if (one.hurt) ent.hp = Math.max(1, ent.hp - one.hurt);
  ent.ai.told = ent.hp;
  return ent;
}
function remove(state, ent) {
  state.ents.splice(state.ents.indexOf(ent), 1);
  if (state.heli.targetId === ent.id) state.heli.targetId = 0;
}
/** Their targets: put there, moved on, burnt when the war says so, taken away. */
function setTargets(state, map, things) {
  const left = new Map(state.ents.filter(ent => ent.ai.war).map(ent => [ent.ai.war, ent]));
  let room = TROOPS.MOST;
  for (const one of things) {
    const kind = one.side === 'them' && targetOf(one);
    if (!kind || room-- <= 0) continue;
    const ent = left.get(one.id);
    left.delete(one.id);
    if (!ent) { placeTarget(state, map, one, kind); continue; }
    if (!ent.alive) {
      // (the wreck was cleared away, and another stands there)
      if (one.state !== 'burnt' && !isFought(state, { ent: ent.id })) { remove(state, ent); placeTarget(state, map, one, kind); }
      continue;
    }
    if (one.state === 'burnt') { killEntity(state, ent, 'guns'); ent.ai.told = 0; continue; }
    // (a hit is forgotten after half a day: it is whole again, or another)
    ent.hp = ent.ai.told = Math.max(1, ent.maxHp - (one.hurt || 0));
    // (a quarter of an hour of the war is two minutes here: it goes on evenly between its steps)
    const dx = one.x - ent.x, dz = one.z - ent.z, far = Math.hypot(dx, dz), speed = far < 1 ? 0 : Math.min(TROOPS.FASTEST_MS, far / WORLD.TICK_S);
    ent.speed = speed;
    ent.vx = far ? dx / far * speed : 0;
    ent.vz = far ? dz / far * speed : 0;
    ent.yaw = speed > 1 ? Math.atan2(dx, -dz) : one.headingDeg * DEG;
    ent.ai.fires = one.state === 'firing';
  }
  for (const ent of left.values()) if (!isFought(state, { ent: ent.id })) remove(state, ent);
}
/** How much ground round a thing has no crop on it any more, along the way it lies and across: half of it, metres. */
const TRODDEN = { 'trench-kit': [12, 48], 'gun-pit': [13, 13], teeth: [11, 54], wire: [11, 42], other: [11, 11] };
function troddenBy(things) {
  const cleared = [];
  for (const one of things) {
    if (one.state === 'moving' || one.piece === 'walking') continue;
    const [long, wide] = one.piece === 'dugout' ? TRODDEN.other : TRODDEN[one.piece] || TRODDEN[one.kind] || TRODDEN.other, yaw = one.headingDeg * DEG;
    cleared.push({ id: one.id, x: one.x, z: one.z, s: Math.sin(yaw), c: Math.cos(yaw), long, wide });
  }
  return cleared;
}
const FAR_M = 80;
function trampledM(cleared, x, z) {
  let least = Infinity;
  for (const { x: ax, z: az, s, c, long, wide } of cleared) {
    const dx = x - ax, dz = z - az;
    if (dx > FAR_M || dx < -FAR_M || dz > FAR_M || dz < -FAR_M) continue;
    least = Math.min(least, Math.max(Math.abs(dx * s - dz * c) - long, Math.abs(dx * c + dz * s) - wide));
  }
  return least;
}
/** What is only looked at, with the way it has moved since the last second. state: or a moment of the replay. */
function setList(state, map, things) {
  const was = lists.get(map), before = new Map(was && was.t < state.t && was.t > state.t - 3 ? was.list.map(one => [one.id, one]) : []);
  const list = [];
  for (const one of things) {
    if (one.side === 'them' && targetOf(one)) continue;
    const old = before.get(one.id), dt = old ? state.t - was.t : 1, yaw = one.headingDeg * DEG;
    const vx = old ? clamp((one.x - old.x) / dt, -TROOPS.FASTEST_MS, TROOPS.FASTEST_MS) : 0, vz = old ? clamp((one.z - old.z) / dt, -TROOPS.FASTEST_MS, TROOPS.FASTEST_MS) : 0;
    const on = one.state !== 'burnt' && Math.hypot(vx, vz) > 0.5;
    list.push({ id: one.id, kind: modelOf(one), x: one.x, z: one.z, yaw: on ? Math.atan2(vx, -vz) : yaw, vx: on ? vx : 0, vz: on ? vz : 0, state: one.state, burnt: one.state === 'burnt', side: one.side });
  }
  lists.set(map, { t: state.t, ground: state.front.ground, list, cleared: troddenBy(things) });
  map.trampledM ||= (x, z) => trampledM(troopsOf(map).cleared, x, z);
}
/** A map nobody fights on: a mission's. */
export const forgetTroops = map => { lists.delete(map); };
/** Once a second, after the war itself has gone on. */
export function tickTroops(state, map) {
  const { front, heli } = state;
  if (!front.ground) return;
  tellHits(state);
  const things = nearAt(front.ground, map, heli.x, heli.z, TROOPS.REACH_M);
  setTargets(state, map, things);
  setList(state, map, things);
}
const nearAt = (ground, map, x, z, reachM) => nearby(ground, here, x, z, reachM, map.fitsTroops ||= fitsOn(map));
const OLD_S = 1.5;
/** The list for a state or a moment of the replay: the one there is, or, when that is of another time or another war, a new one. */
export function troopsFor(map, pose) {
  const was = troopsOf(map), { ground } = pose.front;
  if (was.ground !== ground || pose.t < was.t || pose.t > was.t + OLD_S) setList(pose, map, nearAt(ground, map, pose.heli.x, pose.heli.z, TROOPS.REACH_M));
  return troopsOf(map);
}

const LONG_M = 28;                       // a trench is felt so far from its middle
/** A burst of the player's on their trenches, men and stores, which are no targets of their own: they feel it too. */
export function burstOnTroops(state, map, x, z, radius, damage) {
  if (!state.front || !state.front.ground) return;
  // (asked of the war itself, not of the picture's list: the same state has to give the same)
  for (const one of nearAt(state.front.ground, map, x, z, radius + LONG_M)) {
    if (one.side !== 'them' || one.state === 'burnt' || targetOf(one)) continue;
    const reach = radius + (one.kind === 'trench-kit' && one.piece !== 'dugout' ? LONG_M : 5), far = Math.hypot(one.x - x, one.z - z);
    if (far < reach) hit(state.front.ground, here, one.id, damage * (1 - 0.6 * far / reach));
  }
}
