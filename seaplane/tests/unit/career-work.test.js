// Work mode: the journey's state (money, slot, streak, fuel to settle, last dock, crash) and the saved pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESUME_MIN_AIRSPEED_MPS, RESUME_MIN_CLEARANCE_M, START_MONEY_USD, WORK_VERSION } from '../../js/features/career/config.js';
import { capturePose, dockPose, parkedPose, resumePlan, validPose } from '../../js/features/career/pose-model.js';
import {
  acceptJob, arriveAt, beginWork, createWork, crashOutcome, deliverJob, earn, loseJob, noteCrash, noteLanding, noteRewind, pay,
  restoreWork, spend, towOutcome,
} from '../../js/features/career/work-model.js';
import { restoreSites, serializeSites } from '../../js/features/career/sites-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
const CABIN = { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600, headingDeg: 210 };
const JOB = {
  id: 'home/1/0', kind: 'supply', origin: { id: 'home', name: 'Home dock', x: 0, z: 0 },
  dest: { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600 }, distanceKm: 1.4, kg: 200, seats: 0,
  goods: 'Groceries', label: 'Supplies', special: false, newPlace: false, pay: 108,
};

function begun() {
  const work = createWork();
  beginWork(work, 4242, HOME);
  return work;
}

test('a new journey: starting money, at home; beginning twice changes nothing', () => {
  const work = createWork();
  assert.equal(work.started, false);
  assert.equal(beginWork(work, 4242, HOME), true);
  assert.equal(work.money, START_MONEY_USD);
  assert.equal(work.seed, 4242);
  assert.deepEqual(work.lastDock, HOME);
  assert.equal(work.where, null);
  work.money = 5;
  assert.equal(beginWork(work, 1, CABIN), false);
  assert.equal(work.money, 5);
  assert.equal(work.seed, 4242);
});

test('one slot: accepting fills it; a second job is refused', () => {
  const work = begun();
  assert.equal(acceptJob(work, JOB), true);
  assert.equal(work.job.id, JOB.id);
  assert.equal(work.job.grade, null);
  assert.equal(work.job.rewound, false);
  assert.equal(acceptJob(work, Object.assign({}, JOB, { id: 'home/1/1' })), false);
  assert.equal(work.job.id, JOB.id);
  assert.equal(acceptJob(createWork(), null), false);
});

test('the last landing with the job aboard is remembered for the tip; a rewind is too', () => {
  const work = begun();
  noteLanding(work, 'A'); // no job: nothing to remember
  acceptJob(work, JOB);
  noteLanding(work, 'C');
  noteLanding(work, 'B');
  assert.equal(work.job.grade, 'B');
  noteRewind(work);
  assert.equal(work.job.rewound, true);
});

test('arriving at a berth moves the last dock there and adds the fuel put in to the bill', () => {
  const work = begun();
  arriveAt(work, CABIN, 12.5);
  arriveAt(work, CABIN, 0);
  arriveAt(work, HOME, 4);
  assert.deepEqual(work.lastDock, HOME);
  assert.equal(work.fuelDueKg, 16.5);
});

test('delivering banks the slip, settles the fuel, counts the job and the streak and empties the slot', () => {
  const work = begun();
  acceptJob(work, JOB);
  work.fuelDueKg = 9;
  const slip = { jobId: JOB.id, title: 'Supplies · Heron Arm', lines: [], totalUsd: 108 };
  assert.equal(deliverJob(work, slip).id, JOB.id);
  assert.equal(work.money, START_MONEY_USD + 108);
  assert.equal(work.lastSlip, slip);
  assert.equal(work.fuelDueKg, 0);
  assert.equal(work.jobsDone, 1);
  assert.equal(work.streak, 1);
  assert.equal(work.job, null);
});

