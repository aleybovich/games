// Coast Air (PLAN rows 55 and 60, ARCHITECTURE 4.18.4): the company of captains on played time (company-model.js),
// an old save's pilots turned into captains, what its aircraft in the world tell the legs (company-visual-model.js) and
// the Company view (company-menu-model.js). One captain's own state machine: career-captain.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPTAIN, VISUAL } from '../../js/features/career/company-config.js';
import { claimJob } from '../../js/features/career/board-claims-model.js';
import { captainNow, legTimes } from '../../js/features/career/captain-model.js';
import {
  advanceCompany, assignBlock, assignCaptain, captainOfAircraft, convertOldCompany, createCompany, nextCaptainName, placeAtHome,
  restoreCompany, takeBack,
} from '../../js/features/career/company-model.js';
import {
  nextFlightFor, placeAllowed, placeFree, shouldHide, sightOf, wantedStart, windStart,
} from '../../js/features/career/company-visual-model.js';
import { companyModel, deliveredText, payText, statusText, takenBackText } from '../../js/features/career/company-menu-model.js';
import { buy, createHangar, fleetRegistrations, freeAircraft } from '../../js/features/career/hangar-model.js';
import { createWork, restoreWork } from '../../js/features/career/work-model.js';
import { FOSSLI, HOME, SEAL, card, factsWith } from './helpers/captain-world.js';

/** A hangar: the first Beaver flown, then these types bought (each flown when bought), then the first flown again. */
function hangarWith(...types) {
  const hangar = createHangar();
  for (const type of types) buy(hangar, type);
  hangar.flown = 'a1';
  return hangar;
}

/** The world the company acts in: boards by dock id (in round 0), Beavers unless told. */
function worldWith(boards, over) {
  return Object.assign(factsWith(boards), { round: 0, typeOf: () => 'beaver' }, over);
}

test('assigning: an aircraft owned, not flown and free; three captains at most, in the order of their ids', () => {
  const hangar = hangarWith('beaver', 'seaeagle', 'beaver', 'beaver');
  const company = createCompany();
  assert.equal(assignBlock(company, hangar, 'a1'), 'flown');
  assert.equal(assignBlock(company, hangar, 'a9'), 'unknown');
  assert.equal(assignBlock(company, hangar, 'a2'), null);
  const first = assignCaptain(company, 'a2', HOME, 7, 0);
  assert.deepEqual([first.id, first.aircraftId, first.dock.id, first.leg, first.waitUntilS], ['c1', 'a2', 'home', null, 0]);
  assert.equal(assignBlock(company, hangar, 'a2'), 'busy');
  assert.deepEqual(freeAircraft(hangar, company.captains.map(c => c.aircraftId)).map(a => a.id), ['a3', 'a4', 'a5']);
  assignCaptain(company, 'a3', HOME, 7, 1);
  assignCaptain(company, 'a4', HOME, 7, 2);
  assert.equal(assignBlock(company, hangar, 'a5'), 'full');
  assert.equal(new Set(company.captains.map(c => c.name)).size, 3, 'three different names');
  assert.equal(nextCaptainName(createCompany(), 7, 0), first.name, 'the same seed, the same name');
  assert.equal(captainOfAircraft(company, 'a3').id, 'c2');
  // taken back and given again: the lowest free id, and the captains act in the order of their ids
  takeBack(company, 'c2', 'seaeagle', 0);
  assignCaptain(company, 'a5', HOME, 7, 2);
  assert.deepEqual(company.captains.map(c => c.id), ['c1', 'c2', 'c3']);
  assert.equal(company.captains[1].aircraftId, 'a5');
});

