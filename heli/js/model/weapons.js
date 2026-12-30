// The helicopter's weapons and everything that flies from a launcher: choosing a target, the gun and its turret,
// R-60 and Shturm missiles, S-8 rockets, flares, enemy missiles and guns, damage, kills and burning wrecks. Pure.
// Everything here works on the plain state (model/state.js); numbers come from model/config.js.
import {
  GUN, AAM, ATGM, ROCKET, FLARE, AIR, GROUND, SAM, DRONE, TARGET, GUNNERY, MISSILE, FLARES, WRECK,
  DRONE_FLIGHT, KA52, DEFENCE, SOLID, WORLD,
} from './config.js';
import { newShot } from './state.js';
import { nextRandom, clamp, angleDelta, approach } from './rng.js';
import { isBeyond } from './front-border.js';
import { clearSight, wallOnWay, wreck, blastSolids, ownFireOn, treeScreen } from './obstacles.js';
import { muzzleOf } from './unit-rig.js';

const G_MS2 = 9.81;
const BURST_S = 1 / GUNNERY.BURSTS_PER_S;
const ROUNDS_PER_BURST = Math.round(GUN.ROUNDS_PER_S / GUNNERY.BURSTS_PER_S);

/** How each thing a launcher throws flies. */
const SHOT = {
  r60: { top: AAM.SPEED_MS, accel: AAM.ACCEL_MS2, life: AAM.LIFE_S, turnG: AAM.TURN_G, fuze: AAM.PROX_FUZE_M, damage: AAM.DAMAGE },
  shturm: { top: ATGM.SPEED_MS, accel: MISSILE.ATGM_ACCEL_MS2, life: ATGM.LIFE_S, turnG: MISSILE.ATGM_TURN_G, fuze: MISSILE.ATGM_HIT_M, damage: ATGM.DAMAGE },
  s8: { top: ROCKET.SPEED_MS, accel: 0, life: ROCKET.LIFE_S, turnG: 0, fuze: MISSILE.ROCKET_AIR_FUZE_M, damage: ROCKET.DAMAGE },
  samRadar: { top: SAM.radar.SPEED_MS, accel: MISSILE.SAM_ACCEL_MS2, life: SAM.radar.LIFE_S, turnG: SAM.radar.TURN_G, fuze: SAM.radar.PROX_FUZE_M, damage: SAM.radar.DAMAGE, decoy: 0 },
  samIr: { top: SAM.ir.SPEED_MS, accel: MISSILE.SAM_ACCEL_MS2, life: SAM.ir.LIFE_S, turnG: SAM.ir.TURN_G, fuze: SAM.ir.PROX_FUZE_M, damage: SAM.ir.DAMAGE, decoy: SAM.ir.FLARE_DECOY },
  r60ru: { top: SAM.r60.SPEED_MS, accel: MISSILE.SAM_ACCEL_MS2, life: SAM.r60.LIFE_S, turnG: SAM.r60.TURN_G, fuze: SAM.r60.PROX_FUZE_M, damage: SAM.r60.DAMAGE, decoy: SAM.r60.FLARE_DECOY },
};

// ---- small helpers ----------------------------------------------------------------------------------------------

export function entityById(state, id) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) if (ents[i].id === id) return ents[i];
  return null;
}
export const specOf = ent => AIR[ent.kind] || GROUND[ent.kind];

/** The compass heading (radians, 0 north, clockwise) of the direction (dx, dz). */
export const headingOf = (dx, dz) => Math.atan2(dx, -dz);

function sizeOf(ent) {
  if (ent.cls === 'air') return AIR[ent.kind].spanM;
  return ent.cls === 'sea' ? GUNNERY.BOAT_SIZE_M : GUNNERY.GROUND_SIZE_M;
}
/** True for a unit that can shoot at the helicopter (when threats are on). */
export function isArmed(ent) {
  if (ent.cls === 'air') return ent.kind === 'ka52' || (ent.kind === 'geran2armed' && ent.missiles > 0);
  const spec = GROUND[ent.kind];
  return Boolean(spec.sam || spec.gunRangeM);
}
function surfaceKind(map, x, z) {
  return map.isWater(x, z) ? 'water' : 'ground';
}
function explode(state, x, y, z, size, kind) {
  state.events.push({ type: 'explode', x, y, z, size, kind });
}
function warn(state, kind) {
  state.events.push({ type: 'warn', kind });
}
/** The shortest distance from the point t to the stretch p..q. */
function segmentDistance(px, py, pz, qx, qy, qz, tx, ty, tz) {
  const dx = qx - px, dy = qy - py, dz = qz - pz;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  let along = lengthSq > 0 ? ((tx - px) * dx + (ty - py) * dy + (tz - pz) * dz) / lengthSq : 0;
  along = along < 0 ? 0 : along > 1 ? 1 : along;
  return Math.hypot(px + dx * along - tx, py + dy * along - ty, pz + dz * along - tz);
}

// ---- damage and kills -------------------------------------------------------------------------------------------

/** The helicopter takes `dmg`. At nothing left it starts to fall (model/flight.js flies the fall). */
export function hurtHeli(state, dmg, by, fromAir = false) {
  const heli = state.heli;
  if (!heli.alive || heli.crashT > 0 || !(dmg > 0)) return;
  heli.hp = Math.max(0, heli.hp - dmg);
  heli.hitT = 0;
  state.events.push({ type: 'hit', dmg, by });
  if (heli.hp > 0) return;
  heli.cause = fromAir && (by === 'samIr' || by === 'gun') ? 'ka52' : by;
  heli.crashT = 1e-3;
}

/** How far the warhead of a killed drone of this kind reaches, metres (0: none). */
export function warheadReachM(kind) {
  const spec = AIR[kind];
  if (!spec || !spec.warheadKg || spec.decoy) return 0;
  return DRONE.BLAST_M_PER_KG_ROOT * Math.sqrt(spec.warheadKg) * DRONE_FLIGHT.BLAST_REACH;
}
function warheadBlast(state, ent) {
  const reach = warheadReachM(ent.kind);
  if (reach <= 0) return;
  const heli = state.heli;
  const distance = Math.hypot(heli.x - ent.x, heli.y - ent.y, heli.z - ent.z);
  if (distance >= reach) return;
  const share = 1 - distance / reach;
  hurtHeli(state, DRONE.BLAST_DAMAGE * share * share, 'blast');
  if (heli.blastWarned) return;
  heli.blastWarned = true;
  state.events.push({ type: 'radio', from: 'wing', urgent: true, text: 'Too close! Its warhead went off. Shoot from further back.' });
}
function depotBlast(state, ent) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) {
    const other = ents[i];
    if (!other.alive || other.cls === 'air' || other === ent) continue;
    const distance = Math.hypot(other.x - ent.x, other.z - ent.z);
    if (distance < WRECK.DEPOT_BLAST_M) damageEntity(state, other, WRECK.DEPOT_DAMAGE * (1 - distance / WRECK.DEPOT_BLAST_M), 'other');
  }
}

