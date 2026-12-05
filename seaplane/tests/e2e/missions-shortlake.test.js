// Short lake (js/features/missions/shortlake): the lake and load are planned so the job is tight
// but solvable, the load comes aboard at the buoy, the planned departure really gets out in the
// flight physics (and a careless one does not), the score is the share of the load that got out.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const ID = 'shortlake';

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Starts the mission and returns its plan (the mission:planned event, sent on the first update). */
async function startShortLake(seed) {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    window.__plan = null;
    window.__stopPlan && window.__stopPlan();
    window.__stopPlan = sim.on('mission:planned', plan => {
      window.__plan = plan;
    });
  });
  await game.startTask(ID, { seed });
  await game.advance(0.1);
  return game.evaluate(() => window.__plan);
}

const hud = () => game.evaluate(async () => {
  await window.SeaplaneSim.debug.renderFrames(2); // the HUD target read-out is drawn from the second rendered frame
  return {
    title: document.getElementById('obj-t').textContent,
    text: document.getElementById('obj-s').textContent,
    target: !document.getElementById('h-brg').hidden,
  };
});

const resultScreen = () => game.evaluate(() => ({
  hidden: document.getElementById('result').hidden,
  title: document.getElementById('r-title').textContent,
  text: document.getElementById('r-text').textContent,
  stats: [...document.querySelectorAll('#r-stats > div')].map(div => div.textContent),
}));

const cargoKg = () => game.evaluate(() => window.SeaplaneSim.service('aircraft').payload().kg);

/** Page side: puts the aircraft at rest at the buoy, pointing along the planned run, and waits for the load. */
function stopAtBuoy(plan) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: plan.buoy.x, z: plan.buoy.z, headingDeg: (plan.pond.run.heading * 180) / Math.PI });
  sim.debug.advance(3.5);
  return sim.service('aircraft').payload().kg;
}

/**
 * Page side: the departure from where the aircraft sits: full power and `flaps`, rotate at
 * rotateKt, hold pitchDeg nose-up; from 20 m up a turn (25 degrees of bank at most) onto
 * exitDeg. Runs until the task ends or 90 s. Returns { mode, crashed, reason, liftoffM }.
 */
function flyOut([runDeg, exitDeg, flaps, rotateKt, pitchDeg]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const start = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  let rotated = false;
  let turning = false;
  let liftoffM = null;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > rotateKt) rotated = true;
    if (!plane.onWater && plane.pos.y > 20) turning = true;
    const wanted = (turning ? exitDeg : runDeg) * D2R;
    const off = Math.atan2(Math.sin(wanted - plane.heading * D2R), Math.cos(wanted - plane.heading * D2R));
    const bank = plane.onWater ? 0 : clamp((off / D2R) * 1.5, 25) * D2R;
    return {
      pitch: rotated ? clamp((pitchDeg * D2R - plane.pitch) * 3, 0.5) : 0,
      roll: clamp(bank / (60 * D2R), 1),
      yaw: plane.onWater ? clamp(off * 2, 0.3) : 0,
      throttle: 1,
      flaps,
    };
  });
  for (let t = 0; t < 90 && sim.mode() === 'fly'; t += 0.25) {
    sim.debug.advance(0.25);
    if (liftoffM === null && !sim.plane.onWater) liftoffM = Math.hypot(sim.plane.pos.x - start.x, sim.plane.pos.z - start.z);
  }
  sim.debug.setPilot(null);
  return { mode: sim.mode(), crashed: sim.plane.crashed, reason: sim.plane.crashReason, liftoffM };
}

const DEG = 180 / Math.PI;
const departure = (plan, flaps) => [plan.pond.run.heading * DEG, plan.pond.run.exitHeading * DEG, flaps, 52, 11];

/** Seeds that pick each of the tight lakes near home (found by the first test). */
const seedsByLake = new Map();

test('short lake starts at several seeds: a tight lake, a load to size, a marker on the buoy', async () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const plan = await startShortLake(seed);
    assert.ok(plan, 'planned');
    assert.equal(plan.pond.decision, true, 'a lake where the load is a decision');
    assert.ok(plan.offeredKg > plan.pond.sureKg, `${plan.offeredKg} kg offered, ${plan.pond.sureKg} kg sure`);
    assert.ok(plan.baseMassKg + plan.offeredKg <= 2310, 'never over the maximum take-off mass');
    const start = await hud();
    assert.match(start.text, /km .* of home: land there and stop at the yellow buoy\. \d+ kg of drill cores waiting/);
    assert.equal(start.target, true, 'the buoy is the target');
    const key = Math.round(plan.pond.x) + ',' + Math.round(plan.pond.z);
    if (!seedsByLake.has(key)) seedsByLake.set(key, seed);
    await game.advance(10);
    assert.equal((await game.snapshot()).mode, 'fly');
  }
  assert.ok(seedsByLake.size >= 2, `lakes used: ${[...seedsByLake.keys()].join(' | ')}`);
  game.assertNoErrors();
});

