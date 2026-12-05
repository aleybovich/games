// Aircraft systems (js/features/aircraft): the Fuel & weight setting, payload, fuel, engine,
// the take-off read-out and leaving cargo on the water.
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';
import { measureTakeoff, restoreDefaults } from '../harness/flights.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const BUILT_IN_TASKS = ['free', 'first', 'school', 'rings', 'precision', 'cargo', 'fire'];

let game;
before(async () => {
  game = await launchGame();
});
afterEach(async () => {
  await game.evaluate(setLevel, 'off');
  await game.evaluate(restoreDefaults);
});
after(() => game && game.close());

/** Page-side: clicks the Fuel & weight setting to 'off' or 'real'. */
function setLevel(value) {
  const row = document.querySelector('#settings [data-setting="fuel"]');
  const index = value === 'real' ? 1 : 0;
  row.querySelectorAll('.seg button')[index].click();
  return window.SeaplaneSim.service('aircraft').level();
}

/** Page-side: what the aircraft panel shows. */
function readPanel() {
  const panel = document.querySelector('#slot-left .ac-panel');
  if (!panel) return { hidden: true };
  const box = name => {
    const element = panel.querySelector('.' + name);
    return element.hidden ? null : element.textContent;
  };
  return { hidden: panel.hidden, fuel: box('ac-fuel'), load: box('ac-load'), status: box('ac-status'), className: panel.querySelector('.ac-status').className };
}

/** Page-side: the label on the action button, or null. */
function actionLabel() {
  const button = document.getElementById('b-act');
  return button.hidden ? null : document.getElementById('b-act-l').textContent;
}

test('the Fuel & weight setting is there, Off by default, and the service reports it', async () => {
  const found = await game.evaluate(() => {
    const row = document.querySelector('#settings [data-setting="fuel"]');
    return {
      label: row.querySelector('.lab').textContent,
      options: [...row.querySelectorAll('.seg button')].map(button => button.textContent),
      level: window.SeaplaneSim.service('aircraft').level(),
    };
  });
  assert.deepEqual(found, { label: 'Fuel & weight', options: ['Off', 'Real'], level: 'off' });
});

test('Off: nothing burns, the mass stays 1900 kg and the HUD shows nothing new', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1 }));
  await game.advance(20);
  const state = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    return { fuel: sim.aircraft.fuelKg, mass: sim.plane.massKg, fuelReport: sim.service('aircraft').fuel() };
  });
  assert.equal(state.fuel, 180);
  assert.equal(state.mass, 1900);
  assert.equal(state.fuelReport.burning, false);
  assert.equal(state.fuelReport.enduranceMin, Infinity, 'nothing burns');
  assert.equal((await game.evaluate(readPanel)).hidden, true);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.service('aircraft').refuel(50)), 0);
});

test('Real: fuel burns with power and the panel shows fuel, load and the take-off read-out', async () => {
  assert.equal(await game.evaluate(setLevel, 'real'), 'real');
  await game.startTask('free', { seed: 1 });
  await game.advance(1);
  const onWater = await game.evaluate(readPanel);
  assert.equal(onWater.hidden, false);
  assert.match(onWater.fuel, /^Fuel180kg/);
  assert.match(onWater.load, /^Load160kg.*1900/);
  assert.match(onWater.status, /^Take-off\d+m.*of/);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1 }));
  await game.advance(60);
  const burned = await game.evaluate(() => 180 - window.SeaplaneSim.aircraft.fuelKg);
  // a minute at (nearly) full power: about 96 kg/h -> 1.6 kg
  assert.ok(burned > 1.2 && burned < 1.7, `burned ${burned} kg in a minute`);
  const mass = await game.evaluate(() => window.SeaplaneSim.plane.massKg);
  assert.ok(Math.abs(mass - (1900 - burned)) < 0.01, `mass ${mass} kg`);
  const fuel = await game.evaluate(() => window.SeaplaneSim.service('aircraft').fuel());
  assert.ok(fuel.enduranceMin > 100 && fuel.enduranceMin < 140, `endurance ${fuel.enduranceMin} min`);
  game.assertNoErrors();
});