/** An enemy dies: the score, the event, and what is left of it (a falling wreck, a burning hulk, a sinking boat). */
export function killEntity(state, ent, by) {
  if (!ent.alive) return;
  const spec = specOf(ent);
  ent.alive = false;
  ent.hp = 0;
  ent.burning = true;
  ent.deadT = 0;
  ent.ai.mode = 'wreck';
  if (state.front && ent.cls === 'air' && !spec.gunship && by !== 'wall') state.front.day.stopped += 1;          // (the day's count: front-day.js)
  // (one that flew into a wall by itself is nobody's kill: no mark, no score, no word of one. air-ai.js says
  // what it flew into with its own event)
  if (by === 'wing') {
    // (the second helicopter's: its own count, no score of the player's)
    if (state.wing) state.wing.kills += 1;
    state.events.push({ type: 'kill', id: ent.id, kind: ent.kind, by, score: 0 });
  } else if (by !== 'wall' && by !== 'guns') {        // (the guns round a place, model/front.js: ours, but nobody's score)
    state.kills[ent.kind] = (state.kills[ent.kind] || 0) + 1;
    state.score += spec.score;
    state.events.push({ type: 'kill', id: ent.id, kind: ent.kind, by, score: spec.score });
  }
  if (ent.cls === 'air') {
    const reach = warheadReachM(ent.kind);
    explode(state, ent.x, ent.y, ent.z, reach > 0 ? reach * 0.25 : Math.max(4, spec.spanM * 1.5), 'air');
    if (by !== 'guns') warheadBlast(state, ent);
    return;
  }
  ent.speed = 0;
  ent.vx = 0;
  ent.vz = 0;
  if (spec.bigBlast) {
    explode(state, ent.x, ent.y, ent.z, WRECK.DEPOT_BLAST_M, 'big');
    depotBlast(state, ent);
    return;
  }
  explode(state, ent.x, ent.y, ent.z, 9, ent.cls === 'sea' ? 'water' : 'ground');
}
export function damageEntity(state, ent, dmg, by) {
  if (!ent.alive || !(dmg > 0)) return;
  ent.hp -= dmg;
  if (ent.hp <= 0) killEntity(state, ent, by);
}
/** Everything on the ground or the water within `radius` of a burst takes its share. */
function blast(state, x, y, z, radius, damage, by, direct) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!ent.alive || ent.side !== 'ru') continue;
    if (ent === direct) {
      damageEntity(state, ent, damage, by);
      continue;
    }
    if (ent.cls === 'air' && ent.kind !== 'ka52') continue;
    const distance = Math.hypot(ent.x - x, ent.y - y, ent.z - z);
    if (distance < radius) damageEntity(state, ent, damage * (1 - 0.7 * distance / radius), by);
  }
}

// ---- choosing a target ------------------------------------------------------------------------------------------

function isCandidate(heli, ent) {
  if (!ent.alive || !ent.seen || ent.side !== 'ru') return false;
  return Math.hypot(ent.x - heli.x, ent.z - heli.z) <= TARGET.RANGE_M;
}
/** Smaller is better: near, near the nose, and dangerous first. */
function targetScore(state, heli, ent) {
  const dx = ent.x - heli.x, dz = ent.z - heli.z;
  const off = Math.abs(angleDelta(heli.yaw, headingOf(dx, dz)));
  let score = Math.hypot(dx, dz, ent.y - heli.y) + off * TARGET.ANGLE_WEIGHT_M;
  if (state.options.threats !== 'off' && isArmed(ent)) score -= TARGET.THREAT_BONUS_M;
  else if (ent.cls === 'air' && AIR[ent.kind].warheadKg > 0) score -= TARGET.STRIKE_BONUS_M;
  return score;
}
/** True when the ground or a wall stands between the helicopter and this target. */
function hiddenFrom(state, map, ent) {
  const heli = state.heli;
  return !clearSight(state, map, heli.x, heli.y, heli.z, ent.x, ent.y + DEFENCE.UNIT_TOP_M, ent.z);
}
/**
 * The automatic choice. A target that cannot be seen from here counts TARGET.HIDDEN_M further away: what is behind
 * a wall cannot be locked or shot, however dangerous it is. (Sight is asked only of whoever would win: the best
 * is found, and if it is hidden it takes the penalty and the best is found again.) The present target keeps its
 * place through a few seconds out of sight: see stepLock.
 */
function bestTarget(state, map) {
  const heli = state.heli, ents = state.ents;
  hiddenIds.length = 0;
  for (;;) {
    let best = null, bestScore = Infinity;
    for (let i = 0; i < ents.length; i++) {
      const ent = ents[i];
      if (!isCandidate(heli, ent)) continue;
      // (in the endless world a drone still behind the front is not one to go after: it will come)
      if (state.front && isBeyond(state, map, ent) && Math.hypot(ent.x - heli.x, ent.z - heli.z) > WORLD.LEAVE_M) continue;
      let score = targetScore(state, heli, ent);
      if (ent.id === heli.targetId) score -= TARGET.STICKY_M;
      if (hiddenIds.includes(ent.id)) score += TARGET.HIDDEN_M;
      if (score < bestScore) {
        bestScore = score;
        best = ent;
      }
    }
    if (!best) return 0;
    if (hiddenIds.includes(best.id)) return best.id;         // hidden, and still the best there is
    const hidden = best.id === heli.targetId ? heli.hiddenT > TARGET.HIDDEN_KEEP_S : hiddenFrom(state, map, best);
    if (!hidden) return best.id;
    hiddenIds.push(best.id);
  }
}
const hiddenIds = [];
/** The next target after the present one, in order of score; round to the best after the worst. */
function nextTarget(state) {
  const heli = state.heli, ents = state.ents;
  const now = entityById(state, heli.targetId);
  const nowScore = now && isCandidate(heli, now) ? targetScore(state, heli, now) : -Infinity;
  let next = 0, nextScore = Infinity, first = 0, firstScore = Infinity;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (ent.id === heli.targetId || !isCandidate(heli, ent)) continue;
    const score = targetScore(state, heli, ent);
    if (score < firstScore) {
      firstScore = score;
      first = ent.id;
    }
    if (score > nowScore && score < nextScore) {
      nextScore = score;
      next = ent.id;
    }
  }
  return next || first || heli.targetId;
}
function setTarget(heli, id) {
  if (id === heli.targetId) return;
  heli.targetId = id;
  heli.lock = 0;
  heli.lockKind = '';
  heli.targetHidden = false;
  heli.hiddenT = 0;
  heli.sightT = 0;
}
function cycleTarget(state) {
  const heli = state.heli;
  setTarget(heli, nextTarget(state));
  heli.autoTarget = false;
  heli.autoTargetT = TARGET.MANUAL_S;
}
function keepTarget(state, map, dt) {
  const heli = state.heli;
  if (heli.autoTargetT > 0) {
    heli.autoTargetT -= dt;
    if (heli.autoTargetT <= 0 && state.options.aim === 'full') heli.autoTarget = true;
  }
  const ent = heli.targetId ? entityById(state, heli.targetId) : null;
  if (heli.targetId && !(ent && isCandidate(heli, ent))) setTarget(heli, 0);
  if (state.options.aim !== 'full') return;
  // a dead or lost target is replaced at once, even inside the player's twelve seconds: an empty sight helps nobody
  if (!heli.autoTarget && heli.targetId) return;
  heli.targetT -= dt;
  if (heli.targetT > 0 && heli.targetId) return;
  heli.targetT = TARGET.RETHINK_S;
  setTarget(heli, bestTarget(state, map));
}

// ---- the missile lock -------------------------------------------------------------------------------------------

/** Which missile fits this target: 'aam' for aircraft, 'atgm' for the ground, the sea and a helicopter hovering low. */
export function missileFor(ent, map) {
  if (ent.cls !== 'air') return 'atgm';
  if (ent.kind !== 'ka52') return 'aam';
  const low = ent.y - map.heightAt(ent.x, ent.z) < MISSILE.ATGM_LOW_HELI_AGL_M;
  return low && Math.abs(ent.speed) < MISSILE.ATGM_LOW_HELI_SPEED_MS ? 'atgm' : 'aam';
}
function lockHolds(state, ent, map, kind) {
  const heli = state.heli;
  const dx = ent.x - heli.x, dy = ent.y - heli.y, dz = ent.z - heli.z;
  const flat = Math.hypot(dx, dz), range = Math.hypot(flat, dy);
  const off = Math.abs(angleDelta(heli.yaw, headingOf(dx, dz)));
  if (kind === 'aam') {
    if (heli.aam <= 0 || off > AAM.LOCK_CONE_RAD) return false;
    if (Math.abs(Math.atan2(dy, flat)) > MISSILE.AAM_LOCK_ELEV_RAD) return false;
    if (range < AAM.MIN_RANGE_M || range > AAM.LOCK_RANGE_M[AIR[ent.kind].heat]) return false;
  } else {
    if (heli.atgm <= 0 || off > ATGM.TRACK_CONE_RAD) return false;
    if (range < ATGM.MIN_RANGE_M || range > ATGM.MAX_RANGE_M) return false;
  }
  return !heli.targetHidden;
}
/**
 * The lock on the marked target, and whether it can be seen at all (heli.targetHidden, looked at every
 * TARGET.SIGHT_EVERY_S; hiddenT: for how long it has not been): the bracket says so, and the automatic choice
 * lets go of a target that stays out of sight.
 */
