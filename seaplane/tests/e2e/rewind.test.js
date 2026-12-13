// Rewind 30 s (PLAN 1.6, js/core/rewind.js): after a crash or from the pause menu the flight goes back
// 30 seconds, task and all, and goes on from there exactly as it was flown.
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { restoreDefaults } from '../harness/flights.mjs';

const TASK_ID = 'rewind-test';
const CRUISE_HEIGHT_M = 120;
const DIVE_AT_S = 35; // task seconds of level flight before the scripted dive into the water

let game;
before(async () => {
  game = await launchGame();
  await game.evaluate(installPageHelpers, { TASK_ID, CRUISE_HEIGHT_M });
});
afterEach(async () => {
  await game.evaluate(setFuelLevel, 'off');
  await game.evaluate(restoreDefaults);
});
after(() => game && game.close());

/**
 * Page-side: a test mission (start airborne over open water north of home, objective, target and action; complete
 * above 600 ft), two scripted pilots, and a trace of the flight state after every frame.
 */
function installPageHelpers({ TASK_ID, CRUISE_HEIGHT_M }) {
  const sim = window.SeaplaneSim;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  sim.registerTask({
    id: TASK_ID,
    title: 'Rewind test',
    tag: 'Test',
    brief: '',
    start(ctx) {
      ctx.placeAirborne({ x: 0, y: CRUISE_HEIGHT_M, z: 600 }, 0, 45);
      ctx.target({ x: 0, y: 0, z: -3000 });
      ctx.action('MARK', () => {});
    },
    update(ctx) {
      ctx.objective('Rewind test', 'Climb above 600 ft', Math.min(1, ctx.plane.altFt / 600));
      if (ctx.plane.altFt > 600) ctx.complete('High enough.', [['Time', String(Math.round(ctx.time))]]);
    },
  });
  // stateless pilots, so that the same state always gives the same command
  const hold = (dt, plane) => ({
    pitch: clamp((CRUISE_HEIGHT_M - plane.pos.y) * 0.01 - plane.vs * 0.05, 0.4),
    roll: 0,
    yaw: 0,
    throttle: 0.55,
    flaps: 0,
  });
  const dive = () => ({ pitch: -0.6, roll: 0, yaw: 0, throttle: 1, flaps: 0 });
  const climb = (dt, plane) => ({ pitch: clamp((0.14 - plane.pitch) * 3, 0.5), roll: 0, yaw: 0, throttle: 1, flaps: 0 });
  const pilots = { hold, dive, climb };
  const rw = {
    trace: [],
    events: [],
    state() {
      const s = sim.debug.snapshot();
      return {
        time: s.time,
        taskTime: s.taskTime,
        pos: s.pos,
        vel: s.vel,
        q: s.q,
        angVel: s.angVel,
        throttle: s.throttle,
        rpm: s.rpm,
        flaps: s.flaps,
        flapPos: s.flapPos,
        onWater: s.onWater,
        flying: s.flying,
        airTime: s.airTime,
        fuelKg: sim.aircraft.fuelKg,
        engineRunning: sim.aircraft.engine.running,
      };
    },
    at(time) {
      return rw.trace.find(entry => Math.abs(entry.time - time) < 1e-9) || null;
    },
    /** Flies with the named pilot until the task clock reaches untilTaskS (or the flight stops). */
    flyUntil(pilot, untilTaskS) {
      sim.debug.setPilot(pilots[pilot]);
      while (sim.mode() === 'fly' && sim.debug.snapshot().taskTime < untilTaskS - 1e-9 && !sim.plane.crashed) sim.debug.advance(1 / 60);
    },
    /** Dives into the water and waits for the crash screen; returns the crash event. */
    crash() {
      let crash = null;
      const stop = sim.on('crash', event => {
        crash = event;
      });
      sim.debug.setPilot(dive);
      for (let i = 0; i < 80 && sim.mode() === 'fly'; i++) sim.debug.advance(0.25);
      stop();
      sim.debug.setPilot(null);
      return crash;
    },
    screen() {
      const shown = id => !document.getElementById(id).hidden;
      return {
        mode: sim.mode(),
        task: sim.activeTaskId(),
        result: shown('result'),
        hud: shown('hud'),
        rewindButton: shown('r-rewind'),
        retryClass: document.getElementById('r-retry').className,
        title: document.getElementById('r-title').textContent,
        objective: shown('obj') ? document.getElementById('obj-t').textContent : null,
        action: shown('b-act') ? document.getElementById('b-act-l').textContent : null,
        lever: document.getElementById('thr').getAttribute('aria-valuenow'),
        flapsLabel: document.getElementById('h-flaps').textContent,
        // the countdown is a toast (nothing is put in the middle of the view)
        toast: document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : null,
      };
    },
  };
  sim.on('frame', dt => {
    if (dt > 0 && sim.mode() === 'fly') rw.trace.push(rw.state());
  });
  for (const name of ['rewind', 'task:fail', 'task:end', 'task:complete', 'task:start', 'menu:close', 'aircraft:engine']) {
    sim.on(name, payload => rw.events.push({ name, payload: name === 'rewind' || name === 'aircraft:engine' ? payload : null }));
  }
  window.rw = rw;
}

