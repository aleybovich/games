// The core seams features will drive: wind, aircraft mass, engine state, swell height.
// Defaults are covered by golden.test.js; here each seam is moved and must have its effect.
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { flyTakeoff, restoreDefaults } from '../harness/flights.mjs';

const WIND_MS = 10; // about 19 kt

let game;
let calmRun; // take-off run with every default, the yardstick for the comparisons below
before(async () => {
  game = await launchGame();
  await startInBay();
  calmRun = await game.evaluate(flyTakeoff, 90);
});
afterEach(() => game.evaluate(restoreDefaults));
after(() => game && game.close());

/** A free flight, the aircraft at rest in the middle of the bay (open water all round), nose north. */
async function startInBay() {
  await game.startTask('free');
  await game.evaluate(() => resetPlane(0, 0, 0)); /* global resetPlane */ // as a start there used to: the clock runs on
}

/** Page-side: installs a steady wind blowing toward (x, z) metres per second. */
function setSteadyWind([x, z]) {
  window.SeaplaneSim.env.wind = (px, py, pz, timeS, out) => {
    out.x = x;
    out.y = 0;
    out.z = z;
    return out;
  };
}

test('baseline: the default aircraft takes off in still air', () => {
  assert.ok(calmRun, 'took off');
  assert.ok(calmRun.runM > 100, `run ${calmRun.runM} m`);
  assert.ok(Math.abs(calmRun.ias - calmRun.gs) < 0.2, 'no wind: airspeed equals ground speed');
  assert.equal(calmRun.state.massKg, 1900);
});

test('wind: at rest facing a 10 m/s wind the airspeed reads the wind, the ground speed stays near zero', async () => {
  await startInBay(); // heading 0: the nose points north (-z)
  await game.evaluate(setSteadyWind, [0, WIND_MS]); // air moving south = a headwind
  await game.advance(0.5);
  const state = await game.snapshot();
  assert.ok(Math.abs(state.ias - WIND_MS) < 0.5, `airspeed ${state.ias} m/s`);
  assert.ok(state.gs < 0.5, `ground speed ${state.gs} m/s`);
  assert.deepEqual(state.wind, [0, 0, WIND_MS]);
});

test('wind: a headwind shortens the take-off run and lowers the ground speed at lift-off', async () => {
  await startInBay();
  await game.evaluate(setSteadyWind, [0, WIND_MS]);
  const windy = await game.evaluate(flyTakeoff, 90);
  assert.ok(windy, 'took off');
  assert.ok(windy.runM < calmRun.runM * 0.75, `headwind run ${windy.runM} m vs calm ${calmRun.runM} m`);
  assert.ok(windy.gs < calmRun.gs - WIND_MS * 0.6, `lift-off ground speed ${windy.gs} vs calm ${calmRun.gs}`);
  assert.ok(Math.abs(windy.ias - calmRun.ias) < 3, 'lifts off at about the same airspeed');
});

test('wind: a tailwind lengthens the take-off run', async () => {
  await startInBay();
  await game.evaluate(setSteadyWind, [0, -5]);
  const windy = await game.evaluate(flyTakeoff, 120);
  assert.ok(windy, 'took off');
  assert.ok(windy.runM > calmRun.runM * 1.15, `tailwind run ${windy.runM} m vs calm ${calmRun.runM} m`);
});

test('wind: an aircraft in a crosswind drifts with the air while its airspeed stays put', async () => {
  await startInBay();
  await game.evaluate(setSteadyWind, [WIND_MS, 0]); // air moving east
  const flown = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const D2R = Math.PI / 180;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 400, speed: 45 });
    const start = sim.debug.snapshot();
    sim.debug.setPilot((dt, plane) => ({
      pitch: Math.max(-0.5, Math.min(0.5, (3 * D2R - plane.pitch) * 3)), roll: 0, yaw: 0, throttle: 0.6, flaps: 0,
    }));
    sim.debug.advance(20);
    return { start, end: sim.debug.snapshot() };
  });
  assert.ok(Math.abs(flown.start.ias - 45) < 1e-6, 'placed at the requested airspeed');
  assert.ok(Math.abs(flown.start.vel[0] - WIND_MS) < 1e-6, 'ground velocity includes the wind');
  const drift = flown.end.pos[0] - flown.start.pos[0];
  assert.ok(drift > WIND_MS * 20 * 0.8, `drifted ${drift} m east in 20 s`);
  assert.ok(flown.end.gs > flown.end.ias, 'tracking across the wind: ground speed exceeds airspeed');
  assert.equal(flown.end.crashed, false);
});

test('wind: a sampler that throws or returns NaN is treated as still air', async () => {
  await startInBay();
  await game.evaluate(() => {
    window.SeaplaneSim.env.wind = () => {
      throw new Error('sampler bug');
    };
  });
  await game.advance(1);
  let state = await game.snapshot();
  assert.deepEqual(state.wind, [0, 0, 0]);
  const errors = game.clearErrors();
  assert.equal(errors.length, 1, 'reported once, not every step');
  assert.ok(errors[0].includes('sim.env.wind failed'));

  await game.evaluate(() => {
    window.SeaplaneSim.env.wind = (x, y, z, t, out) => {
      out.x = NaN;
      return out;
    };
  });
  await game.advance(1);
  state = await game.snapshot();
  assert.deepEqual(state.wind, [0, 0, 0]);
  assert.ok(Number.isFinite(state.pos[0] + state.pos[1] + state.pos[2]));
});