function stepLock(state, map, dt) {
  const heli = state.heli;
  const ent = heli.targetId ? entityById(state, heli.targetId) : null;
  if (!ent || heli.landed) {
    heli.lock = 0;
    heli.lockKind = '';
    heli.targetHidden = false;
    heli.hiddenT = 0;
    return;
  }
  heli.sightT -= dt;
  if (heli.sightT <= 0) {
    heli.sightT = TARGET.SIGHT_EVERY_S;
    heli.targetHidden = hiddenFrom(state, map, ent);
  }
  heli.hiddenT = heli.targetHidden ? heli.hiddenT + dt : 0;
  const kind = missileFor(ent, map);
  if (kind !== heli.lockKind) {
    heli.lockKind = kind;
    heli.lock = 0;
  }
  const holds = lockHolds(state, ent, map, kind);
  const time = kind === 'aam' ? AAM.LOCK_TIME_S : ATGM.LOCK_TIME_S;
  heli.lock = clamp(heli.lock + (holds ? dt / time : -dt / MISSILE.LOCK_FALL_S), 0, 1);
}

// ---- launching --------------------------------------------------------------------------------------------------

function noteShot(state, count) {
  state.shotsFired += count;
  if (state.firstShotT < 0) state.firstShotT = state.t;
}
function addShot(state, kind, owner, x, y, z, dirX, dirY, dirZ, speed) {
  const shot = newShot(state.nextId++, kind, owner);
  shot.x = x;
  shot.y = y;
  shot.z = z;
  shot.speed = speed;
  shot.vx = dirX * speed;
  shot.vy = dirY * speed;
  shot.vz = dirZ * speed;
  state.shots.push(shot);
  state.events.push({ type: 'launch', shot: shot.id, kind, owner, x, y, z });
  return shot;
}
function fireMissile(state, map) {
  const heli = state.heli;
  const ent = heli.targetId ? entityById(state, heli.targetId) : null;
  if (!ent) {
    warn(state, 'range');
    return;
  }
  const kind = missileFor(ent, map);
  if ((kind === 'aam' ? heli.aam : heli.atgm) <= 0) {
    warn(state, 'noammo');
    return;
  }
  if (heli.missileCd > 0) return;
  if (heli.lock < 1 || heli.lockKind !== kind) {
    warn(state, 'range');
    return;
  }
  const dx = ent.x - heli.x, dy = ent.y - heli.y, dz = ent.z - heli.z;
  const range = Math.hypot(dx, dy, dz) || 1;
  const y = heli.y - MISSILE.LAUNCH_DROP_M;
  const speed = Math.max(heli.speed, 0) + MISSILE.LAUNCH_SPEED_MS;
  const shot = addShot(state, kind === 'aam' ? 'r60' : 'shturm', -1, heli.x, y, heli.z, dx / range, dy / range, dz / range, speed);
  shot.target = ent.id;
  shot.tx = ent.x;
  shot.ty = ent.y + DEFENCE.UNIT_HEIGHT_M;
  shot.tz = ent.z;
  if (kind === 'aam') heli.aam -= 1;
  else heli.atgm -= 1;
  heli.missileCd = kind === 'aam' ? AAM.COOLDOWN_S : ATGM.COOLDOWN_S;
  noteShot(state, 1);
}

const aim = { yaw: 0, pitch: 0 };
const meet = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ok: false };
/**
 * A salvo at an aircraft: where rockets leaving now would meet it if it flies on as it does (its velocity, their
 * flight time and their drop), and the heading and elevation they must leave along. ok only while the shot is on,
 * which means a pair will probably do its work: the meeting point in range, near the nose, near level and in plain
 * sight, the target not crossing too fast to be led nor able to swerve clear before they arrive, and the burst
 * outside the reach of its warhead (config: MISSILE.ROCKET_AIR_*).
 */
function airShot(state, ent, map, out) {
  const heli = state.heli;
  out.ok = false;
  const own = Math.max(heli.speed, 0), speed = ROCKET.SPEED_MS + own;
  const fromY = heli.y - MISSILE.LAUNCH_DROP_M;
  const dx = ent.x - heli.x, dy = ent.y - fromY, dz = ent.z - heli.z;
  const range = Math.hypot(dx, dy, dz) || 1;
  const fast = Math.hypot(ent.vx, ent.vy, ent.vz);
  const closing = (ent.vx * dx + ent.vy * dy + ent.vz * dz) / range;
  if (fast * fast - closing * closing > MISSILE.ROCKET_AIR_CROSS_MS * MISSILE.ROCKET_AIR_CROSS_MS) return;
  let time = range / speed, x = dx, y = dy, z = dz, drop = 0;
  for (let i = 0; i < 3; i++) {
    x = dx + ent.vx * time;
    y = dy + ent.vy * time;
    z = dz + ent.vz * time;
    drop = 0.5 * ROCKET.GRAVITY_MS2 * time * time;      // the rockets are thrown this much over the meeting point
    time = Math.hypot(x, y + drop, z) / speed;
  }
  const reach = Math.hypot(x, y, z), flat = Math.hypot(x, z);
  if (reach > MISSILE.ROCKET_AIR_MAX_M) return;
  // the helicopter flies on while the rockets do: how far it will be from the burst
  const clear = Math.max(MISSILE.ROCKET_AIR_MIN_M, warheadReachM(ent.kind) + MISSILE.ROCKET_AIR_BLAST_MARGIN_M);
  if (reach - own * time < clear) return;
  const swerve = 0.5 * fast * MISSILE.ROCKET_AIR_SWERVE_RAD_S * time * time;
  if (swerve > (ent.hp > MISSILE.ROCKET_AIR_DAMAGE ? MISSILE.ROCKET_AIR_SWERVE_BOTH_M : MISSILE.ROCKET_AIR_SWERVE_M)) return;
  out.yaw = headingOf(x, z);
  out.pitch = Math.atan2(y + drop, flat);
  if (Math.abs(angleDelta(heli.yaw, out.yaw)) > MISSILE.ROCKET_ASSIST_CONE_RAD) return;
  if (Math.abs(out.pitch) > MISSILE.ROCKET_AIR_ELEV_RAD) return;
  out.x = heli.x + x;
  out.y = fromY + y;
  out.z = heli.z + z;
  out.ok = clearSight(state, map, heli.x, fromY, heli.z, out.x, out.y, out.z);     // or the salvo would meet the ridge, or the wall, between
}
/**
 * Where a rocket salvo leaves along: the nose, and with full aim help the pilot who has pointed the nose nearly at
 * the marked target is helped the rest of the way. On a ground or sea target: onto it, and close together there
 * (spreadYaw, spreadPitch). On an aircraft: the lead, while the shot is on (airShot).
 */
function rocketAim(state, map, out) {
  const heli = state.heli;
  out.yaw = heli.yaw;
  out.pitch = heli.pitch;
  out.spreadYaw = out.spreadPitch = ROCKET.DISPERSION_RAD;
  if (state.options.aim !== 'full' || !heli.targetId) return;
  const ent = entityById(state, heli.targetId);
  if (!ent) return;
  if (ent.cls === 'air') {
    if (ent.alive) airShot(state, ent, map, meet);
    if (!ent.alive || !meet.ok) return;
    out.yaw = meet.yaw;
    out.pitch = meet.pitch;
    return;
  }
  const speed = ROCKET.SPEED_MS + Math.max(heli.speed, 0);
  const time = Math.hypot(ent.x - heli.x, ent.z - heli.z) / speed;
  const dx = ent.x + ent.vx * time - heli.x, dz = ent.z + ent.vz * time - heli.z;
  const flat = Math.hypot(dx, dz);
  if (flat < MISSILE.ROCKET_ASSIST_MIN_M || flat > MISSILE.ROCKET_ASSIST_MAX_M) return;
  const yaw = headingOf(dx, dz);
  if (Math.abs(angleDelta(heli.yaw, yaw)) > MISSILE.ROCKET_ASSIST_CONE_RAD) return;
  out.yaw = yaw;
  const drop = 0.5 * ROCKET.GRAVITY_MS2 * time * time;
  const pitch = Math.atan2(ent.y - (heli.y - MISSILE.LAUNCH_DROP_M) + drop, flat);
  out.pitch = clamp(pitch, heli.pitch - MISSILE.ROCKET_ASSIST_ELEV_RAD, heli.pitch + MISSILE.ROCKET_ASSIST_ELEV_RAD);
  const near = MISSILE.ROCKET_ASSIST_SPREAD_M / flat, steep = Math.max(0.02, (heli.y - ent.y + drop) / flat);
  out.spreadYaw = Math.min(ROCKET.DISPERSION_RAD, near);
  out.spreadPitch = Math.min(ROCKET.DISPERSION_RAD, near * steep);
}
/**
 * The rocket shot at the marked aircraft, for the HUD: { x, y, z, ok }. ok while a salvo fired now would be led
 * onto it (full aim help, the helicopter flying, an aircraft marked, the shot on); x y z is then where they would meet. The same object
 * is returned on every call.
 */