test('two captains at one dock on the same tick: the shared board gives the best job to the first, the next to the second', () => {
  const hangar = hangarWith('beaver', 'beaver');
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  assignCaptain(company, 'a3', HOME, 7, 1);
  const boards = { home: [card(0, HOME, FOSSLI, { pay: 300 }), card(1, HOME, SEAL, { pay: 420 })] };
  // the board as the journey gives it: less the cards taken (board-claims-model.js)
  const world = worldWith(boards, { board: dock => (boards[dock.id] || []).filter(c => company.claims.ids.indexOf(c.id) < 0) });
  const out = advanceCompany(company, 1, world);
  assert.deepEqual(out.map(e => [e.kind, e.captainId, e.leg.job.id]), [['took', 'c1', 'home/0/1'], ['took', 'c2', 'home/0/0']]);
  assert.deepEqual(company.claims, { ids: ['home/0/1', 'home/0/0'] });
  assert.equal(hangar.fleet.length, 3);
});

test('played time: jobs delivered pay the player 25 % into the company\'s total; a big step is many small ones', () => {
  const cards = dock => [HOME, FOSSLI, SEAL].filter(d => d.id !== dock.id).map((d, i) => card(i, dock, d, { pay: 300 + 40 * i }));
  const make = () => {
    const company = createCompany();
    assignCaptain(company, 'a2', HOME, 7, 0);
    return company;
  };
  // the board as the journey gives it: less the cards taken (the round never changes here: nobody else delivers)
  const worldOf = company => worldWith({}, { board: dock => cards(dock).filter(c => company.claims.ids.indexOf(c.id) < 0) });
  const stepped = make();
  const leapt = make();
  for (let i = 0; i < 4 * 3600; i++) advanceCompany(stepped, 0.25, worldOf(stepped));
  const out = advanceCompany(leapt, 3600, worldOf(leapt));
  const world = worldOf(leapt);
  assert.deepEqual(leapt, stepped);
  const delivered = out.filter(e => e.kind === 'delivered');
  assert.ok(delivered.length >= 5, 'about one job every 10 minutes: ' + delivered.length);
  assert.equal(leapt.jobs, delivered.length);
  assert.equal(leapt.earnedUsd, delivered.reduce((sum, e) => sum + e.shareUsd, 0));
  for (const e of delivered) assert.equal(e.shareUsd, Math.round(e.payUsd * CAPTAIN.SHARE));
  assert.equal(leapt.captains[0].shareUsd, leapt.earnedUsd);
  assert.deepEqual(advanceCompany(leapt, 0, world), [], 'no time, nothing');
  assert.deepEqual(advanceCompany(leapt, -5, world), []);
});

test('changes are settled in the order of their played time, whoever\'s they are: one long step is the frames it spans', () => {
  // c1 takes the one job at home; c2 flies empty to Fossli for the job there and lands before c1 does
  const boards = { home: [card(0, HOME, FOSSLI, { pay: 300 })], [FOSSLI.id]: [card(0, FOSSLI, SEAL, { pay: 500 })] };
  const make = () => {
    const company = createCompany();
    assignCaptain(company, 'a2', HOME, 7, 0);
    assignCaptain(company, 'a3', HOME, 7, 1);
    return company;
  };
  const worldOf = company => worldWith(boards, { board: dock => (boards[dock.id] || []).filter(c => company.claims.ids.indexOf(c.id) < 0) });
  const leapt = make();
  const out = advanceCompany(leapt, 700, worldOf(leapt));
  const took = out.filter(e => e.kind === 'took').map(e => [e.captainId, e.leg.job.id, Math.round(e.leg.startS)]);
  assert.deepEqual(took.slice(0, 2), [['c1', 'home/0/0', 0], ['c2', FOSSLI.id + '/0/0', Math.round(leapt.captains[1].leg.startS)]]);
  assert.ok(leapt.captains[1].leg.startS < 357, 'the empty aircraft was there first (no loading): ' + leapt.captains[1].leg.startS);
  const starts = out.filter(e => e.kind !== 'delivered').map(e => e.leg.startS);
  const ends = out.filter(e => e.kind === 'delivered').map(e => e.atS);
  assert.deepEqual(starts, starts.slice().sort((a, b) => a - b), 'legs begun in the order of their time');
  assert.deepEqual(ends, ends.slice().sort((a, b) => a - b));
  const stepped = make();
  for (let i = 0; i < 700 * 4; i++) advanceCompany(stepped, 0.25, worldOf(stepped));
  assert.deepEqual(leapt, stepped);
});