test('the load comes aboard at the buoy, and the planned departure gets all of it out', async () => {
  for (const seed of seedsByLake.values()) {
    const plan = await startShortLake(seed);
    assert.equal(await game.evaluate(stopAtBuoy, plan), plan.offeredKg, 'loaded at the buoy');
    const loaded = await hud();
    assert.match(loaded.title, /get out/);
    assert.match(loaded.text, new RegExp(plan.offeredKg + ' kg aboard'));
    const readout = await game.evaluate(() => {
      const service = window.SeaplaneSim.service('aircraft');
      const waterM = service.takeoffOutlook().waterM;
      return { waterM, flapsUpM: service.estimateRun({ flapNotch: 0 }), flaps30M: service.estimateRun({ flapNotch: 2 }) };
    });
    assert.ok(readout.flapsUpM * 1.1 > readout.waterM, `flaps up: short ${JSON.stringify(readout)}`);
    assert.ok(readout.flaps30M * 1.5 <= readout.waterM, `flaps 30: ok ${JSON.stringify(readout)}`);
    const flight = await game.evaluate(flyOut, departure(plan, 2));
    assert.equal(flight.mode, 'result', JSON.stringify(flight));
    const result = await resultScreen();
    assert.match(result.title, /complete/, result.text);
    assert.ok(result.stats.includes('Load out100%'), result.stats.join(' | '));
    assert.equal(await cargoKg(), 0, 'the end of the mission takes the cargo off');
  }
  game.assertNoErrors();
});

test('flaps up with the full load does not get out of the lake', async () => {
  for (const seed of seedsByLake.values()) {
    const plan = await startShortLake(seed);
    await game.evaluate(stopAtBuoy, plan);
    const flight = await game.evaluate(flyOut, [plan.pond.run.heading * DEG, plan.pond.run.exitHeading * DEG, 0, 65, 8]);
    assert.equal(flight.crashed, true, JSON.stringify(flight));
    const result = await resultScreen();
    assert.match(result.title, /Crashed/);
  }
  game.assertNoErrors();
});

test('crates left with UNLOAD lower the score; leaving all of them fails', async () => {
  const seed = seedsByLake.values().next().value;
  const plan = await startShortLake(seed);
  await game.evaluate(stopAtBuoy, plan);
  const left = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.pressAction();
    sim.ui.pressAction();
    sim.debug.advance(0.5);
    return sim.service('aircraft').payload().kg;
  });
  assert.equal(left, plan.offeredKg - 50);
  await game.evaluate(flyOut, departure(plan, 2));
  const result = await resultScreen();
  assert.match(result.title, /complete/);
  const share = Math.round(((plan.offeredKg - 50) / plan.offeredKg) * 100);
  assert.ok(result.stats.includes(`Load out${share}%`), result.stats.join(' | '));
  assert.ok(result.stats.includes('Left at the lake50 kg'), result.stats.join(' | '));

  await startShortLake(seed);
  assert.equal(await game.evaluate(stopAtBuoy, plan), plan.offeredKg, 'loaded again');
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    while (sim.service('aircraft').payload().kg > 0) {
      sim.ui.pressAction();
      sim.ui.pressAction();
      sim.debug.advance(0.5);
    }
  });
  await game.evaluate(flyOut, departure(plan, 2));
  const empty = await resultScreen();
  assert.match(empty.title, /Load left behind/, empty.text + empty.stats.join(" | "));
  game.assertNoErrors();
});

test('stopping away from the buoy loads nothing', async () => {
  const plan = await startShortLake(seedsByLake.values().next().value);
  const kg = await game.evaluate(([buoy, heading]) => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: buoy.x + Math.sin(heading) * 120, z: buoy.z - Math.cos(heading) * 120, headingDeg: (heading * 180) / Math.PI });
    sim.debug.advance(5);
    return sim.service('aircraft').payload().kg;
  }, [plan.buoy, plan.pond.run.heading]);
  assert.equal(kg, 0);
  assert.match((await hud()).title, /fly in/);
  game.assertNoErrors();
});

test('in a real wind the job is planned for it: still a lake, a load within limits, no errors', async () => {
  const clickWind = value => {
    const row = document.querySelector('#settings [data-setting="wind"]');
    row.querySelectorAll('.seg button')[{ off: 0, easy: 1, real: 2 }[value]].click();
  };
  await game.evaluate(clickWind, 'real');
  try {
    for (const seed of [21, 22, 23, 24]) {
      const plan = await startShortLake(seed);
      assert.ok(plan.offeredKg >= 0 && plan.baseMassKg + plan.offeredKg <= 2310, JSON.stringify(plan.offeredKg));
      await game.advance(10);
      assert.equal((await game.snapshot()).mode, 'fly');
    }
  } finally {
    await game.evaluate(clickWind, 'off');
  }
  game.assertNoErrors();
});
