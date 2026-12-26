// What the simulation's unit tests share: a small made-up map with the real map's methods, an idle stick, and
// a walk over the state that finds any number that is not finite.
import { createSim, stepSim } from '../../js/model/sim.js';
import { newEntity } from '../../js/model/state.js';
import { AIR, GROUND, STEP_S } from '../../js/model/config.js';

/** A map of level ground at `ground` metres unless told otherwise. height(x, z), water(x, z), occupied(x, z). */
export function fakeMap({ ground = 40, height = () => ground, water = () => false, occupied = () => true } = {}) {
  return {
    heightAt: height,
    coverAt: () => 0,
    isWater: water,
    isOccupied: occupied,
    lineOfSight(ax, ay, az, bx, by, bz, stepM = 180) {
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / stepM));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        if (height(ax + (bx - ax) * t, az + (bz - az) * t) > ay + (by - ay) * t) return false;
      }
      return true;
    },
  };
}
export const idle = () => ({ sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] });

/** A sortie with nothing in it: the endless mission, its first wave put off for ever. */
export function emptySim(map, options = {}) {
  const state = createSim(map, 'long-night', { seed: 3, threats: 'real', fuel: 'off', ...options });
  state.mission.flags.nextT = 1e9;
  state.wing = null;                   // alone, and nobody chats
  state.talk = null;
  return state;
}
/** Puts the helicopter in the air: { x, z, agl, yaw, speed }. */
export function airborne(state, map, { x = 0, z = 0, agl = 200, yaw = 0, speed = 0 } = {}) {
  const heli = state.heli;
  Object.assign(heli, { x, z, yaw, speed, landed: false, baseId: null, rotor: 1, agl, y: map.heightAt(x, z) + 2.1 + agl, vs: 0 });
  return heli;
}
/** Adds an enemy at (x, z), `up` metres over the ground, standing still or flying straight ahead. */
export function addEnemy(state, map, kind, x, z, { up = 0, yaw = 0, speed = null, known = true } = {}) {
  const spec = AIR[kind] || GROUND[kind];
  const cls = AIR[kind] ? 'air' : spec.sea ? 'sea' : 'ground';
  const ent = newEntity(state.nextId++, kind, cls, 'ru');
  const v = speed === null ? (cls === 'air' ? spec.speedMs : 0) : speed;
  Object.assign(ent, { x, z, y: map.heightAt(x, z) + up, yaw, speed: v, hp: spec.hp, maxHp: spec.hp, seen: true, known });
  ent.vx = Math.sin(yaw) * v;
  ent.vz = -Math.cos(yaw) * v;
  ent.missiles = spec.missiles || (spec.rearMissile ? 1 : 0);
  ent.ai.alt = up;
  if (cls === 'air') {
    ent.ai.gx = x + Math.sin(yaw) * 60000;
    ent.ai.gz = z - Math.cos(yaw) * 60000;
    ent.goalAsset = 'odesa-port';
  }
  state.ents.push(ent);
  return ent;
}
/** Runs `seconds` of simulation. control(input, state, i) may set the stick. Returns every event that happened. */
export function run(state, map, seconds, control = null, input = idle()) {
  const events = [];
  const steps = Math.round(seconds / STEP_S);
  for (let i = 0; i < steps; i++) {
    if (control) control(input, state, i);
    stepSim(state, map, input, STEP_S);
    for (const event of state.events) events.push(event);
    state.events.length = 0;
  }
  return events;
}
export const ofType = (events, type) => events.filter(event => event.type === type);

/** The path of the first number in the state that is not finite, or ''. */
export function notFinite(value, path = 'state') {
  if (typeof value === 'number') return Number.isFinite(value) ? '' : path;
  if (value === null || typeof value !== 'object') return value === undefined ? path : '';
  for (const key of Object.keys(value)) {
    const bad = notFinite(value[key], path + '.' + key);
    if (bad) return bad;
  }
  return '';
}
