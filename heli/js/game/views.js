// Keeps a 3D object in step with everything in the simulation: the helicopter, every entity, every missile. It
// draws from a pose (the live state, or a moment of the replay) and keeps nothing of the simulation itself, so
// jumping about in time needs no more than handing in another pose.
import { gfx } from '../engine/gfx.js';
import { makeModel, animateModel, wreckOf, setKillMarks } from '../engine/models.js';
import { trailShots, trailWreck, burnAt, smoulderAt, damageSmoke, rotorWash } from '../engine/fx.js';
import { setWaterWash } from '../engine/water.js';
import { boatWake } from '../engine/wake.js';
import { drawTanker } from '../engine/tanker.js';
import { drawBaseLife } from '../engine/base-life.js';
import { totalKills } from '../model/career.js';
import { game } from './state.js';

const DRAW_RANGE_M = 16000;           // beyond this an aircraft is far less than a pixel
const GROUND_RANGE_M = 9000;
const SMOKE_BELOW_HP = 55;
const WASH_BELOW_AGL_M = 22;
const WAKE_SEEN_M = 9000;                     // a boat's wake is drawn out to here
const WASH_SLOW_MS = 14, WASH_FAST_MS = 32;   // the rotor marks the water under it in a hover; at speed the wash is left behind
const RUIN_FLAMES_S = 120, RUIN_SMOKE_S = 420;   // a burnt-out building burns this long and smokes this long
const RUIN_FIRES = 5, RUIN_SEEN_M = 6000;        // the newest few, within this of the eye
const FIRE_FLAMES_S = 240, FIRE_SMOKE_S = 1200;  // a landmark that was hit burns this long and smokes this long (model: state.fires)
const RUIN_FIRE_M = 8;                           // how wide such a fire is
const BURN_SIZE_M = { depot: 9, tank: 4, tor: 4.5, pantsir: 4.5, boat: 2.5 };
const PROP_LANDED = 1;

let hero = null;
const live = new Map();               // entity or shot id -> { group, kind, wreck, stamp, x, y, z }
const spare = new Map();              // kind -> groups waiting to be used again
let stamp = 0;
const pose3 = { rotor: 1, prop: 1, turretYaw: 0, turretPitch: 0, time: 0 };

export function initViews() {
  hero = makeModel('mi24');
  gfx.scene.add(hero);
}
export const heroModel = () => hero;

function take(kind, wreck) {
  const key = wreck ? kind + '#' : kind;
  const waiting = spare.get(key);
  if (waiting && waiting.length) {
    const group = waiting.pop();
    group.visible = true;
    return group;
  }
  const group = wreck ? wreckOf(makeModel(kind)) : makeModel(kind);
  gfx.scene.add(group);
  return group;
}
function giveBack(view) {
  view.group.visible = false;
  const key = view.wreck ? view.kind + '#' : view.kind;
  if (!spare.has(key)) spare.set(key, []);
  spare.get(key).push(view.group);
}
/** Makes one copy of each kind ahead of time and leaves it hidden, so that the first drone does not cost a hitch. */
export function warmViews(kinds) {
  for (const kind of kinds) {
    const view = { group: take(kind, false), kind, wreck: false };
    giveBack(view);
  }
}
export function clearViews() {
  for (const view of live.values()) giveBack(view);
  live.clear();
}

function viewOf(id, kind, wreck) {
  let view = live.get(id);
  if (view && (view.kind !== kind || view.wreck !== wreck)) {
    giveBack(view);
    view = null;
  }
  if (!view) {
    view = { group: take(kind, wreck), kind, wreck, stamp: 0, x: NaN, y: 0, z: 0 };
    live.set(id, view);
  }
  view.stamp = stamp;
  return view;
}

function drawHero(heli, dt, moving) {
  hero.position.set(heli.x, heli.y, heli.z);
  hero.rotation.set(heli.pitch, -heli.yaw, -heli.roll, 'YXZ');
  hero.visible = !(game.view === 'cockpit' && game.mode === 'flight' && heli.alive);
  pose3.rotor = heli.rotor;
  pose3.prop = 1;
  pose3.turretYaw = heli.turretYaw;
  pose3.turretPitch = heli.turretPitch;
  animateModel(hero, dt, pose3);
  // (the water's shader draws the mark, and weakens it with height itself)
  const pace = Math.abs(heli.speed);
  setWaterWash(heli.alive ? Math.max(0, heli.rotor - 0.4) / 0.6 * Math.min(1, Math.max(0, (WASH_FAST_MS - pace) / (WASH_FAST_MS - WASH_SLOW_MS))) : 0);
  if (!moving) return;
  const vx = Math.sin(heli.yaw) * heli.speed, vz = -Math.cos(heli.yaw) * heli.speed;
  if (!heli.alive) {
    if (heli.agl > 3) trailWreck(heli.x, heli.y, heli.z, vx, heli.vs, vz, dt);
    else burnAt(heli.x, heli.y - 1.5, heli.z, 7, dt);
  } else if (heli.hp < SMOKE_BELOW_HP) {
    damageSmoke(heli.x - vx * 0.02, heli.y + 0.8, heli.z - vz * 0.02, vx, heli.vs, vz, 1 - heli.hp / SMOKE_BELOW_HP, dt);
  }
  if (heli.alive && heli.agl < WASH_BELOW_AGL_M && heli.rotor > 0.6 && Math.abs(heli.speed) < 25) {
    rotorWash(heli.x, heli.y - heli.agl - 2, heli.z, heli.agl, game.map.isWater(heli.x, heli.z), 1 - heli.agl / WASH_BELOW_AGL_M, dt);
  }
}

