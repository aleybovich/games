// The frame: run the simulation (or move the replay), place the camera, bring every 3D object into step, draw.
import { gfx, syncLights, renderFrame, pixelScale } from '../engine/gfx.js';
import { env, setHour, setMood, setDark, stepEnv, writeEnv } from '../engine/env.js';
import { blendOf } from '../engine/moods.js';
import { updateShadows } from '../engine/shadow.js';
import { updateTerrain, setTrodden } from '../engine/terrain.js';
import { updateSky } from '../engine/sky.js';
import { updateScenery, sceneryFollows } from '../engine/scenery.js';
import { simEvent, updateFx } from '../engine/fx.js';
import { dimLamps, dimUnits } from '../engine/models.js';
import { truckNoise } from '../engine/tanker.js';
import { stepSim } from '../model/sim.js';
import { record, poseAt } from '../model/rewind.js';
import { targetComesNear } from '../model/target-near.js';
import { missionById } from '../model/missions.js';
import { skyShare } from '../model/front.js';
import { TOWNS } from '../model/places.js';
import { game, flying } from './state.js';
import { emit } from './bus.js';
import { audio } from './audio.js';
import { updateCamera } from './camera.js';
import { updateViews } from './views.js';
import { titlePose } from './title.js';
import { paceFrame } from './quality.js';

const MAX_FRAME_S = 0.1;              // after a hitch the game loses time rather than jumping
const MAX_STEP_S = 1 / 50;            // a frame longer than this is simulated in several steps
const RECORD_AFTER_LOSS_S = 0.8;      // the history stops soon after a crash, so that it holds the half minute before it
const EVENT_KEEP_S = 34;
const EASE_IN_S = 2.2, EASE_FROM = 0.25;    // time runs slow just after taking over from a replay
const HOUR_REFRESH_S = 1, HOUR_STEP_H = 0.05, WORLD_STEP_H = 0.004;      // (the day goes by fast in the endless world: small steps of the sun)
const TITLE_SKY = 'golden';           // the weather behind the title and the briefing (engine/moods.js)

const tape = [];                      // { t, event }: what flashed and banged, to be shown again in a replay
let hourShown = -1, hourTimer = 0;
let easeLeft = 0;
let hooks = { hud() {}, after() {} };

export function setFrameHooks(hud, after) { hooks = { hud, after }; }
export function clearTape() { tape.length = 0; }
/** Going back in time: what came after `t` never happened. */
export function cutTape(t) {
  while (tape.length && tape[tape.length - 1].t > t) tape.pop();
}
export function easeIn() { easeLeft = EASE_IN_S; }

/**
 * Fast time is the player's to choose. What ends it, and once: a target that comes within three miles, a missile on its
 * way, a hit, the engines out, ground or a building right ahead, the start of a landing. A tap makes it fast again even then.
 */
let trouble = 0, nearIn = null;
const near = [];                      // the targets that were near a frame ago (target-near.js)
export function endFast() {
  if (game.fast) game.slowedAt = game.time;
  game.fast = 0;
}
function needsPilot(sim) {
  const { heli } = sim;
  if (nearIn !== sim) { nearIn = sim; near.length = 0; }
  const comes = heli.alive && targetComesNear(sim, near);
  const now = heli.alive ? heli.warn.missiles + (heli.landing ? 1 : 0) + (heli.engineOut && !heli.landed ? 1 : 0) + (heli.pullUp || heli.obstacle ? 1 : 0) : 99;
  const more = now > trouble;
  trouble = now;
  return more || comes;
}
function timeScale(dt) {
  if (easeLeft > 0) {
    easeLeft -= dt;
    return EASE_FROM + (1 - EASE_FROM) * (1 - Math.max(0, easeLeft) / EASE_IN_S);
  }
  if (needsPilot(game.sim)) endFast();
  return game.fast || 1;
}

function hearEvents(sim) {
  for (const event of sim.events) {
    if (event.small && game.fast) continue;
    simEvent(event);
    audio.event(event);
    tape.push({ t: sim.t, event });
    emit('sim', event);
  }
  sim.events.length = 0;
  while (tape.length && tape[0].t < sim.t - EVENT_KEEP_S) tape.shift();
}

/** Advances the simulation by `dt` seconds of play. No drawing: tests drive the game with this. */
export function stepGame(dt) {
  const sim = game.sim;
  const steps = Math.max(1, Math.ceil(dt / MAX_STEP_S));
  for (let i = 0; i < steps && game.sim === sim; i++) {
    stepSim(sim, game.map, game.input, dt / steps);
    if (sim.heli.alive || sim.heli.crashT < RECORD_AFTER_LOSS_S) record(game.history, sim);
    hearEvents(sim);
  }
}

