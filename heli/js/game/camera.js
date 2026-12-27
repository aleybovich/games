// The cameras: the chase view behind the helicopter, the view from the front seat, the replay camera that keeps
// both the helicopter and whatever was hunting it in the picture, and the slow orbit behind the title.
import { THREE } from '../engine/three.js';
import { gfx, baseFov } from '../engine/gfx.js';
import { awaitsFuel } from '../model/tanker.js';
import { newAct, tankerAct } from '../model/tanker-act.js';
import { clamp, lerp, angleDelta, smoothstep } from '../model/rng.js';
import { CHASE, chaseHeliShare, chaseLookDown } from '../model/framing.js';
import { clearLook, isTurned, lookedAside, raisedEye, stepLook } from '../model/look.js';
import { game } from './state.js';
import { on } from './bus.js';

const CHASE_BACK_M = CHASE.BACK_M, CHASE_UP_M = CHASE.UP_M;       // model/framing.js: the flight screen is laid out round them
const CHASE_LOOK_AHEAD_M = 60;
const CHASE_TURN_PER_S = 3.4;         // how fast the camera swings round behind a turning helicopter
const CHASE_PITCH_SHARE = 0.35;       // how much of the helicopter's own pitch the view takes on
// The eye rides up as the nose goes down and down as it comes up, but hardly down at all: the nose comes up to brake
// for a landing, and a lower eye would hide the pad behind the helicopter just then. Slow and low (or let down by
// the landing aid) the eye is higher instead, so that the pad and the ground under the nose are in view.
const NOSE_UP_SINK_RAD = 0.03;
const APPROACH_UP_M = 2, APPROACH_BELOW_MS = 30, APPROACH_FULL_MS = 15, APPROACH_BELOW_AGL_M = 60, APPROACH_FULL_AGL_M = 30;
const SPEED_PULLBACK_M = 7;           // further back at full speed
const SPEED_FOV_DEG = 7;
const TOP_SPEED_MS = 89;
const SEAT_UP_M = 1.05, SEAT_FORWARD_M = 6.4;    // the gunner's place, ahead of everything that could block the view
const GROUND_CLEAR_M = 2.2;
const REPLAY_BACK_M = 34, REPLAY_UP_M = 9;
const REPLAY_TURN_PER_S = 1.6;
const THREAT_NEAR_M = 6000;
const SHAKE_FADE_PER_S = 1.7;
const VISIT_TURN_PER_S = 1.5, VISIT_NEAR_M = 30, VISIT_FAR_M = 75, VISIT_CLOSER = 0.85, VISIT_ROUND = 0.88;     // see visited()
const ENEMY_SHOTS = { samRadar: true, samIr: true, r60ru: true };

const view = { yaw: 0, pitch: 0, back: CHASE_BACK_M, rise: 0, sideX: 0, sideZ: 0, ready: false, shake: 0, replayYaw: 0, orbit: 0 };
// how far down the screen the flight screen keeps the helicopter's place (a share of its height): the layout says,
// each time it is worked out; until it has, the lowest place there is
let heliShare = 0;
on('layout', layout => { heliShare = layout.heliShare; });
on('paused', () => clearLook(game.look));           // the menu and the map pause too: the flight goes on with the normal view
const eye = new THREE.Vector3(), look = new THREE.Vector3();
const head = new THREE.Quaternion(), headAngles = new THREE.Euler();

/** Forgets where the camera was, and that the player looked around: the next frame starts right behind the helicopter. */
export function resetCamera() {
  clearLook(game.look);
  view.ready = false;
  view.shake = 0;
}
export function shakeCamera(amount) {
  view.shake = Math.min(1.4, Math.max(view.shake, amount));
}

function keepOffGround(point) {
  const floor = game.map.heightAt(point.x, point.z) + GROUND_CLEAR_M;
  if (point.y < floor) point.y = floor;
}
function setFov(target, dt) {
  const { camera } = gfx;
  const next = dt > 0 ? lerp(camera.fov, target, Math.min(1, dt * 3)) : target;
  if (Math.abs(next - camera.fov) < 0.01) return;
  camera.fov = next;
  camera.updateProjectionMatrix();
}
function applyShake(dt, time) {
  if (view.shake <= 0) return;
  view.shake = Math.max(0, view.shake - dt * SHAKE_FADE_PER_S);
  const a = view.shake * view.shake;
  gfx.camera.rotateX(Math.sin(time * 71) * 0.022 * a);
  gfx.camera.rotateY(Math.sin(time * 57 + 1) * 0.018 * a);
  gfx.camera.rotateZ(Math.sin(time * 49 + 2) * 0.026 * a);
}

