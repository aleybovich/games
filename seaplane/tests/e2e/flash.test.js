// The picture does not flash (ARCHITECTURE 4.4.7): the water keeps its look when the aircraft crosses a chunk border
// (its height map and the map's origin reach the shader together), the picture comes back after a lost WebGL context,
// the helper passes leave the renderer as the main pass expects it, and the flash log (js/core/flash-probe.js) finds
// a flash, writes its line and costs nothing while it is off.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { watchFlashes } from '../harness/flash-watch.mjs';

const games = [];
after(() => Promise.all(games.map(game => game.close())));

const PHONE_UPRIGHT = { width: 390, height: 844 }; // an iPhone held upright, 3x
const SMALL = { width: 400, height: 225 }; // so that High in software stays quick

async function launch(options = {}) {
  const game = await launchGame({ size: PHONE_UPRIGHT, scale: 3, touch: true, ...options });
  games.push(game);
  return game;
}

/** Page side: the aircraft low over the home bay, flying level on `headingDeg`; the terrain around it loaded. */
function flyLevelFrom([x, z, headingDeg]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg, y: 30, speed: 45 });
  sim.debug.setPilot((dt, plane) => ({
    pitch: Math.max(-0.5, Math.min(0.5, (2 * Math.PI / 180 - plane.pitch) * 3)), roll: 0, yaw: 0, throttle: 0.7, flaps: 0,
  }));
  return sim.debug.loadTerrain();
}

/** The words the probe logged that say a pass left the renderer wrong, or a shader input was not a number. */
function faultsIn(trace) {
  const faults = new Set();
  for (const frame of trace) {
    for (const tag of frame.tags) if (/^(state|end|nan):|context lost/.test(tag)) faults.add(tag);
  }
  return [...faults];
}

test('the flash log is off by default: no line on the screen, no probe', async () => {
  const game = await launch();
  const off = await game.evaluate(() => ({
    probe: flashProbe === null,
    line: document.querySelector('.flash-log') === null,
    setting: window.SeaplaneSim.store.get('flashlog', 'off'),
    row: !!document.querySelector('[data-setting="flashlog"]'),
  }));
  assert.deepEqual(off, { probe: true, line: true, setting: 'off', row: true });
  game.assertNoErrors();
});

test('flying across a chunk border, the water does not flash', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  // 60 m west of the border x = 0, heading east: the land west of the home bay is then a chunk "behind" the view,
  // where a height map read one chunk off put it under the open water ahead (the lake turned to foam: white)
  await game.evaluate(flyLevelFrom, [-60, 200, 90]);
  const watch = await watchFlashes(game);
  const chunkBefore = await game.evaluate(() => HM.cx);
  await watch.fly(3, { framesPerDraw: 6 });
  const { hits, trace } = await watch.report();
  const now = await game.evaluate(() => ({ chunk: HM.cx, x: window.SeaplaneSim.plane.pos.x, origin: WATER.heightMap.x, wanted: HM.ox }));
  assert.equal(now.chunk, chunkBefore + 1, `the aircraft crossed into the next chunk (x = ${now.x.toFixed(0)} m)`);
  assert.equal(now.origin, now.wanted, 'the shader has the new origin');
  assert.deepEqual(hits.map(h => h.line), [], 'no flash');
  assert.ok(trace.length >= 25, 'every frame was read');
  // the water (the lower half of an upright phone) keeps its detail in every frame: it never goes one flat colour
  const flattest = Math.min(...trace.map(frame => Math.min(...frame.spread.slice(8))));
  assert.ok(flattest > 3, `the water tiles keep their detail, flattest spread ${flattest.toFixed(1)}`);
  assert.deepEqual(faultsIn(trace), [], 'the renderer is as the main pass expects it, every shader input is a number');
  game.assertNoErrors();
});

test('the flash log finds a flash, writes its line and keeps it', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  await game.evaluate(flyLevelFrom, [44, 200, 90]);
  const watch = await watchFlashes(game);
  for (let i = 0; i < 6; i++) await watch.draw(0.1);
  // the fault that was fixed, made by hand: the height map's origin a chunk off for 0.3 s
  await game.evaluate(() => { WATER.heightMap.x += 1000; });
  for (let i = 0; i < 3; i++) await watch.draw(0.1);
  await game.evaluate(() => { WATER.heightMap.x -= 1000; });
  for (let i = 0; i < 6; i++) await watch.draw(0.1);
  const { hits } = await watch.report();
  assert.equal(hits.length, 1, 'one flash');
  assert.ok(Math.abs(hits[0].hit.durationS - 0.3) < 0.11, `0.3 s long, got ${hits[0].hit.durationS}`);
  assert.ok(hits[0].hit.share >= 0.25, 'at least a quarter of the screen');
  const shown = await game.evaluate(() => ({
    line: document.querySelector('.flash-log').textContent,
    kept: window.SeaplaneSim.store.get('flashlog.hits', []),
  }));
  assert.match(shown.line, /^#1 \d\d:\d\d:\d\d (flat|white|bright) 0\.[23]s \d+% peak \d+% \[[01/]+\]/);
  assert.match(shown.line, /\d+ m \d+ kt cam0 sun \d+° rung 0/);
  assert.equal(shown.kept.length, 1, 'kept on this device');
  // off again: the line and the probe go
  const off = await game.evaluate(() => {
    setFlashProbe(false);
    return flashProbe === null && document.querySelector('.flash-log') === null;
  });
  assert.equal(off, true);
  game.assertNoErrors();
});