test('Real: an empty tank stops the engine, with a banner and an event; refuelling restarts it', async () => {
  await game.evaluate(setLevel, 'real');
  await game.startTask('free', { seed: 1 });
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    const events = [];
    const off = sim.on('aircraft:engine', report => events.push(report));
    const lowEvents = [];
    const offLow = sim.on('aircraft:fuel-low', info => lowEvents.push(info));
    service.setFuel(0.05);
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1 });
    sim.debug.advance(5);
    const dry = { running: sim.aircraft.engine.running, engine: service.engine(), banner: document.getElementById('banner-t').textContent };
    const added = service.refuel(30);
    off();
    offLow();
    return { dry, added, running: sim.aircraft.engine.running, events, lowEvents: lowEvents.length };
  });
  assert.equal(result.dry.running, false);
  assert.deepEqual(result.dry.engine, { running: false, failed: true, reason: 'fuel' });
  assert.equal(result.dry.banner, 'Engine out');
  assert.equal(result.added, 30);
  assert.equal(result.running, true);
  assert.deepEqual(result.events.map(event => event.running), [false, true]);
  assert.equal(result.lowEvents, 1);
});

test('engine failure API: fail, read, restore; works at Off too', async () => {
  await game.startTask('free', { seed: 1 });
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 500, speed: 45 });
    const failed = service.failEngine({ reason: 'oil pressure' });
    sim.debug.advance(3);
    const out = { engine: service.engine(), rpm: sim.plane.rpm, banner: document.getElementById('banner-t').textContent };
    const panel = document.querySelector('.ac-panel .ac-status').textContent;
    const restored = service.restoreEngine();
    return { failed, out, panel, restored, running: sim.aircraft.engine.running };
  });
  assert.equal(result.failed, true);
  assert.deepEqual(result.out.engine, { running: false, failed: true, reason: 'oil pressure' });
  assert.ok(result.out.rpm < 0.5, 'propeller winding down');
  assert.equal(result.out.banner, 'Engine out');
  assert.match(result.panel, /OUT.*oil pressure/);
  assert.equal(result.restored, true);
  assert.equal(result.running, true);
});

test('every built-in task starts with the default aircraft, whatever the last flight left', async () => {
  await game.evaluate(setLevel, 'real');
  for (const id of BUILT_IN_TASKS) {
    await game.evaluate(() => {
      const service = window.SeaplaneSim.service('aircraft');
      service.load({ kg: 250, label: 'Leftovers' });
      service.setFuel(12);
      service.failEngine({ reason: 'test' });
    });
    await game.startTask(id, { seed: 2 });
    const state = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      return { payload: sim.aircraft.payloadKg, fuel: sim.aircraft.fuelKg, running: sim.aircraft.engine.running, cargo: sim.service('aircraft').payload().kg };
    });
    assert.deepEqual(state, { payload: 160, fuel: 180, running: true, cargo: 0 }, id);
  }
});

/** Page-side: registers a test mission that loads cargo and sets the fuel in its start(). */
function registerLoadedMission() {
  const sim = window.SeaplaneSim;
  sim.registerTask({
    id: 'test-loaded', title: 'Loaded', tag: 'Test', brief: 'Cargo from the start.',
    start() {
      const service = sim.service('aircraft');
      service.load({ kg: 300, label: 'Mail' });
      service.setFuel(100);
    },
    update() {},
  });
}

for (const level of ['off', 'real']) {
  test(`${level}: a mission's own load (in start) and the career's (on task:start) are aboard and weigh`, async () => {
    await game.evaluate(setLevel, level);
    await game.evaluate(registerLoadedMission);
    await game.startTask('test-loaded', { seed: 1 });
    await game.advance(0.5);
    const mission = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      return { cargo: sim.service('aircraft').payload(), fuel: sim.aircraft.fuelKg, mass: sim.plane.massKg, panel: document.querySelector('.ac-load').hidden };
    });
    assert.equal(mission.cargo.kg, 300);
    assert.equal(mission.cargo.label, 'Mail');
    const fuelWanted = level === 'real' ? 100 : 180; // the fuel is the setting's business
    assert.ok(Math.abs(mission.fuel - fuelWanted) < 0.1, `fuel ${mission.fuel} kg`);
    assert.ok(Math.abs(mission.mass - (1560 + 160 + 300 + mission.fuel)) < 0.01, `mass ${mission.mass} kg`);
    assert.equal(mission.panel, false, 'the load box shows whenever cargo is aboard');

    const career = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const off = sim.on('task:start', info => {
        if (!info.continued) sim.service('aircraft').load({ kg: 120, label: 'Groceries' });
      });
      await sim.startTask('free');
      off();
      return sim.service('aircraft').payload();
    });
    assert.equal(career.kg, 120);
    assert.equal(career.label, 'Groceries');
  });
}

