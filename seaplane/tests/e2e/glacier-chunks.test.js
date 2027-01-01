// Real terrain worker, Babylon buffers and collision registration across LOD replacement and eviction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

test('glacier chunks stream one ice mesh and keep only the recorded icebergs solid', async () => {
  const game = await launchGame();
  try {
    await game.startTask('free');
    const result = await game.evaluate(async () => {
      /* global worker, chunks, chunkKey */
      const sim = window.SeaplaneSim, tools = window.sceneTools;
      const l = sim.world.landmarkInChunk(-2, 1);
      const visit = async dx => {
        sim.debug.reset({ x: l.x + dx, z: l.z, headingDeg: 0, y: 1500, speed: 50 });
        await sim.debug.renderFrames(2);
        const model = tools.modelOn(chunks.get(chunkKey(l.cx, l.cz)));
        const solids = sim.world.docksNear(l.x, l.z, 500);
        return {
          far: model?.metadata.far,
          counts: model ? tools.under(model).filter(tools.isMesh).map(tools.points) : [],
          posts: solids.filter(p => p.kind === 'post').length,
          match: l.bergs.every(b => solids.some(p => p.kind === 'post' && Math.hypot(b.x - p.x, b.z - p.z) < 0.01)),
          programs: tools.programs(),
        };
      };
      const near = await visit(0), far = await visit(3000), gone = await visit(18000);
      return { near, far, gone, worker: !!worker, count: l.bergs.length };
    });
    const { near, far, gone } = result;
    assert.ok(result.worker);
    assert.equal(near.far, false);
    assert.equal(far.far, true);
    assert.equal(near.programs, far.programs);
    assert.ok(far.counts[0] < near.counts[0] / 2);
    for (const view of [near, far]) {
      assert.equal(view.counts.length, 1);
      assert.ok(view.match);
      assert.equal(view.posts, result.count);
    }
    assert.equal(gone.counts.length, 0);
    assert.equal(gone.posts, 0);
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});
