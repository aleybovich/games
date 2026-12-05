// Frame budget and canvas sizing (ARCHITECTURE 4.4.3): when frames run slow, details fade out before the resolution
// is lowered; Sharp never lowers it; the rungs come back; level 0 draws exactly the default picture; the render
// targets and FXAA follow every ratio change; the canvas fills the viewport at phone sizes after a resize or an
// orientation change.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const games = [];
after(() => Promise.all(games.map(game => game.close())));

// small, so that rendering on High in software stays quick; a 3x screen like an iPhone's
const SMALL = { width: 400, height: 225 };

async function launch(options = {}) {
  const game = await launchGame({ size: SMALL, scale: 3, storage: { 'ff.q': '"high"' }, ...options });
  games.push(game);
  await game.evaluate(`window.budgetNow = ${budgetNow}`); // the page-side helpers below call it
  return game;
}

/** Page side: what the details and the drawing look like now. */
function budgetNow() {
  return {
    level: frameBudget.state.level,
    mode: frameBudget.mode,
    ratio: renderPixelRatio,
    drawing: renderer.getPixelRatio(),
    reflOn: waterUniforms.uReflOn.value,
    foamFade: foam.mat.uniforms.uFade.value,
    foamVisible: foam.points.visible,
    bloomStrength: bloom ? bloom.strength : null,
    bloomEnabled: bloom ? bloom.enabled : null,
    envMapInterval: ENV_MAP.minIntervalS,
    farShadowsEvery: CSM_LAZY.farEvery,
    shed: frameBudget.details.filter(d => d.target === 0).map(d => d.id),
  };
}

/** Page side: feeds slow frames until the level changes; reports the state at each rung on the way down. */
function walkDown(mode) {
  setResolutionMode(mode);
  const rungs = [];
  for (let i = 0; i < 40 && frameBudget.state.level < frameBudget.ladder.top; i++) {
    const before = frameBudget.state.level;
    for (let t = 0; t < 10000 && frameBudget.state.level === before; t += 30) adaptResolution(30);
    applyFrameBudget(1); // let the fades finish
    rungs.push(budgetNow());
  }
  return { rungs, details: frameBudget.ladder.details, top: frameBudget.ladder.top, full: PIXEL_RATIO };
}

/** Page side: quick frames until the ladder is back at level 0, fades finished. */
function walkUp() {
  for (let t = 0; t < 300000 && frameBudget.state.level > 0; t += 1000 / 60) adaptResolution(1000 / 60);
  applyFrameBudget(1);
  setResolutionMode(FRAME_BUDGET_DEFAULT_MODE);
  return budgetNow();
}

test('when frames run slow, details are shed before the resolution, and everything comes back', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  const start = await game.evaluate(budgetNow);
  assert.equal(start.mode, 'sharp', 'Sharp is the default on High');
  const down = await game.evaluate(walkDown, 'adaptive');
  assert.equal(down.details, 5, 'five details to shed on High');
  assert.ok(down.top > down.details, 'then resolution steps on Adaptive');
  down.rungs.forEach((rung, i) => {
    assert.equal(rung.level, i + 1, 'one rung at a time');
    if (rung.level <= down.details) assert.equal(rung.ratio, down.full, `rung ${rung.level}: full resolution while details remain`);
    else assert.ok(rung.ratio < down.full, `rung ${rung.level}: resolution ${rung.ratio}`);
    assert.equal(rung.drawing, rung.ratio);
  });
  const bottom = down.rungs[down.rungs.length - 1];
  assert.deepEqual(bottom.shed, ['envMapRate', 'farShadows', 'wakeFoam', 'bloom', 'reflection'], 'every detail, in order');
  assert.equal(bottom.farShadowsEvery, 3, 'far shadow cascades every third frame');
  assert.equal(bottom.reflOn, 0, 'the reflection faded out');
  assert.equal(bottom.foamFade, 0, 'the wake foam faded out');
  assert.equal(bottom.foamVisible, false);
  assert.equal(bottom.bloomEnabled, false, 'bloom off');
  assert.equal(bottom.envMapInterval, start.envMapInterval * 4);
  assert.ok(bottom.ratio >= 1.1, `the floor on High stays crisp: ${bottom.ratio}`);
  const up = await game.evaluate(walkUp);
  assert.deepEqual(up, start, 'every rung restored exactly');
  game.assertNoErrors();
});