test('Real: a heavier load gives a longer measured take-off run and the estimate tracks it', async () => {
  await game.evaluate(setLevel, 'real');
  await game.startTask('free', { seed: 1 });
  const runs = [];
  for (const cargoKg of [0, 400]) runs.push(await game.evaluate(measureTakeoff, { flaps: 1, cargoKg }));
  const [light, heavy] = runs;
  assert.ok(light && heavy, 'both took off');
  assert.equal(light.massKg > 1890 && light.massKg <= 1900, true, `light ${light.massKg}`);
  assert.ok(heavy.massKg > 2290, `heavy ${heavy.massKg}`);
  assert.ok(heavy.runM > light.runM * 1.5, `heavy ${heavy.runM} m vs ${light.runM} m`);
  for (const run of runs) {
    const error = Math.abs(run.estimateM / run.runM - 1);
    assert.ok(error < 0.15, `estimate ${run.estimateM} m vs measured ${run.runM} m`);
  }
});

test('fit: another airframe flies differently until the next task start; the default one is untouched', async () => {
  await game.evaluate(setLevel, 'off');
  await game.startTask('free', { seed: 1 });
  const standard = await game.evaluate(measureTakeoff, { flaps: 1, cargoKg: 300 });
  const fitted = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI });
    const fit = service.fit({ powerScale: 1.12, liftScale: 1.15, dragScale: 0.85, maxTakeoffMassKg: 2460, maxCargoKg: 750 });
    return { fit, defaults: service.defaultFit(), aircraft: { lift: sim.aircraft.liftScale, drag: sim.aircraft.dragScale, power: sim.aircraft.thrustScale() },
      limits: service.payload() };
  });
  assert.deepEqual(fitted.defaults, { emptyMassKg: 1560, fuelCapacityKg: 260, maxTakeoffMassKg: 2310, maxCargoKg: 600, powerScale: 1, liftScale: 1, dragScale: 1 });
  assert.deepEqual(fitted.fit, Object.assign({}, fitted.defaults, { powerScale: 1.12, liftScale: 1.15, dragScale: 0.85, maxTakeoffMassKg: 2460, maxCargoKg: 750 }));
  assert.deepEqual(fitted.aircraft, { lift: 1.15, drag: 0.85, power: 1.12 });
  assert.equal(fitted.limits.maxTakeoffMassKg, 2460);
  assert.equal(fitted.limits.maxCargoKg, 750);
  // the same take-off with the fit on (the helper's reset is a debug reset on the water: it restores the default aircraft, so fit after it)
  const better = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI });
    service.fit({ powerScale: 1.12, liftScale: 1.15 });
    service.load({ kg: 300, label: 'Test cargo' });
    const estimateM = service.estimateRun({ flapNotch: 1, headwindMs: 0 });
    const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
    let takeoff = null;
    const stop = sim.on('takeoff', event => { takeoff = event; });
    let rotated = false;
    sim.debug.setPilot((dt, plane) => {
      if (plane.kt > 51) rotated = true;
      return { pitch: rotated ? Math.max(-0.5, Math.min(0.5, (8 * Math.PI / 180 - plane.pitch) * 3)) : 0, roll: 0, yaw: 0, throttle: 1, flaps: 1 };
    });
    for (let t = 0; t < 120 && !takeoff; t += 0.5) sim.debug.advance(0.5);
    stop();
    sim.debug.setPilot(null);
    return takeoff ? { runM: Math.hypot(takeoff.x - start.x, takeoff.z - start.z), ias: takeoff.ias, estimateM } : null;
  });
  assert.ok(better, 'it took off');
  assert.ok(better.runM < standard.runM * 0.8, `more power and lift: ${better.runM} m against ${standard.runM} m`);
  assert.ok(better.ias < standard.ias - 1.5, `lifts off slower: ${better.ias} against ${standard.ias} m/s`);
  assert.ok(Math.abs(better.estimateM / better.runM - 1) < 0.2, `the estimate follows the fit: ${better.estimateM} m against ${better.runM} m`);

  await game.startTask('free', { seed: 1 });
  const again = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    return { lift: sim.aircraft.liftScale, drag: sim.aircraft.dragScale, power: sim.aircraft.engine.powerScale, max: sim.service('aircraft').payload().maxTakeoffMassKg };
  });
  assert.deepEqual(again, { lift: 1, drag: 1, power: 1, max: 2310 }, 'a task start gives the default aircraft');
  game.assertNoErrors();
});

