// Smooth frames (PLAN piece 16): no shader is compiled in the middle of a flight.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const games = [];
after(() => Promise.all(games.map(game => game.close())));

// small, so that rendering on High in software stays quick
const SMALL = { width: 400, height: 225 };

async function launch(quality) {
  const game = await launchGame({ size: SMALL, storage: { 'ff.q': JSON.stringify(quality) } });
  games.push(game);
  return game;
}

/** Page side: draws a frame (so anything registered late is warmed up) and counts the compiled programs. */
async function programsNow() {
  await window.SeaplaneSim.debug.renderFrames(1);
  return window.sceneTools.programs();
}

/** Page side: puts one of every kind of wildlife just ahead of the aircraft and draws a few frames. */
async function meetTheWildlife() {
  /* global resetPlane */
  const sim = window.SeaplaneSim;
  const service = sim.service('wildlife');
  resetPlane(0, 0, 0); // the middle of the bay, nose north: open water all round (home lies close under the west shore)
  const { x, z } = sim.plane.pos;
  service.spawn('boat', { x: x + 20, z: z - 120, headingDeg: 90 });
  service.spawn('ferry', { x: x - 200, z: z - 300, to: { x: x + 200, z: z - 300 } });
  service.spawn('humpback', { x: x - 40, z: z - 200, surfaced: true });
  service.spawn('orca', { x: x + 60, z: z - 180, surfaced: true });
  service.spawn('gulls', { x, z: z - 80, count: 4 });
  service.spawn('eagle', { x: x + 30, z: z - 60, floorM: 0 });
  sim.debug.advance(1);
  await sim.debug.renderFrames(3);
  return { programs: window.sceneTools.programs(), vessels: service.vessels().length, whales: service.whales().length };
}

for (const quality of ['low', 'high']) {
  test(`no shader is compiled when wildlife first comes into view (${quality})`, async () => {
    const game = await launch(quality);
    await game.startTask('free', { seed: 1 });
    const before = await game.evaluate(programsNow);
    const met = await game.evaluate(meetTheWildlife);
    assert.ok(met.vessels >= 2 && met.whales >= 2, 'the boat, the ferry and the whales are there');
    assert.equal(met.programs, before, 'every program was compiled while the game loaded');
    game.assertNoErrors();
  });
}

/** Page side: flies far away, so every chunk is new, and draws frames until the terrain has settled. */
async function streamNewTerrain() {
  const sim = window.SeaplaneSim;
  // no traffic: a boat of a kind not seen before brings its own (small) model, which is not what this measures
  [...document.querySelectorAll('#settings [data-setting="wildlife"] .seg button')].find(b => b.textContent === 'Off').click();
  sim.debug.reset({ x: 30500, z: -20500, headingDeg: 0, y: 300, speed: 55 });
  const perFrame = [];
  const firstDistances = [];
  for (let i = 0; i < 400; i++) {
    await new Promise(resolve => setTimeout(resolve, 15));
    const before = CHUNK_ARRIVALS.joined;
    const keys = new Set(chunks.keys());
    renderFrame(1 / 60);
    perFrame.push(CHUNK_ARRIVALS.joined - before);
    for (const [key, rec] of chunks) {
      if (keys.has(key) || firstDistances.length >= 5) continue;
      firstDistances.push(Math.hypot((rec.cx + 0.5) * CH.size - st.pos.x, (rec.cz + 0.5) * CH.size - st.pos.z));
    }
    if (i > 10 && pending.size === 0 && chunkArrivalsWaiting() === 0) break;
  }
  return { perFrame, firstDistances, total: chunks.size, settled: pending.size === 0 && chunkArrivalsWaiting() === 0 };
}

/** Page side: turns the camera round in place and counts the geometries sent to the GPU meanwhile. */
function turnAround() {
  window.__camHold = true;
  const before = window.sceneTools.uploads();
  for (let k = 1; k <= 12; k++) {
    const a = k * Math.PI / 6;
    placeCamera(st.pos.x - Math.sin(a) * 15, st.pos.y + 4, st.pos.z + Math.cos(a) * 15, st.pos.x + Math.sin(a) * 100, st.pos.y - 20, st.pos.z - Math.cos(a) * 100);
    renderFrame(1 / 60);
  }
  window.__camHold = false;
  return window.sceneTools.uploads() - before;
}

