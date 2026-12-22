// A Coast Air captain's aircraft wrecked in the world is lost (PLAN row 66, ARCHITECTURE 4.18.4, company-loss-model.js):
// what a wreck is told by, the loss as a change of the company and the hangar (the aircraft out of the fleet, the
// captain gone, the leg not paid, its card still taken), the words, the lines of the Company view, the save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOSS } from '../../js/features/career/company-config.js';
import { isClaimed } from '../../js/features/career/board-claims-model.js';
import {
  advanceCompany, assignBlock, assignCaptain, createCompany, restoreCompany,
} from '../../js/features/career/company-model.js';
import {
  CAUSE, dismissLoss, doingOf, loseAircraft, lostLine, lostRegistrations, lostText, restoreLosses, tellAll, untoldLoss, wreckFacts,
} from '../../js/features/career/company-loss-model.js';
import { companyModel } from '../../js/features/career/company-menu-model.js';
import { goalText, nextGoal } from '../../js/features/career/goal-model.js';
import {
  buy, createHangar, fleetRegistrations, freeAircraft, ownsType, removeAircraft,
} from '../../js/features/career/hangar-model.js';
import { UPGRADES } from '../../js/features/career/hangar-config.js';
import { createWork, restoreWork } from '../../js/features/career/work-model.js';
import { FOSSLI, HOME, SEAL, card, factsWith } from './helpers/captain-world.js';

/** A hangar: the first Beaver flown, then these types bought (each flown when bought), then the first flown again. */
function hangarWith(...types) {
  const hangar = createHangar();
  for (const type of types) buy(hangar, type);
  hangar.flown = 'a1';
  return hangar;
}

function worldWith(boards, hangar, company) {
  return Object.assign(factsWith(boards), {
    board: dock => (boards[dock.id] || []).filter(c => company.claims.ids.indexOf(c.id) < 0),
    typeOf: captain => hangar.fleet.find(a => a.id === captain.aircraftId).type,
  });
}

const LANDING = { cause: CAUSE.WRECK, doing: 'landing', place: FOSSLI.name };

/** A journey with a Sea Eagle (a2) and a Beaver (a3) given to captains c1 and c2, both on a job from home after 10 s. */
function twoOnJobs() {
  const hangar = hangarWith('seaeagle', 'beaver');
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  assignCaptain(company, 'a3', HOME, 7, 1);
  const boards = { home: [card(0, HOME, FOSSLI, { pay: 216 }), card(1, HOME, SEAL, { pay: 200 })] };
  const world = worldWith(boards, hangar, company);
  advanceCompany(company, 10, world);
  return { hangar, company, world };
}

test('removing an aircraft: out of the fleet for good; never the one flown; the others, the upgrades and the paint as they were', () => {
  const hangar = hangarWith('seaeagle', 'beaver');
  hangar.upgrades.push(UPGRADES[0].id);
  hangar.paints.push('ocean');
  hangar.paint = 'ocean';
  assert.equal(removeAircraft(hangar, 'a1'), null, 'the one flown is never lost this way');
  assert.equal(removeAircraft(hangar, 'a9'), null);
  assert.deepEqual(removeAircraft(hangar, 'a2'), { id: 'a2', type: 'seaeagle', registration: 'C-GFLA' });
  assert.deepEqual(hangar.fleet, [
    { id: 'a1', type: 'beaver', registration: 'C-GFLT' }, { id: 'a3', type: 'beaver', registration: 'C-GFLB' },
  ], 'the others keep their ids and registrations');
  assert.deepEqual([hangar.flown, hangar.upgrades, hangar.paint, hangar.paints], ['a1', [UPGRADES[0].id], 'ocean', ['classic', 'ocean']]);
  assert.equal(ownsType(hangar, 'seaeagle'), false, 'the type is no longer owned');
  assert.equal(removeAircraft(hangar, 'a2'), null, 'gone already');
});

