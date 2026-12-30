// The second helicopter: a Mi-24 that flies with the player in the missions against drones. It waits over the base
// until the player is in the air, goes for the slow drones the player is not busy with, shoots them down with its
// gun, lands to rearm, and flies in formation when there is nothing to do. What it says is model/chatter.js's.
//
// It is state.wing, or null in a mission flown alone: plain data like the rest, with its own random numbers, so that
// the missions are the same with it or without. It is not one of state.ents: those are what can be shot at.
import { AIR, GROUND, GUN, GUNNERY, HELI, WING } from './config.js';
import { nextRandom, clamp, angleDelta, approach } from './rng.js';
import { worldOf } from './world.js';
import { isPoint } from './places.js';
import { goalPoint } from './spawn.js';
import { nearestBase } from './flight.js';
import { damageEntity, gunDamage, hitChance, warheadReachM } from './weapons.js';
import { attackRun, chooseGround, comesAlong, isKeptOut, lookOut, roundAbout, shoots, takeFire } from './wing-ground.js';

const TURN = Math.PI * 2;

/**
 * mode: 'hold' over the base until the player lifts off | 'hunt' | 'cover' beside the player | 'home' to rearm |
 * 'pad' standing there. targetId: the drone it is on, or 0. busyT: seconds in this mode. kills: its own.
 * order: what the player told it (orderWing): 'hunt' | 'stay' beside the player | 'guard' a place.
 * post: { goal, x, z, name }, the place it guards, or null: it goes nowhere else but to rearm, and stops
 * WING.POST_SHARE of what comes for it. guarded: { goal: { kills, seen } }, what it shot down there, which does
 * not count against its share of the hunt, and the ids of the slow drones that came for the place.
 * prey: the id of the one drone it was told to shoot down, or 0. That comes before the order, which goes on when it is done.
 * spare: the id of the one it was called off, or let go behind the front, which it does not pick by itself again, or 0.
 * hp: its hull. awayT, keep, toldT: wing-ground.js, for the endless world, where 'stay' means it comes along and attacks too.
 * news: what it has just done, for chatter.js: { what, kind, id } or null.
 */
export function newWing(state, map, post = null) {
  const heli = post || state.heli, up = !post && !heli.landed, aside = up ? WING.ASIDE_M : WING.HOLD_M;
  const x = heli.x + (up ? Math.cos(heli.yaw) : 1) * aside, z = heli.z + (up ? Math.sin(heli.yaw) * aside : 0);
  const y = Math.max(map.heightAt(x, z) + WING.FLOOR_M, up ? heli.y + WING.OVER_M : -Infinity);
  const yaw = up ? heli.yaw : Math.PI, speed = up ? heli.speed : WING.HOLD_MS;
  return {
    x, y, z, yaw, pitch: 0, roll: 0, speed, vs: 0, vx: Math.sin(yaw) * speed, vz: -Math.cos(yaw) * speed, rotor: 1, turretYaw: 0, turretPitch: 0,
    mode: up || post ? 'cover' : 'hold', busyT: 0, lookT: 0, floorT: 0, floor: y, targetId: 0, seenT: 0, gun: WING.ROUNDS, gunCd: 0, burstT: 0, baseId: '',
    order: post ? 'guard' : 'hunt', prey: 0, spare: 0, post, guarded: {}, kills: 0, ...newHull(), news: null, seed: (state.seed * 31 + 77) | 0,
  };
}
export const newHull = () => ({ hp: 100, awayT: 0, keep: [], toldT: -1e6 });
/** In the endless world it defends unless told otherwise: it waits for nobody, counts no share, and has a base of its own to go back to. */
const defends = (state, wing) => Boolean(state.front) && wing.order === 'hunt';
const byId = (state, id) => state.ents.find(ent => ent.id === id);
function change(wing, mode, what, ent) {
  wing.mode = mode;
  wing.busyT = 0;
  if (what && !(wing.news && wing.news.order)) wing.news = { what, kind: ent ? ent.kind : '', id: ent ? ent.id : 0 };
}

// ---- which drone ------------------------------------------------------------------------------------------------

/** Slow enough for a helicopter to catch, and flown for something on the ground. */
const huntable = ent => ent.alive && ent.seen && ent.cls === 'air' && ent.side === 'ru' && !AIR[ent.kind].gunship && !AIR[ent.kind].fpv
  && AIR[ent.kind].speedMs <= WING.FASTEST_PREY_MS && ent.y < WING.HIGHEST_PREY_M;