test('a choice that waits for the background holds the later ones, and the cards taken are kept for it', () => {
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  assignCaptain(company, 'a3', HOME, 7, 1);
  company.captains[1].waitUntilS = 20; // c2 is due to look 20 s after c1
  claimJob(company.claims, 'home/0/0'); // the player took the better card before either looked
  const cards = [card(0, HOME, FOSSLI, { pay: 900 }), card(1, HOME, SEAL, { pay: 300 })];
  let known = false;
  const world = worldWith({}, {
    board: dock => (!known ? null : dock.id === 'home' ? cards.filter(c => company.claims.ids.indexOf(c.id) < 0) : []),
    over: (id, clockS) => clockS >= 50, // both slots post their next card at 50 s
  });
  assert.deepEqual(advanceCompany(company, 80, world), [], 'the board is not known: nobody acts, not c2 either');
  assert.deepEqual(company.captains.map(c => [c.waitUntilS, c.leg]), [[0, null], [20, null]], 'both still due for their own times');
  assert.deepEqual(company.claims.ids, ['home/0/0'], 'over by now, but c1 still chooses for 0 s: kept for that');
  known = true;
  const out = advanceCompany(company, 10, world);
  assert.deepEqual(out.map(e => [e.captainId, e.kind, e.leg.startS, e.leg.job && e.leg.job.id]), [['c1', 'took', 0, 'home/0/1']],
    'c1 takes what was there for it at 0 s, not the player\'s card; nothing is left for c2 at 20 s');
  assert.equal(company.captains[1].waitUntilS, 20 + CAPTAIN.WAIT_S, 'c2 looked at 20 s and waits');
  assert.deepEqual(company.claims.ids, [], 'no choice can meet those cards any more: forgotten');
});

test('taken back at once: the job goes back on its board, the share of the part flown is the player\'s', () => {
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  advanceCompany(company, 1, worldWith({ home: [card(0, HOME, FOSSLI, { pay: 400 })] }));
  const leg = company.captains[0].leg;
  assert.deepEqual(company.claims.ids, ['home/0/0']);
  const times = legTimes(leg, 'beaver');
  company.clockS = leg.startS + times.loadS + times.departS + times.cruiseS / 2;
  const out = takeBack(company, 'c1', 'beaver', 0);
  assert.equal(out.shareUsd, 50);
  assert.equal(out.job.id, 'home/0/0');
  assert.deepEqual(company.claims.ids, [], 'back on the board');
  assert.equal(company.earnedUsd, 50);
  assert.deepEqual(company.captains, []);
  assert.equal(takeBack(company, 'c1', 'beaver', 0), null);
});

test('the company is kept with the journey and comes back from a save; a captain without its aircraft is dropped', () => {
  const work = createWork();
  assert.deepEqual(work.company, createCompany());
  buy(work.hangar, 'beaver');
  work.hangar.flown = 'a1';
  assignCaptain(work.company, 'a2', HOME, 7, 0);
  advanceCompany(work.company, 2000, worldWith({ home: [card(0, HOME, FOSSLI)], [FOSSLI.id]: [card(0, FOSSLI, HOME)] }));
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(back.company, work.company);
  assert.deepEqual(restoreWork({ started: true }).company, createCompany(), 'a save from before the company');
  // a save of PLAN row 60 (v 2: legs with no flight of their own): read as it is, the leg under way goes on by the timer
  assert.equal(work.company.v, 3);
  const flying = createCompany();
  assignCaptain(flying, 'a2', HOME, 7, 0);
  advanceCompany(flying, 100, worldWith({ home: [card(0, HOME, FOSSLI)] }));
  const v2 = JSON.parse(JSON.stringify(flying));
  v2.v = 2;
  delete v2.captains[0].leg.flight;
  delete v2.captains[0].leg.tourS;
  assert.deepEqual(restoreCompany(v2, work.hangar), flying, 'the same company, now v 3');
  const saved = JSON.parse(JSON.stringify(work.company));
  const hangar = work.hangar;
  const twin = Object.assign({}, saved.captains[0], { id: 'c2' });
  const flown = Object.assign({}, saved.captains[0], { id: 'c3', aircraftId: 'a1' });
  const stranger = Object.assign({}, saved.captains[0], { id: 'c4', aircraftId: 'a7' });
  const damaged = restoreCompany(Object.assign({}, saved, { earnedUsd: -4, jobs: 'x', captains: saved.captains.concat([twin, flown, stranger, null]) }), hangar);
  assert.equal(damaged.earnedUsd, 0);
  assert.equal(damaged.jobs, 0);
  assert.deepEqual(damaged.captains.map(c => c.id), ['c1'], 'no aircraft twice, none flown, none not owned');
});

