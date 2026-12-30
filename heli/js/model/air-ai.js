// Enemy aircraft: strike drones and cruise missiles flying their routes and diving on what they came for, the
// armed Geran's rear-facing missile, Lancets hunting a base, the Orlan that calls a missile strike, and the Ka-52. Pure.
import { burst, stepFpv } from './fpv.js';
import { AIR, DRONE, DRONE_FLIGHT, KA52, BASE, DEFENCE, SOLID, WORLD } from './config.js';
import { clamp, angleDelta, approach } from './rng.js';
import { hurtHeli, launchAtHeli, enemyGun, headingOf } from './weapons.js';
import { hitPost } from './guard-hunt.js';
import { clearSight, hitAsset, blastSolids, ruinReachM, topOnWay, overTheRoofs, wallOnWay, wreck } from './obstacles.js';
import { killEntity } from './weapons.js';
import { TALLEST_M } from './world.js';

const G_MS2 = 9.81;
const TWO_PI = Math.PI * 2;
const follow = (value, goal, perS, dt) => value + (goal - value) * Math.min(1, perS * dt);
const gunScale = state => (state.options.threats === 'easy' ? DEFENCE.EASY_GUN_FACTOR : 1);

// ---- flying an aircraft -----------------------------------------------------------------------------------------

/** Turns toward a heading at no more than `rate`, and banks into the turn. */
function turnToward(ent, heading, rate, dt) {
  const step = clamp(angleDelta(ent.yaw, heading), -rate * dt, rate * dt);
  ent.yaw = (ent.yaw + step + TWO_PI) % TWO_PI;
  ent.roll = follow(ent.roll, clamp(Math.atan(step / dt * ent.speed / G_MS2), -1.1, 1.1), 3, dt);
}
/**
 * What an aircraft must keep above (world metres) to pass over what stands on its way, or NOTHING_M. Looked up a
 * few times a second; the look along the roofs reaches out a little further each time, so that no single step
 * has a long new stretch of town to work out.
 */
function overTheWay(state, map, ent, dt) {
  const ai = ent.ai;
  ai.wayT = (ai.wayT || 0) - dt;
  if (ai.wayT > 0) return ai.over;
  ai.wayT = SOLID.DRONE_LOOK_EVERY_S;
  ai.wayS = overTheRoofs(map, ent.x, ent.y, ent.z) ? 0 : Math.min(SOLID.DRONE_LOOK_S, (ai.wayS || 0) + SOLID.DRONE_LOOK_EVERY_S * 2);
  const top = topOnWay(state, map, ent.x, ent.y, ent.z, ent.yaw, ent.speed * ai.wayS, ent.speed * SOLID.DRONE_FAR_S);
  ai.over = top === -Infinity ? NOTHING_M : top + SOLID.DRONE_OVER_M;
  return ai.over;
}
const NOTHING_M = -1e6;
/**
 * Holds `altM` over the ground, which is followed smoothly rather than bump for bump, and higher where a roof, a
 * mast or a chimney stands on the way. Returns the climb rate.
 */
