// Smoke test for every built-in mission: it starts and runs for 20 simulated seconds.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const TASK_IDS = ['free', 'school', 'first', 'rings', 'cargo', 'fire', 'precision'];
const SMOKE_SECONDS = 20;

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

for (const id of TASK_IDS) {
  test(`mission "${id}" starts and survives ${SMOKE_SECONDS} simulated seconds`, async () => {
    const started = await game.startTask(id, { seed: 12345 });
    assert.equal(started.mode, 'fly');
    assert.equal(started.task, id);
    const run = await game.advance(SMOKE_SECONDS);
    const state = await game.snapshot();
    assert.equal(run.frames, SMOKE_SECONDS * 60, 'ran every frame');
    assert.equal(state.mode, 'fly');
    assert.equal(state.task, id);
    assert.equal(state.crashed, false, state.crashReason);
    assert.ok(Math.abs(state.taskTime - SMOKE_SECONDS) < 1e-6, `task time ${state.taskTime}`);
    const objective = await game.evaluate(() => document.getElementById('obj-t').textContent);
    assert.ok(objective.length > 0, 'the task set an objective');
    game.assertNoErrors();
  });
}

test('the same seed gives the same mission layout', async () => {
  const layout = () => game.evaluate(() => {
    /* global MAP */
    return MAP.marks.map(mark => [mark.k, Math.round(mark.x), Math.round(mark.z)]);
  });
  await game.startTask('precision', { seed: 99 });
  const first = await layout();
  await game.startTask('precision', { seed: 99 });
  const second = await layout();
  await game.startTask('precision', { seed: 100 });
  const other = await layout();
  assert.ok(first.length > 0);
  assert.deepEqual(second, first);
  assert.notDeepEqual(other, first);
});

test('landing school: the instructor flies the approach down toward the lane', async () => {
  await game.startTask('school', { seed: 12345 });
  const before = await game.snapshot();
  await game.advance(30);
  const afterwards = await game.snapshot();
  assert.equal(before.onWater, false);
  assert.equal(afterwards.crashed, false);
  assert.ok(afterwards.flaps >= 1, 'the instructor set flaps');
  game.assertNoErrors();
});