function stepReplay(dt) {
  const replay = game.replay;
  if (!replay.playing) return 0;
  const before = replay.t;
  replay.t = Math.min(replay.to, replay.t + dt);
  if (replay.t >= replay.to) replay.playing = false;
  for (const entry of tape) {
    if (entry.t > before && entry.t <= replay.t) {
      simEvent(entry.event);
      audio.event(entry.event);
    }
  }
  return replay.t - before;
}

/** The weather of what is on the screen: the mission's own, or the title's evening. */
function skyNow() {
  const flown = game.mode !== 'title' && game.mode !== 'briefing' && game.sim;
  if (flown && game.sim.front) {                // the endless world has a weather that turns
    const { from, to } = game.sim.front.sky;
    return blendOf(from, to, skyShare(game.sim.front));
  }
  const mission = flown ? missionById(game.sim.mission.id) : null;
  return mission ? game.sim.mission.sky || mission.sky : TITLE_SKY;
}

const CITIES = TOWNS.filter(town => town.size === 3);
/** The cities whose power plant is gone. */
function darkCities(sim) {
  const dark = [];
  if (!CITIES.length) return dark;
  for (const asset of sim.assets || []) {
    if (asset.kind !== 'power' || asset.hp > 0) continue;
    dark.push(CITIES.reduce((a, b) => (Math.hypot(b.x - asset.x, b.z - asset.z) < Math.hypot(a.x - asset.x, a.z - asset.z) ? b : a)));
  }
  return dark;
}

function keepHour(sim, dt) {
  const settings = game.settings;
  setMood(skyNow());
  const hour = settings && settings.hourOverride >= 0 && game.mode !== 'title' ? settings.hourOverride : sim.hour;
  hourTimer -= dt;
  if (hourTimer > 0 && Math.abs(hour - hourShown) < (sim.front ? WORLD_STEP_H : HOUR_STEP_H)) return;
  hourTimer = HOUR_REFRESH_S;
  hourShown = hour;
  setHour(hour);
  setDark(darkCities(sim));
}

/**
 * One whole frame: `dt` seconds since the last. `blank`: everything moves on but nothing is drawn (the governor of
 * the picture is timing the screen: game/quality.js).
 */
export function frameOnce(dt, blank = false) {
  game.time += dt;
  let moved = 0, pose = null;
  if (game.mode === 'replay') {
    moved = stepReplay(dt);
    pose = poseAt(game.history, game.replay.t);
    game.replay.pose = pose;
    pose.hour = game.sim.hour;
  } else if (game.mode === 'title' || game.mode === 'briefing') {
    pose = titlePose(dt);
    moved = dt;
  } else {
    const running = flying() || (game.mode === 'debrief' && !game.sim.heli.alive && !game.sim.front);
    if (running) {
      moved = dt * (game.mode === 'flight' ? timeScale(dt) : 1);
      stepGame(moved);
    }
    pose = game.sim;
  }
  draw(pose, moved, dt, blank);
}

function draw(pose, moved, dt, blank) {
  const eye = gfx.camera.position;
  stepEnv(dt);
  keepHour(pose, dt);
  updateCamera(pose, dt, game.time);
  updateViews(pose, moved, game.time);
  updateFx(moved, game.time);
  env.heliPos.set(pose.heli.x, pose.heli.y, pose.heli.z);
  syncLights();
  updateShadows();
  sceneryFollows(pose);
  updateScenery(eye.x, eye.y, eye.z);
  dimLamps(env.night);
  dimUnits(env.night);
  setTrodden(pose.ents);
  updateTerrain();
  updateSky();
  env.pixelRad = 1 / pixelScale();
  writeEnv(eye);
  audio.frame(game, dt, truckNoise);
  if (!blank) renderFrame(game.time);
  hooks.hud();
  hooks.after(dt);
}

let last = 0, running = false;
let workMs = 0;                       // how long the game itself worked on the last frame
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const elapsedMs = now - last;
  const dt = Math.min(MAX_FRAME_S, elapsedMs / 1000);
  last = now;
  if (dt <= 0) return;
  // the governor hears how long the last frame took, and may change the picture before this one is drawn
  const blank = paceFrame(elapsedMs, workMs);
  const began = performance.now();
  frameOnce(dt, blank);
  workMs = performance.now() - began;
}
export function startLoop() {
  running = true;
  requestAnimationFrame(now => { last = now; frame(now); });
}
export function stopLoop() { running = false; }