function climbTo(state, ent, map, altM, climbMs, dt) {
  const ai = ent.ai;
  const ground = map.heightAt(ent.x, ent.z);
  ai.gnd = ai.gnd === undefined ? ground : follow(ai.gnd, ground, DRONE_FLIGHT.TERRAIN_FOLLOW_PER_S, dt);
  const want = Math.max(Math.max(ai.gnd, ground) + altM, overTheWay(state, map, ent, dt));
  const rate = clamp((want - ent.y) * DRONE_FLIGHT.ALT_GAIN_PER_S, -climbMs, climbMs);
  return rate;
}
/** Ground that rises faster than an aircraft climbs never swallows it. */
function keepClear(ent, map, leastAglM) {
  const least = map.heightAt(ent.x, ent.z) + leastAglM;
  if (ent.y < least) ent.y = least;
}
function flyOn(ent, climb, dt) {
  ent.vx = Math.sin(ent.yaw) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * ent.speed;
  ent.vy = climb;
  ent.x += ent.vx * dt;
  ent.y += ent.vy * dt;
  ent.z += ent.vz * dt;
  ent.pitch = follow(ent.pitch, Math.atan2(climb, Math.max(ent.speed, 1)), 2, dt);
}
/** The next point of the route (stepping on when one is reached), or null when the route is flown. */
function routePoint(ent) {
  const ai = ent.ai, route = ent.route;
  if (route.length === 0) return null;
  if (ai.wp >= route.length) {
    if (!ent.loop) return null;
    ai.wp = 0;
  }
  const point = route[ai.wp];
  if (Math.hypot(point.x - ent.x, point.z - ent.z) > DRONE_FLIGHT.WAYPOINT_REACH_M) return point;
  ai.wp += 1;
  return routePoint(ent);
}
function baseOfGoal(state, ent) {
  if (!ent.goalAsset.startsWith('base:')) return null;
  const id = ent.goalAsset.slice(5), bases = state.bases;
  for (let i = 0; i < bases.length; i++) if (bases[i].id === id) return bases[i];
  return null;
}
function assetOfGoal(state, ent) {
  const assets = state.assets;
  for (let i = 0; i < assets.length; i++) if (assets[i].id === ent.goalAsset) return assets[i];
  return null;
}

// ---- strike drones ----------------------------------------------------------------------------------------------

export const hasRearCamera = ent => ent.kind === 'geran2' || ent.kind === 'geran2armed';

/** True when the helicopter sits behind this drone within `rangeM` and `coneRad` of its tail. */
function hunterBehind(ent, heli, rangeM, coneRad) {
  if (!heli.alive) return false;
  const dx = heli.x - ent.x, dz = heli.z - ent.z;
  if (Math.hypot(dx, heli.y - ent.y, dz) > rangeM) return false;
  return Math.abs(angleDelta(ent.yaw + Math.PI, headingOf(dx, dz))) < coneRad;
}
/** The armed Geran: the helicopter held in its rear camera long enough gets its one R-60. */
function stepRearMissile(state, ent, dt) {
  const ai = ent.ai;
  if (ent.missiles <= 0 || state.options.threats === 'off') return;
  const held = hunterBehind(ent, state.heli, DRONE.REAR_MISSILE_RANGE_M, DRONE.REAR_MISSILE_CONE_RAD);
  ai.aimT = held ? (ai.aimT || 0) + dt : Math.max(0, (ai.aimT || 0) - dt);
  if (ai.aimT < DRONE.REAR_MISSILE_AIM_S) return;
  ent.missiles -= 1;
  ai.aimT = 0;
  launchAtHeli(state, 'r60ru', ent, 0.5);
  state.events.push({ type: 'radio', from: 'wing', urgent: true, text: 'That drone just fired a missile at us! Flares!' });
}
function countLeak(state, ent) {
  state.leaks += 1;
  for (let i = 0; i < state.groups.length; i++) if (state.groups[i].id === ent.group) state.groups[i].leaked += 1;
}
/**
 * Something reached the ground at the end of its dive, or flew into a wall (`solid`): the blast, and the asset's
 * loss if it was on its mark.
 */
