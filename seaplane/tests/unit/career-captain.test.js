// Coast Air's captains (PLAN row 60, ARCHITECTURE 4.18.4): one captain's state machine on played time
// (captain-model.js) and the shared board's taken cards (board-claims-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPTAIN, HOLD_MAX_S, MPS_PER_KT } from '../../js/features/career/company-config.js';
import {
  alongPath, captainNow, changeDueS, chooseFerry, chooseJob, createCaptain, decide, fitsType, isTransport, legKm, legTimes, restoreCaptain,
  shareOf, startLeg, stepCaptain, stopCaptain,
} from '../../js/features/career/captain-model.js';
import {
  claimJob, createClaims, isClaimed, pruneClaims, releaseJob, restoreClaims, unclaimed,
} from '../../js/features/career/board-claims-model.js';
import { FOSSLI, HERON, HOME, LOST, SEAL, card, factsWith, routeKmOf } from './helpers/captain-world.js';

const cruiseS = (km, kt = 95) => km * 1000 / (kt * MPS_PER_KT);

/* ---- what a captain takes ---- */

test('transport only, as the aircraft type carries it: no fire, rescue or outpost; seats and kg of the type', () => {
  assert.equal(isTransport(card(0, HOME, FOSSLI)), true);
  assert.equal(isTransport(card(0, HOME, FOSSLI, { kind: 'supply', seats: 0, kg: 300 })), true);
  assert.equal(isTransport(card(0, HOME, FOSSLI, { skill: { kind: 'scenic' } })), true, 'a scenic tour, dock to dock');
  assert.equal(isTransport(card(0, HOME, FOSSLI, { kg: 0, skill: { kind: 'bomber' } })), false, 'a fire');
  assert.equal(isTransport(card(0, HOME, Object.assign({ berthless: true }, FOSSLI), { skill: { kind: 'supplyrun' } })), false, 'an outpost');
  assert.equal(isTransport(card(0, HOME, FOSSLI, { kg: 0, skill: { kind: 'rescue' } })), false, 'a rescue');
  assert.equal(fitsType(card(0, HOME, FOSSLI, { seats: 4, kg: 340 }), 'beaver'), true);
  assert.equal(fitsType(card(0, HOME, FOSSLI, { seats: 5, kg: 425 }), 'beaver'), false, 'five seats: a Sea Eagle\'s load');
  assert.equal(fitsType(card(0, HOME, FOSSLI, { seats: 5, kg: 425 }), 'seaeagle'), true);
  assert.equal(fitsType(card(0, HOME, FOSSLI, { kind: 'supply', seats: 0, kg: 550 }), 'beaver'), false, 'the player\'s pod does not count');
});

test('the choice: the highest pay it can do, then the shorter ferry, then the job id; only to docks found and flown both ways', () => {
  const facts = factsWith({});
  const board = [
    card(0, HOME, FOSSLI, { pay: 300 }),
    card(1, HOME, SEAL, { pay: 420 }),
    card(2, HOME, LOST, { pay: 900 }), // not found
    card(3, HOME, HERON, { pay: 800 }), // no way back
    card(4, HOME, FOSSLI, { pay: 990, seats: 6, kg: 510 }), // too big for a Beaver
  ];
  const chosen = chooseJob(board, HOME, 'beaver', facts);
  assert.equal(chosen.job.id, 'home/0/1');
  assert.equal(chosen.km, routeKmOf('home', SEAL.id));
  assert.equal(chooseJob(board, HOME, 'seaeagle', facts).job.id, 'home/0/4', 'the Sea Eagle carries six');
  // equal pay: the shorter ferry; equal ferry too: the lower id
  const tie = [card(5, HOME, FOSSLI, { pay: 420 }), card(1, HOME, SEAL, { pay: 420 })];
  assert.equal(chooseJob(tie, HOME, 'beaver', facts).job.id, 'home/0/1', 'Seal Harbour is nearer (5 km)');
  const twins = [card(7, HOME, SEAL, { pay: 420 }), card(6, HOME, SEAL, { pay: 420 })];
  assert.equal(chooseJob(twins, HOME, 'beaver', facts).job.id, 'home/0/6');
  assert.equal(chooseJob([board[2], board[3]], HOME, 'beaver', facts), null);
  // a route not known yet: look again soon, never a lesser job meanwhile
  const pending = factsWith({}, { routeKm: (a, b) => (b === SEAL.id ? undefined : routeKmOf(a, b)) });
  assert.equal(chooseJob(board, HOME, 'beaver', pending), undefined);
  // a scenic tour's cruise is longer by its way round the sights
  const scenic = card(8, HOME, FOSSLI, { pay: 500, distanceKm: 8.5, skill: { kind: 'scenic' } });
  assert.ok(Math.abs(chooseJob([scenic], HOME, 'beaver', facts).km - (routeKmOf('home', FOSSLI.id) + 2.5)) < 1e-9);
  assert.equal(legKm(facts, HOME, { id: 'x', x: 300, z: 0 }), null, 'too near for a ferry');
});