test('new terrain joins a few chunks a frame, nearest first, and is on the GPU before it is seen', async () => {
  const game = await launch('low');
  // the menu is drawn before a flight starts (the harness boots without drawing): what is in view there is on the GPU
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  await game.startTask('free', { seed: 1 });
  const streamed = await game.evaluate(streamNewTerrain);
  assert.ok(streamed.settled, 'the terrain settled');
  assert.ok(streamed.total >= 81, `${streamed.total} chunks around the aircraft`);
  const most = Math.max(...streamed.perFrame);
  assert.ok(most < streamed.total / 2, `at most ${most} chunks (the cheap far ones) joined in one frame`);
  assert.ok(streamed.perFrame.filter(n => n > 0).length >= 3, `spread over many frames: ${streamed.perFrame.filter(n => n > 0)}`);
  const farthestFirst = Math.max(...streamed.firstDistances);
  assert.ok(farthestFirst < 2 * 1000, `the first chunks to join are the nearest (within ${Math.round(farthestFirst)} m)`);
  assert.equal(await game.evaluate(turnAround), 0, 'turning round uploads no geometry');
  game.assertNoErrors();
});

/** Page side: feeds the frame budget made-up frame times and reports the pixel ratio and the rung after each phase. */
function frameTimesToResolution() {
  const feed = (ms, seconds) => {
    for (let t = 0; t < seconds * 1000; t += ms) adaptResolution(ms);
    return { ratio: renderPixelRatio, level: frameBudget.state.level };
  };
  setResolutionMode('adaptive');
  const full = PIXEL_RATIO;
  const settled = feed(1000 / 60, 3);
  const slow = feed(30, 60);
  const drawing = engine.getRenderWidth() === Math.floor(innerWidth * renderPixelRatio) ? renderPixelRatio : engine.getRenderWidth() / innerWidth;
  sizePicture(); // as the next frame does before it draws
  const reflection = WATER_MIRROR.texture.getRenderWidth();
  const expectedReflection = Math.round(canvas.width * 0.5);
  const back = feed(1000 / 60, 120);
  const pauses = feed(400, 5); // pauses (tab hidden, loading) do not count
  const result = {
    full, settled, slow, drawing, reflection, back, pauses, floor: adaptiveMinRatio(), top: frameBudget.ladder.top,
    expectedReflection,
  };
  setResolutionMode(FRAME_BUDGET_DEFAULT_MODE);
  setFrameBudgetLevel(0);
  return result;
}

// The rules changed with the frame budget ladder (details first, resolution last, a higher floor): see
// frame-budget.test.js for the rungs. Here: the resolution part on a 3x screen, on Adaptive.
test('on Adaptive the resolution steps down while frames run long, not below the floor, and back up', async () => {
  const game = await launchGame({ size: SMALL, scale: 3, storage: { 'ff.q': '"high"' } });
  games.push(game);
  const r = await game.evaluate(frameTimesToResolution);
  assert.equal(r.settled.ratio, r.full, 'at 60 fps the setting\'s own pixel ratio is kept');
  assert.equal(r.settled.level, 0);
  assert.equal(r.slow.level, r.top, 'at 33 fps it went to the bottom of the ladder');
  assert.ok(r.slow.ratio < r.full, `the ratio went down to ${r.slow.ratio}`);
  assert.equal(r.slow.ratio, r.floor, 'to the floor and not below');
  assert.ok(r.floor >= 1.1, `the floor on High is crisp: ${r.floor}`);
  assert.equal(r.drawing, r.slow.ratio, 'the renderer draws at the new ratio');
  assert.ok(Math.abs(r.reflection - r.expectedReflection) <= 1, `the reflection follows: ${r.reflection}, ${r.expectedReflection}`);
  assert.equal(r.back.ratio, r.full, 'back to full once frames are quick');
  assert.equal(r.back.level, 0);
  assert.equal(r.pauses.ratio, r.full, 'long pauses do not lower it');
  game.assertNoErrors();
});

test('the performance overlay is off by default and on with ?perf', async () => {
  const plain = await launch('low');
  assert.equal(await plain.evaluate(() => !!document.querySelector('[data-widget="perf"]')), false);
  const game = await launchGame({ size: SMALL, storage: { 'ff.perf': 'true' } });
  games.push(game);
  await game.startTask('free', { seed: 1 });
  const text = await game.evaluate(() => {
    for (let i = 0; i < 40; i++) notePerfFrame(1000 / 60);
    return document.querySelector('[data-widget="perf"]').textContent;
  });
  assert.match(text, /\d+ fps · worst \d+ ms/);
  assert.match(text, /chunks \d+\/s, \d+ waiting · prog \d+/);
  assert.match(text, /px \d\.\d\d \/ \d\.\d\d · rung \d+\/\d+ (sharp|adaptive)/);
  game.assertNoErrors();
});