export function rocketAirShot(state, map) {
  const heli = state.heli;
  meet.ok = false;
  if (state.options.aim !== 'full' || !heli.targetId) return meet;
  if (heli.landed || !heli.alive || heli.crashT > 0) return meet;      // RKT does nothing on the ground or shot down
  const ent = entityById(state, heli.targetId);
  if (ent && ent.alive && ent.cls === 'air') airShot(state, ent, map, meet);
  return meet;
}
function fireRockets(state, map) {
  const heli = state.heli;
  if (heli.rocketCd > 0) return;
  if (heli.rockets <= 0) {
    warn(state, 'noammo');
    return;
  }
  rocketAim(state, map, aim);
  const count = Math.min(ROCKET.SALVO, heli.rockets);
  const speed = ROCKET.SPEED_MS + Math.max(heli.speed, 0);
  const rightX = Math.cos(heli.yaw), rightZ = Math.sin(heli.yaw);
  for (let i = 0; i < count; i++) {
    const yaw = aim.yaw + (nextRandom(state) - 0.5) * 2 * aim.spreadYaw;
    const pitch = aim.pitch + (nextRandom(state) - 0.5) * 2 * aim.spreadPitch;
    const side = i % 2 ? 2.4 : -2.4;
    const flat = Math.cos(pitch);
    addShot(state, 's8', -1, heli.x + rightX * side, heli.y - MISSILE.LAUNCH_DROP_M, heli.z + rightZ * side,
      Math.sin(yaw) * flat, Math.sin(pitch), -Math.cos(yaw) * flat, speed);
  }
  heli.rockets -= count;
  heli.rocketCd = ROCKET.COOLDOWN_S;
  noteShot(state, count);
}

const pipper = { x: 0, y: 0, z: 0, ok: false };
/**
 * Where a rocket salvo fired now would come down: { x, y, z, ok } for the HUD's aiming mark. ok is false when the
 * rockets would not reach the ground in their flight time. The same object is returned on every call.
 */
export function rocketImpactPoint(state, map) {
  const heli = state.heli;
  rocketAim(state, map, aim);
  const speed = ROCKET.SPEED_MS + Math.max(heli.speed, 0);
  const flat = Math.cos(aim.pitch);
  const vx = Math.sin(aim.yaw) * flat * speed, vz = -Math.cos(aim.yaw) * flat * speed;
  let vy = Math.sin(aim.pitch) * speed;
  let x = heli.x, y = heli.y - MISSILE.LAUNCH_DROP_M, z = heli.z;
  const step = MISSILE.PIPPER_STEP_S;
  pipper.ok = false;
  for (let t = 0; t < ROCKET.LIFE_S; t += step) {
    const nextX = x + vx * step, nextZ = z + vz * step;
    const nextY = y + vy * step - 0.5 * ROCKET.GRAVITY_MS2 * step * step;
    const ground = map.heightAt(nextX, nextZ);
    // a wall on the way: the rockets would end there
    const wall = wallOnWay(state, map, x, y, z, nextX, nextY, nextZ);
    if (wall) {
      x += (nextX - x) * wall.t;
      y += (nextY - y) * wall.t;
      z += (nextZ - z) * wall.t;
      pipper.ok = true;
      break;
    }
    if (nextY <= ground) {
      const before = y - map.heightAt(x, z), after = ground - nextY;
      const share = before / Math.max(1e-6, before + after);
      x += (nextX - x) * share;
      z += (nextZ - z) * share;
      y = map.heightAt(x, z);
      pipper.ok = true;
      break;
    }
    x = nextX;
    y = nextY;
    z = nextZ;
    vy -= ROCKET.GRAVITY_MS2 * step;
  }
  pipper.x = x;
  pipper.y = y;
  pipper.z = z;
  return pipper;
}

const onGround = { ok: false, why: '' };
/**
 * Whether a salvo fired now comes down on the marked target on the ground or the water, for the HUD: { ok, why }.
 * why: 'far' 'near' 'turn' (the nose is not on it) or 'blocked' (something stands in the way, or it is too steep).
 */
export function rocketGroundShot(state, map) {
  const heli = state.heli, ent = heli.targetId ? entityById(state, heli.targetId) : null;
  onGround.ok = false;
  onGround.why = '';
  if (!ent || !ent.alive || ent.cls === 'air' || heli.landed || !heli.alive || heli.crashT > 0) return onGround;
  const at = rocketImpactPoint(state, map), flat = Math.hypot(ent.x - heli.x, ent.z - heli.z), time = flat / (ROCKET.SPEED_MS + Math.max(heli.speed, 0));
  const x = ent.x + ent.vx * time, z = ent.z + ent.vz * time;
  onGround.ok = at.ok && Math.hypot(at.x - x, at.z - z) < MISSILE.ROCKET_ASSIST_ON_M;
  if (onGround.ok) return onGround;
  const off = Math.abs(angleDelta(heli.yaw, headingOf(x - heli.x, z - heli.z)));
  onGround.why = flat > MISSILE.ROCKET_ASSIST_MAX_M ? 'far' : flat < MISSILE.ROCKET_ASSIST_MIN_M ? 'near' : off > (state.options.aim === 'full' ? MISSILE.ROCKET_ASSIST_CONE_RAD : 0.02) ? 'turn' : 'blocked';
  return onGround;
}

/** Throws `count` flares from a point moving at (vx, vy, vz), alternately left and right of the heading `yaw`. */
export function throwFlares(state, x, y, z, yaw, vx, vy, vz, count) {
  const rightX = Math.cos(yaw), rightZ = Math.sin(yaw);
  for (let i = 0; i < count; i++) {
    const side = (i % 2 ? 1 : -1) * FLARES.THROW_MS * (1 - 0.25 * (i >> 1));
    const flare = { x, y: y - 1, z, vx: vx * 0.7 + rightX * side, vy: vy - 6 - 3 * (i >> 1), vz: vz * 0.7 + rightZ * side, life: FLARE.BURN_S };
    state.flares.push(flare);
    state.events.push({ type: 'flare', x: flare.x, y: flare.y, z: flare.z, vx: flare.vx, vy: flare.vy, vz: flare.vz });
  }
}
function fireFlares(state) {
  const heli = state.heli;
  if (heli.flareCd > 0) return;
  if (heli.flares <= 0) {
    warn(state, 'noammo');
    return;
  }
  const count = Math.min(FLARE.SALVO, heli.flares);
  throwFlares(state, heli.x, heli.y, heli.z, heli.yaw, Math.sin(heli.yaw) * heli.speed, heli.vs, -Math.cos(heli.yaw) * heli.speed, count);
  heli.flares -= count;
  heli.flareCd = FLARE.COOLDOWN_S;
  heli.flareCover = FLARE.COVER_S;
  heli.flareSalvo += 1;
}

// ---- the gun ----------------------------------------------------------------------------------------------------

