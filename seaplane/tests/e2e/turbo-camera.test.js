// Turbo and the chase camera (ARCHITECTURE 4.21): Turbo speeds up time, not the aircraft. Flying straight and level,
// drawn frame by drawn frame through 1x, a press, the ramp to 8x and the release, the aircraft keeps its place and size
// on screen (the camera eases on simulation time, step for step as at 1x), its airspeed stays its own, and the
// simulated time per drawn frame is the rate times the real frame time. A frame sequence of the same run is saved
// under tests/artifacts/turbo-seq/ to be looked at in order.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const SEQ_DIR = path.join(ARTIFACTS, 'turbo-seq');
const FRAME_S = 1 / 60;
let game;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true });
});
after(() => game && game.close());

async function startFree() {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    const trim = document.querySelector('#settings [data-setting="trim"]');
    trim.querySelectorAll('.seg button')[1].click(); // Manual: steady scripted inputs are flown as given
  });
}

async function restoreTrim() {
  await game.evaluate(() => {
    const trim = document.querySelector('#settings [data-setting="trim"]');
    trim.querySelectorAll('.seg button')[0].click();
    window.SeaplaneSim.debug.setControls(null);
  });
}

/** Page side: installs window.turboView, which flies and measures what a drawn frame shows. */
function installTurboView() {
  const sim = window.SeaplaneSim;
  const corners = [];
  // the aircraft's box in its own frame, measured once with the aircraft at the origin unrotated
  {
    const root = plane.root;
    const p = root.position.clone(), q = root.rotationQuaternion.clone();
    root.position.set(0, 0, 0);
    root.rotationQuaternion.set(0, 0, 0, 1);
    const { min, max } = window.sceneTools.box(plane.model);
    root.position.copyFrom(p);
    root.rotationQuaternion.copyFrom(q);
    root.computeWorldMatrix(true);
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) corners.push([x, y, z]);
  }
  window.turboView = {
    /** Straight and level at about 91 kt, `y` m up: a minute flown first so the speed and climb have settled. */
    cruise(y, { x = 0, z = -2000, headingDeg = 0 } = {}) {
      sim.debug.reset({ x, z, y, speed: 50, headingDeg });
      sim.debug.setTrim(0);
      sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.55, flaps: 0 });
      sim.debug.advance(60);
      // then 2 s of real frames: they show the aircraft between physics steps as the game does (advance() shows the
      // latest step), and the camera settles to that
      for (let i = 0; i < 120; i++) sim.debug.frame(1 / 60);
    },
    /** What this drawn frame shows: the camera relative to the aircraft (m) and the aircraft on screen (px). */
    measure() {
      placeViewForFrame(FRAME_DT);
      const root = plane.root;
      const W = innerWidth, H = innerHeight;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const c of corners) {
        const at = worldPointOf(root, ...c);
        const v = window.sceneTools.project(at.x, at.y, at.z);
        const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
        minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
      }
      const off = camera.position.subtract(root.position);
      return {
        dist: off.length(), off: off.asArray(),
        sizePx: Math.hypot(maxX - minX, maxY - minY), cx: (minX + maxX) / 2, cy: (minY + maxY) / 2,
      };
    },
    /** One drawn frame of real time FRAME_DT: the frames run, the time flown, and what it shows. */
    frame() {
      const atmosphere = sim.service('atmosphere');
      const t0 = sim.plane.time, h0 = atmosphere.time();
      const ran = sim.debug.frame(FRAME_DT).frames;
      const s = sim.debug.snapshot();
      const hours = ((atmosphere.time() - h0) % 24 + 24) % 24;
      return Object.assign({ rate: sim.turbo.rate(), ran, simDt: sim.plane.time - t0, hours, kt: s.kt, rpm: s.rpm, time: s.time }, this.measure());
    },
  };
  const FRAME_DT = 1 / 60;
}

