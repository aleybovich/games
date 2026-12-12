// Smoke test for every built-in task (the lessons, and the plain flight the tests use): it starts and runs for 20
// simulated seconds. The work game has its own tests (career-*.test.js).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const TASK_IDS = ['free', 'school', 'school-fly', 'rings'];
/** Landing school shows no objective panel: its phase chip and captions do that job (css/school.css). */
const CHIP_TASKS = new Set(['school', 'school-fly']);
const SMOKE_SECONDS = 20;

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

for (const id of TASK_IDS) {
  test(`task "${id}" starts and survives ${SMOKE_SECONDS} simulated seconds`, async () => {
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
    const objective = await game.evaluate(chip => (chip
      ? document.querySelector('.school-chip').textContent
      : document.getElementById('obj-t').textContent), CHIP_TASKS.has(id));
    assert.ok(objective.length > 0, 'the task set an objective');
    game.assertNoErrors();
  });
}

test('the same seed gives the same layout', async () => {
  const layout = () => game.evaluate(() => {
    /* global MAP */
    return MAP.marks.map(mark => [mark.k, Math.round(mark.x), Math.round(mark.z)]);
  });
  await game.startTask('rings', { seed: 99 });
  const first = await layout();
  await game.startTask('rings', { seed: 99 });
  const second = await layout();
  await game.startTask('rings', { seed: 100 });
  const other = await layout();
  assert.ok(first.length > 0);
  assert.deepEqual(second, first);
  assert.notDeepEqual(other, first);
});