test('mass: a heavier aircraft needs a longer take-off run', async () => {
  await startInBay();
  await game.evaluate(() => {
    window.SeaplaneSim.aircraft.payloadKg += 400;
  });
  const heavy = await game.evaluate(flyTakeoff, 120);
  assert.ok(heavy, 'took off');
  assert.equal(heavy.state.massKg, 2300);
  assert.ok(heavy.runM > calmRun.runM * 1.2, `heavy run ${heavy.runM} m vs ${calmRun.runM} m`);
});

test('mass: a lighter aircraft needs a shorter take-off run', async () => {
  await startInBay();
  await game.evaluate(() => {
    const aircraft = window.SeaplaneSim.aircraft;
    aircraft.payloadKg = 80;
    aircraft.fuelKg = 40;
  });
  const light = await game.evaluate(flyTakeoff, 90);
  assert.ok(light, 'took off');
  assert.equal(light.state.massKg, 1560 + 80 + 40);
  assert.ok(light.runM < calmRun.runM * 0.9, `light run ${light.runM} m vs ${calmRun.runM} m`);
});

test('engine: with the engine off, full throttle gives no thrust and the propeller stops', async () => {
  await startInBay();
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.aircraft.engine.running = false;
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1 });
  });
  await game.advance(15);
  const state = await game.snapshot();
  assert.equal(state.throttle, 1);
  assert.ok(state.rpm < 0.001, `rpm ${state.rpm}`);
  assert.ok(state.gs < 0.3, `ground speed ${state.gs} m/s`);
  assert.ok(Math.hypot(state.pos[0], state.pos[2]) < 3, 'did not taxi away');
  const tach = await game.evaluate(() => {
    /* global rpmReadout */
    return rpmReadout();
  });
  assert.equal(tach, 0);
});

test('engine: a failure in flight turns the climb into a glide; a restart brings the power back', async () => {
  await startInBay();
  const flown = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const D2R = Math.PI / 180;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 600, speed: 45 });
    sim.debug.setPilot((dt, plane) => ({
      pitch: Math.max(-0.5, Math.min(0.5, (2 * D2R - plane.pitch) * 3)), roll: 0, yaw: 0, throttle: 1, flaps: 0,
    }));
    sim.debug.advance(10);
    const powered = sim.debug.snapshot();
    sim.aircraft.engine.running = false;
    sim.debug.advance(10);
    const dead = sim.debug.snapshot();
    sim.aircraft.engine.running = true;
    sim.debug.advance(10);
    return { powered, dead, restarted: sim.debug.snapshot() };
  });
  assert.ok(flown.powered.vs > 1, `climbing at ${flown.powered.vs} m/s with power`);
  assert.ok(flown.dead.vs < 0, `sinking at ${flown.dead.vs} m/s without`);
  assert.ok(flown.dead.vs < flown.powered.vs - 1.5, 'clearly worse than the powered climb');
  assert.ok(flown.dead.rpm < 0.01);
  assert.ok(flown.dead.ias < flown.powered.ias - 5, 'slowing down');
  assert.ok(flown.restarted.rpm > 0.9, 'engine spooled up again');
  assert.ok(flown.restarted.vs > flown.dead.vs + 1, 'recovering');
});

test('engine: half power gives a longer take-off run than full power', async () => {
  await startInBay();
  await game.evaluate(() => {
    window.SeaplaneSim.aircraft.engine.powerScale = 0.7;
  });
  const weak = await game.evaluate(flyTakeoff, 150);
  assert.ok(weak, 'took off');
  assert.ok(weak.runM > calmRun.runM * 1.3, `run ${weak.runM} m at 70% power vs ${calmRun.runM} m`);
});

test('sea: swellScale scales the waves for physics and reaches the water shader', async () => {
  await startInBay();
  const waves = await game.evaluate(async () => {
    /* global waterUniforms */
    const sim = window.SeaplaneSim;
    const at = () => [sim.world.waveAt(120, -340), sim.world.waveAt(-55, 78)];
    const original = at();
    sim.env.sea.swellScale = 2.5;
    const scaled = at();
    await sim.debug.renderFrames(1);
    const uniform = waterUniforms.uSwellScale.value;
    sim.env.sea.swellScale = 0;
    return { original, scaled, flat: at(), uniform };
  });
  assert.ok(Math.abs(waves.original[0]) > 0.001, 'there is a swell to scale');
  waves.original.forEach((height, i) => {
    assert.ok(Math.abs(waves.scaled[i] - height * 2.5) < 1e-12);
  });
  assert.deepEqual(waves.flat.map(Math.abs), [0, 0]);
  assert.equal(waves.uniform, 2.5);
});

test('sea: on a flat sea the aircraft floats level and still', async () => {
  await game.evaluate(() => {
    window.SeaplaneSim.env.sea.swellScale = 0;
  });
  await startInBay();
  await game.advance(10);
  const state = await game.snapshot();
  assert.ok(Math.abs(state.vs) < 0.01, `vertical speed ${state.vs}`);
  assert.ok(Math.abs(state.bank) < 0.002 && Math.abs(state.pitch) < 0.05, 'sits level');
});

test('no unexpected errors were logged', () => game.assertNoErrors());
