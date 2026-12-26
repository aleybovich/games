// The Colour setting (Filmic (ACES) / Neutral) and the soft edges of the tree cards (ARCHITECTURE 4.4.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

function colourState() {
  /* global TONE, toneExposure, treeMat */
  const row = document.querySelector('#settings [data-setting="tone"]');
  const pressed = row && [...row.querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true');
  return {
    labels: row ? [...row.querySelectorAll('button')].map(b => b.textContent) : null,
    pressed: pressed ? pressed.textContent : null,
    exposure: toneExposure(),
    mode: TONE.mode,
    treesBlend: treeMat.needAlphaBlending(),
  };
}
function chooseColour(label) {
  [...document.querySelectorAll('#settings [data-setting="tone"] button')].find(b => b.textContent === label).click();
}
/** Page side: draws one frame without moving time; the mean colour of the picture (0..255 a channel). */
function pictureMean() {
  /* global renderFrame */
  renderFrame(0);
  const gl = engine._gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4), sum = [0, 0, 0];
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += px[i + c];
  return sum.map(v => v / (px.length / 4));
}

for (const quality of ['low', 'high']) {
  test(`Filmic by default, Neutral at once when it is chosen, without a reload (${quality})`, async () => {
    const game = await launchGame({ storage: { 'ff.q': JSON.stringify(quality) } });
    try {
      let s = await game.evaluate(colourState);
      assert.deepEqual(s.labels, ['Filmic (ACES)', 'Neutral']);
      assert.equal(s.pressed, 'Filmic (ACES)');
      assert.deepEqual([s.mode, s.exposure], ['filmic', 1 / 0.6]);
      assert.equal(s.treesBlend, false, 'tree cards are cut out, not blended: they need no sorting');
      await game.startTask('free', { seed: 1 });
      await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
      await game.evaluate(() => { window.__samePage = true; });
      const filmic = await game.evaluate(pictureMean);
      await game.evaluate(chooseColour, 'Neutral');
      s = await game.evaluate(colourState);
      assert.deepEqual([s.mode, s.exposure], ['neutral', 1.33]);
      const neutral = await game.evaluate(pictureMean);
      assert.equal(await game.evaluate(() => window.__samePage), true, 'the page was not loaded again');
      assert.ok(Math.max(...neutral.map((v, i) => Math.abs(v - filmic[i]))) > 1, `the picture changed: ${neutral} / ${filmic}`);
      await game.evaluate(chooseColour, 'Filmic (ACES)');
      const again = await game.evaluate(pictureMean);
      assert.ok(Math.max(...filmic.map((v, i) => Math.abs(v - again[i]))) < 0.5, `and back: ${filmic} / ${again}`);
      game.assertNoErrors();
    } finally {
      await game.close();
    }
  });
}

test('a Neutral saved is there from the start', async () => {
  const game = await launchGame({ storage: { 'ff.set.tone': '"neutral"' } });
  try {
    const s = await game.evaluate(colourState);
    assert.deepEqual([s.pressed, s.mode, s.exposure], ['Neutral', 'neutral', 1.33]);
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
