// How the aircraft handles in wind, on the water and around it: weathervaning, drifting at
// idle, holding a heading, landing into and across the wind, and a rough sea.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { flyLanding, flyTakeoff } from '../harness/flights.mjs';

let game;
before(async () => {
  game = await launchGame({ storage: { 'ff.set.wind': '"real"' } });
});
after(() => game && game.close());

/** A fresh flight heading north in a steady wind, or in the wind given, in open water 100 m east of the start: the
    home dock beside the start is solid, and drifting into it (or under its shed) is not what these measure. */
async function startInWind(spec) {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 100, z: 0, headingDeg: 0 }));
  await game.evaluate(wind => window.SeaplaneSim.service('wind').override(wind), spec);
}

/** Page-side: holds a control command for `seconds` and reports where the aircraft ended up. */
function holdControls([seconds, command]) {
  const sim = window.SeaplaneSim;
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  sim.debug.setControls(command);
  sim.debug.advance(seconds);
  sim.debug.setControls(null);
  return {
    heading: sim.plane.heading,
    east: sim.plane.pos.x - start.x,
    south: sim.plane.pos.z - start.z,
    crashed: sim.plane.crashed,
  };
}

/** Page-side: taxis for `seconds` holding heading north with the rudder at a fixed throttle. */
function taxiNorth([seconds, throttle]) {
  const sim = window.SeaplaneSim;
  let rudderSum = 0;
  let frames = 0;
  let worstOff = 0;
  sim.debug.setPilot((dt, plane) => {
    const off = ((plane.heading + 540) % 360) - 180;
    const yaw = Math.max(-1, Math.min(1, -off * 0.2));
    rudderSum += Math.abs(yaw);
    frames++;
    worstOff = Math.max(worstOff, Math.abs(off));
    return { pitch: 0, roll: 0, yaw, throttle, flaps: 0 };
  });
  sim.debug.advance(seconds);
  sim.debug.setPilot(null);
  return { worstOff, meanRudder: rudderSum / frames, crashed: sim.plane.crashed, north: -sim.plane.pos.z };
}

const IDLE = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 };
const offNorth = heading => Math.abs(((heading + 540) % 360) - 180);

test('at idle the aircraft weathervanes into the wind; in still air it keeps its heading', async () => {
  await startInWind({ speedKt: 15, fromDeg: 90 });
  const windy = await game.evaluate(holdControls, [30, IDLE]);
  assert.ok(Math.abs(windy.heading - 90) < 10, `nose at ${windy.heading} after 30 s in a wind from 090`);

  await startInWind({ speedKt: 6, fromDeg: 270 });
  const light = await game.evaluate(holdControls, [60, IDLE]);
  assert.ok(Math.abs(light.heading - 270) < 30, `a light wind does it too, slowly: nose at ${light.heading} after 60 s`);

  await startInWind({ speedKt: 0, fromDeg: 0 });
  const still = await game.evaluate(holdControls, [30, IDLE]);
  assert.ok(offNorth(still.heading) < 2, `still air: nose at ${still.heading}`);
});

test('at idle the aircraft sails downwind in a fresh wind and creeps ahead in a light one', async () => {
  await startInWind({ speedKt: 20, fromDeg: 0 }); // on the nose
  const fresh = await game.evaluate(holdControls, [40, IDLE]);
  assert.ok(fresh.south > 20, `sailed ${fresh.south} m backward in 40 s`);
  assert.ok(offNorth(fresh.heading) < 5, 'still facing the wind');

  await startInWind({ speedKt: 20, fromDeg: 90 }); // on the beam: it turns into the wind and drifts with it
  const beam = await game.evaluate(holdControls, [40, IDLE]);
  assert.ok(beam.east < -20, `drifted ${-beam.east} m downwind in 40 s`);

  await startInWind({ speedKt: 6, fromDeg: 0 });
  const light = await game.evaluate(holdControls, [40, IDLE]);
  assert.ok(light.south < -5, `idle thrust wins in 6 kt: ${-light.south} m ahead`);
});