/** The chance one round hits something `sizeM` across at `range` when the aim is `miss` radians off it. */
export function hitChance(sizeM, range, miss) {
  const half = sizeM / 2 / Math.max(range, 1);
  const spreadSq = GUN.DISPERSION_RAD * GUN.DISPERSION_RAD;
  const onAim = 1 - Math.exp(-(half * half) / (2 * spreadSq));
  return onAim * Math.exp(-(miss * miss) / (2 * (spreadSq + half * half)));
}
function rollHits(state, rounds, chance) {
  let hits = 0;
  for (let i = 0; i < rounds; i++) if (nextRandom(state) < chance) hits += 1;
  return hits;
}
export function gunDamage(ent, hits) {
  const armour = GUNNERY.ARMOUR[ent.kind];
  return hits * GUN.DAMAGE * (armour === undefined ? 1 : armour);
}

const lead = { yaw: 0, pitch: 0, range: 0, x: 0, y: 0, z: 0, ok: false };
/** Where the turret must point to hit the target: the lead point, as angles from the nose and the horizon. */
function leadSolution(heli, ent, out) {
  let time = 0, x = ent.x, y = ent.y, z = ent.z, range = 0;
  for (let i = 0; i < 2; i++) {
    x = ent.x + ent.vx * time;
    y = ent.y + ent.vy * time;
    z = ent.z + ent.vz * time;
    range = Math.hypot(x - heli.x, y - heli.y, z - heli.z);
    time = range / GUN.MUZZLE_MS;
  }
  const dx = x - heli.x, dy = y - heli.y, dz = z - heli.z;
  out.x = x;
  out.y = y;
  out.z = z;
  out.range = range;
  out.yaw = angleDelta(heli.yaw, headingOf(dx, dz));
  out.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  out.ok = range <= GUN.RANGE_M && Math.abs(out.yaw) <= GUN.TRAVERSE_RAD
    && out.pitch <= GUN.ELEV_UP_RAD && out.pitch >= -GUN.ELEV_DOWN_RAD;
}
function stepTurret(state, dt) {
  const heli = state.heli;
  const ent = heli.targetId ? entityById(state, heli.targetId) : null;
  lead.ok = false;
  if (ent && !heli.landed) leadSolution(heli, ent, lead);
  const step = GUNNERY.TURRET_RATE_RAD_S * dt;
  heli.turretYaw = approach(heli.turretYaw, lead.ok ? lead.yaw : 0, step);
  heli.turretPitch = approach(heli.turretPitch, lead.ok ? lead.pitch : heli.pitch - GUNNERY.FREE_DEPRESS_RAD, step);
  return lead.ok ? ent : null;
}
function gunEvent(state, tx, ty, tz, hit) {
  const heli = state.heli;
  const x = heli.x + Math.sin(heli.yaw) * GUNNERY.MUZZLE_FORWARD_M;
  const z = heli.z - Math.cos(heli.yaw) * GUNNERY.MUZZLE_FORWARD_M;
  state.events.push({ type: 'gun', from: -1, x, y: heli.y - GUNNERY.MUZZLE_DOWN_M, z, tx, ty, tz, hit });
}
/** A burst that ended in a wall: seen there, and a landmark's wall is the worse for it. */
function roundsInto(state, wall, rounds, x, y, z) {
  const own = wall.solid && wall.solid.own;
  gunEvent(state, x, y, z, Boolean(own && own.asset));
  ownFireOn(state, wall.solid, rounds * SOLID.OWN_KG.round, x, y, z, SOLID.OWN_FIRE_M.round);
}
/** A burst at the tracked target: the turret's error and the spread decide how many rounds strike. */
function aimedBurst(state, map, ent, rounds) {
  const heli = state.heli;
  // a wall between: the rounds go into it
  const wall = wallOnWay(state, map, heli.x, heli.y, heli.z, ent.x, ent.y, ent.z);
  if (wall) {
    roundsInto(state, wall, rounds, heli.x + (ent.x - heli.x) * wall.t, heli.y + (ent.y - heli.y) * wall.t, heli.z + (ent.z - heli.z) * wall.t);
    return;
  }
  const miss = Math.hypot(angleDelta(heli.turretYaw, lead.yaw), heli.turretPitch - lead.pitch);
  let chance = hitChance(sizeOf(ent), lead.range, miss);
  if (ent.ai.evade) chance *= GUNNERY.EVADE_HIT_SHARE;
  const hits = rollHits(state, rounds, chance);
  if (hits > 0) {
    state.hits += hits;
    gunEvent(state, ent.x, ent.y, ent.z, true);
    damageEntity(state, ent, gunDamage(ent, hits), 'gun');
    return;
  }
  // the rounds pass close by and fly on
  const past = 1 + 120 / Math.max(lead.range, 1);
  const wide = (nextRandom(state) - 0.5) * 0.02 * lead.range;
  gunEvent(state, heli.x + (lead.x - heli.x) * past + Math.cos(heli.yaw) * wide, heli.y + (lead.y - heli.y) * past + wide * 0.5,
    heli.z + (lead.z - heli.z) * past + Math.sin(heli.yaw) * wide, false);
}
/** A burst along the nose: whatever lies close to the line may be hit; the rounds end in the ground or at range. */
function freeBurst(state, map, rounds) {
  const heli = state.heli, ents = state.ents;
  const pitch = heli.turretPitch, flat = Math.cos(pitch);
  const dirX = Math.sin(heli.yaw + heli.turretYaw) * flat, dirY = Math.sin(pitch), dirZ = -Math.cos(heli.yaw + heli.turretYaw) * flat;
  // the rounds go no further than the first wall on their way
  const wall = wallOnWay(state, map, heli.x, heli.y, heli.z, heli.x + dirX * GUN.RANGE_M, heli.y + dirY * GUN.RANGE_M, heli.z + dirZ * GUN.RANGE_M);
  const wallAlong = wall ? wall.t * GUN.RANGE_M : GUN.RANGE_M;
  let struck = null, struckAlong = wallAlong;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!ent.alive || ent.side !== 'ru') continue;
    const dx = ent.x - heli.x, dy = ent.y - heli.y, dz = ent.z - heli.z;
    const along = dx * dirX + dy * dirY + dz * dirZ;
    if (along < 20 || along > struckAlong) continue;
    const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along)) / along;
    if (off > GUNNERY.FREE_CONE_RAD) continue;
    const hits = rollHits(state, rounds, hitChance(sizeOf(ent), along, off));
    if (hits === 0) continue;
    state.hits += hits;
    struck = ent;
    struckAlong = along;
    damageEntity(state, ent, gunDamage(ent, hits), 'gun');
  }
  if (struck) {
    gunEvent(state, struck.x, struck.y, struck.z, true);
    return;
  }
  // march along the line to find where the rounds meet the ground, if they do before the wall
  let reach = wallAlong;
  const stride = GUN.RANGE_M / 8;
  for (let along = stride; along <= wallAlong; along += stride) {
    const y = heli.y + dirY * along;
    const ground = map.heightAt(heli.x + dirX * along, heli.z + dirZ * along);
    if (y > ground) continue;
    const before = heli.y + dirY * (along - stride) - map.heightAt(heli.x + dirX * (along - stride), heli.z + dirZ * (along - stride));
    reach = along - stride + stride * before / Math.max(1e-6, before + ground - y);
    break;
  }
  if (wall && reach === wallAlong) roundsInto(state, wall, rounds, heli.x + dirX * reach, heli.y + dirY * reach, heli.z + dirZ * reach);
  else gunEvent(state, heli.x + dirX * reach, heli.y + dirY * reach, heli.z + dirZ * reach, false);
}
function stepGun(state, map, input, dt) {
  const heli = state.heli;
  const tracked = stepTurret(state, dt);
  const wants = Boolean(input.fireGun) && !heli.landed;
  if (heli.gunJam && heli.gunHeat < GUNNERY.JAM_CLEAR) heli.gunJam = false;
  if (wants && heli.gun <= 0 && !heli.ammoWarned) {
    heli.ammoWarned = true;
    warn(state, 'noammo');
  }
  heli.firing = wants && heli.gun > 0 && !heli.gunJam;
  if (!heli.firing) {
    heli.gunHeat = Math.max(0, heli.gunHeat - GUN.COOL_PER_S * dt);
    return;
  }
  heli.gunHeat = Math.min(1, heli.gunHeat + GUN.BURST_HEAT_PER_S * dt);
  if (heli.gunHeat >= 1) {
    heli.gunJam = true;
    warn(state, 'gunhot');
  }
  if (heli.gunCd > 0) return;
  heli.gunCd = BURST_S;
  const rounds = Math.min(ROUNDS_PER_BURST, heli.gun);
  heli.gun -= rounds;
  noteShot(state, rounds);
  if (tracked) aimedBurst(state, map, tracked, rounds);
  else freeBurst(state, map, rounds);
}