test('what a wreck is told by: what the traffic\'s pilot was doing, and the dock it was leaving or coming to', () => {
  const doing = (kind, phase) => doingOf({ kind, phase });
  assert.deepEqual(['moored', 'taxi', 'lineup', 'takeoff', 'climb', 'cruise'].map(phase => doing('ferry', phase)),
    ['moored', 'taxi-out', 'taxi-out', 'takeoff', 'takeoff', 'flying']);
  assert.deepEqual(['final', 'flare', 'rollout', 'taxi', 'moored'].map(phase => doing('arrive', phase)),
    ['landing', 'landing', 'landing', 'taxi-in', 'arrived']);
  assert.equal(doing('pass', 'cruise'), 'flying', 'gone round');
  assert.equal(doing('arrive', 'toString'), 'flying', 'a phase not known');
  assert.equal(doing('constructor', 'final'), 'flying', 'a kind not known');
  const crash = (kind, phase, over) => Object.assign({ kind, phase, byPlayer: false, x: 0, z: -100 }, over);
  assert.deepEqual(wreckFacts(crash('arrive', 'rollout'), HOME, FOSSLI), LANDING);
  assert.deepEqual(wreckFacts(crash('ferry', 'takeoff'), HOME, FOSSLI), { cause: 'wreck', doing: 'takeoff', place: 'Home dock' });
  assert.deepEqual(wreckFacts(crash('ferry', 'moored'), HOME, HOME), { cause: 'wreck', doing: 'moored', place: 'Home dock' });
  // touched by the player: a collision, told by the nearer of the flight's two docks
  assert.deepEqual(wreckFacts(crash('ferry', 'cruise', { byPlayer: true }), HOME, FOSSLI),
    { cause: 'collision', doing: 'flying', place: 'Home dock' });
  assert.deepEqual(wreckFacts(crash('ferry', 'cruise', { byPlayer: true, z: -5000 }), HOME, FOSSLI),
    { cause: 'collision', doing: 'flying', place: 'Fossli Landing' });
});

test('a wreck: the aircraft leaves the fleet, the captain goes, the leg is not paid and its card stays taken', () => {
  const { hangar, company } = twoOnJobs();
  const [first, second] = company.captains;
  const job = first.leg.job;
  assert.equal(job.pay, 216, 'the Sea Eagle\'s captain took the best job');
  company.clockS = 300; // well into the cruise: a take-back would pay a share of the part flown
  company.earnedUsd = 120; // what earlier legs paid
  const out = loseAircraft(company, hangar, 'c1', LANDING);
  assert.equal(out.captain, first);
  assert.deepEqual(out.aircraft, { id: 'a2', type: 'seaeagle', registration: 'C-GFLA' });
  assert.equal(out.job, job, 'the job that is not paid');
  assert.deepEqual(out.loss, {
    n: 1, type: 'seaeagle', registration: 'C-GFLA', captain: first.name, cause: 'wreck', doing: 'landing', place: 'Fossli Landing',
    unpaid: true, atS: 300, told: false,
  });
  assert.deepEqual(company.losses, [out.loss]);
  assert.deepEqual(hangar.fleet.map(a => [a.id, a.registration]), [['a1', 'C-GFLT'], ['a3', 'C-GFLB']]);
  assert.equal(hangar.flown, 'a1');
  assert.deepEqual(company.captains, [second], 'the other captain flies on');
  assert.deepEqual([company.earnedUsd, company.jobs], [120, 0], 'nothing paid, not even for the part flown; what was earned stays');
  assert.equal(isClaimed(company.claims, job.id), true, 'the card is not put back on its board');
  assert.equal(isClaimed(company.claims, second.leg.job.id), true);
  // the captain's place is free again: another aircraft can be given
  buy(hangar, 'beaver');
  hangar.flown = 'a1';
  assert.equal(assignBlock(company, hangar, 'a4'), null);
  assert.equal(assignCaptain(company, 'a4', HOME, 7, 2).id, 'c1', 'the lowest free id');
  assert.equal(loseAircraft(company, hangar, 'c9', LANDING), null, 'no such captain');
});

test('a wreck with nothing to pay: a ferry flown empty, a leg already delivered, a captain waiting', () => {
  const { hangar, company, world } = twoOnJobs();
  const [first, second] = company.captains;
  // the first has delivered and unloads: its pay is in, and stays
  advanceCompany(company, 5000, Object.assign({}, world, { board: () => [], sightOf: () => null }));
  const paid = company.earnedUsd;
  assert.ok(paid > 0 && company.jobs === 2, 'both delivered: ' + paid);
  const before = hangar.fleet.length;
  const out = loseAircraft(company, hangar, first.id, { cause: CAUSE.COLLISION, doing: 'arrived', place: FOSSLI.name });
  assert.equal(out.job, null);
  assert.equal(out.loss.unpaid, false);
  assert.deepEqual([company.earnedUsd, company.jobs, hangar.fleet.length], [paid, 2, before - 1]);
  second.leg = { kind: 'ferry', n: 3, from: SEAL, to: HOME, km: 5, startS: company.clockS, deliveredS: null, job: null, forJob: 'home/1/0' };
  assert.equal(loseAircraft(company, hangar, second.id, LANDING).loss.unpaid, false, 'an empty ferry has no job to pay');
  assert.deepEqual(company.captains, []);
});

