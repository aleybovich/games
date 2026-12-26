// The water bomber's drop replay (js/core/drop-replay-view.js over sim.cinematic, js/core/cinematic.js): when the
// water lands the flight pauses for a replay of about 6 s and then goes on exactly where it was. A full hit, a partial
// hit and a miss each play one; skipping works by key and by tap; the setting Off plays none; Turbo lets go; nothing of
// the replay goes into the rewind history, and a rewind to before the drop replays nothing; no shader is compiled.
// What the water put out stays burnt afterwards (js/core/burn-scar-view.js); with the replay Off the rest of the load
// goes on falling after the drop is scored.
// Frame sequences to look at: node tests/harness/drop-replay-seq.mjs (tests/artifacts/drop-replay/).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { DROP_TAKES, flyDropToLanding, playReplayFor } from '../harness/drop-replay-seq.mjs';

let game;
before(async () => {
  game = await launchGame({ size: 'phone' });
  // the page-side helper, for evaluations that fly a drop as part of something larger
  await game.evaluate(src => {
    window.__flyDrop = src;
  }, flyDropToLanding.toString());
});
after(() => game && game.close());

/** Page side: what must not change while the replay plays: the flight, the task, the rewind history, the camera. */
function pausedState() {
  const sim = window.SeaplaneSim;
  const task = sim.tasks.find(t => t.id === 'fire');
  const n = flightHistory.size();
  const flight = sim.debug.snapshot();
  delete flight.cinematic; // playing before, not after: everything else must match
  return {
    flight,
    acc,
    ctrl: { pitch: ctrl.pitch, roll: ctrl.roll, yaw: ctrl.yaw },
    task: { time: ctx.time, tank: task.tank, phase: task.phase, drops: task.drops, strength: task.fire.strength },
    history: { size: n, last: n ? flightHistory.timeAt(n - 1) : null, first: n ? flightHistory.timeAt(0) : null },
    camera: { pos: camPos.toArray(), look: camLook.toArray() },
    wind: sim.plane.wind.toArray(),
  };
}

/** Page side: plays the replay out in frames of 1/60 s; returns how many frames and what was on screen. */
function playOut() {
  const sim = window.SeaplaneSim;
  const seen = { frames: 0, caption: null, captionKind: null, bars: 0, hudHidden: false, label: document.getElementById('cine-label').textContent };
  while (sim.cinematic.active() && seen.frames < 2000) {
    sim.debug.frame(1 / 60);
    seen.frames++;
    const cap = document.getElementById('cine-cap');
    if (!cap.hidden && !seen.caption) {
      seen.caption = document.getElementById('cine-text').textContent;
      seen.captionKind = cap.classList.contains('ok') ? 'ok' : cap.classList.contains('miss') ? 'miss' : null;
    }
    seen.bars = Math.max(seen.bars, Number(document.getElementById('cine').style.getPropertyValue('--cine-bars')));
    seen.hudHidden = seen.hudHidden || document.body.classList.contains('cine-on');
  }
  seen.overlayHidden = document.getElementById('cine').hidden;
  seen.toast = document.getElementById('toast').textContent;
  seen.resultShown = !document.getElementById('result').hidden;
  seen.mode = sim.mode();
  return seen;
}