function strikeHome(state, map, ent, spec, solid = null) {
  const heli = state.heli;
  ent.alive = false;
  ent.ai.mode = 'gone';
  const lancet = ent.kind === 'lancet';
  const reach = lancet ? DRONE_FLIGHT.LANCET_BLAST_M : DRONE.BLAST_M_PER_KG_ROOT * Math.sqrt(spec.warheadKg);
  const kind = !solid && map.isWater(ent.x, ent.z) ? 'water' : 'ground';
  state.events.push({ type: 'explode', x: ent.x, y: ent.y, z: ent.z, size: Math.max(5, reach * 0.4), kind });
  const distance = Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z);
  if (reach > 0 && distance < reach) {
    hurtHeli(state, (lancet ? DRONE_FLIGHT.LANCET_DAMAGE : DRONE.BLAST_DAMAGE) * (1 - 0.6 * distance / reach), 'blast');
  }
  const intoMark = Boolean(solid && solid.own && solid.own.asset && solid.own.asset === ent.goalAsset);
  const onMark = intoMark || Math.hypot(ent.ai.gx - ent.x, ent.ai.gz - ent.z) < DRONE_FLIGHT.ASSET_HIT_M;
  if (solid) wreck(state, solid);
  const asset = onMark ? assetOfGoal(state, ent) : null;
  state.events.push({ type: 'impact', asset: onMark ? ent.goalAsset : '', x: ent.x, y: ent.y, z: ent.z });
  // the houses it came down among burn, whatever it was sent for
  if (spec.warheadKg > 0) blastSolids(state, map, ent.x, ent.y, ent.z, ruinReachM(spec.warheadKg));
  if (onMark && spec.warheadKg > 0 && spec.speedMs >= AIR.geran2.speedMs && ent.goalAsset.startsWith('base:')) {
    // (the campaign's: a base that is hit is out of use for the rest of this night and the next)
    const base = state.bases.find(one => one.id === ent.goalAsset.slice(5));
    if (base && ent.kind !== 'lancet') countLeak(state, ent);
    if (state.front) state.front.struck = ent.goalAsset.slice(5);              // (the endless world has its own rules: front-strikes.js)
    else if (base && base.closedUntil < 1e8 && ent.kind !== 'lancet') {
      base.closedUntil = 1e9;
      state.events.push({ type: 'radio', from: 'control', urgent: true, text: 'Control: ' + base.name + ' is hit. It is closed.' });
    }
  }
  if (onMark && ent.goalAsset.startsWith('guard:')) hitPost(state, ent.goalAsset.slice(6), ent.y);
  if (!asset || spec.warheadKg <= 0) return;
  hitAsset(state, asset.id, SOLID.HEAVY_HIT_HP, 'enemy', ent.x, ent.y, ent.z);
  countLeak(state, ent);
  state.events.push({ type: 'radio', from: 'control', text: 'Control: one got through to ' + asset.name + '.' });
}
function stepDive(state, map, ent, spec, dt) {
  const ai = ent.ai, heli = state.heli;
  const onPrey = ai.prey && heli.alive;
  const tx = onPrey ? heli.x : ai.gx, tz = onPrey ? heli.z : ai.gz;
  const ty = onPrey ? heli.y : map.heightAt(ai.gx, ai.gz);
  const dx = tx - ent.x, dy = ty - ent.y, dz = tz - ent.z;
  const flat = Math.hypot(dx, dz);
  ent.speed = approach(ent.speed, spec.diveMs, DRONE_FLIGHT.DIVE_ACCEL_MS2 * dt);
  turnToward(ent, headingOf(dx, dz), DRONE_FLIGHT.DIVE_TURN_RAD_S, dt);
  ent.pitch = approach(ent.pitch, Math.atan2(dy, Math.max(flat, 1)), DRONE_FLIGHT.DIVE_TURN_RAD_S * dt);
  const level = Math.cos(ent.pitch);
  ent.vx = Math.sin(ent.yaw) * level * ent.speed;
  ent.vy = Math.sin(ent.pitch) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * level * ent.speed;
  ent.x += ent.vx * dt;
  ent.y += ent.vy * dt;
  ent.z += ent.vz * dt;
  const ground = map.heightAt(ent.x, ent.z);
  const near = Math.hypot(tx - ent.x, ty - ent.y, tz - ent.z) < DRONE_FLIGHT.IMPACT_NEAR_M + ent.speed * dt;
  if (!near && ent.y > ground + 0.5) return;
  if (ent.y < ground) ent.y = ground;
  strikeHome(state, map, ent, spec);
}
function startDive(ent, prey) {
  ent.ai.mode = 'dive';
  ent.ai.prey = prey;
  ent.ai.evade = false;
}
/** A Lancet over the base it hunts: it circles, looking for a helicopter standing or hovering, and dives on it. */
function stepHunt(state, map, ent, spec, dt) {
  const ai = ent.ai, heli = state.heli;
  const dx = ai.gx - ent.x, dz = ai.gz - ent.z;
  const range = Math.hypot(dx, dz);
  const slow = heli.landed || (Math.abs(heli.speed) < DRONE_FLIGHT.LANCET_PREY_SPEED_MS && heli.agl < DRONE_FLIGHT.LANCET_PREY_AGL_M);
  const sees = heli.alive && slow && Math.hypot(heli.x - ent.x, heli.z - ent.z) < DRONE_FLIGHT.LANCET_SEES_M;
  ai.t2 -= dt;
  if (sees || ai.t2 <= 0) {
    startDive(ent, sees);
    return;
  }
  const inward = clamp((range - DRONE_FLIGHT.LANCET_ORBIT_M) / DRONE_FLIGHT.LANCET_ORBIT_M, -0.7, 0.7);
  turnToward(ent, headingOf(dx, dz) - Math.PI / 2 + inward * Math.PI / 2, DRONE_FLIGHT.EVADE_TURN_RAD_S, dt);
  flyOn(ent, climbTo(state, ent, map, ai.alt, DRONE_FLIGHT.CLIMB_MS, dt), dt);
}
/**
 * True when a strike drone may nose over: nothing but its own mark stands on the straight line down to it. Until
 * then it flies on level, over the roofs; right over the mark it dives whatever stands there.
 */