test('an old save: each pilot\'s Beaver joins the fleet with its registration, the pilot a captain; refunds less the Beaver', () => {
  const pilot = (name, registration) => ({ id: 'p', name, registration, route: { a: HOME, b: FOSSLI }, dir: 0, runStartS: 0 });
  const old = { v: 1, clockS: 500, earnedUsd: 2400, runs: 6, pilots: [pilot('Erik', 'C-GFLA'), pilot('Ingrid', 'C-GFLB'), pilot('Lars', 'C-GFLC')] };
  const hangar = createHangar();
  const { company, refundUsd } = convertOldCompany(old, hangar);
  assert.equal(refundUsd, 8000 + 14000 + 21000);
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLA', 'C-GFLB', 'C-GFLC']);
  assert.deepEqual(company.captains.map(c => [c.id, c.name, c.aircraftId]), [['c1', 'Erik', 'a2'], ['c2', 'Ingrid', 'a3'], ['c3', 'Lars', 'a4']]);
  assert.equal(company.clockS, 500);
  assert.equal(company.earnedUsd, 2400);
  assert.equal(company.notice, 'Coast Air has changed: your pilots\' Beavers C-GFLA, C-GFLB and C-GFLC are now yours, flown by captains '
    + 'Erik, Ingrid and Lars. You keep 25 % of the pay of each job. Refunded: $43,000.');
  placeAtHome(company, HOME);
  assert.deepEqual(company.captains.map(c => c.dock.id), ['home', 'home', 'home']);

  // a fleet of three already: room for two more; the third pilot leaves and is refunded in full
  const full = hangarWith('seaeagle', 'beaver');
  const over = convertOldCompany(old, full);
  assert.equal(full.fleet.length, 5);
  assert.equal(over.company.captains.length, 2);
  assert.equal(over.refundUsd, 8000 + 14000 + 25000);
  assert.match(over.company.notice, /The hangar holds 5 aircraft, so Lars left\. Refunded: \$47,000\.$/);
  assert.equal(convertOldCompany({ v: 1, pilots: [] }, createHangar()).company.notice, null, 'no pilots: nothing to say');
});

/* ---- the aircraft in the world ---- */

/** A captain on a job leg from home to Fossli, begun at 0. */
function onLeg() {
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  advanceCompany(company, 0.01, worldWith({ home: [card(0, HOME, FOSSLI)] }));
  company.clockS = 0;
  company.captains[0].leg.startS = 0;
  return company.captains[0];
}

test('sight: arrived when moored at the end of this leg, flying while on it, nothing for a wreck or an old leg', () => {
  const captain = onLeg();
  const visual = { id: 4, run: 1, fromId: HOME.id, toId: FOSSLI.id };
  assert.equal(sightOf(visual, { kind: 'ferry', phase: 'cruise' }, captain), 'flying');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'final' }, captain), 'flying');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'moored' }, captain), 'arrived');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'moored', crashed: true }, captain), null);
  assert.equal(sightOf(Object.assign({}, visual, { run: 0 }), { kind: 'arrive', phase: 'moored' }, captain), null);
  assert.equal(sightOf(visual, { kind: 'pass', phase: 'climb' }, captain), null, 'gone round');
  const unloading = onLeg();
  unloading.leg.deliveredS = 400;
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'moored' }, unloading), null, 'delivered: moored there, it says no more');
});