test('nothing to take: it flies empty to the nearest dock found with work it can do, else waits', () => {
  const boards = { home: [card(0, HOME, LOST)], [SEAL.id]: [card(0, SEAL, HOME)], [FOSSLI.id]: [card(0, FOSSLI, HOME, { pay: 999 })] };
  const facts = factsWith(boards);
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const forJob = SEAL.id + '/0/0';
  assert.deepEqual(chooseFerry(HOME, 'beaver', facts), { to: SEAL, km: routeKmOf('home', SEAL.id), forJob }, 'Seal Harbour is nearer than Fossli');
  assert.deepEqual(decide(captain, 'beaver', facts), { kind: 'ferry', to: SEAL, km: routeKmOf('home', SEAL.id), forJob });
  const nothing = factsWith({ home: [], [SEAL.id]: [], [FOSSLI.id]: [] });
  assert.deepEqual(decide(captain, 'beaver', nothing), { kind: 'wait', retry: false });
  const unknownBoard = factsWith({}, { board: dock => (dock.id === 'home' ? [] : null) });
  assert.deepEqual(decide(captain, 'beaver', unknownBoard), { kind: 'wait', retry: true }, 'a board being looked up');
  assert.deepEqual(decide(captain, 'beaver', factsWith({ home: null })), { kind: 'wait', retry: true });
});

/* ---- a leg on the clock ---- */

test('a job leg: loading, take-off, cruise at the type\'s speed, landing, delivered and paid, unloading, then the next', () => {
  const boards = { home: [card(1, HOME, SEAL, { pay: 400 })], [SEAL.id]: [card(0, SEAL, FOSSLI, { pay: 350, kind: 'supply', seats: 0, kg: 200, goods: 'Timber' })] };
  const claimed = [];
  const facts = factsWith(boards, { claim: id => claimed.push(id) > 0 });
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const out = [];
  stepCaptain(captain, 0, facts, null, out);
  assert.deepEqual(claimed, ['home/0/1']);
  assert.equal(out[0].kind, 'took');
  const km = routeKmOf('home', SEAL.id);
  const times = legTimes(captain.leg, 'beaver');
  assert.equal(times.loadS, CAPTAIN.LOAD_S);
  assert.ok(Math.abs(times.cruiseS - cruiseS(km)) < 1e-9);
  assert.equal(times.flightS, CAPTAIN.LOAD_S + CAPTAIN.DEPART_S + times.cruiseS + CAPTAIN.ARRIVE_S);
  assert.ok(legTimes(captain.leg, 'seaeagle').cruiseS < times.cruiseS, 'the Sea Eagle cruises faster');
  const at = s => captainNow(captain, 'beaver', s);
  assert.equal(at(10).phase, 'dock');
  assert.equal(at(CAPTAIN.LOAD_S + 5).phase, 'depart');
  assert.equal(at(CAPTAIN.LOAD_S + CAPTAIN.DEPART_S + times.cruiseS / 2).phase, 'cruise');
  assert.ok(Math.abs(at(CAPTAIN.LOAD_S + CAPTAIN.DEPART_S + times.cruiseS / 2).x + 2000) < 1e-6, 'half way along the line');
  assert.equal(at(times.flightS - 1).phase, 'arrive');

  out.length = 0;
  stepCaptain(captain, times.flightS - 0.5, facts, null, out);
  assert.deepEqual(out, []);
  stepCaptain(captain, times.flightS + 1, facts, null, out);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].kind, out[0].payUsd, out[0].shareUsd, out[0].to.id, out[0].atS], ['delivered', 400, 100, SEAL.id, times.flightS]);
  assert.equal(shareOf(400), 100);
  assert.deepEqual([captain.jobs, captain.grossUsd, captain.shareUsd], [1, 400, 100]);
  assert.equal(at(times.flightS + 1).phase, 'unload');
  stepCaptain(captain, times.flightS + CAPTAIN.UNLOAD_S - 1, facts, null, out);
  assert.equal(captain.leg.to.id, SEAL.id, 'still unloading');
  stepCaptain(captain, times.flightS + CAPTAIN.UNLOAD_S + 1, facts, null, out);
  assert.equal(captain.dock.id, SEAL.id);
  assert.equal(captain.leg.job.id, SEAL.id + '/0/0', 'the next job at once, off Seal Harbour\'s board');
  assert.equal(captain.leg.startS, times.flightS + CAPTAIN.UNLOAD_S, 'no played time lost between legs');
  assert.equal(captainNow(captain, 'beaver', captain.leg.startS + 1).phase, 'dock');
  assert.equal(captain.legs, 2);
});