/** Page side: loses the WebGL context, draws a frame, gets the context back, draws again. */
async function loseAndRestoreContext() {
  const lose = engine._gl.getExtension('WEBGL_lose_context');
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const event = name => new Promise((resolve, reject) => {
    canvas.addEventListener(name, resolve, { once: true });
    setTimeout(() => reject(new Error(`no ${name} event`)), 5000);
  });
  const lost = event('webglcontextlost');
  lose.loseContext();
  await lost;
  await pause(50); // the browser allows a restore only after the event was handled
  renderFrame(1 / 60); // nothing can be drawn: must not throw
  const restored = event('webglcontextrestored');
  lose.restoreContext();
  await restored;
  await pause(50);
}

/** Page side: draws a frame and reads it at 48 x 48. */
function pictureNow() {
  renderFrame(1 / 60);
  const small = document.createElement('canvas');
  small.width = small.height = 48;
  const g = small.getContext('2d');
  g.drawImage(canvas, 0, 0, 48, 48);
  return Array.from(g.getImageData(0, 0, 48, 48).data);
}

function meanDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

test('after a lost WebGL context the picture comes back as it was', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.loadTerrain());
  await game.evaluate(() => { renderFrame(1 / 60); renderFrame(1 / 60); });
  const before = await game.evaluate(pictureNow);
  const lightTable = () => {
    const table = scene.environmentBRDFTexture.getInternalTexture();
    return Array.from(engine._readTexturePixelsSync(table, table.width, table.height));
  };
  const tableBefore = await game.evaluate(lightTable);
  // what lit surfaces need is there at once: nothing lit is left out of the first picture
  await game.evaluate(() => {
    engine.onContextRestoredObservable.addOnce(() => { window.tableReady = scene.environmentBRDFTexture.isReady(); });
  });
  await game.evaluate(loseAndRestoreContext);
  const after = await game.evaluate(pictureNow);
  assert.equal(await game.evaluate(() => window.tableReady), true, 'the light table is back with the context');
  assert.deepEqual(await game.evaluate(lightTable), tableBefore, 'the light table has the same numbers');
  const counts = await game.evaluate(() => ({ ...CONTEXT_LOSS }));
  assert.deepEqual(counts, { lost: 1, restored: 1 });
  // without the textures that live only on the GPU the sky had no clouds and the water no ripples: a difference of
  // more than 20 levels; with them the frame is the same
  assert.ok(meanDifference(before, after) < 2, `the same picture, mean difference ${meanDifference(before, after).toFixed(1)} levels`);
  game.assertNoErrors();
});

test('High: the helper passes, a new environment map and the frame budget leave the renderer as the main pass expects it', async () => {
  const game = await launch({ size: SMALL, touch: false, storage: { 'ff.q': '"high"' } });
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.loadTerrain());
  const watch = await watchFlashes(game);
  await watch.draw(0.1);
  await watch.draw(0.1);
  // a new environment map between two frames
  const bakes = await game.evaluate(() => { bakeEnvMap(); return ENV_MAP.rebuilds; });
  await watch.draw(0.1);
  // the frame budget sheds everything (the aircraft's own mirror pass takes over) and gives it back
  await game.evaluate(() => setFrameBudgetLevel(frameBudget.ladder.top));
  for (let i = 0; i < 8; i++) await watch.draw(0.1);
  await game.evaluate(() => setFrameBudgetLevel(0));
  for (let i = 0; i < 8; i++) await watch.draw(0.1);
  const { hits, trace } = await watch.report();
  assert.ok(bakes >= 2);
  assert.ok(trace.some(frame => frame.tags.includes('bake +1')), 'the probe saw the bake');
  assert.ok(trace.some(frame => frame.tags.some(tag => tag.startsWith('rung '))), 'the probe saw the rungs');
  assert.deepEqual(faultsIn(trace), [], 'no pass leaves the renderer wrong');
  assert.deepEqual(hits.map(h => h.line), [], 'no flash');
  game.assertNoErrors();
});