function wayDownClear(state, map, ent, goalRange, dt) {
  if (goalRange < SOLID.DIVE_ANYWAY_M) return true;
  const ai = ent.ai;
  ai.downT = (ai.downT || 0) - dt;
  if (ai.downT > 0) return false;
  ai.downT = SOLID.DRONE_LOOK_EVERY_S;
  const gy = map.heightAt(ai.gx, ai.gz) + 2;
  const hit = wallOnWay(state, map, ent.x, ent.y, ent.z, ai.gx, gy, ai.gz);
  if (!hit) return true;
  if (hit.solid.own && hit.solid.own.asset && hit.solid.own.asset === ent.goalAsset) return true;
  // (what stands hard by the mark is the mark, as far as the blast goes)
  return (1 - hit.t) * goalRange < DRONE_FLIGHT.ASSET_HIT_M * 0.5;
}
/** Off its launcher's rack: straight on and up the way the rack points, faster and faster, until it is clear of the ground. */
function offTheRack(ent, map, dt) {
  ent.speed = approach(ent.speed, WORLD.LAUNCH_MS, WORLD.RACK_ACCEL_MS2 * dt);
  const level = Math.cos(ent.pitch) * ent.speed;
  ent.vx = Math.sin(ent.yaw) * level;
  ent.vy = Math.sin(ent.pitch) * ent.speed;
  ent.vz = -Math.cos(ent.yaw) * level;
  ent.x += ent.vx * dt;
  ent.y += ent.vy * dt;
  ent.z += ent.vz * dt;
  if (ent.y - map.heightAt(ent.x, ent.z) > WORLD.RACK_CLEAR_M) ent.ai.rack = false;
}
function stepStrikeDrone(state, map, ent, spec, dt) {
  const ai = ent.ai, heli = state.heli;
  if (ai.rack) {
    offTheRack(ent, map, dt);
    return;
  }
  if (ai.mode === 'dive') {
    stepDive(state, map, ent, spec, dt);
    return;
  }
  if (ai.mode === 'hunt') {
    stepHunt(state, map, ent, spec, dt);
    return;
  }
  const point = routePoint(ent);
  if (point) ai.alt = point.alt;
  const tx = point ? point.x : ai.gx, tz = point ? point.z : ai.gz;
  const goalRange = Math.hypot(ai.gx - ent.x, ai.gz - ent.z);
  if (ent.kind === 'lancet' && goalRange < DRONE_FLIGHT.LANCET_HUNT_M && !ai.lost && !ent.goalAsset.startsWith('guard:')) {
    ai.mode = 'hunt';
    ai.t2 = DRONE_FLIGHT.LANCET_LOITER_S;
    return;
  }
  if (goalRange < DRONE.DIVE_START_M && wayDownClear(state, map, ent, goalRange, dt)) {
    startDive(ent, false);
    return;
  }
  ai.evade = hasRearCamera(ent) && hunterBehind(ent, heli, DRONE.EVADE_RANGE_M, DRONE_FLIGHT.EVADE_REAR_RAD);
  const weave = ai.evade ? DRONE_FLIGHT.EVADE_WEAVE_RAD : DRONE_FLIGHT.WEAVE_RAD;
  const beat = ai.evade ? DRONE_FLIGHT.EVADE_WEAVE_PER_S : DRONE_FLIGHT.WEAVE_PER_S;
  const heading = headingOf(tx - ent.x, tz - ent.z) + weave * Math.sin(ai.t * beat * TWO_PI + ent.id * 1.7);
  const alt = ai.evade ? Math.max(DRONE_FLIGHT.EVADE_MIN_ALT_M, ai.alt - DRONE_FLIGHT.EVADE_DROP_M) : ai.alt;
  ent.speed = approach(ent.speed, spec.speedMs, DRONE_FLIGHT.DIVE_ACCEL_MS2 * dt);
  turnToward(ent, heading, ai.evade ? DRONE_FLIGHT.EVADE_TURN_RAD_S : DRONE_FLIGHT.TURN_RAD_S, dt);
  flyOn(ent, climbTo(state, ent, map, alt, DRONE_FLIGHT.CLIMB_MS, dt), dt);
  keepClear(ent, map, DRONE_FLIGHT.LEAST_AGL_M);
  if (spec.rearMissile) stepRearMissile(state, ent, dt);
}