test('where an aircraft is put: moored while loading, where its flight\'s track is from then on; moored idle; never from a guess', () => {
  const captain = onLeg();
  const times = legTimes(captain.leg, 'beaver');
  // the flight's track: north along the line from home to Fossli Landing, 10 m each second
  const trackAt = tS => ({ x: 0, z: -10 * tS, y: 0, headingDeg: 0 });
  const now = s => captainNow(captain, 'beaver', s, trackAt);
  const near = { x: 300, z: -200 };
  assert.deepEqual(wantedStart(now(10), near, VISUAL), { kind: 'moored', waitS: CAPTAIN.LOAD_S - 10 });
  assert.deepEqual(wantedStart(now(CAPTAIN.LOAD_S + 10), near, VISUAL), { kind: 'track', tS: 10 }, 'taxiing out: from where it is');
  assert.deepEqual(wantedStart(now(CAPTAIN.LOAD_S + 85), near, VISUAL), { kind: 'track', tS: 85 }, 'the traffic says if it can be put there');
  assert.equal(wantedStart(now(10), { x: 9000, z: 0 }, VISUAL), null, 'too far');
  const cruise = now(times.loadS + times.departS + times.cruiseS / 2);
  assert.deepEqual(wantedStart(cruise, { x: 2500, z: cruise.z }, VISUAL), { kind: 'track', tS: cruise.trackS });
  assert.equal(cruise.z, -10 * cruise.trackS, 'the place is the track\'s');
  assert.equal(wantedStart(cruise, { x: 2500, z: cruise.z + VISUAL.SHOW_M }, VISUAL), null, 'too far from where it really is');
  assert.equal(wantedStart(captainNow(captain, 'beaver', cruise.runS), { x: 2500, z: cruise.z }, VISUAL), null, 'no track: never from a guess');
  const fossli = { x: 0, z: -6200 };
  const final = now(times.flightS - 60);
  assert.deepEqual(wantedStart(final, { x: 0, z: final.z - 500 }, VISUAL), { kind: 'track', tS: final.trackS });
  assert.equal(wantedStart(now(times.flightS + 5), fossli, VISUAL), null, 'due: nothing to show');
  const idle = captainNow(Object.assign({}, captain, { leg: null }), 'beaver', 0);
  assert.deepEqual(wantedStart(idle, near, VISUAL), { kind: 'parked', dockId: HOME.id }, 'waiting at a dock: moored off it');
  assert.equal(wantedStart(idle, { x: 9000, z: 0 }, VISUAL), null, 'too far');
  const unloading = captainNow(Object.assign({}, captain, { leg: Object.assign({}, captain.leg, { deliveredS: times.flightS }) }), 'beaver', times.flightS + 5);
  assert.equal(unloading.phase, 'unload');
  assert.deepEqual(wantedStart(unloading, fossli, VISUAL), { kind: 'parked', dockId: FOSSLI.id }, 'unloading at the leg\'s dock');
  const clear = VISUAL.MOORED_CLEAR_M;
  assert.equal(placeAllowed({ x: 0, z: 0, onWater: true }, { x: clear - 5, z: 0 }, VISUAL), false, 'not on the player');
  assert.equal(placeAllowed({ x: 0, z: 0, onWater: true }, { x: clear + 5, z: 0 }, VISUAL), true, 'beside the player');
  // every company aircraft at a dock moors at the same spot: a second one is not put into the first
  const apart = VISUAL.MOORED_APART_M;
  const spot = { x: 0, z: 0, onWater: true };
  assert.equal(placeFree(spot, [], VISUAL), true);
  assert.equal(placeFree(spot, [{ x: apart - 5, z: 0, onWater: true }], VISUAL), false, 'another lies there');
  assert.equal(placeFree(spot, [{ x: apart + 5, z: 0, onWater: true }], VISUAL), true, 'far enough');
  assert.equal(placeFree(spot, [{ x: 0, z: 0, onWater: false }], VISUAL), true, 'one flying over is not in the way');
  assert.equal(placeFree({ x: 0, z: 0, onWater: false }, [{ x: 0, z: 0, onWater: true }], VISUAL), true, 'in the air: free');
  assert.ok(apart >= 2 * 11 + 10, 'two Sea Eagles reach 11 m from their centres');
  assert.equal(shouldHide({ distanceM: VISUAL.HIDE_M + 1 }, VISUAL), true);
  assert.equal(shouldHide({ distanceM: VISUAL.SHOW_M + 1 }, VISUAL), false, 'between show and hide it stays');
  assert.equal(shouldHide({ distanceM: VISUAL.HIDE_M + 1 }, VISUAL, true), false, 'far, but its leg is near: it stays');
});

