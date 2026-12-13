// Flight log (js/features/flightlog): landing grades, the logbook, its tab and persistence.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/**
 * Page-side: puts the aircraft in the air `heightM` above open water at `speed` m/s and flies it
 * onto the water at `throttle`: holding `pitchDeg`, or (with `sinkMs`) pitching for that sink
 * rate. On the water it idles with the nose up until the landing is graded.
 * Returns the landing:graded payload (or null) and whether it crashed.
 */
function flyTouchdown({ heightM, speed, pitchDeg = 4, sinkMs = null, throttle, flaps = 2, seconds = 40 }) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const FLOAT_OFFSET_M = 2.2;
  const PITCH_PER_MS = 3; // degrees of pitch per m/s of sink rate error
  let graded = null;
  const off = sim.on('landing:graded', result => {
    graded = result;
  });
  const wantedPitch = plane => {
    if (plane.onWater) return 4;
    if (sinkMs == null) return pitchDeg;
    return Math.max(0, Math.min(10, pitchDeg + (-sinkMs - plane.vs) * PITCH_PER_MS));
  };
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: FLOAT_OFFSET_M + heightM, speed });
  sim.debug.setPilot((dt, plane) => {
    const pitch = Math.max(-0.6, Math.min(0.6, (wantedPitch(plane) * D2R - plane.pitch) * 3));
    return { pitch, roll: -plane.bank * 2, yaw: 0, throttle: plane.onWater ? 0 : throttle, flaps };
  });
  for (let t = 0; t < seconds && !graded && sim.mode() === 'fly'; t += 0.25) sim.debug.advance(0.25);
  off();
  sim.debug.setPilot(null);
  return { graded, crashed: sim.plane.crashed };
}

test('a gentle landing is graded well, announced, logged and emitted', async () => {
  await game.startTask('free', { seed: 1 });
  const flown = await game.evaluate(flyTouchdown, { heightM: 20, speed: 30, sinkMs: 0.5, throttle: 0.4 });
  assert.ok(flown.graded && !flown.crashed, 'landed');
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    return {
      last: sim.service('flightlog').lastLanding(),
      toast: document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : null,
      kind: document.getElementById('toast').dataset.kind,
      entries: sim.service('flightlog').entries(),
      totals: sim.service('flightlog').totals(),
    };
  });
  assert.ok(result.last, 'graded');
  assert.ok(result.last.score >= 90, `score ${result.last.score}: ${result.last.feedback}`);
  assert.equal(result.last.grade, 'A');
  assert.ok(result.last.sinkFpm < 200, `sink ${result.last.sinkFpm}`);
  assert.equal(typeof result.last.feedback, 'string');
  assert.equal(result.last.taskId, 'free');
  // the grade in the compact toast: "Greaser · A 98 · 90 ft/min, nose 5° up."
  assert.equal(result.toast, `${result.last.title} · ${result.last.grade}\u00a0${result.last.score}\u00a0· ${result.last.note}`);
  assert.equal(result.kind, 'good');
  assert.equal(result.entries[0].type, 'flight');
  assert.match(result.entries[0].title, /landing A \(\d+\)/);
  assert.equal(result.totals.landings, 1);
  assert.equal(result.totals.flights, 1);
});

test('a firm landing costs points and says so', async () => {
  await game.startTask('free', { seed: 1 });
  // dropped onto the water from 3 m without a proper flare
  const flown = await game.evaluate(flyTouchdown, { heightM: 3, speed: 30, pitchDeg: 6, throttle: 0.2 });
  assert.ok(flown.graded, 'graded');
  assert.equal(flown.crashed, false);
  const landing = flown.graded;
  assert.ok(landing.sinkFpm > 300 && landing.sinkFpm < 550, `sink ${landing.sinkFpm}`);
  assert.ok(landing.score < 80 && landing.score >= 60, `score ${landing.score}`);
  assert.deepEqual(landing.deductions.map(deduction => deduction.factor), ['sink']);
  assert.equal(landing.feedback, `Firm: ${Math.round(landing.sinkFpm)} ft/min. Hold the nose up and let it settle.`);
});

