// Scenic flight in the browser: starts cleanly, can be completed, smooth flying scores higher
// than rough flying, a fed-up passenger ends it, and nothing is left behind afterwards.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { flyLanding } from '../harness/flights.mjs';

const ID = 'scenic';
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Starts the mission and returns the layout it announced (mission:planned). */
async function startScenic(seed) {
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

/**
 * Page side: flies past every sight. For each one the aircraft is put 700 m short of it, heading
 * straight at it along the lowest way in, clear of the ground on the way and low enough to count, and
 * flown for 18 s by `style`: 'gentle' holds wings level with soft corrections, 'rough' saws the
 * stick from side to side and up and down.
 */
function flyTour([sights, style]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const highestGround = (x, z, dx, dz, lengthM) => {
    let highest = 0;
    for (let d = 0; d <= lengthM; d += 20) highest = Math.max(highest, sim.world.heightAt(x + dx * d, z + dz * d));
    return highest;
  };
  const lowestApproach = sight => {
    let best = null;
    for (let k = 0; k < 16; k++) {
      const heading = (k / 16) * Math.PI * 2;
      const dx = Math.sin(heading);
      const dz = -Math.cos(heading);
      const ground = highestGround(sight.x - dx * 700, sight.z - dz * 700, dx, dz, 1000);
      if (!best || ground < best.ground) best = { heading, dx, dz, ground };
    }
    return best;
  };
  for (const sight of sights) {
    const { heading, dx, dz, ground } = lowestApproach(sight); // like a pilot: along the valley, not into the wall
    const x = sight.x - dx * 700;
    const z = sight.z - dz * 700;
    const y = Math.max(Math.max(sight.y, 0) + 100, ground + 60);
    sim.debug.reset({ x, z, headingDeg: heading / D2R, y, speed: 42 });
    let t = 0;
    sim.debug.setPilot((dt, plane) => {
      t += dt;
      if (style === 'rough') return { pitch: Math.sin(t * 5) * 0.8, roll: Math.sign(Math.sin(t * 1.3)), yaw: 0, throttle: 0.6, flaps: 0 };
      return { pitch: clamp(-plane.vs * 0.05 - plane.pitch * 0.5, 0.3), roll: clamp(-plane.bank * 0.5, 0.3), yaw: 0, throttle: 0.55, flaps: 0 };
    });
    sim.debug.advance(18);
    if (sim.mode() !== 'fly') break;
  }
  sim.debug.setPilot(null);
  const gauge = document.querySelector('.mis-comfort .val');
  return { mode: sim.mode(), crashed: sim.plane.crashed, comfort: gauge ? Number(gauge.textContent) : null };
}

function resultScreen() {
  return game.evaluate(() => ({
    hidden: document.getElementById('result').hidden,
    title: document.getElementById('r-title').textContent,
    text: document.getElementById('r-text').textContent,
    stats: [...document.querySelectorAll('#r-stats > div')].map(div => div.textContent),
  }));
}

test('scenic flight starts with several seeds, plans 3 or 4 sights and survives 20 s', async () => {
  for (const seed of [1, 2, 3, 4]) {
    const plan = await startScenic(seed);
    assert.ok(plan.sights.length >= 3 && plan.sights.length <= 4, `seed ${seed}: ${plan.sights.length} sights`);
    const run = await game.advance(20);
    assert.equal(run.mode, 'fly');
    const hud = await game.evaluate(() => ({
      objective: document.getElementById('obj-t').textContent,
      gauge: Boolean(document.querySelector('#hud .mis-comfort')),
    }));
    assert.match(hud.objective, /Scenic flight/);
    assert.ok(hud.gauge, 'the comfort gauge is in the HUD');
  }
  game.assertNoErrors();
});

test('scenic flight can be completed: fly past every sight gently, land near the buoy, stop', async () => {
  const plan = await startScenic(5);
  const tour = await game.evaluate(flyTour, [plan.sights, 'gentle']);
  assert.equal(tour.mode, 'fly');
  assert.ok(tour.comfort >= 95, `gentle flying kept comfort at ${tour.comfort}`);
  const objective = await game.evaluate(() => document.getElementById('obj-t').textContent);
  assert.match(objective, /home/, 'every sight shown, now home');
  // back along the take-off lane towards home: touchdown out in the lane, stopped short of the buoy
  const home = await game.evaluate(() => window.SeaplaneSim.world.home);
  const aim = { x: home.x + Math.sin(home.heading) * 400, z: home.z - Math.cos(home.heading) * 400 };
  const landing = await game.evaluate(flyLanding, [home.heading * 180 / Math.PI + 180, 'straight', aim]);
  assert.equal(landing.crashed, false);
  await game.advance(30);
  const result = await resultScreen();
  assert.equal(result.hidden, false, 'the result screen is up');
  assert.match(result.title, /complete/);
  assert.ok(result.stats.some(s => s.startsWith('Comfort')), result.stats.join(' | '));
  assert.ok(result.stats.some(s => s.startsWith('Best')));
  const comfort = Number(/Comfort(\d+)/.exec(result.stats.find(s => s.startsWith('Comfort')))[1]);
  assert.ok(comfort >= 85, `final comfort ${comfort}`);
  game.assertNoErrors();
});

test('rough flying costs the passenger far more than gentle flying on the same tour', async () => {
  const plan = await startScenic(6);
  const gentle = await game.evaluate(flyTour, [plan.sights.slice(0, 2), 'gentle']);
  await startScenic(6);
  const rough = await game.evaluate(flyTour, [plan.sights.slice(0, 2), 'rough']);
  assert.ok(gentle.comfort - rough.comfort >= 25, `gentle ${gentle.comfort}, rough ${rough.comfort}`);
  game.assertNoErrors();
});

test('a passenger shaken down to zero ends the flight, and nothing is left behind', async () => {
  await game.startTask('free', { seed: 1 }); // whatever an earlier test left running ends before the service is watched
  const calls = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    window.__atmosphere = [];
    sim.provide('atmosphere', {
      override: o => window.__atmosphere.push(['override', o.time]),
      clearOverride: () => window.__atmosphere.push(['clear']),
    });
    return window.__atmosphere.length;
  });
  assert.equal(calls, 0);
  const plan = await startScenic(7);
  const loop = plan.sights.concat(plan.sights, plan.sights, plan.sights);
  const tour = await game.evaluate(flyTour, [loop, 'rough']);
  assert.equal(tour.mode, 'result');
  const result = await resultScreen();
  assert.match(result.title, /airsick/);
  const after = await game.evaluate(() => ({
    gauge: Boolean(document.querySelector('.mis-comfort')),
    atmosphere: window.__atmosphere,
  }));
  assert.equal(after.gauge, false, 'the gauge is gone');
  assert.deepEqual(after.atmosphere, [['override', 19.25], ['clear']], 'golden hour asked for and cleared');
  await game.evaluate(() => window.SeaplaneSim.provide('atmosphere', {})); // a service without overrides: ignored
  game.assertNoErrors();
});
