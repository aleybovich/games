// The player's ship in flight: controls to motion, weapons heat, shields, hazards, targeting, cruise, the
// docking computer, and what happens when the hull gives out.
import { THREE, v1, v2, v3, q2, forwardOf } from '../engine/three.js';
import { gfx } from '../engine/gfx.js';
import { updateEngines } from '../engine/ships.js';
import { explode, sparks, shieldHit } from '../engine/fx.js';
import { approach, clamp } from '../model/rng.js';
import { FUEL_TANK_LY, RANKS, rankOf } from '../model/equipment.js';
import { cruiseSpeed, massLockReason, HOSTILE_LOCK_RANGE, MASS_LOCK_RANGE, cabinHeat, HEAT_DAMAGE_FROM, SCOOP_RANGE, BOOST_FACTOR, boostTank, mouseSteer, moveCrosshair, LOCKED_STEER, POINTER_STEER, steerAssist, HELP_RANGE, HELP_CONE } from '../model/flight-model.js';
import { stationContact, autoDockGoal, AUTODOCK_RANGE, MAX_DOCK_SPEED, portGuidance } from '../model/station-model.js';
import { difficultyOf, shieldRegen } from '../model/balance.js';
import { isHostile } from '../model/ships.js';
import { game, stats, mouseAiming, aimHeld } from './state.js';
import { msg, flash, emit } from './bus.js';
import { audio } from './audio.js';
import { nearestMassDistance } from './world.js';
import { playerFire, updateCans, leadPoint, PLAYER_BOLT_SPEED } from './weapons.js';
import { dock } from './travel.js';

const TARGET_RANGE = 12000;
const SENSOR_RANGE = 15000;
const CRASH_ALTITUDE = 40;
const LOW_ALTITUDE = 2500;
const STEER_RATES = { gentle: 0.72, normal: 1, quick: 1.3 };   // the Steering setting scales every turn rate
const FUEL_SCOOP_RATE = 0.35;   // light-years per second

/* ---------- state questions ---------- */

export function hostileNear(range) {
  const position = game.player.obj.position;
  for (const ship of game.npcs) if (ship.alive && ship.target === 'player' && ship.pos.distanceTo(position) < range) return true;
  for (const missile of game.missiles) if (missile.target === 'player') return true;
  return false;
}
/** Why cruise is unavailable right now: 'hostiles', 'mass' or null. */
export function massLock() {
  return massLockReason(nearestMassDistance(game.player.obj.position), hostileNear(HOSTILE_LOCK_RANGE));
}

/* ---------- commands ---------- */

export function toggleCruise() {
  if (game.mode !== 'flight' || game.hyper) return;
  if (game.cruise) { game.cruise = false; msg('Cruise disengaged'); return; }
  if (game.world.deep) { msg('No gravity well to ride out here', 'warn'); return; }
  const lock = massLock();
  if (lock) { msg(lock === 'hostiles' ? 'Mass locked: hostiles nearby' : 'Mass locked: too close to a large body', 'warn'); return; }
  game.cruise = true; game.autopilot = false;
  msg('Cruise engaged. Speed scales with distance to the nearest body.');
  audio.tone(120, 600, 0.6, 'sine', 0.07);
}

export function toggleDock() {
  if (game.mode !== 'flight') return;
  if (game.autopilot) { game.autopilot = false; msg('Docking computer off'); return; }
  const station = game.world.station;
  if (!station) return;
  if (game.player.obj.position.distanceTo(station.pos) > AUTODOCK_RANGE) { msg('Get within 14 km of the station first (cruise with J)', 'warn'); return; }
  game.autopilot = true; game.cruise = false;
  msg('Docking computer engaged. Hands off the stick.');
  audio.beep();
}