/** Page-side: the Fuel & weight setting. */
function setFuelLevel(value) {
  const row = document.querySelector('#settings [data-setting="fuel"]');
  row.querySelectorAll('.seg button')[value === 'real' ? 1 : 0].click();
  return window.SeaplaneSim.service('aircraft').level();
}

/** Starts the test mission and clears the trace; returns the simulation time at the start. */
async function startTestTask() {
  await game.startTask(TASK_ID, { seed: 7 });
  return game.evaluate(() => {
    window.rw.trace.length = 0;
    window.rw.events.length = 0;
    return window.SeaplaneSim.plane.time;
  });
}

const takeEvents = () => game.evaluate(() => window.rw.events.splice(0).map(event => event.name));

function assertSameState(actual, expected, label) {
  for (const key of ['pos', 'vel', 'q', 'angVel', 'throttle', 'rpm', 'flaps', 'flapPos', 'onWater', 'flying', 'airTime', 'fuelKg', 'engineRunning', 'taskTime']) {
    assert.deepEqual(actual[key], expected[key], `${label}: ${key}`);
  }
}

test('the crash screen offers Rewind 30 s; the flight goes back 30 s before the crash, mission and all', async () => {
  await startTestTask();
  await game.evaluate(at => window.rw.flyUntil('hold', at), DIVE_AT_S);
  const crash = await game.evaluate(() => window.rw.crash());
  assert.ok(crash, 'crashed');
  const crashScreen = await game.evaluate(() => window.rw.screen());
  assert.equal(crashScreen.mode, 'result');
  assert.equal(crashScreen.task, TASK_ID, 'the task waits behind the crash screen');
  assert.equal(crashScreen.rewindButton, true);
  assert.equal(crashScreen.retryClass, 'btn', 'Rewind is the main button, Fly again steps back');
  assert.equal(crashScreen.title, 'Crashed');
  assert.deepEqual(await takeEvents(), []);

  await game.evaluate(() => document.getElementById('r-rewind').click());
  const after = await game.evaluate(() => ({ state: window.rw.state(), screen: window.rw.screen(), events: window.rw.events.splice(0), hold: window.SeaplaneSim.debug.snapshot().rewindHoldS }));
  assert.deepEqual(after.events.map(event => event.name), ['rewind'], 'no task:fail, no task:end');
  const info = after.events[0].payload;
  assert.equal(info.fromTime, crash.time);
  assert.equal(info.crashed, true);
  assert.ok(info.seconds >= 30 && info.seconds < 30.5, `went back ${info.seconds} s`);
  assert.equal(after.state.time, info.toTime);
  const recorded = await game.evaluate(time => window.rw.at(time), info.toTime);
  assert.ok(recorded, 'the trace has the moment rewound to');
  assertSameState(after.state, recorded, 'restored');
  assert.equal(after.screen.mode, 'fly');
  assert.equal(after.screen.result, false);
  assert.equal(after.screen.hud, true);
  assert.equal(after.screen.task, TASK_ID);
  assert.equal(after.screen.objective, 'Rewind test');
  assert.equal(after.screen.action, 'MARK');
  assert.equal(after.screen.lever, String(Math.round(recorded.throttle * 100)), 'throttle lever');
  assert.equal(after.screen.flapsLabel, '0°');
  assert.equal(after.screen.toast, 'Resuming in 3…');
  assert.equal(after.hold, 3, 'the flight waits for a countdown');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.plane.crashed), false);
});