// ---- the spotter ------------------------------------------------------------------------------------------------

function callStrike(state, base) {
  const heli = state.heli;
  base.closedUntil = state.t + BASE.STRIKE_CLOSED_S;
  state.events.push({ type: 'strike', base: base.id });
  state.events.push({ type: 'explode', x: base.x, y: base.y, z: base.z, size: DRONE_FLIGHT.STRIKE_SIZE_M, kind: 'big' });
  state.events.push({ type: 'radio', from: 'tower', text: base.name + ' is hit! The pad is closed for three minutes.' });
  const distance = Math.hypot(heli.x - base.x, heli.z - base.z);
  if (distance < DRONE_FLIGHT.STRIKE_BLAST_M && heli.agl < DRONE_FLIGHT.STRIKE_AGL_M) {
    hurtHeli(state, DRONE_FLIGHT.STRIKE_DAMAGE * (1 - 0.5 * distance / DRONE_FLIGHT.STRIKE_BLAST_M), 'strike');
  }
}
/** The Orlan: to the base, then round and round it; left alone long enough it brings a missile strike down on it. */
function stepSpotter(state, map, ent, spec, dt) {
  const ai = ent.ai;
  if (ai.mode === 'home') { ai.gx = ai.bx; ai.gz = ai.bz; }                                     // (guard-hunt.js: where it started)
  const dx = ai.gx - ent.x, dz = ai.gz - ent.z;
  const range = Math.hypot(dx, dz);
  ent.speed = spec.speedMs;
  if (ai.mode === 'home') {
    turnToward(ent, headingOf(dx, dz), DRONE_FLIGHT.TURN_RAD_S, dt);
    flyOn(ent, climbTo(state, ent, map, ai.alt, DRONE_FLIGHT.CLIMB_MS, dt), dt);
    return;
  }
  if (ai.mode !== 'orbit') {
    const point = routePoint(ent);
    if (point) ai.alt = point.alt;
    turnToward(ent, point ? headingOf(point.x - ent.x, point.z - ent.z) : headingOf(dx, dz), DRONE_FLIGHT.TURN_RAD_S, dt);
    if (range < DRONE.SPOTTER_ORBIT_M * 1.15) {
      ai.mode = 'orbit';
      ai.orbitT = 0;
    }
  } else {
    const inward = clamp((range - DRONE.SPOTTER_ORBIT_M) / DRONE.SPOTTER_ORBIT_M, -0.7, 0.7);
    turnToward(ent, headingOf(dx, dz) - Math.PI / 2 + inward * Math.PI / 2, DRONE_FLIGHT.TURN_RAD_S, dt);
    const base = baseOfGoal(state, ent);
    if (!base) ai.orbitT += dt;                         // (it looks for a post of our air defence: guard-hunt.js)
    if (base && base.closedUntil <= state.t) {
      const before = ai.orbitT;
      ai.orbitT += dt;
      const warnAt = DRONE.SPOTTER_CALL_S - DRONE_FLIGHT.STRIKE_WARN_S;
      if (before < warnAt && ai.orbitT >= warnAt) {
        state.events.push({ type: 'radio', from: 'control', urgent: true, text: 'Control: missile launch detected. Strike on ' + base.name + ' in 20 seconds!' });
      }
      if (ai.orbitT >= DRONE.SPOTTER_CALL_S) {
        ai.orbitT = 0;
        callStrike(state, base);
      }
    }
  }
  flyOn(ent, climbTo(state, ent, map, ai.alt, DRONE_FLIGHT.CLIMB_MS, dt), dt);
}