/* ---------- the crosshair ---------- */
// With the mouse captured the crosshair is a direction held in space. It is kept in the ship's own frame, so each
// step it is carried against the ship's turn, then moved by the mouse. The ship steers to put its nose on it.
const aimWorld = new THREE.Vector3(), shipInverse = new THREE.Quaternion();
const lookingBack = () => game.player.view === 'rear';
/** Puts the crosshair back on the nose (the tail, when looking behind). */
export function centreAim() { game.player.aim.set(0, 0, lookingBack() ? 1 : -1); game.input.dx = game.input.dy = 0; }
/** The crosshair's offset from the middle of the view, as tangents: x to the right, y up. */
function aimOffset() {
  const { player, input } = game;
  if (!aimHeld()) { const scale = Math.tan(gfx.camera.fov * Math.PI / 360); return { x: input.px * scale, y: -input.py * scale }; }
  const back = lookingBack(), aim = player.aim;
  const depth = Math.max(0.2, back ? aim.z : -aim.z);
  return { x: (back ? -aim.x : aim.x) / depth, y: aim.y / depth };
}
function moveAim() {
  const { player, input } = game;
  const at = aimOffset(), back = lookingBack();
  const moved = moveCrosshair(at.x, at.y, input.dx, game.settings.invert ? -input.dy : input.dy, innerHeight, gfx.camera.fov * Math.PI / 180);
  input.dx = input.dy = 0;
  player.aim.set(back ? -moved.x : moved.x, moved.y, back ? 1 : -1).normalize();
}

const VIEWS = ['cockpit', 'chase'];
export function setView(view) {
  const player = game.player;
  player.view = view;
  centreAim();
  if (player.model) player.model.visible = view === 'chase';
  emit('view', view);
}
export function cycleView() {
  const current = VIEWS.indexOf(game.player.view);
  setView(VIEWS[(current + 1) % VIEWS.length]);
}
export function toggleRearView() {
  setView(game.player.view === 'rear' ? 'cockpit' : 'rear');
  if (game.player.view === 'rear' && !game.S.up.aft) msg('Rear view. No aft laser fitted.');
}

/* ---------- targeting ---------- */

function bestTarget(hostileOnly) {
  const origin = game.player.obj;
  const facing = forwardOf(origin.quaternion, v2);
  if (game.player.view === 'rear') facing.negate();
  let best = null, bestScore = 1e9;
  for (const ship of game.npcs) {
    if (!ship.alive) continue;
    if (hostileOnly && !isHostile(ship)) continue;
    const to = v1.subVectors(ship.pos, origin.position);
    const distance = to.length();
    if (distance > TARGET_RANGE) continue;
    const score = to.normalize().angleTo(facing) + distance / TARGET_RANGE * 0.8;
    if (score < bestScore) { bestScore = score; best = ship; }
  }
  return best;
}

export function cycleTarget() {
  const origin = game.player.obj.position;
  const player = game.player;
  const list = game.npcs.filter(ship => ship.alive && ship.pos.distanceTo(origin) < SENSOR_RANGE)
    .sort((a, b) => (isHostile(b) - isHostile(a)) || (a.pos.distanceTo(origin) - b.pos.distanceTo(origin)));
  if (!list.length) { player.target = null; msg('No ships in sensor range'); return; }
  const next = list[(list.indexOf(player.target) + 1) % list.length];
  if (player.target) player.target.manual = false;
  next.manual = true;
  player.target = next;
  player.targetTimer = 3;
  audio.beep();
  const km = next.pos.distanceTo(origin);
  msg(`Target: ${next.name} · ${km >= 1000 ? (km / 1000).toFixed(1) + ' km' : Math.round(km) + ' m'}`, isHostile(next) ? 'bad' : '');
}

function autoTarget(dt) {
  const player = game.player;
  player.targetTimer -= dt;
  if (player.targetTimer > 0) return;
  player.targetTimer = 0.4;
  const t = player.target;
  const stale = !t || !t.alive || t.pos.distanceTo(player.obj.position) > TARGET_RANGE || (!isHostile(t) && !t.manual);
  if (!stale) return;
  const best = bestTarget(true);
  if (best) player.target = best; else if (t && !t.alive) player.target = null;
}

/* ---------- damage ---------- */

/** `fromPos`: where the hit came from, so the shield flares on that side. */
export function hurtPlayer(amount, fromPos) {
  if (game.mode !== 'flight') return;
  const { player, S } = game;
  amount *= difficultyOf(game.settings).hurt;
  player.lastHit = 0;
  if (S.shield > 0) {
    const soaked = Math.min(S.shield, amount);
    S.shield -= soaked; amount -= soaked;
    flash('radial-gradient(ellipse at center,rgba(80,200,255,0) 40%,rgba(80,200,255,.22) 100%)', 1);
    if (player.view === 'chase' && fromPos) shieldHit(player.obj, 30, fromPos);
    if (amount <= 0) audio.shieldHit();
  }
  if (amount > 0) {
    S.hull -= amount;
    flash('radial-gradient(ellipse at center,rgba(255,60,80,0) 30%,rgba(255,60,80,.5) 100%)', 1);
    player.shake = Math.max(player.shake, 0.6);
    audio.hit();
  }
  if (S.hull <= 0) { S.hull = 0; die('Hull breach. Your Kestrel came apart.'); }
}