test('a captain whose aircraft cannot be lost (the one flown, or not owned) stays: nothing changes', () => {
  const hangar = hangarWith('beaver');
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  hangar.flown = 'a2';
  assert.equal(loseAircraft(company, hangar, 'c1', LANDING), null);
  company.captains[0].aircraftId = 'a7';
  assert.equal(loseAircraft(company, hangar, 'c1', LANDING), null);
  assert.deepEqual([company.captains.length, hangar.fleet.length, company.losses], [1, 2, []]);
});

test('the last spare aircraft lost: the Company view is as with no captain, with the line of the loss; the goal is the type again', () => {
  const hangar = hangarWith('seaeagle');
  for (const upgrade of UPGRADES) hangar.upgrades.push(upgrade.id);
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  assert.match(goalText(nextGoal(hangar, 0)), /a Beaver for a Coast Air captain/);
  loseAircraft(company, hangar, 'c1', LANDING);
  const facts = { clockS: company.clockS, free: freeAircraft(hangar, []), aircraftOf: () => null, shown: new Set(), notice: null };
  const model = companyModel(company, facts);
  assert.equal(model.heading, 'Coast Air');
  assert.match(model.intro, /a captain wrecks an aircraft near you: that aircraft is lost\. A rewind to before the wreck brings it back\./);
  assert.deepEqual(model.captains, []);
  assert.deepEqual(model.assign, { title: 'Assign a captain · 0 of 3', rows: [], note: 'No free aircraft. Buy one in the Hangar.', canAssign: false });
  assert.deepEqual(model.losses, [{ n: 1, text: 'Lost: Sea Eagle C-GFLA, wrecked landing at Fossli Landing' }]);
  assert.deepEqual(companyModel(createCompany(), facts).losses, [], 'none lost: no line');
  assert.match(goalText(nextGoal(hangar, 0)), /^Next: the Sea Eagle/, 'the only Sea Eagle is gone: it is the next thing to buy again');
});

test('the words: who wrecked what, doing what, where; a collision with the player; the job not paid', () => {
  const loss = Object.assign({ n: 1, type: 'seaeagle', registration: 'C-GFLA', captain: 'Ragnhild', unpaid: false, atS: 0, told: false }, LANDING,
    { place: 'Gannet Cove' });
  assert.equal(lostText(loss), 'Ragnhild wrecked Sea Eagle C-GFLA landing at Gannet Cove. The aircraft is lost.');
  assert.equal(lostLine(loss), 'Lost: Sea Eagle C-GFLA, wrecked landing at Gannet Cove');
  const unpaid = Object.assign({}, loss, { type: 'beaver', registration: 'C-GFLB', doing: 'takeoff', unpaid: true });
  assert.equal(lostText(unpaid), 'Ragnhild wrecked Beaver C-GFLB taking off from Gannet Cove. The aircraft is lost and its job is not paid.');
  const said = doing => lostLine(Object.assign({}, loss, { doing })).replace('Lost: Sea Eagle C-GFLA, wrecked ', '');
  assert.deepEqual(['moored', 'taxi-out', 'flying', 'taxi-in', 'arrived', 'nonsense'].map(said), [
    'at Gannet Cove', 'taxiing out at Gannet Cove', 'on the way to Gannet Cove', 'taxiing in at Gannet Cove', 'at Gannet Cove',
    'on the way to Gannet Cove',
  ]);
  const hit = Object.assign({}, loss, { cause: CAUSE.COLLISION, doing: 'flying', unpaid: true });
  assert.equal(lostText(hit),
    'Ragnhild\'s Sea Eagle C-GFLA was wrecked in a collision with your aircraft near Gannet Cove. The aircraft is lost and its job is not paid.');
  assert.equal(lostLine(hit), 'Lost: Sea Eagle C-GFLA, wrecked in a collision with your aircraft near Gannet Cove');
  assert.equal(lostLine(Object.assign({}, loss, { type: 'otter' })), 'Lost: otter C-GFLA, wrecked landing at Gannet Cove', 'a type no longer known');
});

test('telling: the first loss not told yet; the Company view tells all; a line dismissed is forgotten', () => {
  const hangar = hangarWith('seaeagle', 'beaver', 'beaver');
  const company = createCompany();
  ['a2', 'a3', 'a4'].forEach((id, i) => assignCaptain(company, id, HOME, 7, i));
  assert.equal(untoldLoss(company), null);
  const first = loseAircraft(company, hangar, 'c1', LANDING).loss;
  const second = loseAircraft(company, hangar, 'c2', LANDING).loss;
  assert.deepEqual([first.n, second.n], [1, 2]);
  assert.equal(untoldLoss(company), first);
  first.told = true;
  assert.equal(untoldLoss(company), second);
  assert.equal(tellAll(company), true);
  assert.equal(untoldLoss(company), null);
  assert.equal(tellAll(company), false, 'nothing new to tell');
  assert.deepEqual(lostRegistrations(company), ['C-GFLA', 'C-GFLB']);
  assert.equal(dismissLoss(company, 1), true);
  assert.equal(dismissLoss(company, 1), false);
  assert.deepEqual(company.losses, [second]);
  assert.equal(loseAircraft(company, hangar, 'c3', LANDING).loss.n, 3, 'numbers go on');
});