/** How much of a landing approach this is, 0 to 1: slow and low over the ground, or on the way down with the landing aid. */
function approachShare(heli) {
  if (heli.landed || !heli.alive) return 0;
  if (heli.landing) return 1;
  const slow = clamp((APPROACH_BELOW_MS - Math.abs(heli.speed)) / (APPROACH_BELOW_MS - APPROACH_FULL_MS), 0, 1);
  const low = clamp((APPROACH_BELOW_AGL_M - heli.agl) / (APPROACH_BELOW_AGL_M - APPROACH_FULL_AGL_M), 0, 1);
  return slow * low;
}

/**
 * While a fuel truck looks after the helicopter in a field (model/tanker.js) the chase view turns to it: first past
 * the helicopter to where the truck comes from, then from behind the truck across the driver's way, both in the
 * picture. Fills `visit` with the yaw to have, the place to look at beside the helicopter and how much nearer to be.
 */
const visit = { on: false, yaw: 0, x: 0, z: 0, near: 0 }, visitAct = newAct();
function visited(heli, tanker) {
  visit.on = Boolean(tanker && heli.alive && heli.landed && awaitsFuel({ heli, tanker }));
  visit.x = visit.z = visit.near = 0;
  visit.yaw = heli.yaw;
  if (!visit.on) return;
  const { truck } = tankerAct(tanker, game.map, visitAct), dx = truck.x - heli.x, dz = truck.z - heli.z;
  visit.near = 1 - smoothstep(VISIT_NEAR_M, VISIT_FAR_M, Math.hypot(dx, dz));
  const to = Math.atan2(dx, -dz);
  visit.yaw = to + angleDelta(to, Math.PI - tanker.plan.turn) * VISIT_ROUND * visit.near;
  visit.x = (tanker.plan.x - heli.x) * 0.5 * visit.near;
  visit.z = (tanker.plan.z - heli.z) * 0.5 * visit.near;
}
function chase(heli, dt, tanker) {
  const fresh = !view.ready;           // no easing in from wherever another camera left off: the helicopter fills its place at once
  const rise = APPROACH_UP_M * approachShare(heli);
  visited(heli, tanker);
  if (fresh) {
    view.yaw = visit.yaw;
    view.sideX = visit.x;
    view.sideZ = visit.z;
    view.pitch = 0;
    view.back = CHASE_BACK_M * (1 - (1 - VISIT_CLOSER) * visit.near);
    view.rise = rise;
    view.ready = true;
  }
  const ease = 1 - Math.exp(-dt * CHASE_TURN_PER_S);
  const easeVisit = 1 - Math.exp(-dt * VISIT_TURN_PER_S);
  view.yaw += angleDelta(view.yaw, visit.yaw) * (visit.on ? easeVisit : ease);
  view.sideX += (visit.x - view.sideX) * easeVisit;
  view.sideZ += (visit.z - view.sideZ) * easeVisit;
  view.pitch += (heli.pitch * CHASE_PITCH_SHARE - view.pitch) * ease;
  const speedShare = clamp(Math.abs(heli.speed) / TOP_SPEED_MS, 0, 1);
  view.back += (CHASE_BACK_M * (1 - (1 - VISIT_CLOSER) * visit.near) + SPEED_PULLBACK_M * speedShare - view.back) * (visit.on ? easeVisit : ease);
  view.rise += (rise - view.rise) * (1 - Math.exp(-dt));          // slowly: the picture must not bob as the speed comes and goes
  let back = view.back, up = CHASE_UP_M + view.rise - Math.min(view.pitch, NOSE_UP_SINK_RAD) * view.back;
  // looking around: the eye swings round the helicopter from where it would be, at the same distance
  const turned = isTurned(game.look), yaw = view.yaw + game.look.yaw;
  if (turned) ({ back, up } = raisedEye(back, up, game.look.pitch));
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  eye.set(heli.x + view.sideX - fx * back, heli.y + up, heli.z + view.sideZ - fz * back);
  keepOffGround(eye);
  setFov(baseFov() + SPEED_FOV_DEG * speedShare, fresh ? 0 : dt);
  // the view is aimed so that the helicopter stands where the flight screen keeps a place clear for it, whatever
  // the field of view and however far back the camera is: the horizon moves, the helicopter does not (nor while the player looks round it)
  const drop = Math.atan2(eye.y - heli.y, back);
  const down = chaseLookDown(drop, gfx.camera.fov, heliShare || chaseHeliShare(innerWidth, innerHeight));
  const flat = Math.cos(down) * CHASE_LOOK_AHEAD_M;
  look.set(eye.x + fx * flat, eye.y - Math.sin(down) * CHASE_LOOK_AHEAD_M, eye.z + fz * flat);
  gfx.camera.position.copy(eye);
  gfx.camera.up.set(0, 1, 0);
  gfx.camera.lookAt(look);
  gfx.camera.rotateZ(-heli.roll * 0.12 * (turned ? 1 - lookedAside(game.look) : 1));    // the horizon leans a little with the turn, seen from behind
}