test('estimateRun plans a run for other facts and matches takeoffRun for the present ones', async () => {
  await game.startTask('free', { seed: 1 });
  await game.advance(0.5);
  const runs = await game.evaluate(() => {
    const service = window.SeaplaneSim.service('aircraft');
    const massKg = service.payload().massKg;
    return {
      present: service.takeoffRun(),
      same: service.estimateRun({}),
      flaps: service.estimateRun({ flapNotch: 2, headwindMs: 0 }),
      heavy: service.estimateRun({ massKg: massKg + 400, flapNotch: 2, headwindMs: 0 }),
      headwind: service.estimateRun({ massKg: massKg + 400, flapNotch: 2, headwindMs: 6 }),
      tailwind: service.estimateRun({ massKg: massKg + 400, flapNotch: 2, headwindMs: -4 }),
      massAfter: service.payload().massKg,
      massBefore: massKg,
    };
  });
  assert.equal(runs.same, runs.present);
  assert.ok(runs.flaps < runs.present, `flaps 30 ${runs.flaps} m vs clean ${runs.present} m`);
  assert.ok(runs.heavy > runs.flaps, `${runs.heavy} m heavy vs ${runs.flaps} m`);
  assert.ok(runs.headwind < runs.heavy && runs.tailwind > runs.heavy, JSON.stringify(runs));
  assert.equal(runs.massAfter, runs.massBefore, 'planning puts nothing aboard');
});

test('the take-off read-out reads the water ahead and colours the margin', async () => {
  await game.evaluate(setLevel, 'real');
  await game.startTask('free', { seed: 1 });
  await game.advance(0.5);
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    const open = service.takeoffOutlook();
    // a shore 200 m ahead of a heavy aircraft
    const realHeight = sim.world.heightAt;
    const home = sim.world.home;
    const dirX = Math.sin(home.heading);
    const dirZ = -Math.cos(home.heading);
    sim.world.heightAt = (x, z) => ((x - home.x) * dirX + (z - home.z) * dirZ > 200 ? 5 : realHeight(x, z));
    sim.debug.reset({ x: home.x + 20, z: home.z, headingDeg: home.heading * 180 / Math.PI });
    service.load({ kg: 500, label: 'Rocks' });
    sim.debug.advance(0.5);
    const blocked = service.takeoffOutlook();
    const className = document.querySelector('.ac-status').className;
    sim.world.heightAt = realHeight;
    return { open, blocked, className };
  });
  assert.ok(result.open.waterM > result.open.runM, `open water ${result.open.waterM} m for a ${result.open.runM} m run`);
  assert.ok(result.blocked.waterM <= 200, `${result.blocked.waterM}`);
  assert.equal(result.blocked.margin, 'short');
  assert.match(result.className, /ac-to-short/);
});

test('cargo is left on the water with two presses; a task\'s own action keeps the button', async () => {
  await game.startTask('free', { seed: 1 });
  const steps = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('aircraft');
    const label = () => {
      const button = document.getElementById('b-act');
      return button.hidden ? null : document.getElementById('b-act-l').textContent;
    };
    service.load({ kg: 70, label: 'Mail' });
    sim.debug.advance(3);
    const seen = [label()];
    sim.ui.pressAction();
    seen.push(label());
    sim.ui.pressAction();
    seen.push(label(), service.payload().kg);
    sim.ui.pressAction();
    sim.debug.advance(5); // the confirmation runs out
    seen.push(label());
    sim.ui.pressAction();
    sim.ui.pressAction();
    seen.push(label(), service.payload().kg);
    return seen;
  });
  assert.deepEqual(steps, ['UNLOAD 50 KG', 'SURE? LEAVE 50 KG', 'UNLOAD 20 KG', 20, 'UNLOAD 20 KG', null, 0]);

  await game.startTask('school', { seed: 3 });
  const withTask = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('aircraft').load({ kg: 70 });
    sim.debug.advance(3);
    const button = document.getElementById('b-act');
    return button.hidden ? null : document.getElementById('b-act-l').textContent;
  });
  assert.notEqual(withTask, null);
  assert.doesNotMatch(withTask, /UNLOAD/, 'the task\'s action wins');
  game.assertNoErrors();
});

test('screenshots: the aircraft panel on the water and in the air, desktop and phone', async () => {
  await game.evaluate(setLevel, 'real');
  for (const size of ['desktop', 'phone']) {
    await game.setSize(size);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.service('aircraft').load({ kg: 180, label: 'Mail' }));
    await game.advance(3);
    await game.screenshot(path.join(ARTIFACTS, `aircraft-water-${size}.png`));
    await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 300, speed: 45 });
      sim.service('aircraft').load({ kg: 180, label: 'Mail' });
      sim.service('aircraft').failEngine({ reason: 'failure' });
    });
    await game.advance(0.5);
    await game.screenshot(path.join(ARTIFACTS, `aircraft-air-${size}.png`));
  }
  await game.setSize('desktop');
  game.assertNoErrors();
});