test('replaying the same controls from the rewound moment flies the same trajectory', async () => {
  const replay = await game.evaluate(() => {
    const rw = window.rw;
    const from = rw.state().time;
    const original = rw.trace.filter(entry => entry.time > from + 1e-9 && entry.time < from + 5);
    rw.trace.length = 0;
    rw.flyUntil('hold', rw.state().taskTime + 5);
    return { original, again: rw.trace.slice(0, original.length) };
  });
  assert.ok(replay.original.length > 200);
  assert.deepEqual(replay.again, replay.original);
});

test('rewinding again after crashing again works, with R; then the mission completes normally', async () => {
  const first = await game.evaluate(at => {
    window.rw.flyUntil('hold', at);
    return window.rw.crash();
  }, DIVE_AT_S);
  assert.ok(first);
  await game.evaluate(() => window.rw.events.splice(0));
  await game.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', key: 'r' })));
  const again = await game.evaluate(() => ({ events: window.rw.events.splice(0), state: window.rw.state(), mode: window.SeaplaneSim.mode() }));
  assert.equal(again.mode, 'fly');
  assert.deepEqual(again.events.map(event => event.name), ['rewind']);
  assert.equal(again.events[0].payload.fromTime, first.time);
  // a third time from a crash at the very same moment: the same place
  const second = await game.evaluate(at => {
    window.rw.flyUntil('hold', at);
    return window.rw.crash();
  }, DIVE_AT_S);
  assert.equal(second.time, first.time, 'the same flight crashes at the same moment');
  const third = await game.evaluate(() => window.SeaplaneSim.rewind());
  assert.equal(third.toTime, again.events[0].payload.toTime);

  await game.evaluate(() => {
    window.rw.events.length = 0;
    window.rw.flyUntil('climb', 1e9);
  });
  const done = await game.evaluate(() => ({ screen: window.rw.screen(), events: window.rw.events.splice(0).map(event => event.name), canRewind: window.SeaplaneSim.canRewind() }));
  assert.equal(done.screen.mode, 'result');
  assert.equal(done.screen.title, 'Lesson complete');
  assert.equal(done.screen.rewindButton, false, 'no rewind after a completed mission');
  assert.equal(done.screen.retryClass, 'go');
  assert.equal(done.canRewind, false);
  assert.deepEqual(done.events, ['task:complete', 'task:end']);
});

test('Fly again from the crash screen fails the task and starts it afresh', async () => {
  await startTestTask();
  await game.evaluate(() => {
    window.rw.flyUntil('hold', 3);
    window.rw.crash();
    window.rw.events.length = 0;
    document.getElementById('r-retry').click();
  });
  assert.deepEqual(await takeEvents(), ['task:fail', 'task:end', 'task:start']);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.canRewind()), false, 'a new start has no history yet');
});

