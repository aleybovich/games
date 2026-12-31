// Enemy ground and sea units: vehicles and boats moving along their routes, and air defence (radar missiles,
// heat seekers, guns) that reacts only inside its own envelope. Pure.
//
// What beats what is the heart of this file. A radar unit (Tor, Pantsir) sees the helicopter only above the
// unit's floor (minAglM over the ground under the helicopter, or over the tops of the trees that stand between
// the two) and with a clear line from its mast; it needs
// SAM.radar.TRACK_S of that before it fires, and its missile needs it all the way. So: stay low, put ground in
// between, or stay out of range. A heat seeker (Strela-10, Igla) needs a clear line and its own track time, and
// flares fool it. Guns hurt most head-on and close.
import { GROUND, SAM, DEFENCE, WORLD } from './config.js';
import { POSTS, cueOf, holderAt, unitAt } from './front-units.js';
import { clamp, angleDelta } from './rng.js';
import { launchAtHeli, enemyGun, headingOf } from './weapons.js';
import { clearSight, treeScreen } from './obstacles.js';

const TWO_PI = Math.PI * 2;
const TURN_RAD_S = 0.9;
const REACH_M = 25;

// ---- moving -----------------------------------------------------------------------------------------------------

/** Drives or sails along the route; at its end a looping unit starts again and the others stop (ai.arrived). */
function stepRoute(ent, spec, dt) {
  const ai = ent.ai, route = ent.route;
  if (ai.mode === 'convoy') return;                    // (front-supply.js has set it down on its road)
  if (ai.mode === 'field') { ent.x += ent.vx * dt; ent.z += ent.vz * dt; return; }          // (front-field.js says where to)
  ent.speed = 0;
  ent.vx = 0;
  ent.vz = 0;
  if (!spec.speedMs || route.length === 0 || ai.arrived) return;
  if (ai.wp >= route.length) {
    if (!ent.loop) {
      ai.arrived = true;
      return;
    }
    ai.wp = 0;
  }
  const point = route[ai.wp];
  const dx = point.x - ent.x, dz = point.z - ent.z;
  const range = Math.hypot(dx, dz);
  if (range < REACH_M) {
    ai.wp += 1;
    return;
  }
  const off = angleDelta(ent.yaw, headingOf(dx, dz));
  ent.yaw = (ent.yaw + clamp(off, -TURN_RAD_S * dt, TURN_RAD_S * dt) + TWO_PI) % TWO_PI;
  ent.speed = spec.speedMs * (Math.abs(off) > 0.8 ? 0.4 : 1);
  ent.vx = Math.sin(ent.yaw) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * ent.speed;
  ent.x += ent.vx * dt;
  ent.z += ent.vz * dt;
}

// ---- air defence ------------------------------------------------------------------------------------------------