test('Sharp sheds details but never lowers the resolution', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  const down = await game.evaluate(walkDown, 'sharp');
  assert.equal(down.top, down.details, 'the ladder ends with the details');
  for (const rung of down.rungs) assert.equal(rung.ratio, down.full, `rung ${rung.level}: full resolution`);
  const after = await game.evaluate(() => {
    for (let t = 0; t < 60000; t += 40) adaptResolution(40); // a minute at 25 fps
    return budgetNow();
  });
  assert.equal(after.ratio, down.full);
  assert.equal(after.level, down.details);
  await game.evaluate(walkUp);
  game.assertNoErrors();
});

test('Adaptive is the default on Fast; the Resolution setting is a menu option', async () => {
  const game = await launch({ storage: { 'ff.q': '"low"' } });
  const r = await game.evaluate(() => ({
    mode: frameBudget.mode,
    labels: [...document.querySelectorAll('#settings [data-setting="resolution"] .seg button')].map(b => b.textContent),
    details: frameBudget.ladder.details,
  }));
  assert.equal(r.mode, 'adaptive');
  assert.deepEqual(r.labels, ['Sharp', 'Adaptive']);
  assert.equal(r.details, 2, 'Fast has no bloom or reflection to shed');
  // choosing Sharp in the menu puts the full ratio back at once
  const sharp = await game.evaluate(() => {
    setFrameBudgetLevel(frameBudget.ladder.top);
    const lowered = renderPixelRatio;
    [...document.querySelectorAll('#settings [data-setting="resolution"] .seg button')].find(b => b.textContent === 'Sharp').click();
    return { lowered, ratio: renderPixelRatio, full: PIXEL_RATIO, saved: localStorage.getItem('ff.res') };
  });
  assert.ok(sharp.lowered < sharp.full);
  assert.equal(sharp.ratio, sharp.full);
  assert.equal(sharp.saved, '"sharp"');
  game.assertNoErrors();
});

/** Page side: draws one frame without moving time and returns a hash of the picture. */
function drawAndHash() {
  renderFrame(0);
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let hash = 2166136261;
  for (let i = 0; i < px.length; i++) hash = Math.imul(hash ^ px[i], 16777619);
  return hash >>> 0;
}

test('level 0 draws exactly the default picture, before and after a trip down the ladder', async () => {
  const game = await launch();
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(3));
  const first = await game.evaluate(drawAndHash);
  const again = await game.evaluate(drawAndHash);
  assert.equal(again, first, 'the scene is still (the comparison means something)');
  const shed = await game.evaluate(() => { setResolutionMode('adaptive'); setFrameBudgetLevel(frameBudget.ladder.top); applyFrameBudget(1); return true; });
  assert.ok(shed);
  const lowered = await game.evaluate(drawAndHash);
  assert.notEqual(lowered, first, 'the bottom of the ladder does look different');
  const back = await game.evaluate(() => { setFrameBudgetLevel(0); applyFrameBudget(1); setResolutionMode('sharp'); return true; });
  assert.ok(back);
  assert.equal(await game.evaluate(drawAndHash), first, 'level 0 again: the same picture to the bit');
  game.assertNoErrors();
});