/** What it can be told to shoot down: any drone on the radar that it can catch, also a spotter high up. */
export const canTake = ent => Boolean(ent) && ent.alive && ent.seen && ent.cls === 'air' && ent.side === 'ru' && !AIR[ent.kind].gunship
  && AIR[ent.kind].speedMs <= WING.FASTEST_PREY_MS;
/** Counts what comes for the place it guards: all of them, also those that were shot down or got through since. */
function watch(state, wing) {
  const { goal } = wing.post, record = wing.guarded[goal] || (wing.guarded[goal] = { kills: 0, seen: [] });
  for (const ent of state.ents) {
    if (ent.alive && ent.cls === 'air' && ent.goalAsset === goal && AIR[ent.kind].speedMs <= WING.FASTEST_PREY_MS && !record.seen.includes(ent.id)) record.seen.push(ent.id);
  }
  return record;
}
/** The player is on the pad and has not fired: nobody starts without the player. In the campaign it is sent out alone. */
const waitsFor = (state, wing) => !state.front && state.heli.landed && state.firstShotT < 0 && !(wing.post && state.mission && state.mission.night);
/** It takes its share and no more: at most WING.LEAD kills ahead of the player, whose fight this is. */
function hadItsShare(state, wing) {
  if (state.front) return false;
  if (wing.post) {
    const { kills, seen } = watch(state, wing);
    return kills >= Math.max(1, Math.round(seen.length * WING.POST_SHARE));
  }
  let own = 0;
  for (const kind of Object.keys(state.kills)) if (AIR[kind]) own += state.kills[kind];
  let guarding = 0;
  for (const goal of Object.keys(wing.guarded)) guarding += wing.guarded[goal].kills;
  return wing.kills - guarding >= own + WING.LEAD;
}
/** The best drone for it: near, but not the player's, nor one of the group the player is among. */
function choose(state, map, wing) {
  const heli = state.heli, marked = heli.alive ? byId(state, heli.targetId) : null;
  let best = null, least = WING.REACH_M;
  if (hadItsShare(state, wing)) return best;
  for (const ent of state.ents) {
    if (!huntable(ent) || ent.id === wing.spare) continue;
    if (state.front && wing.order !== 'stay' && map.isOccupied(ent.x, ent.z)) continue;           // it does not follow them behind the front: they come to it
    if (wing.keep.length && isKeptOut(wing, ent.x, ent.z)) continue;
    const away = Math.hypot(ent.x - wing.x, ent.z - wing.z), fromPlayer = Math.hypot(ent.x - heli.x, ent.z - heli.z);
    if (ent === marked && !heli.landed && fromPlayer < WING.YIELD_M) continue;
    if (wing.order === 'stay' && fromPlayer > WING.STAY_M) continue;
    let cost = away;
    if (wing.post && ent.goalAsset !== wing.post.goal) continue;       // the neighbours' drones are not what it was sent for
    if (wing.post && Math.hypot(ent.x - wing.post.x, ent.z - wing.post.z) > WING.POST_M) continue;
    if (!heli.landed && fromPlayer < WING.PLAYERS_M) cost += WING.PLAYERS_COST_M * (1 - fromPlayer / WING.PLAYERS_M);
    if (marked && marked.group && marked.group === ent.group) cost += WING.SAME_GROUP_COST_M;
    if (cost < least) { least = cost; best = ent; }
  }
  return best;
}
/** Sends it after one drone, or with 0 calls it off that again. Its order stays what it was. */
function orderPrey(state, wing, id) {
  const ent = id ? byId(state, id) : null;
  if (id === (wing.prey || 0) || (id && !canTake(ent))) return false;
  wing.spare = id ? 0 : wing.prey;
  wing.prey = id;
  wing.targetId = 0;
  wing.lookT = 0;
  const busy = wing.mode === 'home' || wing.mode === 'pad';
  if (!busy) wing.mode = 'cover';
  wing.news = { what: !id ? 'calledoff' : busy ? 'later' : waitsFor(state, wing) ? 'lift' : 'after', kind: ent ? ent.kind : '', id, order: true };
  return true;
}
/** Sends it: 'hunt', 'stay', 'guard' with the place, a landmark or 'base:<id>', or 'take' with a drone's id. Returns whether anything changed. */
export function orderWing(state, order, goal = '') {
  const wing = state.wing;
  if (!wing || (state.mission && state.mission.result)) return false;
  if (order === 'take') return orderPrey(state, wing, goal || 0);
  let post = null;
  if (order === 'guard') {
    const place = goal.startsWith('base:') ? state.bases.find(one => one.id === goal.slice(5)) : state.assets.find(one => one.id === goal);
    if (!place || (wing.post && wing.post.goal === goal && !wing.prey)) return false;
    post = { goal, x: place.x, z: place.z, name: place.name };
  } else if (wing.order === order && !wing.prey) return false;
  wing.prey = 0;
  wing.spare = 0;
  wing.order = order;
  wing.post = post;
  wing.targetId = 0;
  wing.lookT = 0;
  const busy = wing.mode === 'home' || wing.mode === 'pad';           // it finishes rearming first
  if (!busy) wing.mode = 'cover';
  const word = busy ? 'later' : waitsFor(state, wing) ? 'lift' : state.front && !post ? (order === 'stay' ? 'along' : 'coast') : order !== 'stay' && hadItsShare(state, wing) ? order + 'share' : order;
  wing.news = { what: word, kind: '', id: 0, order: true };
  return true;
}
function think(state, map, wing) {
  const heli = state.heli;
  if (wing.prey) {
    const prey = byId(state, wing.prey);
    // gone, or going home over their side: there it is not followed
    if (prey && prey.alive && (prey.goalAsset || !state.front || !map.isOccupied(prey.x, prey.z))) {
      if (wing.targetId !== prey.id) change(wing, 'hunt');
      wing.targetId = prey.id;
      return;
    }
    if (prey && prey.alive) {
      wing.news = { what: 'lostit', kind: prey.kind, id: prey.id };
      wing.spare = prey.id;
    }
    wing.prey = 0;
    wing.targetId = 0;
  }
  const ent = byId(state, wing.targetId);
  if (wing.targetId && (!ent || !ent.alive)) wing.targetId = 0;
  // told to stay, it lets go of what has flown too far from the player
  const ground = Boolean(ent && ent.cls !== 'air'), far = ent ? Math.hypot(ent.x - heli.x, ent.z - heli.z) : 0;
  if (wing.targetId && wing.order === 'stay' && far > (ground ? WING.ALONG_M : WING.STAY_M) * 1.5) wing.targetId = 0;
  if (wing.targetId && ground && isKeptOut(wing, ent.x, ent.z)) wing.targetId = 0;
  // the player has marked the same one and is on it: it is the player's
  if (ent && ent.alive && !ground && heli.targetId === ent.id && !heli.landed && far < WING.YIELD_M) {
    const other = choose(state, map, wing);
    wing.targetId = other ? other.id : 0;
    if (!other) wing.mode = 'cover';
    wing.news = { what: other ? 'yours' : 'allyours', kind: ent.kind, id: ent.id };
  }
  if (wing.targetId) {
    // on a launcher, and now somebody who shoots is seen: those first
    const guard = ground && !shoots(ent.kind) ? chooseGround(state, wing) : null;
    if (!guard || !shoots(guard.kind)) return;
  }
  const next = (comesAlong(state, wing) && chooseGround(state, wing)) || choose(state, map, wing);
  if (next) {
    wing.targetId = next.id;
    change(wing, 'hunt', next.cls === 'air' ? 'taking' : 'ground', next);
  } else if (wing.mode === 'hunt') change(wing, 'cover', defends(state, wing) ? '' : hadItsShare(state, wing) ? 'share' : 'joining');
}
function nearestPad(state, wing) {
  let best = null, least = Infinity;
  for (const base of state.bases) {
    if (isPoint(base) || base.closedUntil > state.t || Math.hypot(base.x - state.heli.x, base.z - state.heli.z) < WING.PAD_CLEAR_M) continue;
    const away = Math.hypot(base.x - wing.x, base.z - wing.z);
    if (away < least) { least = away; best = base; }
  }
  return best;
}

