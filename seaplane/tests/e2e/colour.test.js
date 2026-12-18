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
    custom: THREE.CustomToneMapping,
    aces: THREE.ACESFilmicToneMapping,
    neutralUniform: gradePass ? gradePass.uniforms.uNeutral.value : null,
    mode: TONE.mode,
    treeAlphaTest: treeMat.alphaTest,
    treeKey: treeMat.customProgramCacheKey(),
  };
}

test('Fast: Filmic by default through the renderer; tree cards keep the plain cut', async () => {
  const game = await launchGame();
  try {
    const s = await game.evaluate(colourState);
    assert.deepEqual(s.labels, ['Filmic (ACES)', 'Neutral']);
    assert.equal(s.pressed, 'Filmic (ACES)');
    assert.equal(s.toneMapping, s.aces);
    assert.equal(s.treeAlphaTest, 0.42, 'Fast: the plain cut, as before');
    assert.equal(s.treeKey, 'treecards');
    await game.evaluate(() => window.setAlphaHash(true));
    assert.equal(await game.evaluate(() => treeMat.alphaTest), 0, 'on: the hash replaces the cut');
    assert.match(await game.evaluate(() => treeMat.customProgramCacheKey()), /^treecards-ahash/);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('Fast with Neutral saved: the renderer uses the Neutral curve and draws without errors', async () => {
  const game = await launchGame({ storage: { 'ff.set.tone': '"neutral"' } });
  try {
    const s = await game.evaluate(colourState);
    assert.equal(s.pressed, 'Neutral');
    assert.equal(s.toneMapping, s.custom);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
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
    assert.match(s.treeKey, /-ahash/);
    await game.startTask('free', { seed: 1 });
    await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
    if (s.neutralUniform !== null) {
      await game.evaluate(() => [...document.querySelectorAll('#settings [data-setting="tone"] button')].find(b => b.textContent === 'Neutral').click());
      s = await game.evaluate(colourState);
      assert.equal(s.mode, 'neutral');
      assert.equal(s.neutralUniform, 1);
      await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
      await game.evaluate(() => [...document.querySelectorAll('#settings [data-setting="tone"] button')].find(b => b.textContent === 'Filmic (ACES)').click());
      s = await game.evaluate(colourState);
      assert.equal(s.mode, 'filmic');
      assert.equal(s.neutralUniform, 0);
    }
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