test('Turbo: one big step does what small steps do, with nothing lost between legs', () => {
  const board = dock => [HOME, FOSSLI].filter(d => d.id !== dock.id).map((d, i) => card(i, dock, d, { id: dock.id + '/0/' + i }));
  const facts = factsWith({}, { board, docks: [HOME, FOSSLI] });
  const stepped = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const leapt = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const total = 6000;
  const small = [];
  for (let s = 0.25; s <= total; s += 0.25) stepCaptain(stepped, s, facts, null, small);
  const big = stepCaptain(leapt, total, facts, null, []);
  assert.deepEqual(leapt, stepped);
  assert.equal(big.filter(e => e.kind === 'delivered').length, small.filter(e => e.kind === 'delivered').length);
  assert.ok(stepped.jobs >= 5, 'it keeps finding work: ' + stepped.jobs);
});

test('nothing anywhere: it waits and looks again; a board not known yet is looked at again soon', () => {
  let cards = [];
  const facts = factsWith({}, { board: () => cards });
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  stepCaptain(captain, 0, facts, null, []);
  assert.equal(captain.leg, null);
  assert.equal(captain.waitUntilS, CAPTAIN.WAIT_S);
  assert.equal(captainNow(captain, 'beaver', 10).phase, 'idle');
  cards = [card(0, HOME, FOSSLI)];
  stepCaptain(captain, CAPTAIN.WAIT_S - 1, facts, null, []);
  assert.equal(captain.leg, null, 'not before it looks again');
  stepCaptain(captain, CAPTAIN.WAIT_S + 3, facts, null, []);
  assert.equal(captain.leg.startS, CAPTAIN.WAIT_S, 'it took the job when it looked');
  const pending = createCaptain('c2', 'Lars', 'a3', HOME, 0);
  stepCaptain(pending, 5, factsWith({}, { board: () => null }), null, []);
  assert.deepEqual([pending.waitUntilS, pending.retryS], [0, 5 + CAPTAIN.RETRY_S], 'asked again soon, for the same time');
  let asked = 0;
  const known = factsWith({ home: [card(0, HOME, FOSSLI)] }, { board: (dock, atS) => (asked++, atS === 0 ? [card(0, HOME, FOSSLI)] : []) });
  stepCaptain(pending, 5 + CAPTAIN.RETRY_S - 1, known, null, []);
  assert.equal(asked, 0, 'not asked before then');
  stepCaptain(pending, 5 + CAPTAIN.RETRY_S, known, null, []);
  assert.equal(pending.leg.startS, 0, 'the board as it was when the captain was due to look, and the leg from then');
  const lost = createCaptain('c3', 'Liv', 'a4', HOME, 0);
  stepCaptain(lost, 5, factsWith({ home: [card(0, HOME, FOSSLI)] }, { claim: () => false }), null, []);
  assert.equal(lost.leg, null, 'a card already gone is not flown');
});

test('a flight ferried empty has no loading and no pay; it ends at the dock with the work', () => {
  const boards = { home: [], [SEAL.id]: [card(0, SEAL, HOME)] };
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const out = stepCaptain(captain, 0, factsWith(boards), null, []);
  assert.equal(out[0].kind, 'ferry');
  const times = legTimes(captain.leg, 'beaver');
  assert.equal(times.loadS, 0);
  assert.equal(times.unloadS, 0);
  assert.equal(captainNow(captain, 'beaver', 1).phase, 'depart');
  const after = stepCaptain(captain, times.flightS + 1, factsWith(boards), null, []);
  assert.equal(after.some(e => e.kind === 'delivered'), false);
  assert.equal(captain.leg.kind, 'job', 'took Seal Harbour\'s job on landing');
  assert.equal(captain.leg.from.id, SEAL.id);
  assert.equal(captain.shareUsd, 0);
});