// ---- flying -----------------------------------------------------------------------------------------------------

/** Turns for (x, z), flies at `speed` and makes for the height `y`, never under the safe floor unless it lands. */
function flyTo(state, map, wing, toX, toZ, y, speed, dt, landing = false) {
  const { x, z } = wing.keep.length ? roundAbout(wing, toX, toZ) : { x: toX, z: toZ };
  const flat = Math.hypot(x - wing.x, z - wing.z);
  const want = flat > 1 ? Math.atan2(x - wing.x, -(z - wing.z)) : wing.yaw;
  const off = angleDelta(wing.yaw, want);
  const rate = clamp(off * 1.2, -WING.TURN_RAD_S, WING.TURN_RAD_S);
  wing.yaw = (wing.yaw + rate * dt + TURN) % TURN;
  const was = wing.speed;
  wing.speed = approach(wing.speed, clamp(speed, 0, HELI.MAX_SPEED_MS), HELI.ACCEL_MS2 * dt);
  const ease = Math.min(1, dt * 2);
  const bank = Math.atan(rate * wing.speed / HELI.TURN_G_MS2);
  wing.roll += (bank - wing.roll) * ease;
  const push = dt > 0 ? (wing.speed - was) / dt : 0;
  wing.pitch += (-(push * HELI.PITCH_PER_ACCEL_RAD * 0.7 + wing.speed * HELI.PITCH_PER_SPEED_RAD) - wing.pitch) * ease;
  wing.vx = Math.sin(wing.yaw) * wing.speed;
  wing.vz = -Math.cos(wing.yaw) * wing.speed;
  wing.x += wing.vx * dt;
  wing.z += wing.vz * dt;
  wing.floorT -= dt;
  if (wing.floorT <= 0) {
    // the ground, and whatever stands taller than the roofs, here and four seconds on
    wing.floorT = WING.FLOOR_EVERY_S;
    wing.floor = -Infinity;
    for (const ahead of [0, 2, 4]) {
      const px = wing.x + wing.vx * ahead, pz = wing.z + wing.vz * ahead, ground = map.heightAt(px, pz);
      wing.floor = Math.max(wing.floor, ground + WING.FLOOR_M, worldOf(map).topIn(state, px, pz, WING.CLEAR_M, WING.FLOOR_M) + WING.OVER_M);
    }
  }
  const aim = landing ? y : Math.max(y, wing.floor);
  const climb = clamp((aim - wing.y) * 0.6, -HELI.MAX_SINK_MS * (landing ? 0.45 : 1), HELI.MAX_CLIMB_MS);
  wing.vs += (climb - wing.vs) * Math.min(1, dt * HELI.CLIMB_RESPONSE_PER_S);
  wing.y = Math.min(HELI.CEILING_M, wing.y + wing.vs * dt);
}
function circle(state, map, wing, x, z, dt) {
  const angle = Math.atan2(wing.x - x, -(wing.z - z)) + 0.5;
  const speed = Math.hypot(x - wing.x, z - wing.z) > WING.HOLD_M * 4 ? HELI.MAX_SPEED_MS : WING.HOLD_MS;       // still on its way there
  flyTo(state, map, wing, x + Math.sin(angle) * WING.HOLD_M, z - Math.cos(angle) * WING.HOLD_M, 0, speed, dt);
}
function formation(state, map, wing, dt) {
  const heli = state.heli;
  if (wing.post) { circle(state, map, wing, wing.post.x, wing.post.z, dt); return; }
  const home = defends(state, wing) ? nearestBase(state, wing.x, wing.z, true, true) : null;
  if (home) { circle(state, map, wing, home.x, home.z, dt); return; }
  if (!heli.alive || heli.landed || Math.abs(heli.speed) < WING.SLOWEST_MS) { circle(state, map, wing, heli.x, heli.z, dt); return; }
  const sin = Math.sin(heli.yaw), cos = Math.cos(heli.yaw);
  const px = heli.x + cos * WING.ASIDE_M - sin * WING.BEHIND_M, pz = heli.z + sin * WING.ASIDE_M + cos * WING.BEHIND_M;
  const ahead = (px - wing.x) * sin - (pz - wing.z) * cos;                 // how far its place is in front of it
  const lead = 160 + Math.max(0, heli.speed) * 2;
  const speed = Math.hypot(px - wing.x, pz - wing.z) > 700 ? HELI.MAX_SPEED_MS : clamp(heli.speed + ahead * 0.12, WING.SLOWEST_MS, HELI.MAX_SPEED_MS);
  if (wing.keep.length && isKeptOut(wing, heli.x, heli.z) && !wing.targetId && state.t - wing.toldT > 240) {
    wing.toldT = state.t;
    wing.news = { what: 'outside', kind: '', id: 0 };
  }
  flyTo(state, map, wing, px + sin * lead, pz - cos * lead, heli.y + WING.OVER_M, speed, dt);
}
/** Far behind the front: it waits on our side until the drone has come over. */
const waitsOver = (state, map, wing, ent) => Boolean(state.front) && map.isOccupied(ent.x, ent.z) && Math.hypot(ent.x - wing.x, ent.z - wing.z) > WING.PREY_OVER_M;
function hunt(state, map, wing, ent, dt) {
  if (ent.id === wing.prey && waitsOver(state, map, wing, ent)) {
    const place = goalPoint(state, ent.goalAsset);
    if (place) { circle(state, map, wing, place.x, place.z, dt); return; }
  }
  if (ent.cls !== 'air') {
    const run = attackRun(wing, ent, dt);
    flyTo(state, map, wing, run.x, run.z, 0, run.speed, dt);
    return;
  }
  const range = Math.hypot(ent.x - wing.x, ent.z - wing.z);
  // to where it will be; near it, to a place behind it, out of reach of its warhead
  const time = range > WING.CLOSE_IN_M ? Math.min(120, range / (HELI.MAX_SPEED_MS + AIR[ent.kind].speedMs * 0.3)) : 0;
  const pace = Math.hypot(ent.vx, ent.vz) || 1, back = time > 0 ? 0 : WING.TRAIL_M;
  const x = ent.x + ent.vx * time - ent.vx / pace * back, z = ent.z + ent.vz * time - ent.vz / pace * back;
  const speed = time > 0 ? HELI.MAX_SPEED_MS : clamp(pace + (range - WING.TRAIL_M) * 0.08, WING.SLOWEST_MS, HELI.MAX_SPEED_MS);
  flyTo(state, map, wing, x + (back ? ent.vx / pace * 200 : 0), z + (back ? ent.vz / pace * 200 : 0), ent.y + WING.OVER_M, speed, dt);
}