// ---- the Ka-52 --------------------------------------------------------------------------------------------------

/** Keeps the Ka-52 from going deep over Ukrainian-held ground: it turns back for where it crossed the line. */
function watchTheLine(map, ent) {
  const ai = ent.ai;
  const ours = !map.isWater(ent.x, ent.z) && !map.isOccupied(ent.x, ent.z);
  if (!ours) {
    ai.hx = ent.x;
    ai.hz = ent.z;
    if (ai.mode === 'retire') {
      ai.mode = 'patrol';
      ai.t2 = KA52.COOL_OFF_S;
    }
    return;
  }
  if (ai.hx === undefined) {
    ai.hx = ent.x;
    ai.hz = ent.z;
  }
  const deep = Math.hypot(ent.x - ai.hx, ent.z - ai.hz);
  if (deep > KA52.MAX_INTO_UA_M - 800 && ai.mode !== 'retire') ai.mode = 'retire';
}
function gunshipLooks(state, map, ent, range, dt) {
  const ai = ent.ai, heli = state.heli;
  ai.lookT = (ai.lookT || 0) - dt;
  if (ai.lookT > 0) return;
  ai.lookT = KA52.LOOK_EVERY_S;
  ai.sees = heli.alive && range < KA52.DETECT_M && clearSight(state, map, ent.x, ent.y, ent.z, heli.x, heli.y, heli.z);
}
function gunshipAttack(state, map, ent, spec, range, dt) {
  const ai = ent.ai, heli = state.heli;
  const heading = headingOf(heli.x - ent.x, heli.z - ent.z);
  const off = Math.abs(angleDelta(ent.yaw, heading));
  ent.speed = approach(ent.speed, spec.speedMs, 4 * dt);
  turnToward(ent, heading, KA52.TURN_RAD_S, dt);
  if (ai.sees && ent.missiles > 0 && ent.reload <= 0 && off < KA52.MISSILE_CONE_RAD && range < KA52.MISSILE_RANGE_M && range > KA52.BREAK_M * 2) {
    ent.missiles -= 1;
    ent.reload = KA52.MISSILE_RELOAD_S;
    launchAtHeli(state, 'samIr', ent, -1.5);
  }
  if (ai.sees && off < KA52.GUN_CONE_RAD && range < KA52.GUN_RANGE_M) enemyGun(state, ent, KA52.GUN_RANGE_M, gunScale(state), dt);
  if (range < KA52.BREAK_M) {
    ai.mode = 'extend';
    ai.t2 = KA52.EXTEND_S;
  } else if (!heli.alive || range > KA52.FORGET_M) {
    ai.mode = 'patrol';
  }
}
function stepGunship(state, map, ent, spec, dt) {
  const ai = ent.ai, heli = state.heli;
  const range = Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z);
  ent.reload = Math.max(0, ent.reload - dt);
  ai.t2 = Math.max(0, (ai.t2 || 0) - dt);
  watchTheLine(map, ent);
  gunshipLooks(state, map, ent, range, dt);
  let agl = spec.altM[0] + 40;
  if (ai.mode === 'attack') {
    agl = clamp(heli.agl, KA52.MIN_AGL_M, KA52.MAX_AGL_M);
    gunshipAttack(state, map, ent, spec, range, dt);
  } else if (ai.mode === 'extend') {
    ent.speed = approach(ent.speed, spec.diveMs, 4 * dt);
    if (ai.t2 <= 0) ai.mode = 'attack';
  } else if (ai.mode === 'retire') {
    ent.speed = approach(ent.speed, spec.speedMs, 4 * dt);
    turnToward(ent, headingOf(ai.hx - ent.x, ai.hz - ent.z), KA52.TURN_RAD_S, dt);
  } else {
    ai.mode = 'patrol';
    const point = routePoint(ent);
    ent.speed = approach(ent.speed, spec.speedMs * KA52.PATROL_SHARE, 4 * dt);
    if (point) turnToward(ent, headingOf(point.x - ent.x, point.z - ent.z), KA52.TURN_RAD_S, dt);
    if (ai.sees && ai.t2 <= 0 && state.options.threats !== 'off') ai.mode = 'attack';
  }
  flyOn(ent, climbTo(state, ent, map, agl, KA52.CLIMB_MS, dt), dt);
  keepClear(ent, map, KA52.MIN_AGL_M * 0.5);
}

