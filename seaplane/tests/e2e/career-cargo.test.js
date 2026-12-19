// A freight job's load in the running game (ARCHITECTURE 4.15, 4.18): taken at the home dock it stands there on a
// pallet and two dock hands carry it aboard piece by piece (the objective counts, the engine is held stopped); at a
// cabin dock UNLOAD has them carry it out, and the job is paid when the last piece is stacked; the stack stays on
// the dock. A reset finishes a load under way.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { layAlongside, unloadAll } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';

const SEED = 381;
/** A cabin dock near home, as the journey records one (as tests/e2e/career-events.test.js has it). */
const DOCK = { id: '1,-1', name: 'Fossli Landing', x: 1199.862470047123, z: -744.9362224087245 };

let game;
before(async () => {
  game = await launchGame({ size: 'phone' });
});
after(() => game && game.close());

/* ---------- page side ---------- */

function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const text = id => (document.getElementById(id).hidden ? null : document.getElementById(id).textContent);
  const objective = document.getElementById('obj').hidden ? null : text('obj-s');
  let pallet = null;
  scene.traverse(object => { /* global scene */
    if (object.name === 'cargo-pallet' && object.parent && object.parent.parent) pallet = object.getWorldPosition(new THREE.Vector3());
  });
  return {
    job: career.job(),
    money: career.money(),
    slip: career.lastSlip(),
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective,
    target: sim.map.target(),
    moored: Boolean(sim.aircraft.moor),
    engine: sim.aircraft.engine.running,
    hold: sim.aircraft.engine.idleHold || null,
    pallet: pallet && { x: pallet.x, z: pallet.z },
    pieces: countPieces(),
  };

  function countPieces() {
    let shown = 0;
    scene.traverse(object => {
      if (object.parent && object.parent.name === 'cargo' && object.name !== 'cargo-pallet' && object.visible && object.parent.visible) shown++;
    });
    return shown;
  }
}

/** The heaviest freight card on the board of the dock the aircraft sits at, taken. -> the job, or null. */
async function takeFreight() {
  const career = window.SeaplaneSim.service('career');
  const board = await career.board();
  const cards = board ? board.jobs.filter(job => job.kind === 'supply' && job.kg > 0 && !job.skill) : [];
  cards.sort((a, b) => b.kg - a.kg);
  return cards.length ? career.accept(cards[0].id) : null;
}

/**
 * Advances `stepS` at a time until `done(report)` or `maxS` have passed; returns the last report. waitMs: real time
 * given after each step to what the game asks of the world (a dock's record), which answers in real time.
 */
async function until(done, maxS, stepS = 1, waitMs = 0) {
  let seen = await game.evaluate(report);
  for (let s = 0; s < maxS && !done(seen); s += stepS) {
    await game.advance(stepS);
    if (waitMs) await game.page.waitForTimeout(waitMs);
    seen = await game.evaluate(report);
  }
  return seen;
}

/** Lets `change(work)` edit the saved journey, then loads the game again and goes on with the journey. */
async function restage(change) {
  const saved = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    if (sim.activeTaskId() === 'career') sim.ui.openMenu();
    sim.store.lock();
    return localStorage.getItem('ff.career');
  });
  const career = JSON.parse(saved);
  change(career.work);
  await game.evaluate(text => localStorage.setItem('ff.career', text), JSON.stringify(career));
  await game.reload();
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  return game.startTask('career', { seed: SEED });
}

let job;
test('taken at the home dock, the load is carried aboard piece by piece while the engine is held', async () => {
  await game.startTask('career', { seed: SEED });
  await game.advance(3);
  await game.page.waitForTimeout(500); // the dock's board is asked of the world in real time
  job = await game.evaluate(takeFreight);
  assert.ok(job, 'a freight job on the home board');
  await game.advance(0.5);
  const first = await game.evaluate(report);
  assert.ok(first.pallet, 'a pallet on the dock');
  assert.ok(first.pieces >= 3, 'the pieces stand on it: ' + first.pieces);
  assert.match(first.objective, /^Hold still: loading, 0 of \d+ aboard$/);
  assert.equal(first.target, null, 'no target while the load goes on at the dock the float lies against');

  const working = await until(seen => /loading, 1 of/.test(seen.objective || ''), 30);
  assert.match(working.objective, /loading, 1 of/, 'one piece in');
  assert.equal(working.engine, false, 'the engine is held stopped while they work');
  assert.ok(working.hold, 'the power lever is held at idle');
  assert.ok(working.moored, 'the aircraft is held to the dock while they work');

  const loaded = await until(seen => !/^Hold still/.test(seen.objective || ''), 120);
  assert.doesNotMatch(loaded.objective, /loading/, 'all aboard: ' + loaded.objective);
  assert.equal(loaded.pieces, 0, 'nothing left on the pallet');
  await game.advance(0.5);
  assert.equal((await game.evaluate(report)).target.label, job.dest.name, 'loaded: the destination is the target again');
  const free = await until(seen => !seen.hold, 15);
  assert.equal(free.hold, null, 'the engine is the pilot\'s again once the float hand is back on the dock');
  game.assertNoErrors();
});

test('at a cabin dock, UNLOAD has them carry it out; paid when the last piece is stacked, which stays on the dock', async () => {
  await restage(work => {
    work.job = Object.assign(work.job, { kg: 260, goods: 'Groceries', dest: { id: DOCK.id, name: DOCK.name, x: DOCK.x, z: DOCK.z } });
    work.where = null;
  });
  const moneyBefore = (await game.evaluate(report)).money;
  await game.evaluate(layAlongside, [DOCK.id]);
  assert.equal((await until(seen => seen.action === 'UNLOAD', 20, 0.5, 150)).action, 'UNLOAD');
  await game.advance(1); // the dock hands are looked for every half second
  const there = await game.evaluate(report);
  assert.ok(there.pallet, 'the dock hands and an empty pallet wait on the dock');
  assert.equal(there.pieces, 0, 'the load is in the cabin');

  await game.evaluate(() => window.SeaplaneSim.ui.pressAction());
  await game.advance(1);
  const started = await game.evaluate(report);
  assert.equal(started.action, null, 'no UNLOAD again while they work');
  assert.match(started.objective, /^Hold still: unloading, 0 of 5 out$/);
  assert.ok(!started.slip || started.slip.jobId !== job.id, 'not paid yet');

  const paid = await until(seen => seen.slip && seen.slip.jobId === job.id, 150);
  assert.ok(paid.slip && paid.slip.jobId === job.id, 'paid: ' + paid.objective);
  assert.equal(paid.job, null);
  assert.equal(paid.money, moneyBefore + paid.slip.totalUsd);
  assert.equal(paid.pieces, 5, 'the load stands stacked on the dock');
  assert.equal(paid.action, 'BOARD');
  game.assertNoErrors();
});

test('a reset while the load goes on finishes it: aboard, on to the destination', async () => {
  // still against the cabin dock, where the last load was put ashore
  assert.equal((await until(seen => seen.action === 'BOARD', 20, 0.5, 150)).action, 'BOARD');
  const taken = await game.evaluate(takeFreight);
  assert.ok(taken, 'a freight job at the cabin dock');
  await game.advance(1);
  assert.match((await game.evaluate(report)).objective, /^Hold still: loading/);
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 0, z: -500, headingDeg: 0 }));
  await game.advance(1);
  const reset = await game.evaluate(report);
  assert.equal(reset.target.label, taken.dest.name, 'on to the destination');
  assert.doesNotMatch(reset.objective, /load/);
  assert.equal(reset.pallet, null, 'the stack is gone from the dock');
  game.assertNoErrors();
});