test('an aircraft in sight: delivered when it moors, waited for while flying, never past the hold', () => {
  const make = () => {
    const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
    stepCaptain(captain, 0, factsWith({ home: [card(0, HOME, FOSSLI)] }), null, []);
    return captain;
  };
  const due = legTimes(make().leg, 'beaver').flightS;
  const early = make();
  assert.equal(stepCaptain(early, 300, factsWith({}), 'arrived', [])[0].atS, 300, 'moored early: delivered now');
  const late = make();
  assert.deepEqual(stepCaptain(late, due + 10, factsWith({}), 'flying', []), [], 'held while flying in');
  assert.equal(stepCaptain(late, due + 30, factsWith({}), 'arrived', [])[0].atS, due + 30);
  const stuck = make();
  assert.deepEqual(stepCaptain(stuck, due + HOLD_MAX_S - 1, factsWith({}), 'flying', []), []);
  assert.equal(stepCaptain(stuck, due + HOLD_MAX_S + 1, factsWith({}), 'flying', []).length, 1, 'the hold runs out');
});

test('what is seen of the aircraft tells of the leg it flew only: moored while it unloads, it never ends the next leg', () => {
  const boards = { home: [card(0, HOME, FOSSLI)], [FOSSLI.id]: [card(0, FOSSLI, SEAL, { pay: 999 })] };
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  stepCaptain(captain, 0, factsWith(boards), null, []);
  const due = legTimes(captain.leg, 'beaver').flightS;
  assert.equal(stepCaptain(captain, due - 20, factsWith(boards), 'arrived', []).length, 1, 'moored: delivered');
  // the unloading ends in this step with the aircraft still moored there: the next job is taken, and only begun
  const out = stepCaptain(captain, due - 20 + CAPTAIN.UNLOAD_S + 1, factsWith(boards), 'arrived', []);
  assert.deepEqual(out.map(e => e.kind), ['took']);
  assert.equal(captain.leg.job.id, FOSSLI.id + '/0/0');
  assert.equal(captain.leg.deliveredS, null, 'not delivered where it stands');
  assert.equal(captain.jobs, 1);
  assert.equal(changeDueS(captain, 'beaver', captain.leg.startS + 10, null, HOLD_MAX_S), Infinity, 'nothing due while it flies');
});

test('stopped at once: the share of the part flown, the job handed back; nothing once delivered', () => {
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  stepCaptain(captain, 0, factsWith({ home: [card(0, HOME, FOSSLI, { pay: 400 })] }), null, []);
  const times = legTimes(captain.leg, 'beaver');
  assert.deepEqual(stopCaptain(captain, 'beaver', 30), { job: captain.leg.job, shareUsd: 0 }, 'still loading');
  const half = stopCaptain(captain, 'beaver', times.loadS + times.departS + times.cruiseS / 2);
  assert.equal(half.shareUsd, 50, 'half the cruise: half of the $100 share');
  assert.equal(stopCaptain(captain, 'beaver', times.flightS - 5).shareUsd, 100, 'landing: all of it flown');
  stepCaptain(captain, times.flightS + 1, factsWith({}), null, []);
  assert.deepEqual(stopCaptain(captain, 'beaver', times.flightS + 2), { job: null, shareUsd: 0 }, 'delivered and paid');
});

test('where it is: along the way flown in the cruise, at the dock otherwise', () => {
  const path = [{ x: 0, z: -500 }, { x: 2000, z: -500 }, { x: 2000, z: -5500 }];
  assert.deepEqual(alongPath(path, 0), { x: 0, z: -500, headingDeg: 90 });
  const mid = alongPath(path, 0.5);
  assert.ok(Math.abs(mid.x - 2000) < 1e-9 && Math.abs(mid.z + 2000) < 1e-9);
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  assert.deepEqual([captainNow(captain, 'beaver', 0).phase, captainNow(captain, 'beaver', 0).x], ['idle', 0]);
  startLeg(captain, { kind: 'job', job: card(0, HOME, FOSSLI), km: 6 }, 0);
  const times = legTimes(captain.leg, 'beaver');
  const cruise = captainNow(captain, 'beaver', times.loadS + times.departS + times.cruiseS / 2, path);
  assert.ok(Math.abs(cruise.x - 2000) < 1e-6 && Math.abs(cruise.z + 2000) < 1e-6);
  assert.equal(captainNow(captain, 'beaver', 10, path).x, HOME.x, 'moored at the dock, not on the way');
});

