// Dead stick in the browser: the engine quits in cruise, the marked water is within a real glide,
// the mission can be completed, a firm landing scores lower than a gentle one, a crash fails it
// (after the crash screen, which offers a rewind), and the engine runs again whenever the mission ends.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { DEADSTICK } from '../../js/features/missions/config.js';

const ID = 'deadstick';
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

async function startDeadStick(seed) {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    window.__plan = null;
    window.__stopPlan && window.__stopPlan();
    window.__stopPlan = sim.on('mission:planned', plan => {
      window.__plan = plan;
    });
  });
  await game.startTask(ID, { seed });
  return game.evaluate(() => window.__plan);
}

const engineState = () => game.evaluate(() => ({
  running: window.SeaplaneSim.aircraft.engine.running,
  service: window.SeaplaneSim.service('aircraft').engine(),
}));

/**
 * Page side: a competent pilot's glide straight at the marked water at best glide speed, flaps
 * up. Returns the height above the water on arriving overhead (or null when it never got there).
 */
function glideToSafeWater([safe, bestGlideKt]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const BEST_GLIDE_MS = bestGlideKt / 1.944;
  sim.debug.setPilot((dt, plane) => {
    const bearing = Math.atan2(safe.x - plane.pos.x, -(safe.z - plane.pos.z)) / D2R;
    const off = ((bearing - plane.heading + 540) % 360) - 180;
    const bank = clamp(off * 0.8, 30) * D2R;
    return {
      pitch: clamp(-(BEST_GLIDE_MS - plane.ias) * 0.08 - plane.angVel.x * 0.5, 0.5),
      roll: clamp(bank / (60 * D2R) + (bank - plane.bank) * 0.5, 0.6),
      yaw: 0,
      throttle: 0,
      flaps: 0,
    };
  });
  let arrival = null;
  for (let t = 0; t < 300 && sim.mode() === 'fly' && !arrival; t += 0.5) {
    sim.debug.advance(0.5);
    if (Math.hypot(sim.plane.pos.x - safe.x, sim.plane.pos.z - safe.z) < 150) arrival = sim.plane.pos.y - 2.2;
  }
  sim.debug.setPilot(null);
  return { arrival, crashed: sim.plane.crashed, mode: sim.mode() };
}

/**
 * Page side: puts the aircraft 30 m over the marked water, flying along its landing lane, stops
 * the engine and lands. 'gentle' flares; 'firm' holds the nose down onto the water.
 */
function landOnSafeWater([safe, style]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const headingDeg = safe.heading / D2R;
  sim.debug.reset({ x: safe.x, z: safe.z, headingDeg, y: 32, speed: 34 });
  sim.service('aircraft').failEngine({ reason: 'failure' });
  sim.debug.setPilot((dt, plane) => {
    const height = plane.pos.y - 2.2;
    if (plane.onWater) return { pitch: 0.1, roll: 0, yaw: 0, throttle: 0, flaps: 2 };
    const attitude = style === 'firm' ? -1 * D2R : (height < 6 ? 5 : 0) * D2R;
    return { pitch: clamp((attitude - plane.pitch) * 3, 0.5), roll: clamp(-plane.bank, 0.4), yaw: 0, throttle: 0, flaps: 2 };
  });
  for (let t = 0; t < 90 && sim.mode() === 'fly'; t += 0.5) sim.debug.advance(0.5);
  sim.debug.setPilot(null);
  return sim.mode();
}

function resultScreen() {
  return game.evaluate(() => ({
    hidden: document.getElementById('result').hidden,
    title: document.getElementById('r-title').textContent,
    text: document.getElementById('r-text').textContent,
    stats: [...document.querySelectorAll('#r-stats > div')].map(div => div.textContent),
  }));
}

/**
 * Page side: the figures the mission plans with, flown in the physics high above everything.
 * Engine dead at the advertised best glide speed (flaps up): the glide ratio over 40 s once settled.
 * Then at cruise power, height held: the airspeed it settles at.
 */
function measureGlideAndCruise([bestGlideKt, cruiseThrottle, cruiseMs]) {
  const sim = window.SeaplaneSim;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const HIGH_M = 2500;
  const glideMs = bestGlideKt / 1.944;
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: HIGH_M, speed: glideMs });
  sim.service('aircraft').failEngine({ reason: 'failure' });
  sim.debug.setPilot((dt, plane) => ({
    pitch: clamp(-(glideMs - plane.ias) * 0.08 - plane.angVel.x * 0.5, 0.5), roll: clamp(-plane.bank * 2, 0.5), yaw: 0, throttle: 0, flaps: 0,
  }));
  sim.debug.advance(15);
  const from = { x: sim.plane.pos.x, y: sim.plane.pos.y, z: sim.plane.pos.z };
  sim.debug.advance(40);
  const glideRatio = Math.hypot(sim.plane.pos.x - from.x, sim.plane.pos.z - from.z) / (from.y - sim.plane.pos.y);
  const glideKt = sim.plane.kt;
  sim.service('aircraft').restoreEngine();
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: HIGH_M, speed: cruiseMs });
  sim.debug.setPilot((dt, plane) => ({
    pitch: clamp(((HIGH_M - plane.pos.y) * 0.5 - plane.vs) * 0.12 - plane.angVel.x * 0.4, 1), roll: clamp(-plane.bank * 2, 0.5), yaw: 0, throttle: cruiseThrottle, flaps: 0,
  }));
  sim.debug.advance(120);
  const cruiseKt = sim.plane.kt;
  sim.debug.setPilot(null);
  return { glideRatio, glideKt, cruiseKt };
}

