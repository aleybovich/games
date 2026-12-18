// The frame: advance the simulation, move the camera, draw.
import { THREE, v1, v2, v3, v4, forwardOf } from '../engine/three.js';
import { gfx, renderFrame, baseFov } from '../engine/gfx.js';
import { updateStars } from '../engine/backdrop.js';
import { updateParticles } from '../engine/particles.js';
import { updateFx, updateDust, updateTunnel, showTunnel } from '../engine/fx.js';
import { updateFlare } from '../engine/sun.js';
import { clamp, lerp } from '../model/rng.js';
import { game, stats, inTunnel } from './state.js';
import { on } from './bus.js';
import { audio } from './audio.js';
import { updateWorld } from './world.js';
import { updateNPC, spawnManager, updateBeacons } from './npc.js';
import { updateBolts, updateMissiles, updateCans } from './weapons.js';
import { updatePlayer } from './player.js';
import { updateHyper } from './travel.js';

const MAX_STEP = 0.05;
let orbitAngle = 0;
let chaseReady = false;
const rearTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
let drawHud = () => {};
let afterFrame = () => {};

/** The screens hand in their per-frame work: the HUD painter and anything that polls (context buttons). */
export function setFrameHooks(hud, after) { drawHud = hud; afterFrame = after; }

on('tunnel', showTunnel);

/** A slow orbit of the station for the title screen and the docked screens. */
function orbitCamera(dt, far) {
  orbitAngle += dt * 0.05;
  const station = game.world.station;
  if (!station) return;
  const { camera } = gfx;
  const across = v1.crossVectors(station.axis, v4.set(0, 1, 0)).normalize();
  const over = v2.crossVectors(station.axis, across).normalize();
  const distance = far ? 3600 : 1500;
  camera.position.copy(station.pos).addScaledVector(station.axis, distance * (far ? 0.9 : 0.75))
    .addScaledVector(across, Math.cos(orbitAngle) * distance * 0.7).addScaledVector(over, Math.sin(orbitAngle) * distance * 0.4 + distance * 0.15);
  camera.up.copy(over);
  camera.lookAt(v3.copy(station.pos).addScaledVector(station.axis, far ? -2200 : -200));
  if (camera.fov !== baseFov()) { camera.fov = baseFov(); camera.updateProjectionMatrix(); }
}

function flightCamera(dt) {
  const { camera } = gfx;
  const player = game.player;
  const ship = player.obj;
  if (player.view === 'chase') {
    const want = v1.set(0, 10, 52).applyQuaternion(ship.quaternion).add(ship.position);
    if (!chaseReady) { camera.position.copy(want); camera.quaternion.copy(ship.quaternion); chaseReady = true; }
    // the camera trails further behind the faster you go
    const lag = game.cruise || player.boosting ? 9 : 14;
    camera.position.lerp(want, 1 - Math.exp(-dt * lag));
    camera.quaternion.slerp(ship.quaternion, 1 - Math.exp(-dt * 9));
  } else {
    camera.position.copy(ship.position);
    camera.quaternion.copy(ship.quaternion);
    if (player.view === 'rear') camera.quaternion.multiply(rearTurn);
    chaseReady = false;
  }
  if (player.shake > 0) {
    player.shake = Math.max(0, player.shake - dt * 1.8);
    const amount = player.shake * 2.5;
    camera.position.x += (Math.random() - 0.5) * amount;
    camera.position.y += (Math.random() - 0.5) * amount;
  }
  if (!inTunnel()) {
    const speedShare = clamp(player.speed / stats().maxSpeed, 0, 1);
    const rest = baseFov();
    const want = game.cruise ? rest + 14 : rest + speedShare * 4 + (player.boosting ? 9 : 0);
    camera.fov = lerp(camera.fov, want, Math.min(1, dt * 3));
    camera.updateProjectionMatrix();
  }
}

/** Advances the simulation by `dt` seconds. No drawing: tests step the game with this. */
export function step(dt) {
  game.time += dt;
  const player = game.player;
  if (game.mode === 'flight' && !game.paused) {
    if (!inTunnel()) updatePlayer(dt);
    else player.obj.position.addScaledVector(forwardOf(player.obj.quaternion, v1), player.speed * dt);
    if (game.mode === 'flight') {
      updateHyper(dt);
      spawnManager(dt);
      if (game.world.deep && game.deepRecharge > 0) game.deepRecharge -= dt;
    }
  }
  const live = (game.mode === 'flight' && !game.paused) || game.mode === 'dead';
  if (live) {
    for (let i = game.npcs.length - 1; i >= 0; i--) { const ship = game.npcs[i]; if (ship && ship.alive) updateNPC(ship, dt); }
    updateBolts(dt);
    updateMissiles(dt);
    if (game.mode === 'dead') updateCans(dt, false);
    updateFx(dt);
    updateParticles(dt);
  } else if (game.mode !== 'flight') {
    updateFx(dt);
    updateParticles(dt);
  }
  if (!game.paused || game.mode !== 'flight') updateWorld(dt);
  updateBeacons();
}

function draw(dt, timeSeconds) {
  const player = game.player;
  if (game.mode === 'flight') flightCamera(dt);
  else if (game.mode !== 'dead') orbitCamera(dt, game.mode === 'title');
  updateStars();
  if (inTunnel()) updateTunnel(dt);
  const velocity = forwardOf(player.obj.quaternion, v4).multiplyScalar(player.speed);
  updateDust(velocity, game.mode === 'flight', inTunnel() ? 900 : game.cruise ? 520 : 180, game.cruise);
  const world = game.world;
  updateFlare(world.sun, [world.planet, ...world.moons], world.group && world.group.visible && !inTunnel());
  // the lens fringes harder when the ship is hurt or at speed
  const hurt = game.mode === 'flight' ? clamp(1 - player.lastHit * 2, 0, 1) : 0;
  gfx.grade.uniforms.uFringe.value = 0.0016 + hurt * 0.006 + (game.cruise ? 0.003 : 0) + (inTunnel() ? 0.008 : 0);
  audio.engineTick(game.mode === 'flight', player.throttle, game.cruise, player.boosting);
  renderFrame(timeSeconds);
  drawHud();
}

let last = 0;
let running = false;
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(MAX_STEP, (now - last) / 1000);
  last = now;
  if (dt <= 0) return;
  step(dt);
  draw(dt, now / 1000);
  afterFrame(dt);
}

export function startLoop() {
  running = true;
  requestAnimationFrame(now => { last = now; frame(now); });
}
/** For tests: stop the real-time loop, then drive the game with step() and renderOnce(). */
export function stopLoop() { running = false; }
export function renderOnce() { draw(0.016, performance.now() / 1000); afterFrame(0.016); }