// ---- one step of the helicopter's weapons -----------------------------------------------------------------------

function coolDown(heli, dt) {
  heli.gunCd = Math.max(0, heli.gunCd - dt);
  heli.missileCd = Math.max(0, heli.missileCd - dt);
  heli.rocketCd = Math.max(0, heli.rocketCd - dt);
  heli.flareCd = Math.max(0, heli.flareCd - dt);
  heli.flareCover = Math.max(0, heli.flareCover - dt);
}
/** Target choice, the lock, the gun and the one-shot commands 'target' 'missile' 'rockets' 'flare'. */
export function stepWeapons(state, map, input, dt) {
  const heli = state.heli;
  coolDown(heli, dt);
  if (!heli.alive || heli.crashT > 0) {
    heli.firing = false;
    heli.lock = 0;
    return;
  }
  const commands = input.cmd;
  for (let i = 0; i < commands.length; i++) if (commands[i] === 'target') cycleTarget(state);
  keepTarget(state, map, dt);
  stepLock(state, map, dt);
  stepGun(state, map, input, dt);
  if (heli.landed) return;
  for (let i = 0; i < commands.length; i++) {
    const command = commands[i];
    if (command === 'missile') fireMissile(state, map);
    else if (command === 'rockets') fireRockets(state, map);
    else if (command === 'flare') fireFlares(state);
  }
}

// ---- missiles and rockets in flight -----------------------------------------------------------------------------

/** Turns a shot's path toward the point (ax, ay, az), by no more than its turn limit allows in this step. */
function steer(shot, ax, ay, az, turnG, dt) {
  const speed = Math.hypot(shot.vx, shot.vy, shot.vz) || 1;
  const dx = ax - shot.x, dy = ay - shot.y, dz = az - shot.z;
  const range = Math.hypot(dx, dy, dz);
  if (range < 1e-3) return;
  let dirX = shot.vx / speed, dirY = shot.vy / speed, dirZ = shot.vz / speed;
  const wantX = dx / range, wantY = dy / range, wantZ = dz / range;
  const angle = Math.acos(clamp(dirX * wantX + dirY * wantY + dirZ * wantZ, -1, 1));
  const limit = turnG * G_MS2 / Math.max(speed, MISSILE.MIN_STEER_SPEED_MS) * dt;
  const share = angle <= limit ? 1 : limit / angle;
  dirX += (wantX - dirX) * share;
  dirY += (wantY - dirY) * share;
  dirZ += (wantZ - dirZ) * share;
  const length = Math.hypot(dirX, dirY, dirZ);
  if (length < 1e-6) return;
  shot.vx = dirX / length * speed;
  shot.vy = dirY / length * speed;
  shot.vz = dirZ / length * speed;
}
const was = { x: 0, y: 0, z: 0 };
/** Moves a shot one step (its motor pushing it toward its top speed) and remembers where it was. */
function advance(shot, spec, dt) {
  const speed = Math.hypot(shot.vx, shot.vy, shot.vz) || 1;
  const faster = Math.min(Math.max(spec.top, speed), speed + spec.accel * dt);
  const scale = faster / speed;
  shot.vx *= scale;
  shot.vy *= scale;
  shot.vz *= scale;
  shot.speed = faster;
  was.x = shot.x;
  was.y = shot.y;
  was.z = shot.z;
  shot.x += shot.vx * dt;
  shot.y += shot.vy * dt;
  shot.z += shot.vz * dt;
}
function endShot(state, shot, size, kind) {
  shot.alive = false;
  if (size > 0) explode(state, shot.x, shot.y, shot.z, size, kind);
}
/** True (and the shot is ended) when it has met the ground or lived its time. */
function spent(state, map, shot, spec) {
  if (shot.y <= map.heightAt(shot.x, shot.z)) {
    endShot(state, shot, MISSILE.MISS_POP_M, surfaceKind(map, shot.x, shot.z));
    return true;
  }
  if (shot.t > spec.life) {
    endShot(state, shot, MISSILE.MISS_POP_M, 'air');
    return true;
  }
  return false;
}
function leadPoint(shot, x, y, z, vx, vy, vz, out) {
  const range = Math.hypot(x - shot.x, y - shot.y, z - shot.z);
  const time = Math.min(MISSILE.LEAD_MAX_S, range / Math.max(shot.speed, MISSILE.MIN_STEER_SPEED_MS));
  out.x = x + vx * time;
  out.y = y + vy * time;
  out.z = z + vz * time;
  out.range = range;
}
function loseGuidance(shot) {
  shot.guided = false;
}

/** The Ka-52 throws flares at an R-60 coming for it, once a shot. */
function helicopterFlares(state, shot, ent) {
  if (ent.kind !== 'ka52' || shot.salvo !== 0) return;
  if (Math.hypot(ent.x - shot.x, ent.y - shot.y, ent.z - shot.z) > KA52.FLARE_RANGE_M) return;
  shot.salvo = 1;
  throwFlares(state, ent.x, ent.y, ent.z, ent.yaw, ent.vx, ent.vy, ent.vz, FLARE.SALVO);
  if (nextRandom(state) >= KA52.FLARE_DECOY) return;
  shot.decoyed = true;
  loseGuidance(shot);
}
function stepAam(state, map, shot, dt) {
  const spec = SHOT.r60;
  const ent = entityById(state, shot.target);
  if (shot.guided && !(ent && ent.alive)) loseGuidance(shot);
  if (shot.guided) helicopterFlares(state, shot, ent);
  if (shot.guided) {
    leadPoint(shot, ent.x, ent.y, ent.z, ent.vx, ent.vy, ent.vz, lead);
    steer(shot, lead.x, lead.y, lead.z, spec.turnG, dt);
  } else {
    shot.lostT += dt;
  }
  advance(shot, spec, dt);
  if (shot.guided && segmentDistance(was.x, was.y, was.z, shot.x, shot.y, shot.z, ent.x, ent.y, ent.z) <= spec.fuze) {
    endShot(state, shot, MISSILE.AAM_POP_M, 'air');
    damageEntity(state, ent, spec.damage, 'aam');
    return;
  }
  if (shot.lostT > MISSILE.LOST_LIFE_S) {
    endShot(state, shot, MISSILE.MISS_POP_M, 'air');
    return;
  }
  spent(state, map, shot, spec);
}
function atgmGuided(state, map, shot, ent) {
  const heli = state.heli;
  if (!heli.alive || heli.crashT > 0) return false;
  if (!(ent && ent.alive)) return true;          // it flies on to where the target was
  shot.tx = ent.x;
  shot.ty = ent.y + DEFENCE.UNIT_HEIGHT_M;
  shot.tz = ent.z;
  const off = Math.abs(angleDelta(heli.yaw, headingOf(ent.x - heli.x, ent.z - heli.z)));
  if (off > ATGM.TRACK_CONE_RAD) return false;
  return clearSight(state, map, heli.x, heli.y, heli.z, ent.x, ent.y + DEFENCE.UNIT_TOP_M, ent.z);
}
function stepAtgm(state, map, shot, dt) {
  const spec = SHOT.shturm;
  const ent = entityById(state, shot.target);
  if (shot.guided && !atgmGuided(state, map, shot, ent)) loseGuidance(shot);
  if (shot.guided) steer(shot, shot.tx, shot.ty, shot.tz, spec.turnG, dt);
  else shot.vy -= G_MS2 * dt;
  advance(shot, shot.guided ? spec : SHOT.s8, dt);
  if (shot.guided && segmentDistance(was.x, was.y, was.z, shot.x, shot.y, shot.z, shot.tx, shot.ty, shot.tz) <= spec.fuze) {
    shot.x = shot.tx;
    shot.y = shot.ty;
    shot.z = shot.tz;
    endShot(state, shot, ATGM.BLAST_M, surfaceKind(map, shot.x, shot.z));
    blast(state, shot.x, shot.y, shot.z, ATGM.BLAST_M, spec.damage, 'atgm', ent && ent.alive ? ent : null);
    return;
  }
  if (shot.y <= map.heightAt(shot.x, shot.z)) {
    endShot(state, shot, ATGM.BLAST_M, surfaceKind(map, shot.x, shot.z));
    blast(state, shot.x, shot.y, shot.z, ATGM.BLAST_M, spec.damage, 'atgm', null);
    blastSolids(state, map, shot.x, shot.y, shot.z, SOLID.SHOT_RUIN_M, SOLID.OWN_KG.shturm, SOLID.OWN_FIRE_M.shturm);
    return;
  }
  if (shot.t > spec.life) endShot(state, shot, MISSILE.MISS_POP_M, 'air');
}
/** The rockets' fuze: one that passes close enough to an enemy aircraft goes off beside it. True when it did. */
function rocketMeetsAircraft(state, shot) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!ent.alive || ent.cls !== 'air' || ent.side !== 'ru') continue;
    if (Math.abs(ent.x - shot.x) > 60 || Math.abs(ent.z - shot.z) > 60) continue;
    const reach = MISSILE.ROCKET_AIR_FUZE_M + AIR[ent.kind].spanM / 2;
    if (segmentDistance(was.x, was.y, was.z, shot.x, shot.y, shot.z, ent.x, ent.y, ent.z) > reach) continue;
    endShot(state, shot, MISSILE.MISS_POP_M, 'air');
    damageEntity(state, ent, MISSILE.ROCKET_AIR_DAMAGE, 'rocket');
    return true;
  }
  return false;
}
function stepRocket(state, map, shot, dt) {
  shot.vy -= ROCKET.GRAVITY_MS2 * dt;
  was.x = shot.x;
  was.y = shot.y;
  was.z = shot.z;
  shot.x += shot.vx * dt;
  shot.y += shot.vy * dt;
  shot.z += shot.vz * dt;
  if (rocketMeetsAircraft(state, shot)) return;
  const ground = map.heightAt(shot.x, shot.z);
  if (shot.y <= ground) {
    shot.y = ground;
    endShot(state, shot, ROCKET.BLAST_M * 0.6, surfaceKind(map, shot.x, shot.z));
    blast(state, shot.x, shot.y, shot.z, ROCKET.BLAST_M, ROCKET.DAMAGE, 'rocket', null);
    blastSolids(state, map, shot.x, shot.y, shot.z, SOLID.SHOT_RUIN_M, SOLID.OWN_KG.s8, SOLID.OWN_FIRE_M.s8);
    return;
  }
  if (shot.t > ROCKET.LIFE_S) endShot(state, shot, 0, 'air');
}