test('an aircraft bought never takes the registration of one lost and still listed; dismissed, the letters are free', () => {
  const hangar = hangarWith('seaeagle', 'beaver');
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  loseAircraft(company, hangar, 'c1', LANDING);
  buy(hangar, 'beaver', lostRegistrations(company));
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLB', 'C-GFLC'], 'not C-GFLA again');
  dismissLoss(company, 1);
  buy(hangar, 'beaver', lostRegistrations(company));
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLB', 'C-GFLC', 'C-GFLA']);
  assert.equal(new Set(hangar.fleet.map(a => a.id)).size, 4, 'every id once');
});

test('only the last few losses are kept', () => {
  const company = createCompany();
  for (let i = 0; i < LOSS.KEPT + 2; i++) {
    const hangar = hangarWith('beaver');
    assignCaptain(company, 'a2', HOME, 7, i);
    loseAircraft(company, hangar, 'c1', LANDING);
  }
  assert.equal(company.losses.length, LOSS.KEPT);
  assert.deepEqual(company.losses.map(loss => loss.n), [3, 4, 5, 6, 7]);
});

test('saved: the fleet without the aircraft, no captain for it, the loss and whether it was told', () => {
  const { hangar, company } = twoOnJobs();
  loseAircraft(company, hangar, 'c1', LANDING);
  const work = Object.assign(createWork(), { started: true, hangar, company });
  const again = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(again.hangar.fleet, hangar.fleet);
  assert.deepEqual(again.company.captains.map(c => [c.id, c.aircraftId]), [['c2', 'a3']]);
  assert.deepEqual(again.company.losses, company.losses);
  assert.equal(untoldLoss(again.company).registration, 'C-GFLA', 'not told before the save: told after the load');
  company.losses[0].told = true;
  assert.equal(untoldLoss(restoreWork(JSON.parse(JSON.stringify(work))).company), null);
});

test('a save of before (v 3, no losses) with a leg under way is read as it was, and its aircraft can be lost', () => {
  const { hangar, company } = twoOnJobs();
  const saved = JSON.parse(JSON.stringify(company));
  delete saved.losses;
  assert.equal(saved.v, 3);
  const again = restoreCompany(saved, hangar);
  assert.deepEqual(again.losses, []);
  assert.deepEqual(again.captains.map(c => c.leg.job.id), company.captains.map(c => c.leg.job.id), 'the legs go on');
  const out = loseAircraft(again, hangar, 'c2', { cause: CAUSE.WRECK, doing: 'takeoff', place: HOME.name });
  assert.deepEqual([out.aircraft.id, out.loss.unpaid, again.captains.length, hangar.fleet.length], ['a3', true, 1, 2]);
});

test('damaged losses in a save: those that cannot be read are dropped, the rest get defaults', () => {
  const good = { n: 2, type: 'beaver', registration: 'C-GFLB', captain: 'Erik', cause: 'collision', doing: 'landing', place: 'Home dock',
    unpaid: true, atS: 40, told: true };
  const kept = restoreLosses([
    null, 'x', { n: 0, type: 'beaver', registration: 'C-GFLA' }, { n: 1, type: 'beaver', registration: '' }, { n: 1.5, type: 'beaver', registration: 'C-GFLA' },
    good, Object.assign({}, good, { registration: 'C-GFLC' }), { n: 3, type: 'seaeagle', registration: 'C-GFLD', cause: 'fire', doing: 'swimming', atS: -4 },
  ]);
  assert.deepEqual(kept, [good, {
    n: 3, type: 'seaeagle', registration: 'C-GFLD', captain: '', cause: 'wreck', doing: 'flying', place: '', unpaid: false, atS: 0, told: false,
  }]);
  assert.deepEqual(restoreLosses(undefined), []);
  assert.deepEqual(restoreLosses({ n: 1 }), []);
  const many = Array.from({ length: 9 }, (_, i) => Object.assign({}, good, { n: i + 1 }));
  assert.deepEqual(restoreLosses(many).map(loss => loss.n), [5, 6, 7, 8, 9]);
});