test('in a wind the aircraft flies a ferry planned into it: moored before the run, along the cruise, early on the final', () => {
  const flight = { s: 600, rollS: 70, airS: 95, finalS: 380, waterS: 450 };
  assert.deepEqual(windStart({ kind: 'moored', waitS: 12 }, flight, VISUAL), { kind: 'moored', waitS: 12 });
  assert.deepEqual(windStart({ kind: 'moored', waitS: -8 }, flight, VISUAL), { kind: 'moored', waitS: 0 }, 'it left the mooring: at once');
  assert.deepEqual(windStart({ kind: 'track', tS: 40 }, flight, VISUAL), { kind: 'moored', waitS: 0 }, 'taxiing out: from the mooring');
  assert.equal(windStart({ kind: 'track', tS: 80 }, flight, VISUAL), null, 'not in the take-off run');
  assert.deepEqual(windStart({ kind: 'track', tS: 95 }, flight, VISUAL), { kind: 'air', fraction: 0 });
  assert.deepEqual(windStart({ kind: 'track', tS: 237.5 }, flight, VISUAL), { kind: 'air', fraction: 0.5 }, 'half the cruise');
  assert.deepEqual(windStart({ kind: 'track', tS: 380 + 0.2 * 220 }, flight, VISUAL), { kind: 'final' }, 'early in the arrival');
  assert.equal(windStart({ kind: 'track', tS: 380 + 0.4 * 220 }, flight, VISUAL), null, 'too late to show the landing');
  assert.ok(VISUAL.CALM_MS > 0 && VISUAL.CALM_MS < 1, 'any wind the player would notice');
});

test('an aircraft in the world flies the next leg from its mooring, and goes round to the same dock', () => {
  const captain = onLeg();
  const visual = { id: 4, run: 1, fromId: HOME.id, toId: FOSSLI.id };
  const moored = { kind: 'arrive', phase: 'moored', x: 0, z: -6000 };
  assert.equal(nextFlightFor(visual, moored, captain, captainNow(captain, 'beaver', 10)), null, 'the leg it flies is not done');
  // delivered at Fossli, unloaded, and the next job taken there
  const world = worldWith({ [FOSSLI.id]: [card(0, FOSSLI, SEAL)] });
  const company = { v: 2, clockS: 0, earnedUsd: 0, jobs: 0, captains: [captain], claims: { ids: [] } };
  advanceCompany(company, 500, Object.assign({}, world, { sightOf: () => 'arrived' }));
  assert.equal(captainNow(captain, 'beaver', company.clockS).phase, 'unload');
  assert.equal(nextFlightFor(visual, moored, captain, captainNow(captain, 'beaver', company.clockS)), null, 'unloading');
  advanceCompany(company, CAPTAIN.UNLOAD_S + 20, world);
  const next = nextFlightFor(visual, moored, captain, captainNow(captain, 'beaver', company.clockS));
  assert.deepEqual(next, { start: { kind: 'moored', waitS: CAPTAIN.LOAD_S - 20 }, run: 2, fromId: FOSSLI.id, toId: SEAL.id });
  // found moored there once the leg's flight has left the mooring: it starts that much into the flight, at once
  const late = captainNow(captain, 'beaver', company.clockS + 25);
  assert.deepEqual(nextFlightFor(visual, moored, captain, late).start, { kind: 'moored', waitS: -15 });
  const pass = { kind: 'pass', phase: 'cruise', x: 50, z: 900, headingDeg: 270, heightM: 180 };
  const round = nextFlightFor({ id: 4, run: 2, fromId: FOSSLI.id, toId: SEAL.id }, pass, captain, captainNow(captain, 'beaver', company.clockS));
  assert.deepEqual(round, { start: { kind: 'air', x: 50, z: 900, headingDeg: 270, heightM: 180 }, run: 2, fromId: FOSSLI.id, toId: SEAL.id });
  assert.equal(nextFlightFor(visual, Object.assign({ crashed: true }, moored), captain, captainNow(captain, 'beaver', company.clockS)), null);
  // shown moored off Fossli while it unloaded (parked: a ferry plan that waits): it flies the next leg as well
  const parked = { id: 5, run: 1, fromId: FOSSLI.id, toId: FOSSLI.id, parked: true };
  const waiting = { kind: 'ferry', phase: 'moored', x: 0, z: -6000 };
  assert.deepEqual(nextFlightFor(parked, waiting, captain, captainNow(captain, 'beaver', company.clockS)), next);
  assert.equal(nextFlightFor(Object.assign({}, parked, { parked: false }), waiting, captain, captainNow(captain, 'beaver', company.clockS)), null,
    'a ferry moored while loading for its own leg is not given another');
  assert.equal(sightOf(Object.assign({}, parked, { run: 2 }), { kind: 'ferry', phase: 'moored' }, captain), null, 'parked: says nothing of the leg');
});