// ---- shooting ---------------------------------------------------------------------------------------------------

function shoot(state, map, wing, ent, dt) {
  wing.gunCd -= dt;
  const dx = ent.x - wing.x, dy = ent.y - wing.y, dz = ent.z - wing.z, range = Math.hypot(dx, dy, dz);
  const off = angleDelta(wing.yaw, Math.atan2(dx, -dz)), down = Math.atan2(dy, Math.hypot(dx, dz));
  const flies = ent.cls === 'air', bears = range < (flies ? WING.FIRE_M : WING.GROUND_FIRE_M) && (!flies || range > warheadReachM(ent.kind) * 1.2) && Math.abs(off) < GUN.TRAVERSE_RAD && down > -GUN.ELEV_DOWN_RAD && down < GUN.ELEV_UP_RAD;
  wing.turretYaw = approach(wing.turretYaw, bears ? off : 0, 2 * dt);
  wing.turretPitch = approach(wing.turretPitch, bears ? down : 0, 2 * dt);
  // bursts with a breath between them
  wing.burstT = bears ? (wing.burstT + dt) % (WING.BURST_S + WING.PAUSE_S) : WING.BURST_S;
  if (!bears || wing.burstT > WING.BURST_S || wing.gunCd > 0 || !map.lineOfSight(wing.x, wing.y, wing.z, ent.x, ent.y + (flies ? 0 : 3), ent.z)) return;
  wing.gunCd = WING.GAP_S;
  const rounds = Math.min(wing.gun, Math.round(GUN.ROUNDS_PER_S * WING.GAP_S));
  wing.gun -= rounds;
  const spec = AIR[ent.kind], chance = hitChance(flies ? Math.max(spec.spanM, spec.lengthM) : GUNNERY.GROUND_SIZE_M, range, 0) * WING.SKILL;
  let hits = 0;
  for (let i = 0; i < rounds; i++) if (nextRandom(wing) < chance) hits += 1;
  const wide = hits ? 0 : (nextRandom(wing) - 0.5) * 0.03 * range, past = hits ? 1 : 1.15;
  state.events.push({
    type: 'gun', from: -2, x: wing.x, y: wing.y - 1.5, z: wing.z, hit: hits > 0,
    tx: wing.x + dx * past + Math.cos(wing.yaw) * wide, ty: wing.y + dy * past + wide * 0.5, tz: wing.z + dz * past + Math.sin(wing.yaw) * wide,
  });
  if (hits) damageEntity(state, ent, flies ? hits * GUN.DAMAGE : gunDamage(ent, hits), 'wing');
  if (ent.alive) return;
  wing.news = { what: flies ? 'kill' : 'groundkill', kind: ent.kind, id: ent.id };
  if (wing.post && !state.front && ent.goalAsset === wing.post.goal) watch(state, wing).kills += 1;
}

