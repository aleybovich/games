// What the weapons can do, worked out from their own rules (model/weapons.js) and numbers (model/config.js), for
// whoever has to say it in words: the help. Nothing here is a rule of its own. Pure.
import { GUN, GUNNERY, AIR, GROUND, HELI, DEFENCE, DRONE } from './config.js';
import { hitChance, rocketAirShot, warheadReachM } from './weapons.js';
import { newState, newEntity } from './state.js';
import { hasRearCamera } from './air-ai.js';

const SCAN_STEP_M = 10;
const SCAN_FROM_M = 50, SCAN_TO_M = 3000;
const OPEN_COUNTRY = { heightAt: () => 0, lineOfSight: () => true, isWater: () => false };
const FACTS_ALT_M = 800;             // where the made-up shots are flown: high enough that nothing is near the ground

/**
 * Seconds of steady fire the gun needs to bring down an undamaged aircraft of this kind at this range, the turret on
 * it. `weaving`: the aircraft has seen the hunter close behind it and weaves (weaveRangeM), which makes it harder to hit.
 */
export function gunKillSeconds(kind, rangeM, weaving = false) {
  const spec = AIR[kind];
  const armour = GUNNERY.ARMOUR[kind];
  const chance = hitChance(spec.spanM, rangeM, 0) * (weaving ? GUNNERY.EVADE_HIT_SHARE : 1);
  const damagePerS = GUN.ROUNDS_PER_S * chance * GUN.DAMAGE * (armour === undefined ? 1 : armour);
  return spec.hp / damagePerS;
}

/**
 * How close behind an aircraft of this kind a hunter may come before it weaves (model/air-ai.js: a drone with a
 * camera in its tail does), metres; 0 for a kind that never does.
 */
export const weaveRangeM = kind => (hasRearCamera({ kind }) ? DRONE.EVADE_RANGE_M : 0);

/** The longest burst the gun fires before it overheats, seconds. */
export const gunBurstSeconds = () => 1 / GUN.BURST_HEAT_PER_S;

/** How long an overheated gun stays silent, seconds. */
export const gunCoolSeconds = () => (1 - GUNNERY.JAM_CLEAR) / GUN.COOL_PER_S;

/** The furthest the gun brings down an aircraft of this kind within `seconds` of steady fire, metres (never past its reach). */
export function gunRangeForKill(kind, seconds) {
  let reach = 0;
  for (let range = SCAN_STEP_M; range <= GUN.RANGE_M; range += SCAN_STEP_M) {
    if (gunKillSeconds(kind, range) > seconds) break;
    reach = range;
  }
  return reach;
}

/** The moment a rocket shot is asked about: the helicopter keeping pace `rangeM` behind (or in front of) an aircraft flying straight. */
function rocketMoment(kind, rangeM, headOn) {
  const spec = AIR[kind];
  const state = newState(1);
  const heli = state.heli;
  heli.landed = false;
  heli.y = FACTS_ALT_M;
  heli.speed = Math.min(spec.speedMs, HELI.MAX_SPEED_MS);
  const ent = newEntity(state.nextId++, kind, 'air', 'ru');
  ent.y = FACTS_ALT_M;
  ent.z = -rangeM;                   // dead ahead: the helicopter flies north
  ent.yaw = headOn ? Math.PI : 0;
  ent.speed = spec.speedMs;
  ent.vz = headOn ? spec.speedMs : -spec.speedMs;
  ent.hp = ent.maxHp = spec.hp;
  ent.seen = true;
  state.ents.push(ent);
  heli.targetId = ent.id;
  return state;
}

/**
 * From how near to how far a rocket salvo is led onto an undamaged aircraft of this kind (the amber ring is on it),
 * flown at from dead astern, or head-on: { minM, maxM }, or null when it never is. Level, in the open, full aim help.
 */
export function rocketWindow(kind, headOn = false) {
  let minM = 0, maxM = 0;
  for (let range = SCAN_FROM_M; range <= SCAN_TO_M; range += SCAN_STEP_M) {
    if (!rocketAirShot(rocketMoment(kind, range, headOn), OPEN_COUNTRY).ok) continue;
    if (!minM) minM = range;
    maxM = range;
  }
  return minM ? { minM, maxM } : null;
}

/** How far the warhead of a shot-down drone of this kind reaches, metres. */
export const blastReachM = kind => warheadReachM(kind);

/**
 * One pair of figures for both ways of meeting an aircraft, for a sentence that has room for one: the nearest that
 * either way allows, and the mean of the two furthest (head-on the ring comes on further out than from astern).
 * Null when a salvo is never led onto this kind.
 */
export function rocketSpan(kind) {
  const astern = rocketWindow(kind, false), headOn = rocketWindow(kind, true);
  if (!astern || !headOn) return astern || headOn;
  return { minM: Math.min(astern.minM, headOn.minM), maxM: (astern.maxM + headOn.maxM) / 2 };
}

/** The height over the ground under which no radar-guided unit can see the helicopter, nor its missile keep its guidance. */
export function radarDuckM() {
  let floor = Infinity;
  for (const kind of Object.keys(GROUND)) {
    if (GROUND[kind].sam === 'radar') floor = Math.min(floor, GROUND[kind].minAglM);
  }
  return floor * DEFENCE.RADAR_LOW_SHARE;
}