for (const [name, kind, caption] of [
  ['hit', 'ok', /^Fire out!$/],
  ['partial', 'ok', /^Partly out: \d+ % wet$/],
  ['miss', 'miss', /^Missed: short by \d+ m$/],
]) {
  test(`a ${name}: the flight pauses for a replay of about 6 s and goes on exactly where it was`, async () => {
    const landed = await game.evaluate(flyDropToLanding, DROP_TAKES[name]);
    assert.equal(landed.replaying, true, 'the replay plays');
    assert.deepEqual(landed.flashes, [kind]);
    const stateBefore = await game.evaluate(pausedState);
    const seen = await game.evaluate(playOut);
    assert.ok(seen.frames >= 5.5 * 60 && seen.frames <= 6.5 * 60, `${seen.frames} frames of 1/60 s`);
    assert.match(seen.caption, caption);
    assert.equal(seen.captionKind, kind);
    assert.equal(seen.label, 'REPLAY');
    assert.equal(seen.bars, 1, 'letterbox bars');
    assert.ok(seen.hudHidden, 'the HUD made way');
    assert.ok(seen.overlayHidden, 'the overlay is gone afterwards');
    const stateAfter = await game.evaluate(pausedState);
    if (name === 'hit') {
      // the fire is out: the task completes once the replay is over, and the flight is left as it was
      assert.equal(seen.resultShown, true);
      assert.equal(seen.mode, 'result');
      delete stateBefore.flight.mode;
      delete stateAfter.flight.mode;
      delete stateBefore.flight.task;
      delete stateAfter.flight.task;
      delete stateBefore.task;
      delete stateAfter.task;
    } else {
      assert.equal(seen.mode, 'fly');
      assert.match(seen.toast, name === 'miss' ? /^Missed: short by \d+ m\. Scoop again$/ : /^Partly on the fire/);
    }
    assert.deepEqual(stateAfter, stateBefore, 'the flight, the task, the rewind history and the camera are bit-identical');
    // the burn scar stays after the replay: where the water put the fire out, nothing for a miss
    const scar = await game.evaluate(() => ({
      entries: burnScar.entries.length, shown: burnScar.entries.every(e => e.shown), ground: !!burnScar.ground, snags: snagMesh.isEnabled() ? snagMesh.thinInstanceCount : 0,
    }));
    if (name === 'miss') assert.deepEqual(scar, { entries: 0, shown: true, ground: false, snags: 0 }, 'a miss leaves no scar');
    else {
      assert.equal(scar.entries, 1, `${name}: a scar`);
      assert.ok(scar.shown && scar.ground, `${name}: shown, burnt ground and all`);
    }
    if (name !== 'hit') {
      // and it flies on from there
      const moved = await game.evaluate(() => {
        const t = window.SeaplaneSim.plane.time;
        window.SeaplaneSim.debug.frame(1 / 60);
        return window.SeaplaneSim.plane.time - t;
      });
      assert.ok(moved > 0);
    }
    game.assertNoErrors();
  });
}

test('a key skips the replay and does nothing else; a tap skips it too, and its release lands on nothing', async () => {
  await game.evaluate(flyDropToLanding, DROP_TAKES.miss);
  const before = await game.evaluate(pausedState);
  await game.evaluate(playReplayFor, 1.5);
  await game.page.keyboard.press('KeyF'); // F cycles the flaps in flight
  const afterKey = await game.evaluate(() => ({ active: window.SeaplaneSim.cinematic.active(), flaps: window.SeaplaneSim.plane.flaps }));
  assert.equal(afterKey.active, false, 'skipped');
  assert.equal(afterKey.flaps, before.flight.flaps, 'the key did not move the flaps');
  assert.deepEqual(await game.evaluate(pausedState), before);
  // a tap: another drop, then a click in the middle of the screen
  await game.evaluate(flyDropToLanding, DROP_TAKES.miss);
  const beforeTap = await game.evaluate(pausedState);
  await game.evaluate(playReplayFor, 0.5);
  await game.page.mouse.click(422, 195);
  const afterTap = await game.evaluate(() => ({ active: window.SeaplaneSim.cinematic.active(), mode: window.SeaplaneSim.mode() }));
  assert.equal(afterTap.active, false);
  assert.equal(afterTap.mode, 'fly', 'the click did not open anything');
  assert.deepEqual(await game.evaluate(pausedState), beforeTap);
  game.assertNoErrors();
});

test('Turbo lets go when the replay starts; the replay keeps its own clock', async () => {
  const result = await game.evaluate(async take => {
    const sim = window.SeaplaneSim;
    // TURBO held down when the water lands (below 300 ft it cannot run, but the hold is there)
    sim.turbo.press();
    const heldBefore = sim.turbo.held();
    const landed = await (0, eval)(`(${window.__flyDrop})`)(take);
    const heldDuring = sim.turbo.held();
    const t0 = sim.cinematic.clock();
    sim.debug.frame(1 / 60);
    const clock = sim.cinematic.clock() - t0;
    const flightTime = sim.plane.time;
    sim.turbo.set(8); // asked for while paused: refused, the replay goes on at its own pace
    sim.debug.frame(1 / 60);
    const still = sim.plane.time === flightTime;
    sim.turbo.release();
    sim.cinematic.skip();
    return { heldBefore, heldDuring, landed: landed.replaying, clock, rate: sim.turbo.rate(), still };
  }, DROP_TAKES.miss);
  assert.equal(result.landed, true);
  assert.equal(result.heldBefore, true);
  assert.equal(result.heldDuring, false, 'the replay let go of TURBO');
  assert.equal(result.rate, 1);
  assert.ok(Math.abs(result.clock - 1 / 60) < 1e-9, 'one frame of 1/60 s moves the replay 1/60 s');
  assert.equal(result.still, true, 'the flight stays paused');
  game.assertNoErrors();
});