const scoreOf = result => Number(/Score(\d+)/.exec(result.stats.find(s => s.startsWith('Score')))[1]);

test('dead stick starts in cruise at several seeds and the engine quits after a few seconds', async () => {
  for (const seed of [1, 2, 3]) {
    const plan = await startDeadStick(seed);
    const started = await game.snapshot();
    assert.equal(started.onWater, false, 'starts in the air');
    assert.ok(started.pos[1] > 400, `at ${started.pos[1]} m`);
    assert.ok(Math.abs(started.throttle - DEADSTICK.CRUISE_THROTTLE) < 0.01, `at cruise power: ${started.throttle}`);
    assert.equal((await engineState()).running, true);
    await game.advance(plan.delayS + 0.5);
    const engine = await engineState();
    assert.equal(engine.running, false, 'the engine has quit');
    assert.equal(engine.service.failed, true);
    const objective = await game.evaluate(() => document.getElementById('obj-t').textContent);
    assert.match(objective, /engine out/);
    await game.advance(15);
    assert.equal((await game.snapshot()).mode, 'fly');
  }
  game.assertNoErrors();
});

test('the marked water is within a real glide: a straight glide at best glide speed arrives with height to spare', async () => {
  for (const seed of [4, 5, 6]) {
    const plan = await startDeadStick(seed);
    await game.advance(plan.delayS + 0.5);
    const glide = await game.evaluate(glideToSafeWater, [plan.safe, DEADSTICK.BEST_GLIDE_KT]);
    assert.equal(glide.crashed, false, `seed ${seed}`);
    assert.ok(glide.arrival > 150, `seed ${seed}: arrived ${glide.arrival} m above the water`);
  }
  game.assertNoErrors();
});

test('the planning figures are fair: the real glide beats the planned ratio by a margin, cruise power holds cruise speed', async () => {
  await game.startTask('free', { seed: 1 });
  const measured = await game.evaluate(measureGlideAndCruise, [DEADSTICK.BEST_GLIDE_KT, DEADSTICK.CRUISE_THROTTLE, DEADSTICK.CRUISE_SPEED_MS]);
  assert.ok(Math.abs(measured.glideKt - DEADSTICK.BEST_GLIDE_KT) < 3, `glide flown at ${measured.glideKt} kt`);
  assert.ok(measured.glideRatio > DEADSTICK.FAIR_GLIDE_RATIO * 1.25, `glide ${measured.glideRatio}:1 against the planned ${DEADSTICK.FAIR_GLIDE_RATIO}:1`);
  assert.ok(measured.glideRatio < DEADSTICK.FAIR_GLIDE_RATIO * 1.6, `glide ${measured.glideRatio}:1: the plan is not needlessly cautious`);
  const cruiseKt = DEADSTICK.CRUISE_SPEED_MS * 1.944;
  assert.ok(Math.abs(measured.cruiseKt - cruiseKt) < 3, `cruise power holds ${measured.cruiseKt} kt level, not ${cruiseKt}`);
  game.assertNoErrors();
});

test('dead stick can be completed; a firm landing scores lower than a gentle one', async () => {
  const plan = await startDeadStick(7);
  await game.advance(plan.delayS + 0.5);
  assert.equal(await game.evaluate(landOnSafeWater, [plan.safe, 'gentle']), 'result');
  const gentle = await resultScreen();
  assert.match(gentle.title, /complete/);
  assert.ok(gentle.stats.some(s => s.startsWith('Landing')), gentle.stats.join(' | '));
  assert.equal((await engineState()).running, true, 'the engine runs again after the mission');

  await startDeadStick(7);
  await game.advance(plan.delayS + 0.5);
  assert.equal(await game.evaluate(landOnSafeWater, [plan.safe, 'firm']), 'result');
  const firm = await resultScreen();
  assert.match(firm.title, /complete/, firm.text);
  assert.ok(scoreOf(gentle) - scoreOf(firm) >= 10, `gentle ${scoreOf(gentle)}, firm ${scoreOf(firm)}`);
  game.assertNoErrors();
});

test('flying into the hills crashes; the engine stays dead for a rewind and comes back when the pilot gives up', async () => {
  const plan = await startDeadStick(8);
  await game.advance(plan.delayS + 0.5);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: -1, roll: 0, yaw: 0, throttle: 0, flaps: 0 }));
  await game.advance(120);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  const result = await resultScreen();
  assert.equal(result.hidden, false);
  assert.match(result.title, /Crashed/);
  // the mission waits behind the crash screen: a rewind flies the same dead-stick glide again
  assert.equal(await game.evaluate(() => window.SeaplaneSim.canRewind()), true);
  assert.equal((await engineState()).running, false);
  await game.evaluate(() => document.getElementById('r-menu').click());
  assert.equal((await engineState()).running, true);
  game.assertNoErrors();
});

test('abandoning the mission after the failure gives the engine back', async () => {
  const plan = await startDeadStick(9);
  await game.advance(plan.delayS + 0.5);
  assert.equal((await engineState()).running, false);
  await game.startTask('free', { seed: 1 });
  assert.equal((await engineState()).running, true);
  await game.advance(2);
  game.assertNoErrors();
});