export function die(reason) {
  if (game.mode === 'dead') return;
  const { player, S } = game;
  game.mode = 'dead';
  game.cruise = false; game.autopilot = false; game.hyper = null;
  if (player.model) player.model.visible = false;
  const where = player.obj.position.clone().addScaledVector(forwardOf(player.obj.quaternion, v1), 40);
  explode(where, 2.2);
  audio.boom(2, 0);
  emit('hud', false);
  emit('tunnel', false);
  const ejected = !!S.up.pod && !game.world.deep;
  emit('dead', { reason, ejected, rank: RANKS[rankOf(S.kills)][1], kills: S.kills, earned: S.earned });
}

/** A collision: bounce back to where you were, lose speed, take damage. */
export function bump(text, damage) {
  const player = game.player;
  const hit = damage == null ? Math.max(8, player.speed * 0.12) : damage;
  player.obj.position.copy(player.prev);
  player.speed = -Math.min(80, player.speed * 0.3);
  player.throttle = 0;
  game.autopilot = false; game.cruise = false;
  msg(text, 'bad');
  hurtPlayer(hit / difficultyOf(game.settings).hurt);   // rocks and walls hit as hard on every difficulty
  player.grace = 0.6;
}

/* ---------- the frame ---------- */

function readControls(dt) {
  const { player, input, settings } = game;
  const keys = input.keys;
  const invert = settings.invert ? -1 : 1;
  let pitch = 0, yaw = 0, roll = 0;
  if (keys.ArrowUp) pitch += invert;
  if (keys.ArrowDown) pitch -= invert;
  if (keys.ArrowLeft || keys.KeyA) roll -= 1;
  if (keys.ArrowRight || keys.KeyD) roll += 1;
  if (keys.KeyQ) yaw -= 1;
  if (keys.KeyZ) yaw += 1;
  if (mouseAiming()) {
    const at = aimOffset();
    const turn = mouseSteer(at.x, at.y, aimHeld() ? LOCKED_STEER : POINTER_STEER);
    yaw += turn.x;
    pitch += turn.y;   // the crosshair is a place to go to, not a stick: "invert" flips the mouse itself instead (moveAim)
  }
  if (input.stick) {
    pitch += -input.sy * invert;
    if (settings.stickRoll) roll += input.sx; else { yaw += input.sx; roll += input.sx * 0.35; }
  }
  if (player.view === 'rear') pitch = -pitch;   // looking back, the controls still steer what you see: the tail rises as the nose drops
  if (keys.KeyW) player.throttle = clamp(player.throttle + dt * 0.8, 0, 1);
  if (keys.KeyS) player.throttle = clamp(player.throttle - dt * 0.8, 0, 1);
  return { pitch, yaw, roll, boost: !!(keys.ShiftLeft || keys.ShiftRight || input.boost) };
}

/**
 * Aim help for thumbs: while the stick or the Fire button is held and a hostile target is near the nose, the
 * target's lead point as angles off the nose ({ yaw, pitch }, radians), or null when there is no help to give.
 */
function helpTarget() {
  const { player, input, settings } = game;
  if (settings.aimHelp === false || !(input.stick || input.fire)) return null;
  if (game.autopilot || game.cruise || game.hyper || player.view === 'rear') return null;
  const target = player.target;
  if (!target || !target.alive || !isHostile(target)) return null;
  const origin = player.obj.position;
  if (target.pos.distanceTo(origin) > HELP_RANGE) return null;
  leadPoint(origin, PLAYER_BOLT_SPEED, target.pos, target.vel, v1).sub(origin).applyQuaternion(q2.copy(player.obj.quaternion).invert());
  return { yaw: Math.atan2(v1.x, -v1.z), pitch: Math.atan2(v1.y, Math.hypot(v1.x, v1.z)) };
}

function autoDockControls(station) {
  const player = game.player;
  const local = v1.copy(player.obj.position).sub(station.pos).applyQuaternion(station.qInv);
  const goal = autoDockGoal(local);
  const world = v3.set(goal.x, goal.y, goal.z).applyQuaternion(station.q).add(station.pos);
  const toGoal = world.sub(player.obj.position).applyQuaternion(q2.copy(player.obj.quaternion).invert());
  return { pitch: clamp(Math.atan2(toGoal.y, -toGoal.z) * 2.4, -1, 1), yaw: clamp(Math.atan2(toGoal.x, -toGoal.z) * 2.4, -1, 1), speed: goal.speed };
}