test('Turbo moves time, not the aircraft: same place and size on screen, same airspeed, N times the time', async () => {
  await startFree();
  const run = await game.evaluate(([installSrc]) => {
    const sim = window.SeaplaneSim;
    new Function('return ' + installSrc)()();
    const tv = window.turboView;
    // the turbo run: 2 s at 1x, then TURBO held for 3.5 s (2x, 4x after 1 s, 8x after 2.5 s), then let go for 1.5 s
    tv.cruise(1500);
    const atmosphere = sim.service('atmosphere');
    atmosphere.override({ time: 10, rate: 240 }); // the clock runs: a day every 6 min of flying
    const frames = [];
    const phase = [];
    for (let i = 0; i < 30; i++) { frames.push(tv.frame()); phase.push('1x'); }
    sim.turbo.press();
    for (let i = 0; i < 210; i++) { frames.push(tv.frame()); phase.push('held'); }
    sim.turbo.release();
    for (let i = 0; i < 90; i++) { frames.push(tv.frame()); phase.push('released'); }
    atmosphere.clearOverride();
    // the same flight at 1x throughout, measured after every simulation frame
    tv.cruise(1500);
    const reference = [];
    const total = frames.reduce((n, f) => n + f.ran, 0);
    for (let i = 0; i < total; i++) reference.push(tv.frame());
    return { frames, phase, reference };
  }, [installTurboView.toString()]);
  await restoreTrim();
  game.assertNoErrors();

  const { frames, phase, reference } = run;
  const base = frames.slice(0, 30);
  const mean = key => base.reduce((s, f) => s + f[key], 0) / base.length;
  const baseSize = mean('sizePx'), baseDist = mean('dist'), baseCx = mean('cx'), baseCy = mean('cy'), baseKt = mean('kt');
  const baseRpm = mean('rpm'), baseHours = mean('hours');
  assert.ok(baseHours > 0, 'the clock runs');
  // measured through the camera as it stands now: through the last drawn picture's it was a speck of 2 px, far away
  assert.ok(baseSize > 100 && baseCx > 0 && baseCx < 844 && baseCy > 0 && baseCy < 390,
    `the aircraft is in the picture: ${baseSize.toFixed(0)} px at ${baseCx.toFixed(0)},${baseCy.toFixed(0)}`);
  const rates = frames.map(f => f.rate);
  assert.ok(rates.includes(2) && rates.includes(4) && rates.includes(8), `the ramp was flown: ${[...new Set(rates)]}`);
  assert.equal(frames[frames.length - 1].rate, 1, 'back to 1x after the release');
  let simFrames = 0;
  const worst = { size: 0, dist: 0, px: 0, kt: 0, ref: 0 };
  frames.forEach((f, i) => {
    const where = `frame ${i} (${phase[i]}, ${f.rate}x)`;
    // N simulation frames of 1/60 s each: simulated time is N times the real frame time
    assert.equal(f.ran, f.rate, `${where}: ran ${f.ran} frames`);
    assert.ok(Math.abs(f.simDt - f.rate * FRAME_S) < 1e-9, `${where}: flew ${f.simDt} s in a 1/60 s frame`);
    // the aircraft keeps its place and size on screen
    worst.size = Math.max(worst.size, Math.abs(f.sizePx / baseSize - 1));
    worst.dist = Math.max(worst.dist, Math.abs(f.dist / baseDist - 1));
    worst.px = Math.max(worst.px, Math.hypot(f.cx - baseCx, f.cy - baseCy));
    worst.kt = Math.max(worst.kt, Math.abs(f.kt - baseKt));
    assert.ok(Math.abs(f.sizePx / baseSize - 1) < 0.005, `${where}: on-screen size ${f.sizePx.toFixed(2)} px vs ${baseSize.toFixed(2)} at 1x`);
    assert.ok(Math.abs(f.dist / baseDist - 1) < 0.0025, `${where}: camera ${f.dist.toFixed(3)} m behind vs ${baseDist.toFixed(3)} at 1x`);
    assert.ok(Math.hypot(f.cx - baseCx, f.cy - baseCy) < 1, `${where}: on screen at ${f.cx.toFixed(1)},${f.cy.toFixed(1)} vs ${baseCx.toFixed(1)},${baseCy.toFixed(1)}`);
    // its true airspeed: Turbo does not fly it faster
    assert.ok(Math.abs(f.kt - baseKt) < 1.5, `${where}: ${f.kt.toFixed(2)} kt vs ${baseKt.toFixed(2)} kt at 1x`);
    // the same engine speed (so the same engine note): Turbo does not run the engine faster
    assert.ok(Math.abs(f.rpm - baseRpm) < 0.01, `${where}: rpm ${f.rpm} vs ${baseRpm} at 1x`);
    // the time of day runs N times as fast per drawn frame
    assert.ok(Math.abs(f.hours / baseHours - f.rate) < 1e-6 * f.rate, `${where}: the clock moved ${f.hours} h, ${f.hours / baseHours}x`);
    // and the view after these simulation frames is exactly the view after the same frames flown at 1x
    simFrames += f.ran;
    const ref = reference[simFrames - 1];
    assert.ok(Math.abs(ref.time - f.time) < 1e-9, `${where}: the reference is at the same simulated moment`);
    const d = Math.hypot(...f.off.map((c, k) => c - ref.off[k]));
    worst.ref = Math.max(worst.ref, d);
    assert.ok(d < 1e-6, `${where}: camera offset differs from the 1x flight by ${d} m`);
  });
  console.log(`# 1x: ${baseDist.toFixed(3)} m behind, ${baseSize.toFixed(1)} px, ${baseKt.toFixed(2)} kt; worst over ${frames.length} drawn frames: `
    + `size ${(worst.size * 100).toFixed(3)} %, distance ${(worst.dist * 100).toFixed(3)} %, centre ${worst.px.toFixed(3)} px, `
    + `${worst.kt.toFixed(3)} kt, from the 1x flight ${worst.ref.toExponential(2)} m`);
});