test('a captain comes back from a save; a damaged leg is dropped and it stands at the leg\'s first dock', () => {
  const captain = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  stepCaptain(captain, 100, factsWith({ home: [card(0, HOME, FOSSLI)] }), null, []);
  assert.deepEqual(restoreCaptain(JSON.parse(JSON.stringify(captain)), 200), captain);
  assert.equal(restoreCaptain({ id: 'p1', name: 'X', aircraftId: 'a2' }, 0), null, 'a pilot id is not a captain\'s');
  const broken = Object.assign(JSON.parse(JSON.stringify(captain)), { dock: null });
  broken.leg.to = null;
  const back = restoreCaptain(broken, 200);
  assert.equal(back.leg, null);
  assert.equal(back.dock, null, 'no dock: the wiring puts it at home');
  const future = Object.assign(JSON.parse(JSON.stringify(captain)), { waitUntilS: 9999 });
  future.leg.startS = 9999;
  assert.equal(restoreCaptain(future, 200).leg.startS, 200, 'nothing starts after the clock');
});

/* ---- the shared board ---- */

test('the shared board: a card taken is gone for all while it is posted; given up, it is back; no longer posted, forgotten', () => {
  const claims = createClaims();
  assert.equal(claimJob(claims, '3,-1/12/0'), true);
  assert.equal(claimJob(claims, '3,-1/12/0'), false, 'taken once');
  assert.equal(isClaimed(claims, '3,-1/12/0'), true);
  const cards = [{ id: '3,-1/12/0' }, { id: '3,-1/7/1' }];
  assert.deepEqual(unclaimed(cards, claims).map(c => c.id), ['3,-1/7/1']);
  assert.deepEqual(restoreClaims(JSON.parse(JSON.stringify(claims))), claims);
  assert.equal(releaseJob(claims, '3,-1/12/0'), true, 'handed back');
  assert.equal(releaseJob(claims, '3,-1/12/0'), false);
  assert.deepEqual(unclaimed(cards, claims), cards);
  claimJob(claims, '3,-1/12/0');
  claimJob(claims, 'home/3/2');
  pruneClaims(claims, id => id.startsWith('home/'));
  assert.deepEqual(claims, { ids: ['home/3/2'] }, 'a card its slot no longer posts is forgotten');
  assert.deepEqual(restoreClaims({ ids: ['a/4/0', 7, 'a/4/0', 'a/3/1'] }), { ids: ['a/4/0', 'a/3/1'] }, 'each once, strings only');
  assert.deepEqual(restoreClaims({ round: 4, ids: ['a/4/0'] }), createClaims(), 'ids of delivery rounds name other cards: dropped');
  assert.deepEqual(restoreClaims('x'), createClaims());
});

test('ferry targets are reserved: a second captain does not fly empty for the job the first one flies to take', () => {
  const boards = { [FOSSLI.id]: [card(0, FOSSLI, SEAL, { pay: 500 })], [SEAL.id]: [card(0, SEAL, FOSSLI, { pay: 400 })] };
  const first = chooseFerry(HOME, 'beaver', factsWith(boards));
  assert.equal(first.forJob, SEAL.id + '/0/0', 'Seal Harbour is the nearer');
  const reserved = id => id === first.forJob;
  const second = chooseFerry(HOME, 'beaver', factsWith(boards, { reserved }));
  assert.equal(second.to.id, FOSSLI.id, 'the next dock with work no one else goes for');
  assert.equal(second.forJob, FOSSLI.id + '/0/0');
  assert.equal(chooseFerry(HOME, 'beaver', factsWith(boards, { reserved: () => true })), null, 'all reserved: none');
  const one = createCaptain('c1', 'Erik', 'a2', HOME, 0);
  const leg = startLeg(one, { kind: 'ferry', to: first.to, km: first.km, forJob: first.forJob }, 0);
  assert.equal(leg.forJob, first.forJob);
  assert.equal(restoreCaptain(JSON.parse(JSON.stringify(one)), 10).leg.forJob, first.forJob, 'saved with the leg');
});