test('a flight shorter than 30 s goes back to its start; a new task starts a new history', async () => {
  const startTime = await startTestTask();
  const startState = await game.evaluate(() => window.rw.state());
  await game.evaluate(() => {
    window.rw.flyUntil('hold', 6);
    window.rw.crash();
  });
  const info = await game.evaluate(() => window.SeaplaneSim.rewind(30));
  assert.equal(info.toTime, startTime);
  assert.ok(info.seconds < 30);
  assertSameState(await game.evaluate(() => window.rw.state()), startState, 'back at the start');
  assert.equal(await game.evaluate(() => window.rw.screen().toast), 'Resuming in 3…');

  const nextStart = await startTestTask();
  assert.equal(await game.evaluate(() => window.SeaplaneSim.rewind(30)), null, 'nothing recorded yet');
  await game.evaluate(() => window.rw.flyUntil('hold', 4));
  const second = await game.evaluate(() => window.SeaplaneSim.rewind(30));
  assert.equal(second.toTime, nextStart, 'not into the previous task');
  assert.equal(second.crashed, false);
});

test('the pause menu offers Rewind 30 s while flying', async () => {
  await startTestTask();
  await game.evaluate(() => window.rw.flyUntil('hold', 40));
  const now = await game.evaluate(() => window.rw.state().time);
  const menu = await game.evaluate(() => {
    document.getElementById('b-menu').click();
    return { mode: window.SeaplaneSim.mode(), button: !document.getElementById('b-rewind').hidden };
  });
  assert.deepEqual(menu, { mode: 'menu', button: true });
  await game.evaluate(() => {
    window.rw.events.length = 0;
    document.getElementById('b-rewind').click();
  });
  const after = await game.evaluate(() => ({ state: window.rw.state(), screen: window.rw.screen(), menu: !document.getElementById('menu').hidden }));
  assert.equal(after.menu, false);
  assert.equal(after.screen.mode, 'fly');
  assert.deepEqual(await takeEvents(), ['menu:close', 'rewind']);
  assert.ok(now - after.state.time >= 30 && now - after.state.time < 30.5);
  assertSameState(after.state, await game.evaluate(time => window.rw.at(time), after.state.time), 'restored');
});

test('the pause menu has no rewind outside a flight', async () => {
  await startTestTask();
  await game.evaluate(() => {
    window.rw.flyUntil('hold', 3);
    window.rw.crash();
    document.getElementById('r-menu').click();
  });
  const menu = await game.evaluate(() => ({ mode: window.SeaplaneSim.mode(), button: !document.getElementById('b-rewind').hidden, can: window.SeaplaneSim.canRewind() }));
  assert.deepEqual(menu, { mode: 'menu', button: false, can: false });
  assert.equal(await game.evaluate(() => window.SeaplaneSim.rewind()), null);
});

test('after a rewind the flight waits for a countdown in real time; advance() goes on at once', async () => {
  await startTestTask();
  await game.evaluate(() => window.rw.flyUntil('hold', 5));
  await game.evaluate(() => window.SeaplaneSim.rewind(2));
  const before = await game.evaluate(() => ({ time: window.SeaplaneSim.plane.time, hold: window.SeaplaneSim.debug.snapshot().rewindHoldS }));
  assert.equal(before.hold, 3);
  await game.evaluate(() => window.SeaplaneSim.debug.setRealtime(true));
  await game.evaluate(() => new Promise(resolve => setTimeout(resolve, 1500)));
  await game.evaluate(() => window.SeaplaneSim.debug.setRealtime(false));
  const held = await game.evaluate(() => ({ time: window.SeaplaneSim.plane.time, hold: window.SeaplaneSim.debug.snapshot().rewindHoldS, text: document.getElementById('toast').textContent }));
  assert.equal(held.time, before.time, 'nothing moved');
  assert.ok(held.hold < 3, `counting down: ${held.hold}`);
  assert.match(held.text, /^Resuming in [123]…$/);
  await game.advance(0.5);
  const flying = await game.evaluate(() => ({ time: window.SeaplaneSim.plane.time, hold: window.SeaplaneSim.debug.snapshot().rewindHoldS, toast: document.getElementById('toast').classList.contains('on') }));
  assert.equal(flying.hold, 0);
  assert.ok(flying.time > before.time);
  assert.equal(flying.toast, false, 'the countdown toast goes when the flight goes on');
});

