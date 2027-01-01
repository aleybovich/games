// Babylon.js turns uniform buffers off by the browser's name: in every Chrome on a Mac and in Chrome 120 to 129 on a
// phone. The world's sky, light and haze travel in one (js/core/env-uniforms.js), so the game turns them on again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const BROWSERS = {
  'Chrome on a Mac': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  'Chrome 125 on a phone': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
};

for (const [name, userAgent] of Object.entries(BROWSERS)) {
  test(`${name}: the game boots and draws`, async () => {
    const game = await launchGame({ userAgent });
    try {
      assert.equal(await game.evaluate(() => navigator.userAgent), userAgent);
      await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
      game.assertNoErrors();
    } finally {
      await game.close();
    }
  });
}