function missilesInFlight(state, ent) {
  const shots = state.shots;
  let count = 0;
  for (let i = 0; i < shots.length; i++) if (shots[i].owner === ent.id && shots[i].alive) count += 1;
  return count;
}
let nearestRadarM = Infinity;        // scratch for one pass of stepGround
/** The warning receiver hears the radar of a unit (level 1: it searches, 2: it tracks) and points at the worst, then the nearest; at a missile before any radar. */
function heardRadar(warn, heli, ent, level, range) {
  if (level < warn.radar || (level === warn.radar && range >= nearestRadarM)) return;
  warn.radar = level;
  nearestRadarM = range;
  if (warn.missiles === 0) warn.bearing = headingOf(ent.x - heli.x, ent.z - heli.z);
}
/** The missile part of a unit: search, track, launch, reload. `sees` is its clear line to the helicopter. */
function stepSam(state, map, ent, spec, range, sees, easy, dt) {
  const heli = state.heli;
  const radar = spec.sam === 'radar';
  const kind = radar ? SAM.radar : SAM.ir;
  const { cue } = ent.ai, sharp = cue < 0 ? WORLD.BLIND_SHARE : 1;          // (in the endless world: whether its area's radar stands)
  const reach = spec.rangeM * (easy ? DEFENCE.EASY_RANGE_FACTOR : 1) * sharp;
  // (a radar's floor is counted from the tops of the trees that stand between: leaves are clutter as the ground
  // is. A heat seeker's is not)
  const above = heli.agl >= spec.minAglM
    && !(radar && sees && range <= Math.max(spec.radarM * sharp, reach) && treeScreen(state, map, ent.x, ent.y + SAM.RADAR_MAST_M, ent.z, spec.minAglM));
  ent.reload = Math.max(0, ent.reload - dt);
  if (radar && sees && above && range <= spec.radarM * sharp) heardRadar(heli.warn, heli, ent, 1, range);
  const holds = sees && above && range <= reach && ent.missiles > 0;
  if (!holds) {
    ent.track = Math.max(0, ent.track - DEFENCE.TRACK_FALL_PER_S * dt);
    return;
  }
  if (radar) {
    if (ent.track === 0) state.events.push({ type: 'warn', kind: 'radar' });
    heardRadar(heli.warn, heli, ent, 2, range);
  }
  ent.track += dt;
  if (ent.track < kind.TRACK_S * (easy ? DEFENCE.EASY_TRACK_FACTOR : 1) * (cue < 0 ? WORLD.BLIND_TRACK : cue > 0 ? WORLD.READY_TRACK : 1) || ent.reload > 0) return;
  if (easy && missilesInFlight(state, ent) > 0) return;
  ent.missiles -= 1;
  ent.reload = spec.reloadS;
  launchAtHeli(state, radar ? 'samRadar' : 'samIr', ent, radar ? SAM.RADAR_MAST_M * 0.5 : DEFENCE.IR_SEEKER_UP_M);
}
function stepDefence(state, map, ent, spec, easy, dt) {
  const heli = state.heli;
  const range = Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z);
  const furthest = Math.max(spec.radarM || 0, spec.rangeM || 0, spec.gunRangeM || 0);
  if (range > furthest || !heli.alive || heli.crashT > 0) {
    ent.track = 0;
    return;
  }
  const eyeM = spec.sam === 'radar' ? SAM.RADAR_MAST_M : DEFENCE.IR_SEEKER_UP_M;
  const sees = clearSight(state, map, ent.x, ent.y + eyeM, ent.z, heli.x, heli.y, heli.z);
  if (spec.sam) stepSam(state, map, ent, spec, range, sees, easy, dt);
  if (spec.gunRangeM && sees && range <= spec.gunRangeM && !heli.landed) {
    enemyGun(state, ent, spec.gunRangeM, (easy ? DEFENCE.EASY_GUN_FACTOR : 1) * (spec.gunShare || 1), dt);
  }
}

/** One step of every living ground and sea unit. Resets and fills the helicopter's radar warning. */
export function stepGround(state, map, dt) {
  const ents = state.ents;
  const threats = state.options.threats;
  state.heli.warn.radar = 0;
  nearestRadarM = Infinity;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!ent.alive || ent.cls === 'air') continue;
    const spec = GROUND[ent.kind];
    stepRoute(ent, spec, dt);
    ent.y = ent.ai.deck || map.heightAt(ent.x, ent.z);
    if (threats === 'off' || !(spec.sam || spec.gunRangeM)) continue;
    stepDefence(state, map, ent, spec, threats === 'easy', dt);
  }
}

/** True for a unit that is air defence: it has missiles or a gun that reaches the helicopter. */
export const isAirDefence = ent => ent.cls !== 'air' && Boolean(GROUND[ent.kind].sam || GROUND[ent.kind].gunRangeM);

/** How far a unit of this kind reaches at the given threat setting, metres (0: it cannot shoot at aircraft). cue: front-units.js cueOf. */
export function defenceRangeM(kind, threats, cue = 0) {
  const spec = GROUND[kind];
  if (!spec || threats === 'off') return 0;
  const missile = (spec.rangeM || 0) * (threats === 'easy' ? DEFENCE.EASY_RANGE_FACTOR : 1) * (cue < 0 ? WORLD.BLIND_SHARE : 1);
  return Math.max(missile, spec.gunRangeM || 0);
}

/**
 * The reach of every air-defence unit the pilot knows of: [{ id, x, z, rangeM, kind }]. Empty with threats off. In the
 * endless world also of those that stand at a place too far off to have its units in the field (their id is negative).
 */
export function threatRings(state) {
  const rings = [], threats = state.options.threats;
  const add = (id, x, z, kind, cue) => {
    const rangeM = defenceRangeM(kind, threats, cue);
    if (rangeM > 0) rings.push({ id, x, z, rangeM, kind });
  };
  for (const ent of state.ents) if (ent.alive && ent.seen && isAirDefence(ent) && !GROUND[ent.kind].near) add(ent.id, ent.x, ent.z, ent.kind, ent.ai.cue);
  if (!state.front) return rings;
  POSTS.forEach((place, i) => place.units.forEach(([kind], k) => {
    const unit = holderAt(state.front, i).units[k];
    if (!unit.known || unit.back || unit.ent) return;
    const spot = unitAt(place, k);
    add(-1 - i * 20 - k, spot.x, spot.z, kind, cueOf(state.front, place.id, kind));
  }));
  return rings;
}