test('holding a heading across the wind takes rudder, and in a strong wind power as well', async () => {
  await startInWind({ speedKt: 12, fromDeg: 90 });
  const moderate = await game.evaluate(taxiNorth, [25, 0.15]);
  assert.ok(moderate.worstOff < 12, `12 kt across: held within ${moderate.worstOff} degrees`);
  assert.ok(moderate.meanRudder > 0.15, `with ${moderate.meanRudder} of the rudder on average`);
  assert.equal(moderate.crashed, false);

  await startInWind({ speedKt: 0, fromDeg: 0 });
  const still = await game.evaluate(taxiNorth, [25, 0.15]);
  assert.ok(still.meanRudder < 0.03, `still air needs none: ${still.meanRudder}`);

  await startInWind({ speedKt: 22, fromDeg: 90 });
  const idleRudder = await game.evaluate(holdControls, [20, { ...IDLE, yaw: -1 }]);
  assert.ok(offNorth(idleRudder.heading) > 25, `22 kt across, idle, full rudder: the nose still swings to ${idleRudder.heading}`);
  await startInWind({ speedKt: 22, fromDeg: 90 });
  const withPower = await game.evaluate(taxiNorth, [20, 0.3]);
  assert.ok(withPower.worstOff < 20, `with power the rudder holds it within ${withPower.worstOff} degrees`);
  assert.equal(withPower.crashed, false);
});

test('landing into a 15 kt wind is slower over the water and shorter than landing downwind', async () => {
  await startInWind({ speedKt: 15, fromDeg: 0 });
  const intoWind = await game.evaluate(flyLanding, [0, 'straight']);
  await startInWind({ speedKt: 15, fromDeg: 180 });
  const downwind = await game.evaluate(flyLanding, [0, 'straight']);
  assert.equal(intoWind.crashed, false);
  assert.equal(downwind.crashed, false);
  assert.ok(intoWind.touchdown.gs < downwind.touchdown.gs - 12, `touchdown at ${intoWind.touchdown.gs} against ${downwind.touchdown.gs} m/s`);
  assert.ok(intoWind.rollOutM < downwind.rollOutM * 0.6, `run-out ${intoWind.rollOutM} m against ${downwind.rollOutM} m`);
});

test('a 15 kt crosswind landing is hard but doable: ignoring the drift ends badly, wing-low works', async () => {
  await startInWind({ speedKt: 15, fromDeg: 90 });
  const ignored = await game.evaluate(flyLanding, [0, 'straight']);
  assert.equal(ignored.crashed, true, 'touching down while drifting sideways');

  await startInWind({ speedKt: 15, fromDeg: 90 });
  const wingLow = await game.evaluate(flyLanding, [0, 'wing-low']);
  assert.equal(wingLow.crashed, false, wingLow.crashReason);
  assert.ok(wingLow.rollOutM > 50, 'ran out and stopped');

  await startInWind({ speedKt: 8, fromDeg: 90 });
  const light = await game.evaluate(flyLanding, [0, 'straight']);
  assert.equal(light.crashed, false, 'an 8 kt crosswind forgives');
});

test('a strong, gusty day with a Real sea: rough, but take-off and landing into the wind work', async () => {
  await game.evaluate(() => {
    const buttons = [...document.querySelectorAll('#settings [data-setting="waves"] .seg button')];
    buttons.find(button => button.textContent === 'Real').click();
  });
  await startInWind({ speedKt: 22, fromDeg: 0, gustKt: 29 });
  await game.advance(120); // let the sea build up to the wind
  const swell = await game.evaluate(() => window.SeaplaneSim.env.sea.swellScale);
  assert.ok(swell > 1.6, `swell scale ${swell}`);
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 0, z: 0, headingDeg: 0 }));
  const takeoff = await game.evaluate(flyTakeoff, 90);
  assert.ok(takeoff, 'took off');
  assert.equal(takeoff.state.crashed, false);
  const landing = await game.evaluate(flyLanding, [0, 'straight']);
  assert.equal(landing.crashed, false, landing.crashReason);
  assert.ok(landing.touchdown.gs < 20, `touchdown at ${landing.touchdown.gs} m/s over the water`);
});

test('no errors were logged', () => game.assertNoErrors());