test('when the countdown runs out by itself, the toast goes and the flight goes on', async () => {
  await startTestTask();
  await game.evaluate(() => window.rw.flyUntil('hold', 5));
  await game.evaluate(() => window.SeaplaneSim.rewind(2));
  // the frame loop's own path (not advance(), which ends the wait early): three 1 s frames, then one more
  const seen = await game.evaluate(() => {
    const toast = document.getElementById('toast');
    const shown = () => (toast.classList.contains('on') ? toast.textContent : null);
    const steps = [];
    for (let i = 0; i < 4; i++) steps.push({ waiting: holdAfterRewind(1), toast: shown() });
    return steps;
  });
  assert.deepEqual(seen.map(step => step.waiting), [true, true, true, false]);
  assert.deepEqual(seen.slice(0, 2).map(step => step.toast), ['Resuming in 2…', 'Resuming in 1…']);
  assert.equal(seen[2].toast, null, 'the toast goes when the countdown ends');
  assert.equal(seen[3].toast, null);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.debug.snapshot().rewindHoldS), 0);
});

test('another toast during the countdown ends nothing: the wait goes on and the countdown comes back', async () => {
  await startTestTask();
  await game.evaluate(() => window.rw.flyUntil('hold', 5));
  await game.evaluate(() => window.SeaplaneSim.rewind(2));
  const seen = await game.evaluate(() => {
    const toast = document.getElementById('toast');
    window.SeaplaneSim.ui.toast('Something else', 1);
    const replaced = { text: toast.textContent, hold: window.SeaplaneSim.debug.snapshot().rewindHoldS };
    const waiting = holdAfterRewind(1);
    return { replaced, waiting, text: toast.textContent };
  });
  assert.deepEqual(seen.replaced, { text: 'Something else', hold: 3 });
  assert.equal(seen.waiting, true, 'still waiting');
  assert.equal(seen.text, 'Resuming in 2…', 'the next count shows again');
  await game.evaluate(() => window.SeaplaneSim.debug.advance(0.1));
  assert.equal(await game.evaluate(() => window.SeaplaneSim.debug.snapshot().rewindHoldS), 0);
});

test('with Fuel & weight Real the fuel comes back, and an engine that ran dry runs again', async () => {
  assert.equal(await game.evaluate(setFuelLevel, 'real'), 'real');
  await startTestTask();
  // leave just enough fuel to run dry a few seconds before the dive
  await game.evaluate(at => {
    const sim = window.SeaplaneSim;
    const before = sim.aircraft.fuelKg;
    window.rw.flyUntil('hold', 1);
    const kgPerS = before - sim.aircraft.fuelKg;
    sim.service('aircraft').setFuel(kgPerS * (at - 5));
  }, DIVE_AT_S);
  await game.evaluate(at => window.rw.flyUntil('hold', at), DIVE_AT_S);
  const dry = await game.evaluate(() => ({ fuel: window.SeaplaneSim.aircraft.fuelKg, running: window.SeaplaneSim.aircraft.engine.running }));
  assert.deepEqual(dry, { fuel: 0, running: false }, 'ran dry on the way');
  await game.evaluate(() => window.rw.crash());
  await game.evaluate(() => {
    window.rw.events.length = 0;
  });
  const info = await game.evaluate(() => window.SeaplaneSim.rewind());
  const after = await game.evaluate(() => ({ state: window.rw.state(), events: window.rw.events.splice(0) }));
  const recorded = await game.evaluate(time => window.rw.at(time), info.toTime);
  assert.ok(recorded.fuelKg > 0 && recorded.fuelKg < 1, `fuel then ${recorded.fuelKg}`);
  assertSameState(after.state, recorded, 'restored');
  assert.equal(after.state.engineRunning, true);
  const engine = after.events.find(event => event.name === 'aircraft:engine');
  assert.ok(engine && engine.payload.running, 'aircraft:engine tells the engine runs again');
});

test('no errors were logged', () => {
  game.assertNoErrors();
});
