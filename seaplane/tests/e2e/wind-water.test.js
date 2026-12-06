// Reading the wind from the water (PLAN 1.1, piece 5): with Wind and Waves on Real each wind band
// gives its own sea, the lee of land is calm, the aircraft drifts the way the streaks point, and the
// fire smoke drifts with the wind.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const OPEN_WATER = { x: 1200, z: -500 }; // east of home: open water in a westerly (no land upwind for 1.2 km)
const LEE = { x: -500, z: 0 }; // west of the start, close under the land that shelters the home bay from a westerly
const WESTERLY_DEG = 285;

// what the water must show in each band (js/features/wind/config.js SEA, tests/unit/wind-sea.test.js)
const BANDS = [
  { name: 'calm', speedKt: 1, chop: [0.1, 0.3], whitecaps: [0, 0], streaks: false },
  { name: 'light', speedKt: 7, chop: [0.4, 1.1], whitecaps: [0, 0], streaks: true },
  { name: 'moderate', speedKt: 14, chop: [1.1, 1.5], whitecaps: [0.1, 0.35], streaks: true },
  { name: 'fresh', speedKt: 19, chop: [1.45, 1.75], whitecaps: [0.4, 0.7], streaks: true },
  { name: 'strong', speedKt: 25, chop: [1.7, 2], whitecaps: [0.75, 1], streaks: true },
];
const SETTLE_S = 150; // the sea follows the wind over about 25 s: six time constants

let game;
before(async () => {
  game = await launchGame({ storage: { 'ff.set.wind': '"real"', 'ff.set.waves': '"real"' } });
  await game.startTask('free', { seed: 1 });
  // the middle of the bay: open water all round, out of the lee of any shore
  await game.evaluate(() => resetPlane(0, 0, 0)); /* global resetPlane */
});
after(() => game && game.close());

/** Page-side: fixes a steady wind, lets the sea settle to it and reads the sea. */
function settleInWind([speedKt, fromDeg, seconds]) {
  const sim = window.SeaplaneSim;
  sim.service('wind').override({ speedKt, fromDeg, gustKt: speedKt });
  sim.debug.advance(seconds);
  return { ...sim.env.sea };
}

test('every wind band has its own sea, and the water shows where the wind goes', async () => {
  for (const band of BANDS) {
    const sea = await game.evaluate(settleInWind, [band.speedKt, WESTERLY_DEG, SETTLE_S]);
    const where = `${band.name} (${band.speedKt} kt)`;
    assert.ok(sea.chop >= band.chop[0] - 0.01 && sea.chop <= band.chop[1] + 0.01, `${where}: chop ${sea.chop}`);
    assert.ok(sea.whitecaps >= band.whitecaps[0] - 0.01 && sea.whitecaps <= band.whitecaps[1] + 0.01, `${where}: whitecaps ${sea.whitecaps}`);
    const length = Math.hypot(sea.windDirX, sea.windDirZ);
    if (!band.streaks) {
      assert.equal(length, 0, `${where}: no direction on the water in a calm`);
      continue;
    }
    // from 285 the air goes toward 105: east and a little south (+z)
    assert.ok(Math.abs(length - 1) < 1e-9);
    assert.ok(sea.windDirX > 0.95 && sea.windDirZ > 0.2 && sea.windDirZ < 0.3, `${where}: toward ${sea.windDirX}, ${sea.windDirZ}`);
  }
  game.assertNoErrors();
});

test('the lee of land is calm on the water and in the air the aircraft feels', async () => {
  const found = await game.evaluate(([lee, open]) => {
    const sim = window.SeaplaneSim;
    const sea = sim.env.sea;
    const wind = sim.service('wind');
    const speedAt = point => {
      const air = wind.sampleAt({ x: point.x, y: 2, z: point.z });
      return Math.hypot(air.x, air.z);
    };
    return {
      shelterLee: sim.world.shelterAt(lee.x, lee.z, sea.windDirX, sea.windDirZ),
      shelterOpen: sim.world.shelterAt(open.x, open.z, sea.windDirX, sea.windDirZ),
      airLee: speedAt(lee),
      airOpen: speedAt(open),
      rule: { ...sim.env.shelterRule },
    };
  }, [LEE, OPEN_WATER]);
  assert.ok(found.shelterLee > 0.95, `in the lee: ${found.shelterLee}`);
  assert.equal(found.shelterOpen, 0, 'open water east of home');
  // the water shader keeps this share of the ripples in a full lee and no whitecaps there (ARCHITECTURE 4.4.2)
  assert.equal(found.rule.chopInLee, 0.15);
  assert.ok(found.airLee < found.airOpen * 0.45, `the surface wind drops in the lee: ${found.airLee} against ${found.airOpen} m/s`);
});