function seat(heli, dt) {
  view.ready = false;
  const { camera } = gfx;
  camera.rotation.set(heli.pitch, -heli.yaw, -heli.roll, 'YXZ');
  eye.set(0, SEAT_UP_M, -SEAT_FORWARD_M).applyQuaternion(camera.quaternion);
  camera.position.set(heli.x + eye.x, heli.y + eye.y, heli.z + eye.z);
  if (isTurned(game.look)) camera.quaternion.multiply(head.setFromEuler(headAngles.set(game.look.pitch, -game.look.yaw, 0, 'YXZ')));
  setFov(baseFov() + 4, dt);
}

/** The bearing from the helicopter to the nearest thing that is after it, or null. */
function threatYaw(pose) {
  const heli = pose.heli;
  let best = THREAT_NEAR_M, found = null;
  for (const shot of pose.shots) {
    if (!ENEMY_SHOTS[shot.kind]) continue;
    const distance = Math.hypot(shot.x - heli.x, shot.y - heli.y, shot.z - heli.z) * 0.25;    // a missile matters more than who fired it
    if (distance < best) { best = distance; found = shot; }
  }
  for (const ent of pose.ents) {
    if (!ent.alive || ent.side !== 'ru') continue;
    const distance = Math.hypot(ent.x - heli.x, ent.y - heli.y, ent.z - heli.z);
    if (distance < best) { best = distance; found = ent; }
  }
  return found ? Math.atan2(found.x - heli.x, -(found.z - heli.z)) : null;
}
function replay(pose, dt) {
  const heli = pose.heli;
  const threat = threatYaw(pose);
  const want = threat === null ? heli.yaw + 0.5 : threat + 0.22;     // a little to the side, so the helicopter does not hide the threat
  if (!view.ready) { view.replayYaw = want; view.ready = true; }
  view.replayYaw += angleDelta(view.replayYaw, want) * (1 - Math.exp(-dt * REPLAY_TURN_PER_S));
  const fx = Math.sin(view.replayYaw), fz = -Math.cos(view.replayYaw);
  eye.set(heli.x - fx * REPLAY_BACK_M, heli.y + REPLAY_UP_M, heli.z - fz * REPLAY_BACK_M);
  keepOffGround(eye);
  look.set(heli.x + fx * 30, heli.y + 1, heli.z + fz * 30);
  gfx.camera.position.copy(eye);
  gfx.camera.up.set(0, 1, 0);
  gfx.camera.lookAt(look);
  setFov(baseFov(), dt);
}
function title(heli, dt) {
  view.orbit += dt * 0.045;
  const angle = heli.yaw + 2.45 + Math.sin(view.orbit) * 0.5;
  const back = 27;
  eye.set(heli.x + Math.sin(angle) * back, heli.y + 1.5 + Math.sin(view.orbit * 0.7) * 2.5, heli.z - Math.cos(angle) * back);
  keepOffGround(eye);
  gfx.camera.position.copy(eye);
  gfx.camera.up.set(0, 1, 0);
  // the helicopter stands to the right of the title's words (in the middle of an upright screen)
  const aside = innerWidth > innerHeight ? 8 : 0;
  look.set(heli.x + Math.cos(angle) * aside, heli.y + 0.5, heli.z + Math.sin(angle) * aside);
  gfx.camera.lookAt(look);
  setFov(46, 0);
  view.ready = false;
}

/** Places the camera for this frame. `pose` is the simulation state, or a replay's pose: anything with heli, ents, shots. */
export function updateCamera(pose, dt, time) {
  if (game.mode === 'flight' && pose.heli.alive) stepLook(game.look, dt);
  else clearLook(game.look);                    // only a pilot looks around: not in the replay, not once the helicopter is lost
  if (game.mode === 'replay') replay(pose, dt);
  else if (game.mode === 'title' || game.mode === 'briefing') title(pose.heli, dt);
  else if (game.view === 'cockpit' && pose.heli.alive) seat(pose.heli, dt);
  else chase(pose.heli, dt, pose.tanker);
  if (game.mode === 'flight') applyShake(dt, time);
  gfx.camera.updateMatrixWorld();
}