test('frame sequence: engage, ramp to 8x, release, every frame drawn at 844x390 (tests/artifacts/turbo-seq/)', async () => {
  await startFree();
  fs.rmSync(SEQ_DIR, { recursive: true, force: true });
  fs.mkdirSync(SEQ_DIR, { recursive: true });
  await game.evaluate(([installSrc]) => {
    new Function('return ' + installSrc)()();
    // south-west down the fjord from (2000, 0): open water ahead for 7 km, mountains to 660 m on both sides
    window.turboView.cruise(450, { x: 2000, z: 0, headingDeg: 225 });
  }, [installTurboView.toString()]);
  // which drawn frames are kept: around each change, every frame (the frames between are flown, not drawn)
  const plan = [];
  for (let i = 0; i < 4; i++) plan.push({ shot: true });
  plan.push({ press: true, shot: true });
  for (let i = 1; i < 210; i++) plan.push({ shot: i < 6 || (i >= 57 && i < 63) || (i >= 147 && i < 158) });
  plan.push({ release: true, shot: true });
  for (let i = 1; i < 8; i++) plan.push({ shot: true });
  const seen = [];
  let n = 0;
  for (const step of plan) {
    const f = await game.evaluate(([press, release]) => {
      const sim = window.SeaplaneSim;
      if (press) sim.turbo.press();
      if (release) sim.turbo.release();
      const out = window.turboView.frame();
      if (press) out.blocked = sim.turbo.blocked() || document.getElementById('toast').textContent;
      return out;
    }, [!!step.press, !!step.release]);
    if (step.press) assert.equal(f.rate, 2, `TURBO engaged: ${f.blocked}`);
    if (!step.shot) continue;
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
    const view = await game.evaluate(() => window.turboView.measure());
    const label = await game.evaluate(() => document.getElementById('b-turbo').textContent.replace(/\s+/g, ' ').trim());
    const name = `${String(n++).padStart(2, '0')}-${step.press ? 'press-' : step.release ? 'release-' : ''}${f.rate}x.png`;
    await game.page.screenshot({ path: path.join(SEQ_DIR, name) });
    seen.push({ name, rate: f.rate, label, t: f.time, kt: f.kt, sizePx: view.sizePx, cx: view.cx, cy: view.cy });
  }
  fs.writeFileSync(path.join(SEQ_DIR, 'frames.json'), JSON.stringify(seen, null, 1));
  assert.ok(seen.length >= 30, `${seen.length} frames`);
  assert.deepEqual([...new Set(seen.map(s => s.rate))].sort(), [1, 2, 4, 8], 'every rate is in the sequence');
  const sizes = seen.map(s => s.sizePx);
  const spread = (Math.max(...sizes) - Math.min(...sizes)) / Math.min(...sizes);
  assert.ok(spread < 0.02, `the aircraft keeps its size on screen: ${sizes.map(s => s.toFixed(1)).join(', ')}`);
  assert.ok(seen.filter(s => s.rate === 8).every(s => /8×/.test(s.label)), `the button shows 8×: ${seen.map(s => s.label)}`);
  await restoreTrim();
  game.assertNoErrors();
});
