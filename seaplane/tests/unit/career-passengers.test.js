// Work: the passengers of a job come aboard at the dock it was taken at (passengers-model.js): which jobs carry them,
// the load and the next stop while they wait, the words, a move away from the dock, and the save.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aboardText, boardedByMove, carriesPeople, dockWords, loadAboardKg, markTaken, pickupStop, waitingAtOrigin,
} from '../../js/features/career/passengers-model.js';
import { objectiveFor } from '../../js/features/career/objective-model.js';
import { isAtJobEnd, isReady, nextStop, stageOf } from '../../js/features/career/skill-model.js';
import { restoreWork } from '../../js/features/career/work-model.js';

const ORIGIN = { id: '1,-1', name: 'Fossli Landing', x: 1200, z: -745 };
const DEST = { id: 'home', name: 'Home dock', x: -526, z: 82 };

function passengerJob(extra) {
  return Object.assign({
    id: 'j1', kind: 'passengers', origin: ORIGIN, dest: DEST, distanceKm: 1.9, kg: 255, seats: 3, goods: '3 anglers',
    label: 'Passengers', pay: 120,
  }, extra);
}

test('passengers walk on: plain passenger jobs and scenic tours, never cargo or a rescue', () => {
  assert.equal(carriesPeople(passengerJob()), true);
  assert.equal(carriesPeople(passengerJob({ skill: { kind: 'scenic', points: [] } })), true);
  assert.equal(carriesPeople(passengerJob({ skill: { kind: 'rescue' } })), false);
  assert.equal(carriesPeople(passengerJob({ kind: 'supply', seats: 0 })), false);
  assert.equal(carriesPeople(null), false);
});

test('a job taken where people can be shown waits for them; elsewhere they are in at once', () => {
  const shown = markTaken(passengerJob(), true);
  assert.equal(shown.aboard, false);
  assert.equal(waitingAtOrigin(shown), true);
  const hidden = markTaken(passengerJob(), false);
  assert.equal(hidden.aboard, true);
  assert.equal(waitingAtOrigin(hidden), false);
  const cargo = markTaken(passengerJob({ kind: 'supply', seats: 0 }), true);
  assert.equal('aboard' in cargo, false);
  assert.equal(waitingAtOrigin(passengerJob()), false, 'a job of an older version has them in');
});

test('while they wait: no load, the dock is the next stop, the job is not ready and cannot be unloaded', () => {
  const job = markTaken(passengerJob(), true);
  assert.equal(loadAboardKg(job), 0);
  assert.deepEqual(nextStop(job), pickupStop(job));
  assert.equal(nextStop(job).step, 'pickup');
  assert.equal(nextStop(job).x, ORIGIN.x);
  assert.equal(stageOf(job), -1);
  assert.equal(isReady(job), false);
  assert.equal(isAtJobEnd(Object.assign({}, job, { dest: ORIGIN }), ORIGIN.id), false);
  job.aboard = true;
  assert.equal(loadAboardKg(job), 255);
  assert.equal(nextStop(job).step, 'dest');
  assert.equal(stageOf(job), 0);
  assert.equal(isReady(job), true);
  assert.equal(isAtJobEnd(job, DEST.id), true);
});

test('a scenic tour shows its sights only once the sightseers are in', () => {
  const job = markTaken(passengerJob({ skill: { kind: 'scenic', points: [{ x: 1, y: 20, z: 2, name: 'Falls', seen: false }] } }), true);
  assert.equal(nextStop(job).step, 'pickup');
  job.aboard = true;
  assert.equal(nextStop(job).step, 'sight');
});

test('the objective: pick them up from afar, lay a float near, what they ask for while they climb', () => {
  const job = markTaken(passengerJob(), true);
  const far = objectiveFor({ x: -3000, z: 0, job, dock: null, people: '', notice: '' });
  assert.match(far.text, /3 anglers wait there: pick them up/);
  const near = objectiveFor({ x: ORIGIN.x + 300, z: ORIGIN.z, job, dock: null, people: '', notice: '' });
  assert.equal(near.text, '0.3 km W · lay a float against the dock for 3 anglers');
  // at the dock: what to do, without "0.0 km"
  const there = objectiveFor({ x: ORIGIN.x + 10, z: ORIGIN.z, job, dock: null, people: '', notice: '' });
  assert.equal(there.text, 'Lay a float against the dock for 3 anglers');
  const busy = objectiveFor({ x: ORIGIN.x + 12, z: ORIGIN.z - 20, job, dock: null, people: dockWords({ ok: true, gapM: 0.3 }, 'in'), notice: '' });
  assert.equal(busy.text, 'Hold still: your passengers are coming aboard');
  job.aboard = true;
  assert.doesNotMatch(objectiveFor({ x: 0, z: 0, job, dock: null, people: '', notice: '' }).text, /pick them up/);
});

test('the words: how far the float is from the dock, or hold still', () => {
  assert.equal(dockWords({ ok: false, gapM: 3.4 }, 'in'), 'Lay a float against the dock: 3 m to go');
  assert.equal(dockWords({ ok: false, gapM: 0.2 }, 'out'), 'Lay a float against the dock: 1 m to go');
  assert.equal(dockWords({ ok: true, gapM: 0.1 }, 'out'), 'Hold still: your passengers are getting out');
  assert.equal(dockWords(null, 'in'), 'Hold still: your passengers are coming aboard');
  // lying against the deck already (held there), a float a little off the fenders: they keep going
  assert.equal(dockWords({ ok: false, gapM: 1.1 }, 'in', true), 'Hold still: your passengers are coming aboard');
  assert.equal(aboardText(passengerJob()), 'Your 3 anglers are aboard. Now to Home dock');
  assert.equal(aboardText(passengerJob({ seats: 1, goods: 'a doctor' })), 'Your doctor is aboard. Now to Home dock');
});

test('put somewhere away from the dock they came along; near it they still wait', () => {
  const job = markTaken(passengerJob(), true);
  assert.equal(boardedByMove(job, { x: ORIGIN.x + 50, z: ORIGIN.z }, 120), false);
  assert.equal(job.aboard, false);
  assert.equal(boardedByMove(job, { x: DEST.x, z: DEST.z }, 120), true);
  assert.equal(job.aboard, true);
  assert.equal(boardedByMove(job, { x: 0, z: 0 }, 120), false, 'once in, nothing changes');
});

test('the save keeps whether they are aboard', () => {
  const job = markTaken(passengerJob(), true);
  const work = restoreWork(JSON.parse(JSON.stringify({ started: true, money: 100, job })));
  assert.equal(work.job.id, 'j1');
  assert.equal(work.job.aboard, false);
  assert.equal(waitingAtOrigin(work.job), true);
});