test('a crash is graded F and counted as a crash', async () => {
  await game.startTask('free', { seed: 1 });
  const before = await game.evaluate(() => window.SeaplaneSim.service('flightlog').totals());
  const flown = await game.evaluate(flyTouchdown, { heightM: 25, speed: 45, pitchDeg: -14, throttle: 1 });
  assert.equal(flown.crashed, true);
  assert.ok(flown.graded, 'graded');
  assert.equal(flown.graded.grade, 'F');
  assert.equal(flown.graded.crashed, true);
  assert.match(flown.graded.feedback, /^Crashed/);
  const toast = await game.evaluate(() => document.getElementById('toast').textContent);
  assert.ok(!/ · F 0 · /.test(toast), `no grade after a crash (the crash screen explains it): ${toast}`);
  const totals = await game.evaluate(() => window.SeaplaneSim.service('flightlog').totals());
  assert.equal(totals.crashes, before.crashes + 1);
  assert.equal(totals.landings, before.landings);
});

test('mission results and other features\' entries are logged', async () => {
  await game.startTask('free', { seed: 1 });
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const log = sim.service('flightlog');
    const stored = log.record({ type: 'cabin', title: 'Found Raven Cabin', detail: 'North shore of Raven Sound' });
    sim.registerTask({ id: 'test-done', title: 'Quick job', tag: 'Test', brief: '', start(ctx) { ctx.complete('Delivered.', []); }, update() {} });
    return { stored, bad: log.record({ title: 'no type' }) };
  });
  assert.equal(result.stored.type, 'cabin');
  assert.equal(result.bad, null);
  await game.startTask('test-done', { seed: 1 });
  const entries = await game.evaluate(() => window.SeaplaneSim.service('flightlog').entries(3));
  assert.equal(entries[0].type, 'mission');
  assert.equal(entries[0].title, 'Quick job · complete');
  assert.equal(entries[1].type, 'cabin');
  assert.equal((await game.evaluate(() => window.SeaplaneSim.service('flightlog').totals())).missionsCompleted, 1);
});

test('the logbook survives a reload', async () => {
  const before = await game.evaluate(() => {
    const log = window.SeaplaneSim.service('flightlog');
    return { totals: log.totals(), entries: log.entries().length };
  });
  assert.ok(before.entries >= 4);
  await game.reload();
  const afterwards = await game.evaluate(() => {
    const log = window.SeaplaneSim.service('flightlog');
    return { totals: log.totals(), entries: log.entries().length, saved: JSON.parse(localStorage.getItem('ff.flightlog')).v };
  });
  assert.deepEqual(afterwards.totals, before.totals);
  assert.equal(afterwards.entries, before.entries);
  assert.equal(afterwards.saved, 1);
});

test('the Logbook tab shows totals and entries; screenshots at desktop and phone size', async () => {
  const shown = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.selectMenuTab('logbook');
    const pane = document.querySelector('.logbook');
    return {
      totals: [...pane.querySelectorAll('.lb-totals > div')].map(box => box.querySelector('small').textContent),
      entries: pane.querySelectorAll('.lb-entry').length,
    };
  });
  assert.deepEqual(shown.totals, ['Aloft', 'Flights', 'Landings', 'Average', 'Best', 'Crashes', 'Missions']);
  assert.ok(shown.entries >= 4);
  await game.screenshot(path.join(ARTIFACTS, 'logbook-desktop.png'));
  await game.setSize('phone');
  await game.evaluate(() => window.SeaplaneSim.ui.selectMenuTab('logbook'));
  await game.screenshot(path.join(ARTIFACTS, 'logbook-phone.png'));
  await game.evaluate(() => window.SeaplaneSim.ui.selectMenuTab('settings'));
  await game.screenshot(path.join(ARTIFACTS, 'settings-phone.png'));
  await game.setSize('desktop');
});

test('the grade toast on touchdown, desktop and phone', async () => {
  for (const size of ['desktop', 'phone']) {
    await game.setSize(size);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(flyTouchdown, { heightM: 6, speed: 30, pitchDeg: 0, throttle: 0 });
    await game.screenshot(path.join(ARTIFACTS, `landing-grade-${size}.png`), { frames: 1 });
  }
  await game.setSize('desktop');
  game.assertNoErrors();
});