/* ---- the Company view ---- */

function viewFacts(hangar, company, over) {
  return Object.assign({
    clockS: company.clockS,
    free: freeAircraft(hangar, company.captains.map(c => c.aircraftId)),
    aircraftOf: id => hangar.fleet.find(a => a.id === id) || null,
    shown: new Set(),
    notice: null,
  }, over);
}

test('the Company view with no captain: the intro, and the assign card with the free aircraft or why there are none', () => {
  const alone = createHangar();
  const none = companyModel(createCompany(), viewFacts(alone, createCompany()));
  assert.equal(none.heading, 'Coast Air');
  assert.match(none.intro, /You keep 25 % of their pay/);
  assert.match(none.intro, /never while the game is closed, paused or in a menu/);
  assert.deepEqual(none.captains, []);
  assert.deepEqual(none.assign, { title: 'Assign a captain · 0 of 3', rows: [], note: 'No free aircraft. Buy one in the Hangar.', canAssign: false });
  const hangar = hangarWith('seaeagle');
  const one = companyModel(createCompany(), viewFacts(hangar, createCompany()));
  assert.deepEqual(one.assign.rows, [{ id: 'a2', label: 'Sea Eagle C-GFLA' }]);
  assert.equal(one.assign.note, null);
  assert.equal(one.assign.canAssign, true);
});