test('nothing of the replay is recorded for rewinding, and a rewind to before the drop replays nothing', async () => {
  await game.evaluate(flyDropToLanding, DROP_TAKES.miss);
  const before = await game.evaluate(pausedState);
  await game.evaluate(playReplayFor, 10);
  const after = await game.evaluate(pausedState);
  assert.deepEqual(after.history, before.history);
  const rewound = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    let started = 0;
    const stop = sim.on('cinematic:start', () => started++);
    const info = sim.rewind(12);
    const task = sim.tasks.find(t => t.id === 'fire');
    for (let i = 0; i < 180; i++) sim.debug.advance(1 / 60);
    stop();
    return { info, started, active: sim.cinematic.active(), drops: task.drops };
  });
  assert.ok(rewound.info && rewound.info.seconds > 5, 'rewound to before the drop');
  assert.equal(rewound.started, 0, 'no replay');
  assert.equal(rewound.active, false);
  game.assertNoErrors();
});

test('with Drop replay Off the water lands with its feedback at once and no replay', async () => {
  const out = await game.evaluate(async take => {
    const sim = window.SeaplaneSim;
    const off = [...document.querySelectorAll('#settings [data-setting="dropReplay"] button')].find(b => b.textContent === 'Off');
    off.click();
    const saved = sim.store.get('set.dropReplay');
    const landed = await (0, eval)(`(${window.__flyDrop})`)(take);
    const result = {
      saved, replaying: landed.replaying, flashes: landed.flashes,
      toast: document.getElementById('toast').textContent, overlay: !document.getElementById('cine').hidden,
    };
    [...document.querySelectorAll('#settings [data-setting="dropReplay"] button')].find(b => b.textContent === 'On').click();
    return result;
  }, DROP_TAKES.miss);
  assert.equal(out.saved, 'off', 'saved with the other settings');
  assert.equal(out.replaying, false);
  assert.deepEqual(out.flashes, ['miss']);
  assert.match(out.toast, /^Missed: short by \d+ m\. Scoop again$/);
  assert.equal(out.overlay, false);
  const hit = await game.evaluate(async take => {
    const sim = window.SeaplaneSim;
    [...document.querySelectorAll('#settings [data-setting="dropReplay"] button')].find(b => b.textContent === 'Off').click();
    const landed = await (0, eval)(`(${window.__flyDrop})`)(take);
    const tail = fallingClouds[0];
    const atLanding = tail ? tail.wc.down : -1;
    for (let i = 0; i < 30; i++) sim.debug.frame(1 / 60);
    const result = { replaying: landed.replaying, mode: sim.mode(), scar: burnScar.entries.length, tail: { atLanding, later: tail ? tail.wc.down : -1 } };
    [...document.querySelectorAll('#settings [data-setting="dropReplay"] button')].find(b => b.textContent === 'On').click();
    return result;
  }, DROP_TAKES.hit);
  assert.equal(hit.replaying, false);
  assert.equal(hit.mode, 'result', 'a hit completes the mission at once, as before');
  assert.equal(hit.scar, 1, 'and leaves its burn scar');
  assert.ok(hit.tail.atLanding > 0, 'the tail of the load is still in the air when the drop is scored');
  assert.ok(hit.tail.later > hit.tail.atLanding, `it goes on coming down (${hit.tail.atLanding} then ${hit.tail.later} parcels down)`);
  game.assertNoErrors();
});

test('the replay compiles no shader: everything it draws was compiled while loading', async () => {
  const out = await game.evaluate(async take => {
    const sim = window.SeaplaneSim;
    const landed = await (0, eval)(`(${window.__flyDrop})`)(take);
    await sim.debug.renderFrames(2);
    const programs = window.sceneTools.programs();
    const counts = [];
    for (const seconds of [1.4, 1.2, 0.8, 1.2]) {
      for (let i = 0; i < seconds * 60 && sim.cinematic.active(); i++) sim.debug.frame(1 / 60);
      await sim.debug.renderFrames(1);
      counts.push(window.sceneTools.programs());
    }
    sim.cinematic.skip();
    return { replaying: landed.replaying, programs, counts };
  }, DROP_TAKES.partial);
  assert.equal(out.replaying, true);
  assert.deepEqual(out.counts, out.counts.map(() => out.programs), `programs: ${out.programs} before, ${out.counts} during`);
  game.assertNoErrors();
});