/** Page-side: puts the aircraft afloat at a point, idles for `seconds` and reports the drift. */
function driftAtIdle([point, seconds]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: point.x, z: point.z, headingDeg: 0 });
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.debug.advance(seconds);
  sim.debug.setControls(null);
  return { dx: sim.plane.pos.x - start.x, dz: sim.plane.pos.z - start.z, sea: { ...sim.env.sea }, heading: sim.plane.heading };
}

test('at idle on open water the aircraft drifts the way the streaks point, and hardly at all in the lee', async () => {
  await game.evaluate(settleInWind, [22, WESTERLY_DEG, 5]);
  const open = await game.evaluate(driftAtIdle, [OPEN_WATER, 60]);
  const distance = Math.hypot(open.dx, open.dz);
  assert.ok(distance > 25, `drifted ${distance} m in 60 s`);
  const along = (open.dx * open.sea.windDirX + open.dz * open.sea.windDirZ) / distance;
  assert.ok(along > Math.cos((25 * Math.PI) / 180), `the drift runs with the streaks (cosine ${along})`);
  assert.ok(Math.abs(((open.heading - WESTERLY_DEG + 540) % 360) - 180) < 15, `nose into the wind: ${open.heading}`);

  const lee = await game.evaluate(driftAtIdle, [LEE, 60]);
  const leeDistance = Math.hypot(lee.dx, lee.dz);
  assert.ok(leeDistance < distance * 0.5, `in the lee: ${leeDistance} m against ${distance} m`);
  game.assertNoErrors();
});

/** Page-side: flies a few frames of the fire task and reads the mean horizontal velocity of its smoke. The smoke is
 * emitted and drifts with simulation time (stepWorldMotion, once per simulation frame), so drawing alone makes none. */
function fireSmoke(frames) {
  /* global smoke */
  const sim = window.SeaplaneSim;
  smoke.clear(); // only the puffs of this flight
  for (let i = 0; i < frames; i++) sim.debug.frame(1 / 60);
  let vx = 0;
  let vz = 0;
  for (let i = 0; i < smoke.n; i++) {
    vx += smoke.vel[i * 3];
    vz += smoke.vel[i * 3 + 2];
  }
  return { count: smoke.n, vx: vx / smoke.n, vz: vz / smoke.n };
}

test('fire smoke drifts with the wind; with the wind off it keeps its old slow drift', async () => {
  await game.startTask('fire', { seed: 3 });
  await game.evaluate(() => window.SeaplaneSim.service('wind').override({ speedKt: 20, fromDeg: 0, gustKt: 20 }));
  await game.evaluate(() => window.SeaplaneSim.debug.advance(1));
  const windy = await game.evaluate(fireSmoke, 8);
  assert.ok(windy.count > 0, 'there is smoke');
  // from the north at 20 kt (10.3 m/s, less at the aircraft if it sits in a lee): the smoke goes south (+z)
  assert.ok(windy.vz > 4 && Math.abs(windy.vx) < 2.5, `smoke drifts at ${windy.vx}, ${windy.vz} m/s`);

  await game.evaluate(() => {
    const buttons = [...document.querySelectorAll('#settings [data-setting="wind"] .seg button')];
    buttons.find(button => button.textContent === 'Off').click();
  });
  await game.startTask('fire', { seed: 3 });
  const still = await game.evaluate(fireSmoke, 8);
  assert.ok(still.count > 0);
  assert.ok(still.vx > 1.5 && still.vx < 4 && still.vz > 0.5 && still.vz < 3, `old drift: ${still.vx}, ${still.vz} m/s`);
  game.assertNoErrors();
});