/** One step of every living enemy aircraft. */
export function stepAir(state, map, dt) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!ent.alive || ent.cls !== 'air') continue;
    const spec = AIR[ent.kind];
    ent.ai.t += dt;
    const fromX = ent.x, fromY = ent.y, fromZ = ent.z;
    if (spec.gunship) stepGunship(state, map, ent, spec, dt);
    else if (spec.spotter) stepSpotter(state, map, ent, spec, dt);
    else if (spec.fpv) stepFpv(state, map, ent, dt);
    else stepStrikeDrone(state, map, ent, spec, dt);
    if (ent.alive) meetWall(state, map, ent, spec, fromX, fromY, fromZ);
  }
}
/**
 * An aircraft that has flown into a wall this step is destroyed there: a drone or a missile goes off against it
 * (and counts as through if the wall is its mark's), a helicopter or a spotter comes down as one shot down does.
 */
function meetWall(state, map, ent, spec, fromX, fromY, fromZ) {
  if (ent.y - map.heightAt(ent.x, ent.z) > TALLEST_M + 20) return;
  const hit = wallOnWay(state, map, fromX, fromY, fromZ, ent.x, ent.y, ent.z);
  if (!hit) return;
  const solid = hit.solid;
  ent.x = fromX + (ent.x - fromX) * hit.t;
  ent.y = fromY + (ent.y - fromY) * hit.t;
  ent.z = fromZ + (ent.z - fromZ) * hit.t;
  state.events.push({ type: 'airdown', id: ent.id, kind: ent.kind, what: solid.what, x: ent.x, y: ent.y, z: ent.z });
  if (spec.fpv) { burst(state, ent); return; }
  if (spec.gunship || spec.spotter) {
    wreck(state, solid);
    killEntity(state, ent, 'wall');
    return;
  }
  strikeHome(state, map, ent, spec, solid);
}