test('the Company view with captains: what each is doing, the job\'s pay and the share, the total; three is full', () => {
  const hangar = hangarWith('beaver', 'seaeagle', 'beaver');
  const company = createCompany();
  assignCaptain(company, 'a2', HOME, 7, 0);
  assignCaptain(company, 'a3', HOME, 7, 1);
  const boards = { home: [card(0, HOME, FOSSLI, { pay: 216, goods: '4 anglers', seats: 4, kg: 340 }), card(1, HOME, SEAL, { pay: 200 })] };
  const world = worldWith(boards, {
    board: dock => (boards[dock.id] || []).filter(c => company.claims.ids.indexOf(c.id) < 0),
    typeOf: c => hangar.fleet.find(a => a.id === c.aircraftId).type,
  });
  advanceCompany(company, 10, world);
  const [first, second] = company.captains;
  const model = companyModel(company, viewFacts(hangar, company, { shown: new Set(['c2']) }));
  assert.equal(model.heading, 'Coast Air · 2 captains · your share $0');
  assert.equal(model.intro, null);
  assert.deepEqual(model.captains[0], {
    id: 'c1', name: first.name, aircraft: 'Beaver C-GFLA', status: 'Loading 4 anglers at Home dock for Fossli Landing',
    pay: 'Job $216 · your 25 % $54', total: 'Your share so far $0 · 0 jobs',
  });
  assert.equal(model.captains[1].aircraft, 'Sea Eagle C-GFLB');
  assert.equal(model.captains[1].status, 'Loading 3 anglers at Home dock for Seal Harbour · in sight');
  assert.deepEqual(model.assign.rows, [{ id: 'a4', label: 'Beaver C-GFLC' }]);
  // in the cruise
  const times = legTimes(second.leg, 'seaeagle');
  const flying = captainNow(second, 'seaeagle', second.leg.startS + times.loadS + times.departS + 10);
  assert.match(statusText(flying), /^Flying to Seal Harbour · \d+ min$/);
  assert.equal(payText(null), null);
  assignCaptain(company, 'a4', HOME, 7, 2);
  const full = companyModel(company, viewFacts(hangar, company));
  assert.deepEqual(full.assign.rows, []);
  assert.equal(full.assign.note, 'Three captains fly for Coast Air. Take an aircraft back to assign another.');
  assert.equal(full.assign.canAssign, false);
  assert.equal(companyModel(company, viewFacts(hangar, company, { notice: 'Coast Air has changed.' })).notice, 'Coast Air has changed.');
});

test('the notes: a delivery with the player\'s share, an aircraft taken back, a ferry flown empty', () => {
  assert.equal(deliveredText({ name: 'Erik', job: { kind: 'passengers', goods: '4 anglers', kg: 340 }, to: FOSSLI, shareUsd: 54 }),
    'Coast Air: Erik delivered 4 anglers to Fossli Landing · your share +$54');
  assert.equal(deliveredText({ name: 'Erik', job: { kind: 'supply', goods: 'Timber', kg: 220 }, to: SEAL, shareUsd: 30 }),
    'Coast Air: Erik delivered Timber, 220 kg to Seal Harbour · your share +$30');
  assert.equal(takenBackText('Erik', { type: 'beaver', registration: 'C-GFLA' }, 0), 'Erik hands back Beaver C-GFLA');
  assert.equal(takenBackText('Erik', { type: 'beaver', registration: 'C-GFLA' }, 27), 'Erik hands back Beaver C-GFLA · your share of the part flown +$27');
  const ferry = step => statusText({ phase: 'x', step, kind: 'ferry', from: HOME, to: SEAL, leftS: 200 });
  assert.equal(ferry('taxi-out'), 'Taxiing out empty at Home dock for Seal Harbour, where there is work');
  assert.equal(ferry('takeoff'), 'Taking off empty for Seal Harbour, where there is work');
  assert.equal(ferry('cruise'), 'Flying empty to Seal Harbour for work · 4 min');
  assert.equal(ferry('final'), 'Landing at Seal Harbour');
  assert.equal(ferry('taxi-in'), 'Taxiing to the mooring at Seal Harbour');
  const job = step => statusText({ phase: 'x', step, kind: 'job', job: { kind: 'supply', goods: 'Timber', kg: 220 }, from: HOME, to: SEAL, leftS: 200 });
  assert.equal(job('load'), 'Loading Timber, 220 kg at Home dock for Seal Harbour');
  assert.equal(job('taxi-out'), 'Taxiing out at Home dock for Seal Harbour');
  assert.equal(job('takeoff'), 'Taking off from Home dock for Seal Harbour');
  assert.equal(job('cruise'), 'Flying to Seal Harbour · 4 min');
  assert.equal(job('final'), 'Landing at Seal Harbour');
  assert.equal(job('taxi-in'), 'Taxiing to the mooring at Seal Harbour');
  assert.equal(job('due'), 'Taxiing to the mooring at Seal Harbour');
  assert.equal(job('unload'), 'Unloading at Seal Harbour');
  assert.equal(statusText({ phase: 'idle', step: 'idle', from: HOME }), 'Waiting for work at Home dock');
});