function drawEntity(ent, dt, eye, moving) {
  const distance = Math.hypot(ent.x - eye.x, ent.z - eye.z);
  const range = ent.cls === 'air' ? DRAW_RANGE_M : GROUND_RANGE_M;
  if (distance > range) return;
  const falling = !ent.alive && ent.cls === 'air';
  const view = viewOf(ent.id, ent.kind, !ent.alive && !falling);
  const group = view.group;
  group.position.set(ent.x, ent.y, ent.z);
  group.rotation.set(ent.pitch, -ent.yaw, -ent.roll, 'YXZ');
  if (!view.wreck) {
    pose3.rotor = ent.alive ? 1 : 0.4;
    pose3.prop = ent.alive ? PROP_LANDED : 0;
    pose3.turretYaw = 0;
    pose3.turretPitch = 0;
    animateModel(group, dt, pose3);
  }
  if (moving && !ent.alive && distance < 7000) {
    if (falling && dt > 0 && view.x === view.x) {
      const down = ent.y - game.map.heightAt(ent.x, ent.z) < 2;
      if (down) burnAt(ent.x, ent.y, ent.z, 2.5, dt);
      else trailWreck(ent.x, ent.y, ent.z, (ent.x - view.x) / dt, (ent.y - view.y) / dt, (ent.z - view.z) / dt, dt);
    } else if (!falling) {
      burnAt(ent.x, ent.y + 0.5, ent.z, BURN_SIZE_M[ent.kind] || 3, dt);
    }
  }
  if (ent.kind === 'boat' && ent.alive && distance < WAKE_SEEN_M) boatWake(ent.x, game.map.heightAt(ent.x, ent.z), ent.z, ent.yaw, ent.speed || 0);
  view.x = ent.x;
  view.y = ent.y;
  view.z = ent.z;
}

/** The second helicopter: the player's own model again. */
function drawWing(wing, dt, eye) {
  if (Math.hypot(wing.x - eye.x, wing.z - eye.z) > DRAW_RANGE_M) return;
  const group = viewOf('wing', 'mi24', false).group;
  group.position.set(wing.x, wing.y, wing.z);
  group.rotation.set(wing.pitch, -wing.yaw, -wing.roll, 'YXZ');
  pose3.rotor = wing.rotor;
  pose3.prop = 1;
  pose3.turretYaw = wing.turretYaw;
  pose3.turretPitch = wing.turretPitch;
  animateModel(group, dt, pose3);
}

function drawShot(shot, dt) {
  const view = viewOf(shot.id, shot.kind, false);
  const flat = Math.hypot(shot.vx, shot.vz);
  view.group.position.set(shot.x, shot.y, shot.z);
  view.group.rotation.set(Math.atan2(shot.vy, flat), -Math.atan2(shot.vx, -shot.vz), 0, 'YXZ');
  animateModel(view.group, dt, pose3);
}

/** Every frame. dt is the simulated time that passed (0: standing still, nothing smokes). */
/** The buildings that burnt out a little while ago still burn, then smoke: the newest few within sight. */
function smokeRuins(pose, dt, eye) {
  const list = pose.ruins ? pose.ruins.list : null;
  if (!list) return;
  let lit = 0;
  for (let i = list.length - 1; i >= 0 && lit < RUIN_FIRES; i--) {
    const ruin = list[i], age = pose.t - ruin.t;
    if (age < 0 || age > RUIN_SMOKE_S || Math.hypot(ruin.x - eye.x, ruin.z - eye.z) > RUIN_SEEN_M) continue;
    lit++;
    smoulderAt(ruin.x, ruin.y + ruin.h, ruin.z, RUIN_FIRE_M, 1 - age / RUIN_SMOKE_S, age < RUIN_FLAMES_S, dt);
  }
}

const NO_BASES = [];                  // (the title's helicopter stands in no world)
/** A landmark burns where it was hit, then smokes for a long while. */
function smokeFires(pose, dt, eye) {
  const list = pose.fires;
  if (!list) return;
  let lit = 0;
  for (let i = list.length - 1; i >= 0 && lit < RUIN_FIRES; i--) {
    const fire = list[i], age = pose.t - fire.t;
    if (age < 0 || age > FIRE_SMOKE_S || Math.hypot(fire.x - eye.x, fire.z - eye.z) > RUIN_SEEN_M) continue;
    lit++;
    smoulderAt(fire.x, fire.y, fire.z, fire.size, 1 - 0.7 * age / FIRE_SMOKE_S, age < FIRE_FLAMES_S, dt);
  }
}

export function updateViews(pose, dt, time) {
  stamp++;
  pose3.time = time;
  const moving = dt > 0;
  drawHero(pose.heli, dt, moving);
  const eye = gfx.camera.position;
  if (moving) { smokeRuins(pose, dt, eye); smokeFires(pose, dt, eye); }
  for (const ent of pose.ents) drawEntity(ent, dt, eye, moving);
  if (pose.wing) drawWing(pose.wing, dt, eye);
  drawTanker(pose.heli, pose.tanker, game.map, eye, dt, time);
  drawBaseLife(pose.bases || NO_BASES, pose.t || 0, game.map, eye, dt, time);
  for (const shot of pose.shots) drawShot(shot, dt);
  if (moving) trailShots(pose.shots, dt);
  for (const [id, view] of live) {
    if (view.stamp === stamp) continue;
    giveBack(view);
    live.delete(id);
  }
}

export function paintKillMarks() {
  if (hero && game.career) setKillMarks(hero, Math.min(20, totalKills(game.career)));
}
