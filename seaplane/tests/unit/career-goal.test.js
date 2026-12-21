// Work mode: the goal line of the Work tab and the totals for the logbook (goal-model.js), and the
// money earned that the journey keeps for them (work-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { goalText, nextGoal, workTotals } from '../../js/features/career/goal-model.js';
import { PLANES, UPGRADES } from '../../js/features/career/hangar-config.js';
import { buy, createHangar } from '../../js/features/career/hangar-model.js';
import { paneModel } from '../../js/features/career/menu-model.js';
import { acceptJob, createWork, deliverJob, restoreWork } from '../../js/features/career/work-model.js';

const ALL_UPGRADES = UPGRADES.map(upgrade => upgrade.id);

test('the goal is the cheapest thing not owned yet, with what is still missing', () => {
  const hangar = createHangar();
  assert.deepEqual(nextGoal(hangar, 500), { id: 'radio', name: 'Dispatch radio', priceUsd: 1200, where: 'Hangar', toGoUsd: 700 });
  assert.equal(goalText(nextGoal(hangar, 500)), 'Next: Dispatch radio · $700 to go');
  hangar.upgrades.push('radio');
  assert.equal(goalText(nextGoal(hangar, 1080)), 'Next: Cargo pod · $420 to go');
  assert.equal(goalText(nextGoal(hangar, 1499.2)), 'Next: Cargo pod · $1 to go', 'never "$0 to go" while a cent is missing');
});

test('with the money in hand the line says so; an aircraft takes its article', () => {
  const hangar = createHangar();
  assert.equal(goalText(nextGoal(hangar, 1200)), 'Next: Dispatch radio · ready to buy in the Hangar');
  hangar.upgrades = ALL_UPGRADES.slice();
  assert.equal(goalText(nextGoal(hangar, 8800)), 'Next: the Sea Eagle · $1,200 to go');
  assert.equal(nextGoal(hangar, 8800).id, 'seaeagle');
});

/** A hangar with one of each aircraft type and every upgrade. */
function boughtOut() {
  const hangar = createHangar();
  for (const id of Object.keys(PLANES).concat(ALL_UPGRADES)) buy(hangar, id);
  return hangar;
}

test('with the hangar bought out the goal is a Beaver for a Coast Air captain, until there is one for each of three', () => {
  const hangar = boughtOut();
  assert.equal(hangar.fleet.length, 3, 'the first Beaver, one more and a Sea Eagle');
  assert.deepEqual(nextGoal(hangar, 1000), { id: 'beaver', name: 'a Beaver for a Coast Air captain', priceUsd: 4000, where: 'Hangar', toGoUsd: 3000 });
  assert.equal(goalText(nextGoal(hangar, 1000)), 'Next: a Beaver for a Coast Air captain · $3,000 to go');
  assert.equal(goalText(nextGoal(hangar, 4000)), 'Next: a Beaver for a Coast Air captain · ready to buy in the Hangar');
  buy(hangar, 'beaver');
  assert.equal(hangar.fleet.length, 4, 'the player\'s aircraft and three for captains');
  assert.equal(nextGoal(hangar, 0), null, 'one for each captain: no goal');
  assert.equal(goalText(null), null);
  // a cheaper upgrade still comes first
  assert.equal(nextGoal(createHangar(), 0).id, 'radio');
});

test('the Work tab carries the goal once the journey has begun', () => {
  const facts = {
    started: true, working: false, x: 0, z: 0, dock: null, job: null, board: null, moneyUsd: 500, jobsDone: 0, streak: 0,
    where: null, nearestDock: null, lastDock: null, lastSlip: null, hangar: createHangar(),
  };
  assert.equal(paneModel(facts).goal, 'Next: Dispatch radio · $700 to go');
  assert.equal(paneModel(Object.assign({}, facts, { started: false })).goal, null);
});

test('the logbook totals: jobs and money once work has begun, cabins once one is found', () => {
  assert.deepEqual(workTotals({ started: false, jobsDone: 0, earnedUsd: 0, cabins: 0 }).map(total => total.value), [null, null, null, null]);
  assert.deepEqual(workTotals({ started: false, jobsDone: 0, earnedUsd: 0, cabins: 2 }).map(total => total.value), [null, null, '2', null]);
  assert.deepEqual(workTotals({ started: true, jobsDone: 12, earnedUsd: 4310, cabins: 5 }), [
    { id: 'work-jobs', label: 'Jobs', value: '12' },
    { id: 'work-earned', label: 'Earned', value: '$4,310' },
    { id: 'work-cabins', label: 'Cabins', value: '5' },
    { id: 'company-earned', label: 'Coast Air', value: null },
  ]);
  assert.equal(workTotals({ started: true, jobsDone: 12, earnedUsd: 4310, cabins: 5, captains: 1, companyUsd: 960 })[3].value, '$960');
  assert.equal(workTotals({ started: true, jobsDone: 12, earnedUsd: 4310, cabins: 5, captains: 0, companyUsd: 960 })[3].value, '$960',
    'kept after the last captain is taken back');
});

test('the journey adds up what the pay slips came to and keeps it through a save', () => {
  const site = { id: 'home', name: 'Home dock', x: 0, z: 0 };
  const job = { id: 'j', kind: 'supply', origin: site, dest: Object.assign({}, site, { id: '1,1' }), distanceKm: 2, kg: 100, pay: 120 };
  const work = createWork();
  assert.equal(work.earnedUsd, 0);
  acceptJob(work, job);
  deliverJob(work, { lines: [], totalUsd: 150 });
  acceptJob(work, job);
  deliverJob(work, { lines: [], totalUsd: 90 });
  assert.equal(work.earnedUsd, 240);
  work.money = 0; // spent: the total earned stays
  assert.equal(restoreWork(JSON.parse(JSON.stringify(work))).earnedUsd, 240);
  assert.equal(restoreWork({ started: true, jobsDone: 3 }).earnedUsd, 0, 'a save from before the total was kept');
  assert.equal(restoreWork({ earnedUsd: -5 }).earnedUsd, 0);
});
