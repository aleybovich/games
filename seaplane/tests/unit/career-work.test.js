// Work mode W2: the journey's state (money, slot, last dock, crash) and the saved pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESUME_MIN_AIRSPEED_MPS, RESUME_MIN_CLEARANCE_M, SLIPS_KEPT, START_MONEY_USD } from '../../js/features/career/config.js';
import { capturePose, dockPose, resumePlan, validPose } from '../../js/features/career/pose-model.js';
import {
  acceptJob, arriveAt, beginWork, createWork, crashOutcome, deliverJob, earn, leaveCargo, loseJob, pruneTaken,
  restoreWork, spend,
} from '../../js/features/career/work-model.js';
import { restoreSites, serializeSites } from '../../js/features/career/sites-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
const CABIN = { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600, headingDeg: 210 };
const JOB = {
  id: 'home/1/0', kind: 'supply', origin: { id: 'home', name: 'Home dock', x: 0, z: 0 },
  dest: { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600 }, distanceKm: 1.4, kg: 200, seats: 0,
  goods: 'Groceries', label: 'Supplies', fixed: false, pay: 85, postedH: 0, closesH: 2.5, hoursLeft: 2,
};

function begun() {
  const work = createWork();
  beginWork(work, 4242, HOME);
  return work;
}

test('a new journey: starting money, clock at zero, at home; beginning twice changes nothing', () => {
  const work = createWork();
  assert.equal(work.started, false);
  assert.equal(beginWork(work, 4242, HOME), true);
  assert.equal(work.money, START_MONEY_USD);
  assert.equal(work.seed, 4242);
  assert.equal(work.clockH, 0);
  assert.deepEqual(work.lastDock, HOME);
  assert.equal(work.where, null);
  work.money = 5;
  assert.equal(beginWork(work, 1, HOME), false);
  assert.equal(work.money, 5);
});

test('one slot: accepting fills it and marks the job taken; a second job is refused', () => {
  const work = begun();
  work.clockH = 0.5;
  assert.equal(acceptJob(work, JOB), true);
  assert.equal(work.job.id, JOB.id);
  assert.equal(work.job.aboardKg, 200);
  assert.equal(work.job.acceptedH, 0.5);
  assert.equal('hoursLeft' in work.job, false, 'the slot holds no board time: an accepted job never expires');
  assert.equal(work.taken[JOB.id], 2.5);
  assert.equal(acceptJob(work, Object.assign({}, JOB, { id: 'other' })), false);
  assert.equal(work.job.id, JOB.id);
});

test('delivering banks the slip, counts the job and empties the slot; slips are capped', () => {
  const work = begun();
  acceptJob(work, JOB);
  const done = deliverJob(work, { jobId: JOB.id, totalUsd: 85, lines: [] });
  assert.equal(done.id, JOB.id);
  assert.equal(work.money, START_MONEY_USD + 85);
  assert.equal(work.jobsDone, 1);
  assert.equal(work.job, null);
  assert.equal(work.slips[0].jobId, JOB.id);
  for (let i = 0; i < SLIPS_KEPT + 5; i++) {
    acceptJob(work, Object.assign({}, JOB, { id: 'j' + i }));
    deliverJob(work, { jobId: 'j' + i, totalUsd: 1, lines: [] });
  }
  assert.equal(work.slips.length, SLIPS_KEPT);
  assert.equal(work.slips[0].jobId, 'j' + (SLIPS_KEPT + 4), 'newest first');
});

test('cargo left behind is counted; losing the job empties the slot', () => {
  const work = begun();
  acceptJob(work, JOB);
  assert.equal(leaveCargo(work, 50), 150);
  assert.equal(leaveCargo(work, 500), 0);
  assert.equal(loseJob(work).id, JOB.id);
  assert.equal(work.job, null);
  assert.equal(leaveCargo(work, 10), 0);
});

test('a crash loses the job and puts the journey back at the last dock (W6 adds the costs)', () => {
  const work = begun();
  arriveAt(work, CABIN);
  acceptJob(work, JOB);
  work.where = { kind: 'air', x: 500, y: 300, z: 0, headingDeg: 90, airspeedMps: 50, throttle: 0.6 };
  work.crashPending = true;
  const outcome = crashOutcome(work);
  assert.equal(outcome.lostJob.id, JOB.id);
  assert.equal(work.job, null);
  assert.equal(work.crashPending, false);
  assert.deepEqual(work.where, { kind: 'water', x: CABIN.x, z: CABIN.z, headingDeg: 210 });
  assert.equal(work.money, START_MONEY_USD, 'no repair bill before W6');
  assert.equal(crashOutcome(work).lostJob, null);
});

