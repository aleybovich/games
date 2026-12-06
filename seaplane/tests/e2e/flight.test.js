// Scripted flying through sim.debug, and the events the core emits along the way.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { flyTakeoff } from '../harness/flights.mjs';

let game;
before(async () => {
  game = await launchGame();
  // record every core event of interest; tests read and clear the list
  await game.evaluate(() => {
    window.eventLog = [];
    const sim = window.SeaplaneSim;
    const names = ['task:start', 'task:end', 'task:complete', 'task:fail', 'takeoff', 'touchdown', 'crash', 'reset', 'menu:open', 'menu:close'];
    for (const name of names) sim.on(name, payload => window.eventLog.push({ name, payload: JSON.parse(JSON.stringify(payload || null, (k, v) => (k === 'task' ? undefined : v))) }));
  });
});
after(() => game && game.close());

const takeLog = () => game.evaluate(() => window.eventLog.splice(0));

test('a scripted take-off (full throttle, flaps 15, rotate at 55 kt) gets airborne', async () => {
  await game.startTask('free');
  await takeLog();
  const takeoff = await game.evaluate(flyTakeoff, 60);
  assert.ok(takeoff, 'the aircraft left the water');
  assert.ok(takeoff.runM > 100 && takeoff.runM < 700, `take-off run ${takeoff.runM} m`);
  assert.ok(takeoff.ias * 1.944 > 50, `lift-off speed ${takeoff.ias * 1.944} kt`);
  assert.equal(takeoff.state.onWater, false);
  assert.equal(takeoff.state.flying, true);
  await game.advance(15);
  const state = await game.snapshot();
  assert.ok(state.altFt > 100, `climbed to ${state.altFt} ft`);
  assert.equal(state.crashed, false);
  const log = await takeLog();
  assert.deepEqual(log.map(entry => entry.name), ['takeoff']);
});

test('starting a task emits reset then task:start; replacing it emits task:end first', async () => {
  await takeLog();
  await game.startTask('first');
  await game.startTask('free');
  const log = await takeLog();
  assert.deepEqual(log.map(entry => entry.name), ['task:end', 'reset', 'task:start', 'task:end', 'reset', 'task:start']);
  assert.equal(log[0].payload.id, 'free');
  assert.equal(log[2].payload.id, 'first');
  const home = await game.evaluate(() => window.SeaplaneSim.world.home);
  assert.deepEqual(log[1].payload, { x: home.x, z: home.z, headingDeg: home.heading / (Math.PI / 180), airborne: false });
  assert.equal(log[3].payload.id, 'first');
  assert.equal(log[5].payload.id, 'free');
});

test('physics and frame events fire at 120 Hz and 60 Hz of simulated time', async () => {
  await game.startTask('free');
  const counts = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const seen = { physics: 0, frame: 0, physicsDt: null, frameDt: null };
    const offPhysics = sim.on('physics', dt => { seen.physics++; seen.physicsDt = dt; });
    const offFrame = sim.on('frame', dt => { seen.frame++; seen.frameDt = dt; });
    sim.debug.advance(1);
    offPhysics();
    offFrame();
    sim.debug.advance(1);
    return seen;
  });
  assert.equal(counts.physics, 120);
  assert.equal(counts.frame, 60);
  assert.equal(counts.physicsDt, 1 / 120);
  assert.equal(counts.frameDt, 1 / 60);
});