test('a crash ends the streak; giving up loses the job, pays the repair and goes on at the last dock', () => {
  const work = begun();
  work.streak = 4;
  arriveAt(work, CABIN, 0);
  acceptJob(work, JOB);
  work.where = { kind: 'air', x: 9, y: 200, z: 9, headingDeg: 0, airspeedMps: 50, throttle: 0.6 };
  work.fuelKg = 40;
  noteCrash(work);
  assert.equal(work.crashPending, true);
  assert.equal(work.streak, 0);
  work.money = 400;
  const outcome = crashOutcome(work, 150);
  assert.equal(outcome.lostJob.id, JOB.id);
  assert.equal(outcome.repairUsd, 150);
  assert.equal(work.money, 400 - 150);
  assert.equal(work.job, null);
  assert.equal(work.crashPending, false);
  assert.equal(work.fuelKg, null, 'a full tank after the repair');
  assert.deepEqual(work.where, parkedPose(CABIN), 'at the last dock\'s berth, nose out');
});

test('money never goes below zero: a repair or a tow takes what there is', () => {
  const work = begun();
  work.money = 90;
  assert.equal(crashOutcome(work, 300).repairUsd, 90);
  assert.equal(work.money, 0);
  work.money = 20;
  acceptJob(work, JOB);
  assert.equal(towOutcome(work, 50), 20);
  assert.equal(work.money, 0);
  assert.equal(work.job.id, JOB.id, 'a tow keeps the job');
  assert.deepEqual(work.where, parkedPose(HOME), 'put at the dock\'s berth');
  assert.equal(pay(work, NaN), 0);
  assert.equal(pay(work, 50), 0, 'nothing left: nothing taken');
  work.money = 10;
  deliverJob(work, { jobId: JOB.id, title: 'x', lines: [], totalUsd: -40 });
  assert.equal(work.money, 0, 'a slip never pushes money below zero');
  work.money = 0;
  noteCrash(work);
  assert.equal(crashOutcome(work, 300).repairUsd, 0, 'broke: repaired for nothing, no debt');
  assert.equal(work.money, 0);
  assert.equal(work.crashPending, false, 'no lockout: flying on from the last dock');
  assert.equal(work.fuelKg, null, 'with a full tank');
  assert.equal(spend(work, 1), false, 'purchases stay gated');
});

test('losing the job empties the slot and nothing else', () => {
  const work = begun();
  acceptJob(work, JOB);
  assert.equal(loseJob(work).id, JOB.id);
  assert.equal(work.job, null);
  assert.equal(work.money, START_MONEY_USD);
  assert.equal(loseJob(work), null);
});

test('money: earn adds, spend only what is there', () => {
  const work = begun();
  assert.equal(earn(work, 250), true);
  assert.equal(work.money, START_MONEY_USD + 250);
  assert.equal(earn(work, -5), false);
  assert.equal(spend(work, START_MONEY_USD + 251), false);
  assert.equal(spend(work, 200), true);
  assert.equal(work.money, START_MONEY_USD + 50);
});

