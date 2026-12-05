// The renderer follows sim.env on Fast graphics; sim.world.shelterAt() follows the shelter rule.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { renderingSuite } from '../harness/render-env-suite.mjs';

renderingSuite('low');

describe('wind shelter in JavaScript', () => {
  let game;
  before(async () => {
    game = await launchGame();
  });
  after(() => game && game.close());

  test('sim.world.shelterAt follows sim.env.shelterRule on the real terrain', async () => {
    const result = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      const world = sim.world;
      const rule = sim.env.shelterRule;
      const smoothstep = (a, b, x) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };
      // the documented formula, written out again
      const byHand = (x, z, dirX, dirZ) => {
        const length = Math.hypot(dirX, dirZ);
        let steepest = 0;
        for (const d of rule.distancesM) {
          const h = world.heightAt(x - dirX / length * d, z - dirZ / length * d);
          steepest = Math.max(steepest, Math.min(Math.max(h, 0), rule.heightCapM) / d);
        }
        return smoothstep(rule.ratioOpen, rule.ratioCalm, steepest);
      };
      let worst = 0;
      let sheltered = 0;
      let open = 0;
      for (let i = 0; i < 400; i++) {
        const x = -3000 + (i % 20) * 300;
        const z = -3000 + Math.floor(i / 20) * 300;
        if (world.heightAt(x, z) >= 0) continue;
        const value = world.shelterAt(x, z, 3, 1);
        worst = Math.max(worst, Math.abs(value - byHand(x, z, 3, 1)));
        if (value > 0.9) sheltered++;
        if (value === 0) open++;
      }
      return { worst, sheltered, open, calm: world.shelterAt(0, 0, 0, 0) };
    });
    assert.equal(result.worst, 0);
    assert.ok(result.sheltered > 0, 'some water lies in a lee');
    assert.ok(result.open > 0, 'some water is open to the wind');
    assert.equal(result.calm, 0, 'no wind, no shelter');
    game.assertNoErrors();
  });
});