/** A radar missile is guided only while its launcher still sees the helicopter above the radar's floor. */
function radarStillGuides(state, map, shot) {
  const owner = entityById(state, shot.owner);
  if (!owner || !owner.alive) return false;
  const heli = state.heli;
  const floor = GROUND[owner.kind].minAglM * DEFENCE.RADAR_LOW_SHARE;
  if (heli.agl < floor) return false;
  return clearSight(state, map, owner.x, owner.y + SAM.RADAR_MAST_M, owner.z, heli.x, heli.y, heli.z)
    && !treeScreen(state, map, owner.x, owner.y + SAM.RADAR_MAST_M, owner.z, floor);
}
/** A heat seeker near the helicopter rolls once against each flare salvo. */
function flaresFool(state, shot, spec, range) {
  const heli = state.heli;
  if (!spec.decoy || heli.flareCover <= 0 || shot.salvo === heli.flareSalvo) return false;
  if (range > FLARES.DECOY_RANGE_M) return false;
  shot.salvo = heli.flareSalvo;
  return nextRandom(state) < spec.decoy;
}
function nearestFlare(state, shot) {
  const flares = state.flares;
  let best = null, bestRange = Infinity;
  for (let i = 0; i < flares.length; i++) {
    const range = Math.hypot(flares[i].x - shot.x, flares[i].y - shot.y, flares[i].z - shot.z);
    if (range < bestRange) {
      bestRange = range;
      best = flares[i];
    }
  }
  return best;
}
function stepEnemyMissile(state, map, shot, dt) {
  const spec = SHOT[shot.kind];
  const heli = state.heli;
  const flying = heli.alive && heli.crashT === 0;
  if (shot.guided && !flying) loseGuidance(shot);
  if (shot.guided && shot.kind === 'samRadar' && !radarStillGuides(state, map, shot)) loseGuidance(shot);
  if (shot.guided) {
    leadPoint(shot, heli.x, heli.y, heli.z, Math.sin(heli.yaw) * heli.speed, heli.vs, -Math.cos(heli.yaw) * heli.speed, lead);
    if (flaresFool(state, shot, spec, lead.range)) {
      shot.decoyed = true;
      loseGuidance(shot);
    } else {
      steer(shot, lead.x, lead.y, lead.z, spec.turnG, dt);
    }
  }
  if (!shot.guided) {
    shot.lostT += dt;
    const flare = shot.decoyed ? nearestFlare(state, shot) : null;
    if (flare) steer(shot, flare.x, flare.y, flare.z, spec.turnG, dt);
  }
  advance(shot, spec, dt);
  if (!shot.decoyed && flying && segmentDistance(was.x, was.y, was.z, shot.x, shot.y, shot.z, heli.x, heli.y, heli.z) <= spec.fuze) {
    endShot(state, shot, MISSILE.AAM_POP_M, 'air');
    hurtHeli(state, spec.damage * (state.options.threats === 'easy' ? DEFENCE.EASY_MISSILE_FACTOR : 1), shot.kind, Boolean(shot.fromAir));
    return;
  }
  if (shot.lostT > (shot.decoyed ? MISSILE.DECOY_LIFE_S : MISSILE.LOST_LIFE_S)) {
    endShot(state, shot, MISSILE.MISS_POP_M, 'air');
    return;
  }
  if (spent(state, map, shot, spec)) return;
  if (!shot.guided) return;
  heli.warn.missiles += 1;
  const range = Math.hypot(shot.x - heli.x, shot.z - heli.z);
  if (range >= nearestMissileM) return;
  nearestMissileM = range;
  heli.warn.bearing = headingOf(shot.x - heli.x, shot.z - heli.z);
}
let nearestMissileM = Infinity;      // scratch for one pass of stepShots

function stepFlares(state, dt) {
  const flares = state.flares;
  let kept = 0;
  const drag = Math.max(0, 1 - FLARES.DRAG_PER_S * dt);
  for (let i = 0; i < flares.length; i++) {
    const flare = flares[i];
    flare.life -= dt;
    if (flare.life <= 0) continue;
    flare.vx *= drag;
    flare.vz *= drag;
    flare.vy = flare.vy * drag - FLARES.SINK_MS2 * dt;
    flare.x += flare.vx * dt;
    flare.y += flare.vy * dt;
    flare.z += flare.vz * dt;
    flares[kept++] = flare;
  }
  flares.length = kept;
}
/** Everything in flight moves one step: our missiles and rockets, theirs, and the flares. */
/**
 * A rocket or a missile that has flown into a wall this step ends there: it goes off against the wall, the
 * building burns out, and (the helicopter's own rockets and Shturm) what stands near takes the blast. A landmark
 * hit by the helicopter's own burns there and is worn down (model/obstacles.js: ownFireOn).
 */