function checkHazards(dt, facing) {
  const { player, S, world } = game;
  const ship = player.obj;
  if (world.planet) {
    const altitude = ship.position.length() - world.planet.R;
    if (altitude < CRASH_ALTITUDE) { S.hull = 0; die('You flew into the planet.'); return false; }
    player.lowAltitude = altitude < LOW_ALTITUDE;
  }
  for (const moon of world.moons) {
    if (ship.position.distanceTo(moon.pos) < moon.R + CRASH_ALTITUDE) { S.hull = 0; die('You flew into a moon.'); return false; }
  }
  if (world.sun) {
    const toSurface = ship.position.distanceTo(world.sun.pos) - world.sun.R;
    player.temp = cabinHeat(toSurface, world.sun.R);
    if (player.temp > HEAT_DAMAGE_FROM) {
      player.heatDamage += (player.temp - HEAT_DAMAGE_FROM) * 40 * dt;
      if (player.heatDamage > 3) { hurtPlayer(player.heatDamage); player.heatDamage = 0; }
    }
    if (S.up.scoop && toSurface < world.sun.R * SCOOP_RANGE && S.fuel < FUEL_TANK_LY) {
      S.fuel = Math.min(FUEL_TANK_LY, S.fuel + FUEL_SCOOP_RATE * dt);
      if (Math.random() < dt * 2) sparks(ship.position.clone().addScaledVector(facing, 30), 0xffc060, 3);
    }
  } else player.temp = 0;
  if (world.belt && player.grace <= 0) {
    for (const rock of world.belt.rocks) {
      if (rock.alive && ship.position.distanceToSquared(rock.pos) < (rock.r * 0.92 + 9) ** 2) { bump('Collision with an asteroid!'); break; }
    }
  }
  return game.mode === 'flight';
}

/** The guidance beam's hold on the ship right now, or null. */
function guidanceNow() {
  const { player, world } = game;
  const station = world.station;
  if (!station || player.grace > 0) return null;
  const local = v1.copy(player.obj.position).sub(station.pos).applyQuaternion(station.qInv);
  return portGuidance(local, forwardOf(player.obj.quaternion, v2).dot(station.axis));
}

function checkStation(facing) {
  const { player, world } = game;
  const station = world.station;
  if (!station || player.grace > 0) return;
  const local = v1.copy(player.obj.position).sub(station.pos).applyQuaternion(station.qInv);
  const contact = stationContact(local, player.speed, facing.dot(station.axis), game.cruise, station.kind);
  if (contact === 'dock') dock();
  else if (contact === 'fast') bump(`Too fast for the port. Keep it under ${MAX_DOCK_SPEED} m/s.`);
  else if (contact === 'misaligned') bump('Line up with the port before entering.');
  else if (contact === 'hull') bump('Collision with the station hull!');
  else if (contact === 'ring') bump('Collision with the habitat ring!');
}

