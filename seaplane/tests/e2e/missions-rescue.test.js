// Search and rescue in the browser: a tip in words and no marker until the party is in sight,
// spotting needs a clear line of sight, the mission can be completed (land, taxi, stop), a firm
// landing scores lower, and the search is called off after the time limit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const ID = 'rescue';
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

async function startRescue(seed) {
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

const hud = () => game.evaluate(async () => {
  await window.SeaplaneSim.debug.renderFrames(1); // the HUD's target read-out is drawn with the frame
  return {
    title: document.getElementById('obj-t').textContent,
    text: document.getElementById('obj-s').textContent,
    target: !document.getElementById('h-brg').hidden,
  };
});

/**
 * Page side: puts the aircraft `distanceM` from the party out over its water (the way the
 * pickup lies from the camp), `heightM` up, looking at it, for a second.
 */
function lookFrom([target, distanceM, heightM]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const out = target.seaward;
  const x = target.x + Math.sin(out) * distanceM;
  const z = target.z - Math.cos(out) * distanceM;
  sim.debug.reset({ x, z, headingDeg: out / D2R + 180, y: heightM, speed: 40 });
  sim.debug.advance(1);
}

/**
 * Page side: lands on the target's landing water along its lane ('gentle' flares, 'firm' does not),
 * then taxis to the pickup and stops. Returns the mode at the end.
 */
function landAndTaxi([target, style]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const pickup = target.pickup;
  sim.debug.reset({ x: target.landing.x, z: target.landing.z, headingDeg: target.landing.heading / D2R, y: 30, speed: 34 });
  sim.debug.setPilot((dt, plane) => {
    if (!plane.onWater) {
      const height = plane.pos.y - 2.2;
      const attitude = style === 'firm' ? -1 * D2R : (height < 6 ? 5 : 0) * D2R;
      return { pitch: clamp((attitude - plane.pitch) * 3, 0.5), roll: clamp(-plane.bank, 0.4), yaw: 0, throttle: 0, flaps: 2 };
    }
    const dx = pickup.x - plane.pos.x;
    const dz = pickup.z - plane.pos.z;
    const distance = Math.hypot(dx, dz);
    const off = ((Math.atan2(dx, -dz) / D2R - plane.heading + 540) % 360) - 180;
    const slow = plane.groundSpeed < 6;
    const turning = Math.abs(off) > 40;
    const cruise = distance > 120 ? 0.25 : 0.12;
    const throttle = !slow || distance < 35 ? 0 : turning ? 0.06 : cruise;
    return { pitch: 0, roll: 0, yaw: slow ? clamp(off * 0.04, 0.6) : 0, throttle, flaps: 0 };
  });
  for (let t = 0; t < 240 && sim.mode() === 'fly'; t += 0.5) sim.debug.advance(0.5);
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

const scoreOf = result => Number(/Score(\d+)/.exec(result.stats.find(s => s.startsWith('Score')))[1]);

test('search and rescue starts at several seeds with a tip in words and no marker', async () => {
  for (const seed of [1, 2, 3, 4]) {
    const plan = await startRescue(seed);
    await game.advance(0.1);
    assert.match(plan.tip, /(Smoke|skiff).* (of home|of \w+ \w+), .*km/, plan.tip);
    const start = await hud();
    assert.match(start.text, /reported/);
    assert.equal(start.target, false, 'no target marker at the start');
    await game.advance(20);
    const later = await hud();
    assert.equal(later.target, false, 'still none: the party is out of sight');
    assert.equal((await game.snapshot()).mode, 'fly');
  }
  game.assertNoErrors();
});

test('the tip gives this flight\'s wind, rolled after the mission starts', async () => {
  const clickWind = value => {
    const row = document.querySelector('#settings [data-setting="wind"]');
    const index = { off: 0, easy: 1, real: 2 }[value];
    row.querySelectorAll('.seg button')[index].click();
  };
  await game.evaluate(clickWind, 'real');
  try {
    for (const seed of [11, 12, 13]) {
      await startRescue(seed);
      await game.advance(0.1);
      const flight = await game.evaluate(() => {
        const report = window.SeaplaneSim.service('wind').report();
        return { report, text: document.getElementById('obj-s').textContent };
      });
      const words = flight.report.calm || flight.report.speedKt < 3 ? /calm/ : new RegExp('at ' + Math.round(flight.report.speedKt) + ' kt');
      assert.match(flight.text, words, JSON.stringify(flight));
    }
  } finally {
    await game.evaluate(clickWind, 'off');
  }
  game.assertNoErrors();
});

test('the party\'s smoke reads the wind through the wind service, not the aircraft\'s sampler', async () => {
  const clickWind = value => {
    const row = document.querySelector('#settings [data-setting="wind"]');
    row.querySelectorAll('.seg button')[{ off: 0, real: 2 }[value]].click();
  };
  await game.evaluate(clickWind, 'real');
  try {
    await startRescue(11);
    await game.advance(0.1);
    // sim.env.wind is the aircraft's sampler (it tracks the terrain along the flight): only physics may call it
    const calls = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      const sampler = sim.env.wind;
      let count = 0;
      sim.env.wind = (x, y, z, t, out) => {
        count++;
        return sampler(x, y, z, t, out);
      };
      sim.debug.advance(1);
      sim.env.wind = sampler;
      return { count, steps: Math.round(1 / sim.debug.stepSeconds) };
    });
    assert.equal(calls.count, calls.steps, JSON.stringify(calls));
  } finally {
    await game.evaluate(clickWind, 'off');
  }
  game.assertNoErrors();
});

test('the party is spotted only close by with a clear line of sight', async () => {
  const plan = await startRescue(5);
  await game.evaluate(lookFrom, [plan.target, 3500, 400]);
  assert.equal((await hud()).target, false, 'too far to see');
  await game.evaluate(lookFrom, [plan.target, 900, 300]);
  const seen = await hud();
  assert.equal(seen.target, true, 'in sight: the marker appears');
  assert.match(seen.title, /pick up/);
  game.assertNoErrors();
});

test('search and rescue can be completed; a firm landing scores lower than a gentle one', async () => {
  const scores = {};
  for (const style of ['gentle', 'firm']) {
    const plan = await startRescue(6);
    await game.evaluate(lookFrom, [plan.target, 900, 300]);
    assert.equal(await game.evaluate(landAndTaxi, [plan.target, style]), 'result');
    const result = await resultScreen();
    assert.match(result.title, /complete/, result.text);
    assert.ok(result.stats.some(s => s.startsWith('Time')));
    scores[style] = scoreOf(result);
  }
  assert.ok(scores.gentle - scores.firm >= 5, JSON.stringify(scores));
  game.assertNoErrors();
});

test('the search is called off after the time limit', async () => {
  await startRescue(7);
  const run = await game.advance(15 * 60 + 2);
  assert.equal(run.mode, 'result');
  const result = await resultScreen();
  assert.match(result.title, /called off/);
  game.assertNoErrors();
});
