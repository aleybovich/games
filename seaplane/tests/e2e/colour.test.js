// The Colour setting (Filmic (ACES) / Neutral) and the hashed alpha test of the tree cards (ARCHITECTURE 4.4.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

function colourState() {
  /* global renderer, gradePass, treeMat, TONE */
  const row = document.querySelector('#settings [data-setting="tone"]');
  const pressed = row && [...row.querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true');
  return {
    labels: row ? [...row.querySelectorAll('button')].map(b => b.textContent) : null,
    pressed: pressed ? pressed.textContent : null,
    toneMapping: renderer.toneMapping,
    exposure: renderer.toneMappingExposure,
    none: THREE.NoToneMapping,
    neutral: THREE.NeutralToneMapping,
    aces: THREE.ACESFilmicToneMapping,
    neutralUniform: gradePass ? gradePass.uniforms.uNeutral.value : null,
    mode: TONE.mode,
    treeAlphaTest: treeMat.alphaTest,
    treeAlphaHash: treeMat.alphaHash,
  };
}
function chooseColour(label) {
  [...document.querySelectorAll('#settings [data-setting="tone"] button')].find(b => b.textContent === label).click();
}
/** Page side: draws one frame without moving time; the mean colour of the picture (0..255 a channel). */
function pictureMean() {
  /* global renderFrame */
  renderFrame(0);
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4), sum = [0, 0, 0];
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += px[i + c];
  return sum.map(v => v / (px.length / 4));
}

test('Fast: Filmic by default through the renderer; tree cards keep the plain cut', async () => {
  const game = await launchGame();
  try {
    const s = await game.evaluate(colourState);
    assert.deepEqual(s.labels, ['Filmic (ACES)', 'Neutral']);
    assert.equal(s.pressed, 'Filmic (ACES)');
    assert.equal(s.toneMapping, s.aces);
    assert.equal(s.exposure, 1);
    assert.equal(s.treeAlphaTest, 0.42, 'Fast: the plain cut, as before');
    assert.equal(s.treeAlphaHash, false);
    await game.evaluate(() => window.setAlphaHash(true));
    assert.deepEqual(await game.evaluate(() => [treeMat.alphaTest, treeMat.alphaHash]), [0, true], 'on: the hash replaces the cut');
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('Fast: Neutral saved is the renderer\'s Neutral curve; a new choice shows at once, without a reload', async () => {
  const game = await launchGame({ storage: { 'ff.set.tone': '"neutral"' } });
  try {
    let s = await game.evaluate(colourState);
    assert.equal(s.pressed, 'Neutral');
    assert.equal(s.toneMapping, s.neutral);
    assert.equal(s.exposure, 1.33);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
    await game.evaluate(() => { window.__samePage = true; });
    const neutral = await game.evaluate(pictureMean);
    await game.evaluate(chooseColour, 'Filmic (ACES)');
    s = await game.evaluate(colourState);
    assert.equal(s.mode, 'filmic');
    assert.equal(s.toneMapping, s.aces);
    assert.equal(s.exposure, 1);
    const filmic = await game.evaluate(pictureMean);
    assert.equal(await game.evaluate(() => window.__samePage), true, 'the page was not loaded again');
    assert.ok(Math.max(...neutral.map((v, i) => Math.abs(v - filmic[i]))) > 1, `the picture changed: ${neutral} / ${filmic}`);
    await game.evaluate(chooseColour, 'Neutral');
    const again = await game.evaluate(pictureMean);
    assert.ok(Math.max(...neutral.map((v, i) => Math.abs(v - again[i]))) < 0.5, `and back: ${neutral} / ${again}`);
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('High: hashed tree cards, and Neutral switches at once in the grade pass', async () => {
  const game = await launchGame({ storage: { 'ff.q': '"high"' } });
  try {
    let s = await game.evaluate(colourState);
    assert.equal(s.treeAlphaTest, 0, 'the hash replaces the cut');
    assert.equal(s.treeAlphaHash, true);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
    if (s.neutralUniform !== null) {
      assert.equal(s.toneMapping, s.none, 'the grade pass maps the tones, not the renderer');
      await game.evaluate(chooseColour, 'Neutral');
      s = await game.evaluate(colourState);
      assert.equal(s.mode, 'neutral');
      assert.equal(s.neutralUniform, 1);
      assert.equal(s.exposure, 1.33);
      await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
      await game.evaluate(chooseColour, 'Filmic (ACES)');
      s = await game.evaluate(colourState);
      assert.equal(s.mode, 'filmic');
      assert.equal(s.neutralUniform, 0);
      assert.equal(s.exposure, 1);
    }
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