// ---- a step -----------------------------------------------------------------------------------------------------

function rearm(state, map, wing, dt) {
  let base = state.bases.find(one => one.id === wing.baseId);
  const crowded = base && !state.heli.landed && state.heli.agl < 200 && Math.hypot(base.x - state.heli.x, base.z - state.heli.z) < WING.PAD_CLEAR_M;
  if (wing.mode === 'pad') {
    wing.speed = 0; wing.vs = 0; wing.vx = 0; wing.vz = 0; wing.pitch = 0; wing.roll = 0;
    const done = wing.busyT > WING.REARM_S + (100 - wing.hp) * WING.MEND_S;
    if (done) { wing.gun = WING.ROUNDS; wing.hp = 100; }
    if (done) change(wing, 'cover', 'back');
    else if (crowded) change(wing, wing.gun > WING.LOW_ROUNDS && wing.hp >= WING.HURT_HP ? 'cover' : 'home', 'pad');
    return;
  }
  if (!base || base.closedUntil > state.t || crowded) {
    base = nearestPad(state, wing);
    wing.baseId = base ? base.id : '';
    if (!base) { formation(state, map, wing, dt); return; }
  }
  const away = Math.hypot(base.x - wing.x, base.z - wing.z), top = base.y + HELI.GEAR_HEIGHT_M;
  if (away < WING.PAD_M) {
    // over the pad: straight down
    wing.speed = approach(wing.speed, 0, HELI.BRAKE_MS2 * dt);
    wing.x += (base.x - wing.x) * Math.min(1, dt);
    wing.z += (base.z - wing.z) * Math.min(1, dt);
    wing.vx = 0; wing.vz = 0;
    wing.pitch += -wing.pitch * Math.min(1, dt * 2);
    wing.roll += -wing.roll * Math.min(1, dt * 2);
    const sink = clamp((wing.y - top) * 0.35, 0.8, 8);
    wing.vs = -sink;
    wing.y = Math.max(top, wing.y - sink * dt);
    if (wing.y <= top + 0.01) change(wing, 'pad');
    return;
  }
  flyTo(state, map, wing, base.x, base.z, 0, clamp(away * 0.12, 6, HELI.MAX_SPEED_MS), dt);
}
export function stepWing(state, map, dt) {
  const wing = state.wing;
  if (!wing) return;
  wing.busyT += dt;
  const heli = state.heli, over = state.mission && state.mission.result;
  if (wing.mode === 'hold' && !state.front && !(wing.post && state.mission && state.mission.night)) {
    circle(state, map, wing, heli.x, heli.z, dt);
    if (!heli.landed && heli.agl > WING.PLAYER_UP_M) change(wing, 'cover', 'joining');
    return;
  }
  if (state.front && Math.floor(state.t) !== Math.floor(state.t - dt)) takeFire(state, map, wing);
  if (wing.mode === 'home' || wing.mode === 'pad') { rearm(state, map, wing, dt); return; }
  if (waitsFor(state, wing) && !over) {
    wing.targetId = 0;
    wing.mode = 'hold';
    return;
  }
  if (wing.gun <= WING.LOW_ROUNDS && !over) {
    wing.targetId = 0;
    wing.baseId = '';
    change(wing, 'home', 'empty');
    return;
  }
  if (wing.hp < WING.HURT_HP && !over) {
    wing.targetId = 0;
    wing.baseId = '';
    change(wing, 'home', 'wounded');
    return;
  }
  wing.lookT -= dt;
  if (wing.lookT <= 0) {
    wing.lookT = WING.LOOK_S;
    if (state.front) lookOut(state, wing);
    if (over) wing.targetId = 0;
    else think(state, map, wing);
  }
  const ent = wing.targetId ? byId(state, wing.targetId) : null;
  if (ent && ent.alive) {
    hunt(state, map, wing, ent, dt);
    shoot(state, map, wing, ent, dt);
  } else {
    wing.turretYaw = approach(wing.turretYaw, 0, dt);
    wing.turretPitch = approach(wing.turretPitch, 0, dt);
    formation(state, map, wing, dt);
  }
}
