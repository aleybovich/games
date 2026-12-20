// Work mode, the goal line and the logbook totals in the running game: the Work tab says in one line what
// to save for next (the cheapest thing not owned) and how much is missing; the Logbook tab gets the work
// totals (jobs flown, money earned, cabins found) through the flight log's addTotal, and only once there
// is something to show.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */

/** The Work tab's goal line (null when there is none) on the board or the hangar. */
function goalOn(view) {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('career');
  else sim.ui.selectMenuTab('career');
  const tab = document.querySelector('.wk-switch [data-view="' + view + '"]');
  if (tab) tab.click();
  const line = document.querySelector('.work .wk-goal');
  return line ? line.textContent : null;
}

/** The totals row of the Logbook tab: [label, value] of every box, and those the work mode added. */
function logbookTotals() {
  const sim = window.SeaplaneSim;
  if (sim.mode() === 'fly') sim.ui.openMenu('logbook');
  else sim.ui.selectMenuTab('logbook');
  const read = box => [box.querySelector('small').textContent, box.lastChild.textContent];
  return {
    all: [...document.querySelectorAll('.lb-totals > div')].map(read),
    extra: [...document.querySelectorAll('.lb-totals .lb-extra')].map(box => [box.dataset.total].concat(read(box))),
    service: sim.service('flightlog').totals().extra,
  };
}

/** Takes the first job on the board of the dock the aircraft sits at and parks at its destination's berth. */
async function takeFirstJobThere() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const board = await career.board();
  const job = career.accept(board.jobs[0].id);
  const [cx, cz] = job.dest.id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
}

async function screenshotBoth(name) {
  await game.screenshot(path.join(ARTIFACTS, `${name}-desktop.png`));
  await game.setSize('phone');
  await game.screenshot(path.join(ARTIFACTS, `${name}-phone.png`));
  await game.setSize(DESKTOP);
}

/* ---------- the tests ---------- */

test('before the journey there is no goal line and the logbook shows no work totals', async () => {
  assert.equal(await game.evaluate(goalOn, 'board'), null);
  const totals = await game.evaluate(logbookTotals);
  assert.deepEqual(totals.extra, []);
  assert.deepEqual(totals.service, []);
  assert.equal(totals.all.length, 7, 'the flight totals as before');
  game.assertNoErrors();
});

test('the Work tab names the next thing to save for, on the board and in the hangar', async () => {
  await game.evaluate(() => window.SeaplaneSim.debug.setTaskSeed(7));
  await game.evaluate(() => window.SeaplaneSim.startTask('career'));
  await game.advance(SETTLE_S);
  assert.equal(await game.evaluate(goalOn, 'board'), 'Next: Dispatch radio · $900 to go');
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await screenshotBoth('career-goal-board');
  assert.equal(await game.evaluate(goalOn, 'hangar'), 'Next: Dispatch radio · $900 to go');

  await game.evaluate(() => window.SeaplaneSim.service('career').earn(900, 'test'));
  assert.equal(await game.evaluate(goalOn, 'hangar'), 'Next: Dispatch radio · ready to buy in the Hangar');
  await game.evaluate(() => document.querySelector('.wk-card[data-item="radio"] .wk-buy').click());
  assert.equal(await game.evaluate(goalOn, 'hangar'), 'Next: Cargo pod · $1,500 to go', 'bought: the next cheapest thing');

  await game.evaluate(() => window.SeaplaneSim.service('career').earn(9500, "test"));
  const left = await game.evaluate(() => ['pod', 'fairings', 'prop', 'stol'].map(id => window.SeaplaneSim.service('career').buy(id)));
  assert.deepEqual(left, [null, null, null, null]);
  assert.equal(await game.evaluate(goalOn, 'hangar'), 'Next: the Sea Eagle · $10,000 to go');
  await screenshotBoth('career-goal-sea-eagle');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  game.assertNoErrors();
});

test('the logbook counts the jobs flown, the money earned and the cabins found', async () => {
  const started = await game.evaluate(logbookTotals);
  assert.deepEqual(started.extra, [['work-jobs', 'Jobs', '0'], ['work-earned', 'Earned', '$0']], 'work has begun; no cabin yet');
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());

  await game.evaluate(takeFirstJobThere);
  await game.advance(SETTLE_S);
  const slip = await game.evaluate(() => window.SeaplaneSim.service('career').unload());
  assert.ok(slip && slip.totalUsd > 0);
  const after = await game.evaluate(logbookTotals);
  const money = '$' + slip.totalUsd.toLocaleString('en-US');
  assert.deepEqual(after.extra, [['work-jobs', 'Jobs', '1'], ['work-earned', 'Earned', money], ['work-cabins', 'Cabins', '1']]);
  assert.deepEqual(after.service, [
    { id: 'work-jobs', label: 'Jobs', value: '1' },
    { id: 'work-earned', label: 'Earned', value: money },
    { id: 'work-cabins', label: 'Cabins', value: '1' },
  ]);
  assert.equal(after.all.length, 10, 'three more boxes beside the seven of the flight log');
  await screenshotBoth('career-logbook-totals');

  // buying does not take from the total earned
  await game.evaluate(() => window.SeaplaneSim.ui.closeMenu());
  await game.evaluate(() => window.SeaplaneSim.service('career').spend(100, 'test'));
  assert.equal((await game.evaluate(logbookTotals)).extra[1][2], money);
  game.assertNoErrors();
});

test('the totals come back after a reload', async () => {
  const before = (await game.evaluate(logbookTotals)).extra;
  await game.reload();
  assert.deepEqual((await game.evaluate(logbookTotals)).extra, before);
  assert.match(await game.evaluate(goalOn, 'board'), /^Next: the Sea Eagle · \$[\d,]+ to go$/);
  game.assertNoErrors();
});