function meetWall(state, map, shot, fromX, fromY, fromZ) {
  const hit = wallOnWay(state, map, fromX, fromY, fromZ, shot.x, shot.y, shot.z);
  if (!hit) return;
  const solid = hit.solid;
  shot.x = fromX + (shot.x - fromX) * hit.t;
  shot.y = fromY + (shot.y - fromY) * hit.t;
  shot.z = fromZ + (shot.z - fromZ) * hit.t;
  if (shot.kind === 's8') {
    endShot(state, shot, ROCKET.BLAST_M * 0.6, 'ground');
    blast(state, shot.x, shot.y, shot.z, ROCKET.BLAST_M, ROCKET.DAMAGE, 'rocket', null);
  } else if (shot.kind === 'shturm') {
    endShot(state, shot, ATGM.BLAST_M, 'ground');
    blast(state, shot.x, shot.y, shot.z, ATGM.BLAST_M, SHOT.shturm.damage, 'atgm', null);
  } else {
    endShot(state, shot, MISSILE.MISS_POP_M, 'ground');
  }
  wreck(state, solid);
  // the helicopter's own, on a landmark: it burns there and the kilograms count
  const kg = SOLID.OWN_KG[shot.kind];
  if (kg) ownFireOn(state, solid, kg, shot.x, shot.y, shot.z, SOLID.OWN_FIRE_M[shot.kind]);
}
export function stepShots(state, map, dt) {
  const shots = state.shots, heli = state.heli;
  heli.warn.missiles = 0;
  nearestMissileM = Infinity;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (!shot.alive) continue;
    shot.t += dt;
    const fromX = shot.x, fromY = shot.y, fromZ = shot.z;
    if (shot.kind === 's8') stepRocket(state, map, shot, dt);
    else if (shot.kind === 'r60') stepAam(state, map, shot, dt);
    else if (shot.kind === 'shturm') stepAtgm(state, map, shot, dt);
    else stepEnemyMissile(state, map, shot, dt);
    if (shot.alive) meetWall(state, map, shot, fromX, fromY, fromZ);
  }
  let kept = 0;
  for (let i = 0; i < shots.length; i++) if (shots[i].alive) shots[kept++] = shots[i];
  shots.length = kept;
  stepFlares(state, dt);
}

// ---- what the enemy shoots with ---------------------------------------------------------------------------------

const muzzle = { x: 0, y: 0, z: 0 };
/** An enemy unit launches a missile ('samRadar' 'samIr' 'r60ru') at the helicopter: out of its launcher where it has one (unit-rig.js), else from `upM` above itself. */
export function launchAtHeli(state, kind, ent, upM) {
  const heli = state.heli;
  if (!muzzleOf(ent, heli, 'missiles', ent.missiles, muzzle)) { muzzle.x = ent.x; muzzle.y = ent.y + upM; muzzle.z = ent.z; }
  const { x, y, z } = muzzle;
  const dx = heli.x - x, dy = heli.y - y, dz = heli.z - z;
  const range = Math.hypot(dx, dy, dz) || 1;
  const speed = MISSILE.SAM_LAUNCH_SPEED_MS + Math.abs(ent.speed);
  const shot = addShot(state, kind, ent.id, x, y, z, dx / range, dy / range, dz / range, speed);
  shot.target = -1;
  shot.fromAir = ent.cls === 'air';
  shot.salvo = heli.flareSalvo;        // flares thrown before the launch do not count
  warn(state, 'missile');
  return shot;
}
/**
 * An enemy gun fires at the helicopter (call every step while it bears): a burst every DEFENCE.GUN_BURST_S, each
 * a roll that is worse far away and worse still across the gun's sight. `scale` is the difficulty's share.
 */
export function enemyGun(state, ent, rangeM, scale, dt) {
  ent.ai.gunT = (ent.ai.gunT || 0) - dt;
  if (ent.ai.gunT > 0) return;
  ent.ai.gunT = DEFENCE.GUN_BURST_S;
  const heli = state.heli;
  const dx = heli.x - ent.x, dy = heli.y - ent.y, dz = heli.z - ent.z;
  const range = Math.hypot(dx, dy, dz) || 1;
  const vx = Math.sin(heli.yaw) * heli.speed, vz = -Math.cos(heli.yaw) * heli.speed;
  const closing = (vx * dx + heli.vs * dy + vz * dz) / range;
  const across = Math.sqrt(Math.max(0, heli.speed * heli.speed + heli.vs * heli.vs - closing * closing));
  const far = 1 - (1 - DEFENCE.GUN_FAR_SHARE) * Math.min(1, range / rangeM);
  const perBurst = SAM.AA_GUN_DAMAGE_PER_S * DEFENCE.GUN_BURST_S * far * scale / (1 + across / DEFENCE.GUN_CROSS_MS);
  const roll = nextRandom(state);
  const hit = roll < Math.min(0.95, perBurst / DEFENCE.GUN_HIT_DAMAGE);
  const wide = hit ? 0 : (roll - 0.5) * 36;
  if (!muzzleOf(ent, heli, 'guns', Math.round(state.t / DEFENCE.GUN_BURST_S), muzzle)) { muzzle.x = ent.x; muzzle.y = ent.y + DEFENCE.UNIT_HEIGHT_M; muzzle.z = ent.z; }
  state.events.push({
    type: 'gun', from: ent.id, x: muzzle.x, y: muzzle.y, z: muzzle.z,
    tx: heli.x + wide, ty: heli.y + wide * 0.6, tz: heli.z - wide, hit,
  });
  if (hit) hurtHeli(state, DEFENCE.GUN_HIT_DAMAGE, 'gun', ent.cls === 'air');
}

// ---- wrecks -----------------------------------------------------------------------------------------------------

function stepFallingWreck(state, map, ent, dt) {
  const drag = Math.max(0, 1 - WRECK.DRAG_PER_S * dt);
  ent.vx *= drag;
  ent.vz *= drag;
  ent.vy = Math.max(-WRECK.MAX_FALL_MS, ent.vy - WRECK.GRAVITY_MS2 * dt);
  const fromX = ent.x, fromY = ent.y, fromZ = ent.z;
  ent.x += ent.vx * dt;
  ent.y += ent.vy * dt;
  ent.z += ent.vz * dt;
  // a wall or a roof in the way: it comes down there, and what it came down on burns
  const wall = wallOnWay(state, map, fromX, fromY, fromZ, ent.x, ent.y, ent.z);
  if (wall) {
    const solid = wall.solid;
    ent.x = fromX + (ent.x - fromX) * wall.t;
    ent.y = fromY + (ent.y - fromY) * wall.t;
    ent.z = fromZ + (ent.z - fromZ) * wall.t;
    explode(state, ent.x, ent.y, ent.z, WRECK.CRASH_BLAST_M, 'ground');
    wreck(state, solid);
    ent.y = map.heightAt(ent.x, ent.z);
    ent.vx = 0; ent.vy = 0; ent.vz = 0;
    ent.speed = 0;
    ent.deadT = 0;
    ent.ai.mode = 'down';
    return;
  }
  ent.speed = Math.hypot(ent.vx, ent.vz);
  ent.pitch = approach(ent.pitch, -1.2, 0.8 * dt);
  ent.roll += WRECK.TUMBLE_RAD_S * dt;
  const ground = map.heightAt(ent.x, ent.z);
  if (ent.y > ground) return;
  ent.y = ground;
  ent.vx = 0;
  ent.vy = 0;
  ent.vz = 0;
  ent.speed = 0;
  ent.deadT = 0;
  ent.ai.mode = 'down';
  explode(state, ent.x, ent.y, ent.z, WRECK.CRASH_BLAST_M, surfaceKind(map, ent.x, ent.z));
  blastSolids(state, map, ent.x, ent.y, ent.z, SOLID.WRECK_RUIN_M);
}
/** True when a dead entity has lain long enough and is taken out of the state. */
function wreckIsGone(state, map, ent, dt) {
  if (ent.alive) return false;
  if (ent.ai.mode === 'gone') return true;
  ent.deadT += dt;
  if (ent.cls === 'air') {
    if (ent.ai.mode === 'wreck') stepFallingWreck(state, map, ent, dt);
    return ent.ai.mode === 'down' && ent.deadT > WRECK.KEEP_S;
  }
  if (ent.cls !== 'sea') return false;          // a burning vehicle stays where it stood
  ent.y -= dt * 0.25;
  return ent.deadT > WRECK.SINK_S;
}
/** Shot-down aircraft fall, burn and are cleared away; boats sink; anything marked 'gone' leaves at once. */
export function stepWrecks(state, map, dt) {
  const ents = state.ents;
  let kept = 0;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (wreckIsGone(state, map, ent, dt)) continue;
    ents[kept++] = ent;
  }
  ents.length = kept;
}
