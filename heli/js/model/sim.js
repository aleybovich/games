// The simulation: createSim builds the state for a mission, stepSim advances everything by one step. Pure.
// The state (model/state.js) is plain data; nothing here or in the files it calls keeps anything else between
// steps, so a state copied with JSON flies on exactly as the original would (that is the rewind).
//
// Also here: the small read-only helpers the screens need (the map, the HUD), so that they never reach into
// the rules themselves.
import { worldOf } from './world.js';
import { HELI, QUIET_RANGE_M } from './config.js';
import { newState } from './state.js';
import { BASES, ASSETS } from './places.js';
import { stepFlight, nearestBase, baseById, rangeLeftM } from './flight.js';
import { stepWeapons, stepShots, stepWrecks, entityById, rocketImpactPoint, warheadReachM, missileFor } from './weapons.js';
import { stepAir } from './air-ai.js';
import { stepGround, isAirDefence, defenceRangeM } from './ground-ai.js';
import { stepRadar, sweepAll, bearingDeg, altitudeBand } from './radar.js';
import { MISSIONS, missionById, setupMission, stepMission } from './missions.js';

const DEG = Math.PI / 180;
const THREATS = ['off', 'easy', 'real'];
const FUEL = ['off', 'game', 'real'];
const AIM = ['full', 'light'];
const oneOf = (list, value, fallback) => (list.includes(value) ? value : fallback);

/** Where a sortie first leads: the nearest enemy Control already knows of, else the nearest place it defends, else nowhere. */
function firstLeg(state) {
  const heli = state.heli, defended = state.mission.defended;
  let best = heli, least = Infinity;
  const take = (point, bias) => {
    const away = Math.hypot(point.x - heli.x, point.z - heli.z) + bias;
    if (away < least) { least = away; best = point; }
  };
  for (const ent of state.ents) if (ent.alive && ent.side === 'ru' && ent.known) take(ent, 0);
  for (const asset of state.assets) if (defended.includes(asset.id)) take(asset, 1e7);
  return best;
}
/**
 * A new sortie. options: { seed, threats 'off' | 'easy' | 'real', fuel 'off' | 'game' | 'real', aim 'full' | 'light' }
 * (the settings). The helicopter stands on the mission's base, rotor turning, ready to lift.
 */
export function createSim(map, missionId, options = {}) {
  const mission = missionById(missionId);
  if (!mission) throw new Error('No such mission: ' + missionId);
  const state = newState((options.seed | 0) || 1);
  state.options = {
    threats: oneOf(THREATS, options.threats, 'easy'),
    fuel: oneOf(FUEL, options.fuel, 'game'),
    aim: oneOf(AIM, options.aim, 'full'),
  };
  state.hour = mission.hour;
  for (const base of BASES) {
    state.bases.push({ id: base.id, name: base.name, kind: base.kind, x: base.x, y: map.heightAt(base.x, base.z), z: base.z, headingDeg: base.headingDeg, closedUntil: 0 });
  }
  for (const asset of ASSETS) {
    state.assets.push({ id: asset.id, name: asset.name, kind: asset.kind, x: asset.x, y: map.heightAt(asset.x, asset.z), z: asset.z, hp: asset.hp, maxHp: asset.hp, by: '', wear: 0, ownT: -1e9 });
  }
  const heli = state.heli;
  const home = baseById(state, mission.baseId);
  heli.x = home.x;
  heli.z = home.z;
  heli.y = home.y + HELI.GEAR_HEIGHT_M;
  heli.yaw = home.headingDeg * DEG;
  heli.rotor = 1;
  heli.landed = true;
  heli.baseId = home.id;
  heli.autoTarget = state.options.aim === 'full';
  setupMission(state, map, missionId);
  sweepAll(state, map);
  // the world of solid things is made, and the ground round the pad and along the first of the way out, and the
  // list of what stands taller than roofs, worked out before the first step is flown (this is the loading screen's
  // time, not the flight's)
  const world = worldOf(map), lead = firstLeg(state);
  world.prepare(heli.x, heli.z, lead.x, lead.z);
  world.near(state, heli.x, heli.z, 100, [], true);
  world.tall();
  return state;
}

/**
 * One step of everything. input: { sx, sy, lift, fireGun, cmd: [] } (game.input); the commands are emptied.
 * Order: the mission's script, the helicopter, its weapons, everything in flight, enemy aircraft, ground and
 * sea units, the radar picture, wrecks.
 */
export function stepSim(state, map, input, dt) {
  state.t += dt;
  state.hour = (state.hour + dt / 3600) % 24;
  stepMission(state, map, dt);
  stepFlight(state, map, input, dt);
  stepWeapons(state, map, input, dt);
  stepShots(state, map, dt);
  stepAir(state, map, dt);
  stepGround(state, map, dt);
  stepRadar(state, map, dt);
  stepWrecks(state, map, dt);
  input.cmd.length = 0;
}

// ---- what the screens ask ---------------------------------------------------------------------------------------

/**
 * The reach of every air-defence unit the pilot knows of, for the map: [{ id, x, z, rangeM, kind }]. Empty with
 * threats off.
 */
export function threatRings(state) {
  const rings = [];
  for (const ent of state.ents) {
    if (!ent.alive || !ent.seen || !isAirDefence(ent)) continue;
    const rangeM = defenceRangeM(ent.kind, state.options.threats);
    if (rangeM > 0) rings.push({ id: ent.id, x: ent.x, z: ent.z, rangeM, kind: ent.kind });
  }
  return rings;
}
/**
 * Where to fly to meet a contact that keeps its course: { x, z, t, ok }. The helicopter is taken to fly at its
 * cruise speed (or faster if it already is). ok is false when it cannot be caught: then the point is where the
 * contact will be in half a minute.
 */
export function interceptPoint(heli, ent) {
  const speed = Math.max(Math.abs(heli.speed), HELI.CRUISE_SPEED_MS);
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

/**
 * True while nothing known is near enough to need the pilot: the only time the game offers to run faster, and
 * what ends it.
 */
export function quiet(state) {
  const heli = state.heli;
  if (!heli.alive || heli.landed || heli.landing || heli.warn.radar > 1 || heli.warn.missiles > 0) return false;
  for (const ent of state.ents) {
    if (!ent.alive || !ent.seen || ent.side !== 'ru') continue;
    if (Math.abs(ent.x - heli.x) < QUIET_RANGE_M && Math.abs(ent.z - heli.z) < QUIET_RANGE_M) return false;
  }
  return true;
}

export {
  entityById, nearestBase, baseById, bearingDeg, altitudeBand, rangeLeftM, rocketImpactPoint, warheadReachM, missileFor,
  isAirDefence, defenceRangeM, MISSIONS, missionById,
};