test('restoring: a saved journey comes back; damaged fields fall back one by one', () => {
  const work = begun();
  acceptJob(work, JOB);
  noteLanding(work, 'B');
  work.streak = 3;
  work.fuelDueKg = 7;
  work.where = { kind: 'water', x: 10, z: 20, headingDeg: 90 };
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(back, work);

  assert.deepEqual(restoreWork(null), createWork());
  assert.deepEqual(restoreWork('nonsense'), createWork());
  const damaged = restoreWork({
    started: true, money: 'lots', job: { id: 'x', dest: null }, lastDock: { id: 'home' }, where: { kind: 'air', x: 1 },
    lastSlip: { lines: 'none' }, jobsDone: -3, streak: 2.7, fuelDueKg: -1, crashPending: 'yes', clockH: 5, taken: {},
  });
  assert.equal(damaged.v, WORK_VERSION);
  assert.equal(damaged.started, true);
  assert.equal(damaged.money, 0);
  assert.equal(damaged.job, null);
  assert.equal(damaged.lastDock, null);
  assert.equal(damaged.where, null);
  assert.equal(damaged.lastSlip, null);
  assert.equal(damaged.jobsDone, 0);
  assert.equal(damaged.streak, 2);
  assert.equal(damaged.fuelDueKg, 0);
  assert.equal(damaged.crashPending, false);
  assert.equal('clockH' in damaged, false, 'what an older version saved and this one does not use is dropped');
  assert.equal(restoreWork({ money: -40 }).money, 0);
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
  // brought to a dock (a tow, a repair): the dock's berth, marked as one: the aircraft is put where the type flown
  // lies at it (sim.world.berthPose), so the pose knows no type; the mark is kept in a save, and only `true` is one
  assert.deepEqual(parkedPose(CABIN), { kind: 'water', x: 1300, z: -600, headingDeg: 210, berth: true });
  assert.deepEqual(parkedPose(HOME), { kind: 'water', x: 0, z: 0, headingDeg: 0, berth: true });
  assert.deepEqual(validPose(JSON.parse(JSON.stringify(parkedPose(CABIN)))), parkedPose(CABIN));
  assert.deepEqual(validPose({ kind: 'water', x: 5, z: 6, headingDeg: 10, berth: 'yes' }), water);
  assert.equal(resumePlan(parkedPose(CABIN), 0).berth, true);
  assert.equal(resumePlan(parkedPose(CABIN), 0).headingDeg, 210);
  assert.deepEqual(validPose(air), air);
  assert.equal(validPose({ kind: 'water', x: 1 }), null);
  assert.equal(validPose({ kind: 'boat', x: 1, z: 2, headingDeg: 0 }), null);

  const onWater = resumePlan(water, 0);
  assert.equal(onWater.kind, 'water');
  assert.equal(onWater.berth, false, 'where the pilot left it: put back there');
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

test('a journey saved before the fleet and the captains: its aircraft become the fleet, its pilots captains in their Beavers', () => {
  const pilot = (id, name, registration) => ({
    id, name, registration, route: { a: HOME, b: CABIN }, dir: 0, runStartS: 0, runs: 2, earnedUsd: 900,
  });
  const work = restoreWork({
    started: true,
    money: 4000,
    hangar: { plane: 'seaeagle', planes: ['beaver', 'seaeagle'], upgrades: ['pod'], paint: 'classic', paints: ['classic'] },
    company: { v: 1, clockS: 100, earnedUsd: 1800, runs: 4, pilots: [pilot('p1', 'Erik', 'C-GFLA'), pilot('p2', 'Ingrid', 'C-GFLB')] },
  });
  assert.deepEqual(work.hangar.fleet, [
    { id: 'a1', type: 'beaver', registration: 'C-GFLC' }, { id: 'a2', type: 'seaeagle', registration: 'C-GFLT' },
    { id: 'a3', type: 'beaver', registration: 'C-GFLA' }, { id: 'a4', type: 'beaver', registration: 'C-GFLB' },
  ], 'the types owned, then each pilot\'s Beaver with its registration');
  assert.equal(work.hangar.flown, 'a2', 'the Sea Eagle flown keeps C-GFLT');
  assert.deepEqual(work.company.captains.map(c => [c.id, c.name, c.aircraftId, c.dock]), [['c1', 'Erik', 'a3', null], ['c2', 'Ingrid', 'a4', null]],
    'the pilots are captains (put at home by the wiring)');
  assert.equal(work.money, 4000 + 8000 + 14000, 'the hire prices less a Beaver each');
  assert.equal(work.company.earnedUsd, 1800, 'what the company earned stays');
  assert.match(work.company.notice, /^Coast Air has changed: your pilots' Beavers C-GFLA and C-GFLB are now yours, flown by captains Erik and Ingrid/);
  assert.match(work.company.notice, /Refunded: \$22,000\.$/);
  assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(work))), work, 'converted once: saved and read again it is the same');
});