export function updatePlayer(dt) {
  const { player, S, input } = game;
  const ship = player.obj;
  const st = stats();
  player.cd -= dt; player.missileCd -= dt; player.ecmCd -= dt; player.lastHit += dt; player.grace -= dt;
  player.hitMarker = Math.max(0, player.hitMarker - dt);
  player.kick = Math.max(0, player.kick - dt * 6);

  const controls = readControls(dt);
  if (game.autopilot && (Math.abs(controls.pitch) > 0.3 || Math.abs(controls.roll) > 0.3 || Math.abs(controls.yaw) > 0.3)) { game.autopilot = false; msg('Docking computer off: manual control'); }
  let targetSpeed = player.throttle * st.maxSpeed;
  if (game.autopilot && game.world.station) {
    const auto = autoDockControls(game.world.station);
    controls.pitch = auto.pitch; controls.yaw = auto.yaw; controls.roll = 0; controls.boost = false;
    targetSpeed = Math.min(auto.speed, st.maxSpeed);
    player.throttle = targetSpeed / st.maxSpeed;
  }
  // the station's guidance beam eases an arriving ship onto the port's axis and holds its speed down
  const guide = game.cruise ? null : guidanceNow();
  game.guided = !!guide;
  if (guide) {
    targetSpeed = Math.min(targetSpeed, guide.speedLimit);
    controls.boost = false;
    const station = game.world.station;
    const along = v3.copy(ship.position).sub(station.pos).dot(station.axis);
    const toAxis = v3.copy(station.pos).addScaledVector(station.axis, along).sub(ship.position);
    const off = toAxis.length();
    if (off > 0.01) ship.position.addScaledVector(toAxis, Math.min(1, guide.pull * dt / off));
  }
  // afterburner: a burst of speed from a tank that refills when you let go
  const wantBoost = controls.boost && !game.cruise && player.boost > 0.02 && (player.boosting || player.boost > 0.2);
  if (wantBoost && !player.boosting) audio.boost();
  player.boosting = wantBoost;
  player.boost = boostTank(player.boost, wantBoost, dt, st.boost);
  if (wantBoost) targetSpeed = st.maxSpeed * BOOST_FACTOR;

  const aimAt = helpTarget();
  player.helped = !!aimAt && Math.hypot(aimAt.yaw, aimAt.pitch) < HELP_CONE;
  if (aimAt) {
    const turn = steerAssist(aimAt.yaw, aimAt.pitch, clamp(controls.yaw, -1, 1), clamp(controls.pitch, -1, 1));
    controls.yaw = turn.x; controls.pitch = turn.y;
  }
  // slower ships turn tighter
  const agility = 1 + (1 - clamp(Math.abs(player.speed) / st.maxSpeed, 0, 1)) * 0.5;
  const steer = game.autopilot ? 1 : STEER_RATES[game.settings.steer] || 1;
  const pitchRate = 1.45 * st.turn * agility * steer, yawRate = (game.autopilot ? 1.4 : 1.2 * agility * steer) * st.turn, rollRate = 2.4 * st.turn * steer;
  // the ship answers the controls quickly and stops turning when they are let go: no long drift to fight
  const held = aimHeld() && !game.autopilot;
  const answer = 1 - Math.exp(-dt * (held ? 14 : 10));
  player.rot.x += (clamp(controls.pitch, -1, 1) * pitchRate - player.rot.x) * answer;
  player.rot.y += (clamp(controls.yaw, -1, 1) * yawRate - player.rot.y) * answer;
  player.rot.z += (clamp(controls.roll, -1, 1) * rollRate - player.rot.z) * answer;
  if (held) aimWorld.copy(player.aim).applyQuaternion(ship.quaternion);
  ship.rotateX(player.rot.x * dt); ship.rotateY(-player.rot.y * dt); ship.rotateZ(-player.rot.z * dt);
  // the crosshair stays on its spot in space as the ship turns under it, then goes where the mouse sends it
  if (held) { player.aim.copy(aimWorld).applyQuaternion(shipInverse.copy(ship.quaternion).invert()); moveAim(); }
  else centreAim();

  if (game.cruise) {
    const toMass = nearestMassDistance(ship.position);
    if (toMass < MASS_LOCK_RANGE || hostileNear(HOSTILE_LOCK_RANGE)) { game.cruise = false; msg('Cruise dropped: mass lock', 'warn'); }
    else player.speed = approach(player.speed, cruiseSpeed(toMass), dt * Math.max(2000, player.speed * 1.5));
  }
  if (!game.cruise) {
    const braking = player.speed > Math.max(targetSpeed, st.maxSpeed) * 1.05;
    player.speed = approach(player.speed, targetSpeed, dt * (braking ? Math.max(900, player.speed * 2) : wantBoost ? 520 : 260));
  }
  player.prev.copy(ship.position);
  const facing = forwardOf(ship.quaternion, new THREE.Vector3());
  ship.position.addScaledVector(facing, player.speed * dt);

  if ((input.fire || input.keys.Space || input.mouseFire) && !game.hyper) playerFire();
  player.heat = Math.max(0, player.heat - st.cool * dt);
  if (player.over && player.heat < 35) player.over = false;
  S.shield = Math.min(st.maxShield, S.shield + shieldRegen(st.regen, player.lastHit, dt));

  autoTarget(dt);
  if (!checkHazards(dt, facing)) return;
  checkStation(facing);
  if (game.mode !== 'flight') return;
  updateCans(dt, true);
  if (player.engines) updateEngines(player.engines, 0.2 + player.throttle * 0.8 + (game.cruise ? 0.7 : 0) + (player.boosting ? 0.9 : 0), game.time);
}