/** Page side: the sizes of everything that follows the pixel ratio, at every level of the ladder on Adaptive. */
function targetsAtEveryLevel() {
  const targets = () => {
  const fxaaRes = fxaa.material.uniforms.resolution.value;
  return {
    ratio: renderPixelRatio,
    canvas: [canvas.width, canvas.height],
    css: [canvas.clientWidth, canvas.clientHeight],
    composer: [composer.renderTarget1.width, composer.renderTarget1.height, composer.renderTarget2.width, composer.renderTarget2.height],
    fxaa: [Math.round(1 / fxaaRes.x), Math.round(1 / fxaaRes.y)],
    bloomBright: [bloom.renderTargetBright.width, bloom.renderTargetBright.height],
    reflection: [reflRT.width, reflRT.height],
    pointScale: spray.mat.uniforms.uScale.value,
    expectedPointScale: canvas.height / (2 * Math.tan(camera.fov * Math.PI / 360)),
  };
  };
  setResolutionMode('adaptive');
  const out = [];
  for (let level = 0; level <= frameBudget.ladder.top; level++) {
    setFrameBudgetLevel(level);
    out.push(targets());
  }
  setFrameBudgetLevel(0);
  setResolutionMode('sharp');
  return out;
}

test('render targets and FXAA follow every ratio change, in whole pixels', async () => {
  const game = await launch();
  const levels = await game.evaluate(targetsAtEveryLevel);
  const ratios = new Set(levels.map(l => l.ratio));
  assert.ok(ratios.size >= 3, `several ratios: ${[...ratios]}`);
  for (const l of levels) {
    const [w, h] = l.canvas;
    assert.deepEqual(l.css, [SMALL.width, SMALL.height]);
    assert.equal(w, Math.floor(SMALL.width * l.ratio), `canvas width at ${l.ratio}`);
    assert.deepEqual(l.composer, [w, h, w, h], 'the composer targets are the canvas size');
    assert.deepEqual(l.fxaa, [w, h], 'FXAA samples whole texels of that size');
    assert.deepEqual(l.bloomBright, [Math.round(w / 2), Math.round(h / 2)], 'bloom follows');
    assert.deepEqual(l.reflection, [Math.round(w / 2), Math.round(h / 2)], 'the reflection follows');
    assert.ok(Math.abs(l.pointScale - l.expectedPointScale) < 1e-6, 'particle sizes follow');
  }
  game.assertNoErrors();
});

/** Page side: where the canvas is and how big its buffer is. */
function canvasNow() {
  const r = canvas.getBoundingClientRect();
  return {
    rect: [r.left, r.top, r.width, r.height],
    inner: [innerWidth, innerHeight],
    buffer: [canvas.width, canvas.height],
    ratio: renderPixelRatio,
    aspect: camera.aspect,
  };
}

function assertFills(c, label) {
  assert.deepEqual(c.rect, [0, 0, c.inner[0], c.inner[1]], `${label}: the canvas covers the viewport`);
  assert.deepEqual(c.buffer, [Math.floor(c.inner[0] * c.ratio), Math.floor(c.inner[1] * c.ratio)], `${label}: buffer`);
  assert.ok(Math.abs(c.aspect - c.inner[0] / c.inner[1]) < 1e-9, `${label}: camera aspect`);
}

const nextFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

test('the canvas fills the viewport at phone sizes, after a resize and an orientation change', async () => {
  const game = await launch({ size: { width: 393, height: 852 }, touch: true, storage: { 'ff.q': '"low"' } });
  assertFills(await game.evaluate(canvasNow), 'portrait');
  await game.setSize({ width: 852, height: 393 });
  await game.evaluate(nextFrames);
  assertFills(await game.evaluate(canvasNow), 'landscape');
  await game.setSize({ width: 393, height: 852 });
  await game.evaluate(() => {
    dispatchEvent(new Event('orientationchange'));
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assertFills(await game.evaluate(canvasNow), 'back to portrait');
  // the browser's bars hide without a resize event (iOS): the frame loop notices within checkEveryFrames
  const caught = await game.evaluate(() => {
    canvas.style.height = '700px';
    VIEW.innerH = -1;
    for (let i = 0; i < VIEW.checkEveryFrames; i++) checkViewport();
    return canvas.getBoundingClientRect().height;
  });
  assert.equal(caught, 852);
  game.assertNoErrors();
});