test('a landing emits touchdown with the touch information', async () => {
  await game.startTask('free');
  await takeLog();
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const D2R = Math.PI / 180;
    sim.debug.reset({ x: 0, z: 900, headingDeg: 0, y: 40, speed: 36 });
    sim.debug.setPilot((dt, plane) => {
      if (plane.onWater) return { pitch: 0.1, roll: 0, yaw: 0, throttle: 0, flaps: 2 };
      const height = plane.pos.y - 2.2;
      const attitude = height < 6 ? 5 * D2R : 1 * D2R;
      return { pitch: Math.max(-0.5, Math.min(0.5, (attitude - plane.pitch) * 3)), roll: 0, yaw: 0, throttle: height < 6 ? 0 : 0.22, flaps: 2 };
    });
    sim.debug.advance(45);
    sim.debug.setPilot(null);
    return sim.debug.snapshot();
  });
  assert.equal(result.onWater, true);
  assert.equal(result.crashed, false);
  const log = await takeLog();
  assert.deepEqual(log.map(entry => entry.name), ['reset', 'reset', 'touchdown']);
  const touch = log[2].payload;
  assert.equal(touch.type, 'touchdown');
  assert.ok(touch.vs < 0 && touch.vs > -4.2, `sink rate ${touch.vs} m/s`);
  assert.ok(touch.ias > 20 && touch.ias < 40, `touchdown airspeed ${touch.ias} m/s`);
  assert.ok(Math.abs(touch.ias - touch.gs) < 0.5, 'still air: airspeed equals ground speed');
  for (const key of ['x', 'z', 'time', 'pitch', 'bank']) assert.equal(typeof touch[key], 'number', key);
  // the event carries the same numbers the core keeps as plane.lastTouch
  for (const key of ['x', 'z', 'vs', 'ias', 'gs', 'time', 'pitch', 'bank']) {
    assert.ok(Math.abs(result.lastTouch[key] - touch[key]) < 1e-12, `lastTouch.${key}`);
  }
});

test('flying into the water emits crash; the crash screen comes 1.8 s of flying time later; task:fail when the pilot gives up', async () => {
  await game.startTask('free');
  await takeLog();
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 600, headingDeg: 0, y: 30, speed: 45 });
    sim.debug.setControls({ pitch: -0.6, roll: 0, yaw: 0, throttle: 1 });
    const steps = [];
    for (let i = 0; i < 40 && !sim.plane.crashed; i++) sim.debug.advance(0.25);
    steps.push({ crashed: sim.plane.crashed, mode: sim.mode() });
    sim.debug.advance(1.5);
    steps.push({ mode: sim.mode() });
    sim.debug.advance(0.5);
    steps.push({ mode: sim.mode(), resultShown: !document.getElementById('result').hidden, task: sim.activeTaskId() });
    sim.debug.setControls(null);
    return steps;
  });
  assert.deepEqual(result, [
    { crashed: true, mode: 'fly' },
    { mode: 'fly' },
    { mode: 'result', resultShown: true, task: 'free' },
  ]);
  // hitting the water counts as a (very hard) touchdown first, then the crash; the task waits behind the crash screen
  const log = await takeLog();
  assert.deepEqual(log.map(entry => entry.name), ['reset', 'reset', 'touchdown', 'crash']);
  const crash = log[3].payload;
  assert.equal(typeof crash.reason, 'string');
  assert.ok(crash.reason.length > 0);
  for (const key of ['x', 'y', 'z', 'ias', 'gs', 'vs', 'time']) assert.equal(typeof crash[key], 'number', key);
  // giving up (Missions) fails the task, then ends it
  await game.evaluate(() => document.getElementById('r-menu').click());
  const givenUp = await takeLog();
  assert.deepEqual(givenUp.map(entry => entry.name), ['task:fail', 'task:end', 'menu:open']);
  assert.equal(givenUp[0].payload.id, 'free');
  assert.ok(givenUp[0].payload.text.startsWith(crash.reason));
});

test('advance() does nothing outside a flight', async () => {
  const run = await game.advance(5);
  assert.deepEqual(run, { frames: 0, mode: 'menu' });
});

test('opening and leaving the menu emits menu:open and menu:close', async () => {
  await game.startTask('free');
  await takeLog();
  await game.evaluate(() => {
    document.getElementById('b-menu').click();
    document.getElementById('b-resume').click();
  });
  const log = await takeLog();
  assert.deepEqual(log.map(entry => entry.name), ['menu:open', 'menu:close']);
  assert.deepEqual(log[0].payload, { paused: true });
  assert.equal((await game.snapshot()).mode, 'fly');
});

test('a listener that throws is reported but does not stop the simulation', async () => {
  await game.startTask('free');
  const frames = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const off = sim.on('physics', () => {
      throw new Error('listener bug');
    });
    const run = sim.debug.advance(0.1);
    off();
    return run.frames;
  });
  assert.equal(frames, 6);
  const errors = game.clearErrors();
  assert.equal(errors.length, 12, 'one report per failing call');
  assert.ok(errors.every(text => text.includes('listener for "physics" failed')));
});

test('no unexpected errors were logged', () => game.assertNoErrors());
