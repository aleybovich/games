// Water bomber (the built-in `fire` task): only water that lands on the fire counts. A drop released clearly short
// of the fire does not complete the mission and says how far short it fell; a drop to the side says which side; a
// drop placed so the water lands on the fire puts it out. What is drawn and what is scored are the same point.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'fire');
const SEED = 7;
let game;
before(async () => {
  // the drop's own verdict and feedback, at once: the replay that plays first with Drop replay On is drop-replay.test.js
  game = await launchGame({ size: 'phone', storage: { 'ff.set.dropReplay': '"off"' } });
});
after(() => game && game.close());

/**
 * Page side: the test fire (tests/harness/fire-task.mjs) with a full tank, the aircraft flown level over the fire along the approach with the
 * lowest ground, `aglM` above the fire at `speed` m/s, `sideM` to the right of it. DROP is pressed `shortM` before
 * the fire (null: where the model says the water will land on it). Flown until the water lands (`waitS` more
 * seconds at most). Returns what the pilot saw and what the task recorded.
 */
async function flyDrop([seed, shortM, sideM, aglM, speed, waitS]) {
  const sim = window.SeaplaneSim;
  sim.debug.setTaskSeed(seed);
  window.__registerFireTask(); // the test fire (tests/harness/fire-task.mjs)
  await sim.startTask('fire');
  const task = sim.tasks.find(t => t.id === 'fire');
  const fire = task.fire;
  // the approach over the lowest ground, out of 16 directions
  let best = null;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    const ux = Math.sin(a);
    const uz = -Math.cos(a);
    let top = -1e9;
    for (let d = -600; d <= 300; d += 20) top = Math.max(top, sim.world.heightAt(fire.x + ux * d, fire.z + uz * d));
    if (!best || top < best.top) best = { top, ux, uz, headingDeg: a * 180 / Math.PI };
  }
  const { ux, uz, headingDeg } = best;
  const y = fire.y + aglM;
  if (shortM == null) {
    const cfg = WATER_DROP_CFG;
    const release = dropRelease({ x: 0, y, z: 0 }, { x: ux * speed, y: 0, z: uz * speed }, 0, 0, cfg);
    shortM = dropImpact(release, () => fire.y, cfg).throwM;
  }
  const runUp = 100;
  sim.debug.reset({
    x: fire.x - ux * (shortM + runUp) - uz * sideM,
    z: fire.z - uz * (shortM + runUp) + ux * sideM,
    y,
    speed,
    headingDeg,
  });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, flaps: 0 });
  task.tank = 1;
  task.phase = 'fly';
  const before = p => (fire.x - p.x) * ux + (fire.z - p.z) * uz;
  for (let i = 0; i < 600 && before(sim.plane.pos) > shortM; i++) sim.debug.advance(1 / 60);
  const released = {
    shortM: before(sim.plane.pos),
    aglM: sim.plane.pos.y - fire.y,
    objective: document.getElementById('obj-s').textContent,
  };
  const flashes = [];
  const stop = sim.on('ui:flash', e => flashes.push(e.kind));
  let completed = null;
  const stopDone = sim.on('task:complete', e => {
    completed = { text: e.text, stats: e.stats };
  });
  sim.ui.pressAction();
  for (let i = 0; i < waitS * 60 && !flashes.length && !completed; i++) sim.debug.advance(1 / 60);
  stop();
  stopDone();
  sim.debug.setControls(null);
  const last = task.lastDrop;
  return {
    released,
    flashes,
    completed,
    crashed: sim.plane.crashed,
    resultShown: !document.getElementById('result').hidden,
    toast: document.getElementById('toast').textContent,
    strength: fire.strength,
    phase: task.phase,
    drops: task.drops,
    drop: last && { miss: last.verdict.miss, coverage: last.verdict.coverage, text: last.verdict.text, impact: last.impact },
    splash: last && last.splash,
    fire: { x: fire.x, y: fire.y, z: fire.z },
  };
}

test('a drop released clearly short of the fire does not complete the mission, and says how far short', async () => {
  // the owner's case: DROP pressed 220 m before the fire, 80 m above it, at 50 m/s
  const out = await game.evaluate(flyDrop, [SEED, 220, 0, 80, 50, 12]);
  assert.equal(out.crashed, false);
  assert.ok(Math.abs(out.released.shortM - 220) < 2, `released ${out.released.shortM} m before the fire`);
  assert.equal(out.completed, null, 'the mission is not complete');
  assert.equal(out.resultShown, false, 'no result screen');
  assert.deepEqual(out.flashes, ['miss'], 'a red cross');
  assert.equal(out.drop.coverage, 0, 'no water on the fire');
  assert.ok(out.drop.miss.alongM < -70, `the water fell ${-out.drop.miss.alongM} m short`);
  assert.match(out.toast, /^Missed: short by \d+ m\. Scoop again$/);
  assert.equal(out.strength, 1, 'the fire burns as before');
  assert.equal(out.phase, 'scoop');
  game.assertNoErrors();
});