test('taken jobs are forgotten once their time on the board is over', () => {
  const work = begun();
  work.taken = { a: 1, b: 3 };
  work.clockH = 2;
  pruneTaken(work);
  assert.deepEqual(work.taken, { b: 3 });
});

test('money: earn adds, spend only what is there', () => {
  const work = begun();
  assert.equal(earn(work, 100), true);
  assert.equal(earn(work, -5), false);
  assert.equal(spend(work, 1100), true);
  assert.equal(work.money, 0);
  assert.equal(spend(work, 1), false);
  assert.equal(spend(work, Number.NaN), false);
});

test('restoring: a saved journey comes back; damaged fields fall back one by one; unknown ones stay', () => {
  const work = begun();
  arriveAt(work, CABIN);
  acceptJob(work, JOB);
  leaveCargo(work, 40);
  work.clockH = 3.25;
  work.where = { kind: 'water', x: 10, z: 20, headingDeg: 45 };
  work.fuelKg = 150;
  work.later = { reputation: 3 };
  const copy = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(copy, work);

  const damaged = restoreWork({
    started: 'yes', money: 'lots', clockH: -4, job: { id: 'x' }, taken: { a: 'soon', b: 2 },
    lastDock: { id: 'home' }, where: { kind: 'air', x: 1, z: 2, headingDeg: 3 }, slips: [null, { jobId: 'k' }, 7], jobsDone: -2,
  });
  assert.equal(damaged.started, false);
  assert.equal(damaged.money, 0);
  assert.equal(damaged.clockH, 0);
  assert.equal(damaged.job, null);
  assert.deepEqual(damaged.taken, { b: 2 });
  assert.equal(damaged.lastDock, null);
  assert.equal(damaged.where, null, 'an air pose needs a height and an airspeed');
  assert.deepEqual(damaged.slips, [{ jobId: 'k' }]);
  assert.equal(damaged.jobsDone, 0);
  assert.deepEqual(restoreWork(null), createWork());
  assert.deepEqual(restoreWork([1, 2]), createWork());
});

test('the work part rides along in the career save next to the cabins found', () => {
  const state = restoreSites({ v: 1, sites: { '1,-1': { discovered: true, discoveredAt: 5 } }, work: { started: true, money: 70 } });
  state.work = restoreWork(state.work);
  const saved = serializeSites(state);
  assert.equal(saved.work.money, 70);
  assert.equal(saved.sites['1,-1'].discovered, true);
  assert.equal(restoreWork(restoreSites(saved).work).money, 70);
});

test('poses: on the water at rest, in the air level; resuming keeps height and speed safe', () => {
  const water = capturePose({ x: 5, y: 2.3, z: 6, onWater: true, headingDeg: 370, airspeedMps: 3, throttle: 0.2 });
  assert.deepEqual(water, { kind: 'water', x: 5, z: 6, headingDeg: 10 });
  const air = capturePose({ x: 5, y: 300, z: 6, onWater: false, headingDeg: -90, airspeedMps: 52, throttle: 1.4 });
  assert.deepEqual(air, { kind: 'air', x: 5, y: 300, z: 6, headingDeg: 270, airspeedMps: 52, throttle: 1 });
  assert.deepEqual(dockPose(CABIN), { kind: 'water', x: 1300, z: -600, headingDeg: 210 });
  assert.deepEqual(validPose(air), air);
  assert.equal(validPose({ kind: 'water', x: 1 }), null);
  assert.equal(validPose({ kind: 'boat', x: 1, z: 2, headingDeg: 0 }), null);

  const onWater = resumePlan(water, 0);
  assert.equal(onWater.kind, 'water');
  assert.ok(Math.abs(onWater.headingRad - Math.PI / 18) < 1e-12);
  const flying = resumePlan(air, 100);
  assert.equal(flying.y, 300);
  assert.equal(flying.airspeedMps, 52);
  assert.equal(flying.throttle, 1);
  const low = resumePlan(Object.assign({}, air, { y: 110, airspeedMps: 20 }), 100);
  assert.equal(low.y, 100 + RESUME_MIN_CLEARANCE_M, 'never closer to the ground than the clearance');
  assert.equal(low.airspeedMps, RESUME_MIN_AIRSPEED_MPS, 'never slower than the clean stall allows');
  assert.equal(resumePlan(Object.assign({}, air, { y: 3 }), -40).y, RESUME_MIN_CLEARANCE_M, 'over water: above the sea');
  assert.equal(resumePlan(null, 0), null);
});