test('screenshots at 844x390: the feedback of a short drop, and its splash short of the fire', async () => {
  await game.evaluate(flyDrop, [SEED, 220, 0, 80, 50, 12]);
  // the pilot's view just after the water landed: the cross (held where it is fully in) and the task's own line
  await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    await sim.debug.renderFrames(3);
    document.getElementById('toast').style.transition = 'none'; // shown at once, not caught mid-fade
    sim.ui.toast(sim.tasks.find(t => t.id === 'fire').lastDrop.verdict.text, 60);
    sim.ui.flash('miss', { sound: false, seconds: 40 });
    const animation = document.getElementById('flash').getAnimations()[0];
    animation.pause();
    animation.currentTime = 40000 * 0.3;
  });
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'fire-drop-short-phone.png') });
  // the same drop seen from the side as it lands: the aircraft is put abeam the fire once the water is away
  const seen = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    sim.ui.toast('', 0.01);
    const task = sim.tasks.find(t => t.id === 'fire');
    const fire = task.fire;
    const { release, impact } = task.lastDrop;
    task.drop = { release, impact, t0: ctx.time }; // the same load, falling again
    const mx = (impact.x + fire.x) / 2;
    const mz = (impact.z + fire.z) / 2;
    // from the side with the lower ground, flown in towards the fire and past it, well clear of the hills
    const ridge = s => {
      let top = -1e9;
      for (let d = -120; d <= 640; d += 20) top = Math.max(top, sim.world.heightAt(mx + impact.trackZ * s * d, mz - impact.trackX * s * d));
      return top;
    };
    const side = ridge(1) <= ridge(-1) ? 1 : -1;
    const sideX = impact.trackZ * side;
    const sideZ = -impact.trackX * side;
    const headingDeg = (Math.atan2(-sideX, sideZ) * 180 / Math.PI + 360) % 360;
    const y = Math.max(fire.y + 130, ridge(side) + 60);
    sim.debug.reset({ x: mx + sideX * 620, z: mz + sideZ * 620, y, speed: 45, headingDeg });
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.5, flaps: 0 });
    // advance() does not age particles (drawing does), so the trail of the whole fall would fill the pool:
    // keep only the last moments of it, then the splash
    let cleared = false;
    for (let i = 0; i < 900 && task.drop; i++) {
      if (!cleared && ctx.time - task.drop.t0 > impact.t - 0.5) {
        spray.clear();
        cleared = true;
      }
      sim.debug.advance(1 / 60);
    }
    sim.debug.setControls(null);
    spray.update(0.4); // the splash 0.4 s on: spread and at full strength (advance() does not age particles)
    await sim.debug.renderFrames(2);
    return { landed: !task.drop, miss: task.lastDrop.verdict.miss };
  });
  assert.equal(seen.landed, true);
  await game.page.screenshot({ path: path.join(ARTIFACTS, 'fire-drop-short-side-phone.png') });
  await game.evaluate(() => {
    document.getElementById('toast').style.transition = '';
  });
});

test('the splash is drawn where the drop is scored, on the ground', async () => {
  const out = await game.evaluate(flyDrop, [SEED, 220, 0, 80, 50, 12]);
  assert.ok(out.splash, 'a splash was drawn');
  assert.equal(out.splash.x, out.drop.impact.x);
  assert.equal(out.splash.z, out.drop.impact.z);
  const ground = await game.evaluate(
    ([x, z]) => Math.max(0, window.SeaplaneSim.world.heightAt(x, z)),
    [out.drop.impact.x, out.drop.impact.z],
  );
  assert.ok(Math.abs(out.drop.impact.y - ground) < 0.5, 'the water landed on the ground');
});

test('a drop to the side of the fire misses and says which side', async () => {
  const out = await game.evaluate(flyDrop, [SEED, null, 90, 80, 50, 12]);
  assert.equal(out.crashed, false);
  assert.equal(out.completed, null);
  assert.deepEqual(out.flashes, ['miss']);
  assert.match(out.toast, /^Missed: (short by \d+ m, |long by \d+ m, )?right by \d+ m\. Scoop again$/);
  assert.equal(out.strength, 1);
});

test('a drop released past the fire misses long', async () => {
  const out = await game.evaluate(flyDrop, [SEED, -20, 0, 80, 50, 12]);
  assert.equal(out.completed, null);
  assert.match(out.toast, /^Missed: long by \d+ m\. Scoop again$/);
});

test('a drop placed so the water lands on the fire puts it out and completes the mission', async () => {
  const out = await game.evaluate(flyDrop, [SEED, null, 0, 80, 50, 12]);
  assert.equal(out.crashed, false);
  assert.match(out.released.objective, /^Release now!/);
  assert.ok(out.completed, 'the mission is complete');
  assert.equal(out.resultShown, true);
  assert.deepEqual(out.flashes, ['ok'], 'a green tick');
  assert.ok(out.drop.coverage > 0.9, `coverage ${out.drop.coverage}`);
  assert.ok(out.drop.miss.distM < 30, `landed ${out.drop.miss.distM} m from the fire`);
  assert.equal(out.strength, 0);
  assert.equal(out.completed.stats[1][1], '1');
  game.assertNoErrors();
});
