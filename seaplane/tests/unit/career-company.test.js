// Coast Air (PLAN row 55, ARCHITECTURE 4.18.4): the company's runs on played time (company-model.js), what its
// aircraft in the world tell the runs (company-visual-model.js) and the Company view (company-menu-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIRE_USD, HOLD_MAX_S, RUN, VISUAL } from '../../js/features/career/company-config.js';
import {
  advanceCompany, changeRoute, companyRegistration, createCompany, hireBlock, hirePilot, hirePriceUsd, nextPilotName,
  pilotRegistrations, alongPath, pilotNow, ratePerHourUsd, restoreCompany, routeEarnings, routeKm, runKm, runPayUsd, runTimes, validRoute,
} from '../../js/features/career/company-model.js';
import {
  nextFlightFor, placeAllowed, shouldHide, sightOf, wantedStart,
} from '../../js/features/career/company-visual-model.js';
import {
  checkingText, companyModel, defaultDraft, draftRoute, estimateText, routeEnds, routeText,
} from '../../js/features/career/company-menu-model.js';
import { createWork, restoreWork } from '../../js/features/career/work-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
const FOSSLI = { id: '6,-2', name: 'Fossli Landing', x: 0, z: -6000 };
const HERON = { id: '2,3', name: 'Heron Arm', x: 3000, z: 0 };
const FAR = { id: '40,40', name: 'Far Cove', x: 30000, z: 0 };
const ROUTE = { a: HOME, b: FOSSLI };
const OPTIONS = { seed: 7, playerRegistration: 'C-GFLT' };

function hired(route = ROUTE) {
  const company = createCompany();
  hirePilot(company, route, OPTIONS);
  return company;
}

test('a run takes its dock, take-off, cruise and landing time, and pays about the same per hour on any route', () => {
  const times = runTimes(6);
  assert.equal(times.dockS, RUN.DOCK_S);
  assert.ok(Math.abs(times.cruiseS - 6000 / (95 * 0.5144)) < 1e-9);
  assert.equal(times.totalS, RUN.DOCK_S + RUN.DEPART_S + RUN.ARRIVE_S + times.cruiseS);
  assert.equal(runPayUsd(6, 1), 428);
  assert.equal(runPayUsd(6, 1.3), Math.round(428 * 1.3), 'Easy pays more, as it does the player');
  const rates = [1, 3, 6, 12, 25].map(km => ratePerHourUsd(km, 1));
  for (const rate of rates) assert.ok(rate > 2900 && rate < 3300, 'about $3,100 an hour: ' + rate);
});

test('hiring: three pilots at rising prices, each needing a dock, a route and the money', () => {
  const company = createCompany();
  const facts = { moneyUsd: 50000, atDock: true };
  assert.equal(hirePriceUsd(company), HIRE_USD[0]);
  assert.equal(hireBlock(company, ROUTE, Object.assign({}, facts, { atDock: false })), 'away');
  assert.equal(hireBlock(company, { a: HOME, b: HOME }, facts), 'route', 'one dock is not a route');
  assert.equal(hireBlock(company, { a: HOME, b: FAR }, facts), 'route', 'too far apart');
  assert.equal(hireBlock(company, { a: HOME, b: { id: 'x', name: 'X', x: 400, z: 0 } }, facts), 'route', 'too close');
  assert.equal(hireBlock(company, ROUTE, { moneyUsd: 11999, atDock: true }), 'money');
  assert.equal(hireBlock(company, ROUTE, facts), null);
  for (const price of HIRE_USD) {
    assert.equal(hirePriceUsd(company), price);
    hirePilot(company, ROUTE, OPTIONS);
  }
  assert.equal(hirePriceUsd(company), null);
  assert.equal(hireBlock(company, ROUTE, facts), 'full');
  assert.deepEqual(company.pilots.map(p => p.id), ['p1', 'p2', 'p3']);
  assert.equal(new Set(company.pilots.map(p => p.name)).size, 3, 'three different names');
  assert.deepEqual(company.pilots.map(p => p.registration), ['C-GFLA', 'C-GFLB', 'C-GFLC']);
});

test('names follow the journey seed; registrations are the player\'s family and never theirs', () => {
  const company = createCompany();
  assert.equal(nextPilotName(company, 7), nextPilotName(createCompany(), 7), 'the same seed, the same name');
  const names = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => nextPilotName(company, seed)));
  assert.ok(names.size > 1, 'seeds differ, names differ');
  assert.equal(companyRegistration('C-GFLA', []), 'C-GFLB', 'never the player\'s own');
  assert.equal(companyRegistration('C-FXYZ', ['C-FXYA']), 'C-FXYB');
  assert.equal(companyRegistration(null, []), 'C-GFLA');
  // the hangar's fleet carries registrations of the same family: a pilot's aircraft takes none of them
  const withFleet = createCompany();
  hirePilot(withFleet, ROUTE, Object.assign({}, OPTIONS, { taken: ['C-GFLT', 'C-GFLA', 'C-GFLB'] }));
  hirePilot(withFleet, ROUTE, Object.assign({}, OPTIONS, { taken: ['C-GFLT', 'C-GFLA', 'C-GFLB'] }));
  assert.deepEqual(pilotRegistrations(withFleet), ['C-GFLC', 'C-GFLD']);
});

test('played time: the run goes dock, depart, cruise, arrive; it is paid on arrival and the pilot turns round', () => {
  const company = hired();
  const pilot = company.pilots[0];
  const times = runTimes(routeKm(ROUTE));
  assert.equal(pilotNow(pilot, 0).phase, 'dock');
  assert.equal(pilotNow(pilot, RUN.DOCK_S + 1).phase, 'depart');
  const mid = pilotNow(pilot, RUN.DOCK_S + RUN.DEPART_S + times.cruiseS / 2);
  assert.equal(mid.phase, 'cruise');
  assert.ok(Math.abs(mid.z + 3000) < 1e-6 && mid.x === 0, 'half way along the line');
  assert.equal(mid.headingDeg, 0, 'north, toward Fossli');
  assert.equal(pilotNow(pilot, times.totalS - 1).phase, 'arrive');

  assert.deepEqual(advanceCompany(company, times.totalS - 0.5, 1), []);
  const out = advanceCompany(company, 1, 1);
  assert.equal(out.length, 1);
  assert.equal(out[0].to.name, 'Fossli Landing');
  assert.equal(out[0].usd, runPayUsd(6, 1));
  assert.equal(company.earnedUsd, out[0].usd);
  assert.equal(pilot.dir, 1);
  assert.equal(pilot.runStartS, times.totalS, 'the next run starts when this one was due');
  assert.equal(pilotNow(pilot, company.clockS).from.id, FOSSLI.id);
  assert.deepEqual(advanceCompany(company, 0, 1), [], 'no time, nothing');
  assert.deepEqual(advanceCompany(company, -5, 1), []);
});

test('Turbo: a big step pays every run in it, with no cap and nothing lost between runs', () => {
  const stepped = hired();
  const leapt = hired();
  const totalS = runTimes(routeKm(ROUTE)).totalS;
  for (let i = 0; i < 10 * totalS * 4; i++) advanceCompany(stepped, 0.25, 1);
  const out = advanceCompany(leapt, 10 * totalS + 0.01, 1);
  assert.equal(out.length, 10);
  assert.equal(stepped.runs, 10);
  assert.equal(leapt.earnedUsd, stepped.earnedUsd);
  assert.deepEqual(out.map(d => d.to.id), [FOSSLI, HOME, FOSSLI, HOME, FOSSLI, HOME, FOSSLI, HOME, FOSSLI, HOME].map(d => d.id));
});

test('an aircraft in sight: paid when it moors, waited for while flying, but never past the hold', () => {
  const totalS = runTimes(routeKm(ROUTE)).totalS;
  const early = hired();
  assert.equal(advanceCompany(early, 300, 1, () => 'arrived').length, 1, 'moored early: paid now');
  assert.equal(early.pilots[0].runStartS, 300, 'and the next run starts now');

  const late = hired();
  assert.deepEqual(advanceCompany(late, totalS + 10, 1, () => 'flying'), [], 'held while flying in');
  assert.equal(advanceCompany(late, 20, 1, () => 'arrived').length, 1);
  assert.equal(late.pilots[0].runStartS, totalS + 30);

  const stuck = hired();
  assert.deepEqual(advanceCompany(stuck, totalS + HOLD_MAX_S - 1, 1, () => 'flying'), []);
  assert.equal(advanceCompany(stuck, 2, 1, () => 'flying').length, 1, 'the hold runs out');
});

test('a new route restarts the run at its first dock, unpaid', () => {
  const company = hired();
  advanceCompany(company, 200, 1);
  assert.equal(changeRoute(company, 'p9', ROUTE), 'unknown');
  assert.equal(changeRoute(company, 'p1', { a: HOME, b: FAR }), 'route');
  assert.equal(changeRoute(company, 'p1', ROUTE), 'same');
  assert.equal(changeRoute(company, 'p1', { a: HERON, b: FOSSLI }), null);
  const pilot = company.pilots[0];
  assert.equal(pilot.route.a.id, HERON.id);
  assert.equal(pilot.dir, 0);
  assert.equal(pilot.runStartS, 200);
  assert.equal(company.earnedUsd, 0);
});

test('the company is kept with the journey and comes back from a save, damaged parts dropped', () => {
  const work = createWork();
  assert.deepEqual(work.company, createCompany());
  hirePilot(work.company, ROUTE, OPTIONS);
  advanceCompany(work.company, 2000, 1);
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(back.company, work.company);
  assert.deepEqual(restoreWork({ started: true }).company, createCompany(), 'a save from before the company');
  const damaged = restoreCompany({
    clockS: 100, earnedUsd: -4, runs: 'x',
    pilots: [
      { id: 'p1', name: 'Erik', route: ROUTE, runStartS: 900, dir: 1 },
      { id: 'p1', name: 'Twin', route: ROUTE },
      { id: 'p2', name: 'Lost', route: { a: HOME, b: HOME } },
      null, 'p3', { id: 'p4', name: 'A', route: ROUTE }, { id: 'p5', name: 'B', route: ROUTE }, { id: 'p6', name: 'C', route: ROUTE },
    ],
  });
  assert.equal(damaged.earnedUsd, 0);
  assert.equal(damaged.runs, 0);
  assert.deepEqual(damaged.pilots.map(p => p.id), ['p1', 'p4', 'p5'], 'no twins, no bad routes, at most three');
  assert.equal(damaged.pilots[0].runStartS, 100, 'a run never starts after the clock');
  assert.equal(damaged.pilots[0].dir, 1);
  assert.equal(validRoute({ a: HOME, b: { id: 'b', x: NaN, z: 0 } }), null);
});

/* ---- the aircraft in the world ---- */

test('sight: arrived when moored at the end of this run, flying while on it, nothing for a wreck or an old run', () => {
  const pilot = hired().pilots[0];
  const visual = { id: 4, run: 0, fromId: HOME.id, toId: FOSSLI.id };
  assert.equal(sightOf(visual, { kind: 'ferry', phase: 'cruise' }, pilot), 'flying');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'final' }, pilot), 'flying');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'moored' }, pilot), 'arrived');
  assert.equal(sightOf(visual, { kind: 'arrive', phase: 'moored', crashed: true }, pilot), null);
  assert.equal(sightOf(Object.assign({}, visual, { run: 1 }), { kind: 'arrive', phase: 'moored' }, pilot), null);
  assert.equal(sightOf(null, null, pilot), null);
  assert.equal(sightOf(visual, { kind: 'pass', phase: 'climb' }, pilot), null, 'gone round');
});

test('a route flown the long way round: its runs take the way flown each way, the pay stays berth to berth', () => {
  const route = validRoute({ a: HOME, b: FOSSLI, wayKm: [9, 7.5] });
  assert.deepEqual(route.wayKm, [9, 7.5]);
  assert.equal(validRoute({ a: HOME, b: FOSSLI, wayKm: [9, -1] }).wayKm, undefined, 'a bad way is dropped, the route kept');
  assert.equal(runKm(route, 0), 9);
  assert.equal(runKm(route, 1), 7.5);
  assert.equal(runKm(ROUTE, 1), 6, 'an older save: berth to berth');
  const company = hired(route);
  const pilot = company.pilots[0];
  assert.deepEqual(pilot.route.wayKm, [9, 7.5]);
  assert.equal(pilotNow(pilot, 0).times.cruiseS, runTimes(9).cruiseS);
  const runs = advanceCompany(company, runTimes(9).totalS + 1, 1);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].usd, runPayUsd(6, 1), 'paid berth to berth');
  assert.equal(pilotNow(pilot, company.clockS).times.cruiseS, runTimes(7.5).cruiseS, 'the way back');
  const earn = routeEarnings(route, 1);
  assert.equal(earn.payUsd, 428);
  assert.equal(earn.totalS, (runTimes(9).totalS + runTimes(7.5).totalS) / 2);
});

test('in the cruise the run puts its aircraft along the way flown', () => {
  const path = [{ x: 0, z: -500 }, { x: 2000, z: -500 }, { x: 2000, z: -5500 }];
  assert.deepEqual(alongPath(path, 0), { x: 0, z: -500, headingDeg: 90 });
  const mid = alongPath(path, 0.5);
  assert.ok(Math.abs(mid.x - 2000) < 1e-9 && Math.abs(mid.z - (-2000)) < 1e-9);
  assert.ok(Math.abs(mid.headingDeg) < 1e-9, 'north (-z)');
  assert.deepEqual(alongPath(path, 2), { x: 2000, z: -5500, headingDeg: 0 });
  const pilot = hired().pilots[0];
  const cruise = pilotNow(pilot, RUN.DOCK_S + RUN.DEPART_S + runTimes(6).cruiseS / 2, path);
  assert.ok(Math.abs(cruise.x - 2000) < 1e-6 && Math.abs(cruise.z + 2000) < 1e-6);
  const straight = pilotNow(pilot, RUN.DOCK_S + RUN.DEPART_S + runTimes(6).cruiseS / 2);
  assert.ok(Math.abs(straight.x) < 1e-9 && Math.abs(straight.z + 3000) < 1e-9, 'no way known: the straight line');
  assert.equal(pilotNow(pilot, 10, path).x, HOME.x, 'moored at the dock, not on the way');
});

test('where an aircraft is put: moored while loading, in the cruise away from the player, early on the final', () => {
  const pilot = hired().pilots[0];
  const times = runTimes(routeKm(ROUTE));
  const near = { x: 300, z: -200 };
  assert.deepEqual(wantedStart(pilotNow(pilot, 30), near, VISUAL, RUN), { kind: 'moored', waitS: RUN.DOCK_S - 30 });
  assert.deepEqual(wantedStart(pilotNow(pilot, RUN.DOCK_S + 10), near, VISUAL, RUN), { kind: 'moored', waitS: 0 });
  assert.equal(wantedStart(pilotNow(pilot, RUN.DOCK_S + RUN.DEPART_S - 5), near, VISUAL, RUN), null, 'too late to show the take-off');
  assert.equal(wantedStart(pilotNow(pilot, 30), { x: 9000, z: 0 }, VISUAL, RUN), null, 'too far');
  const cruise = pilotNow(pilot, RUN.DOCK_S + RUN.DEPART_S + times.cruiseS / 2);
  assert.deepEqual(wantedStart(cruise, { x: 2500, z: -3000 }, VISUAL, RUN), { kind: 'air', fraction: cruise.fraction });
  assert.equal(wantedStart(cruise, { x: 500, z: -3000 }, VISUAL, RUN), null, 'never out of nothing close by');
  const fossli = { x: 0, z: -6200 };
  assert.deepEqual(wantedStart(pilotNow(pilot, times.totalS - RUN.ARRIVE_S + 5), fossli, VISUAL, RUN), { kind: 'final' });
  assert.equal(wantedStart(pilotNow(pilot, times.totalS - 20), fossli, VISUAL, RUN), null);
  assert.equal(wantedStart(pilotNow(pilot, times.totalS + 5), fossli, VISUAL, RUN), null, 'due: nothing to show');

  const clear = VISUAL.MOORED_CLEAR_M;
  assert.equal(placeAllowed({ x: 0, z: 0, onWater: true }, { x: clear - 5, z: 0 }, VISUAL), false, 'not on the player');
  assert.equal(placeAllowed({ x: 0, z: 0, onWater: true }, { x: clear + 5, z: 0 }, VISUAL), true, 'beside the player');
  assert.equal(placeAllowed({ x: 0, z: 0, onWater: false }, { x: 200, z: 0 }, VISUAL), false);
  assert.equal(shouldHide({ distanceM: VISUAL.HIDE_M + 1 }, VISUAL), true);
  assert.equal(shouldHide({ distanceM: VISUAL.SHOW_M + 1 }, VISUAL), false, 'between show and hide it stays');
});

test('an aircraft in the world flies the next run from its mooring, and goes round to the same dock', () => {
  const company = hired();
  const pilot = company.pilots[0];
  const visual = { id: 4, run: 0, fromId: HOME.id, toId: FOSSLI.id };
  const moored = { kind: 'arrive', phase: 'moored', x: 0, z: -6000 };
  assert.equal(nextFlightFor(visual, moored, pilot, pilotNow(pilot, 10)), null, 'the run it flies is not done');
  advanceCompany(company, 500, 1, () => 'arrived');
  const next = nextFlightFor(visual, moored, pilot, pilotNow(pilot, company.clockS + 20));
  assert.deepEqual(next, { start: { kind: 'moored', waitS: RUN.DOCK_S - 20 }, run: 1, fromId: FOSSLI.id, toId: HOME.id });
  const pass = { kind: 'pass', phase: 'cruise', x: 50, z: 900, headingDeg: 270, heightM: 180 };
  const round = nextFlightFor({ id: 4, run: 1, fromId: FOSSLI.id, toId: HOME.id }, pass, pilot, pilotNow(pilot, company.clockS));
  assert.deepEqual(round, { start: { kind: 'air', x: 50, z: 900, headingDeg: 270, heightM: 180 }, run: 1, fromId: FOSSLI.id, toId: HOME.id });
  assert.equal(nextFlightFor(visual, Object.assign({ crashed: true }, moored), pilot, pilotNow(pilot, company.clockS)), null);
});

/* ---- the Company view ---- */

function viewFacts(over) {
  return Object.assign({
    moneyUsd: 20000, atDock: true, here: HOME, docks: [HOME, FOSSLI, HERON, FAR], payFactor: 1, clockS: 0,
    shown: new Set(), editing: null, drafts: {},
  }, over);
}

test('the picker: routes from where the aircraft is to the nearest dock that fits, too-far docks left out', () => {
  assert.deepEqual(routeEnds(HOME, [HOME, FOSSLI, HERON, FAR]).map(d => d.id), [HERON.id, FOSSLI.id]);
  assert.deepEqual(defaultDraft(HOME, [HOME, FOSSLI, HERON]), { a: HOME.id, b: HERON.id });
  assert.deepEqual(defaultDraft(null, [FOSSLI, HOME]), { a: FOSSLI.id, b: HOME.id });
  assert.deepEqual(defaultDraft(null, []), { a: null, b: null });
  assert.deepEqual(defaultDraft(HOME, [HOME]), { a: HOME.id, b: null });
  assert.equal(draftRoute({ a: HOME.id, b: FOSSLI.id }, [HOME, FOSSLI]).b.id, FOSSLI.id);
  assert.equal(draftRoute({ a: HOME.id, b: 'nowhere' }, [HOME, FOSSLI]), null);
  assert.equal(routeText(ROUTE), 'Home dock ⇄ Fossli Landing · 6.0 km');
  assert.match(estimateText(ROUTE, 1), /^About \$428 a run, one every \d+ min · \$3,\d{3} an hour$/);
});

test('the Company view before hiring: the intro, the hire card with its price and route', () => {
  const model = companyModel(createCompany(), viewFacts());
  assert.equal(model.heading, 'Coast Air');
  assert.ok(model.intro.includes('never while the game is closed, paused or in a menu'));
  assert.equal(model.note, null);
  assert.deepEqual(model.pilots, []);
  assert.equal(model.hire.title, 'Hire pilot 1 of 3');
  assert.equal(model.hire.price, '$12,000');
  assert.equal(model.hire.canHire, true);
  assert.equal(model.hire.picker.toId, HERON.id);
  assert.deepEqual(model.hire.picker.to.map(t => t.label), ['Heron Arm · 3.0 km', 'Fossli Landing · 6.0 km']);

  assert.equal(companyModel(createCompany(), viewFacts({ moneyUsd: 100 })).hire.note, 'Not enough money yet.');
  const away = companyModel(createCompany(), viewFacts({ atDock: false, here: null }));
  assert.equal(away.hire.canHire, false);
  assert.equal(away.hire.note, null, 'the away note says it once, at the top');
  assert.ok(away.note.includes('Taxi up to a dock'));
  const lonely = companyModel(createCompany(), viewFacts({ docks: [HOME] }));
  assert.equal(lonely.hire.canHire, false);
  assert.ok(lonely.hire.picker.estimate.startsWith('Find another dock first'));
  assert.equal(lonely.hire.note, null, 'said once, on the picker\'s line');
});

test('the picker offers only the routes a company aircraft flies in full both ways, as they are worked out', () => {
  const known = new Map([['home>2,3', { km: 4 }], ['2,3>home', null], ['home>6,-2', { km: 8 }], ['6,-2>home', { km: 7 }]]);
  const flight = (a, b) => {
    const there = known.get(a + '>' + b);
    const back = known.get(b + '>' + a);
    if (there === null || back === null) return null;
    if (there === undefined || back === undefined) return undefined;
    return { wayKm: [there.km, back.km] };
  };
  const model = companyModel(createCompany(), viewFacts({ flight }));
  assert.deepEqual(model.hire.picker.to.map(t => t.label), ['Fossli Landing · 6.0 km'], 'Heron Arm cannot be flown back');
  assert.equal(model.hire.picker.toId, FOSSLI.id);
  assert.deepEqual(model.hire.picker.route.wayKm, [8, 7]);
  assert.equal(model.hire.picker.checking, null);
  assert.equal(model.hire.canHire, true);

  known.delete('6,-2>home');
  const checking = companyModel(createCompany(), viewFacts({ flight }));
  assert.deepEqual(checking.hire.picker.to, []);
  assert.equal(checking.hire.picker.estimate, checkingText(1));
  assert.equal(checking.hire.canHire, false);

  known.set('6,-2>home', null);
  const none = companyModel(createCompany(), viewFacts({ flight }));
  assert.equal(none.hire.canHire, false);
  assert.match(none.hire.picker.estimate, /^No dock you have found 1 to 25 km from here can be reached by a full flight/);
  assert.equal(checkingText(3), 'Checking 3 more docks for a way there…');
});

test('the Company view after hiring: a row per pilot with route, status and earnings; the route can be changed', () => {
  const company = hired();
  advanceCompany(company, runTimes(6).totalS + 1, 1);
  const facts = viewFacts({ moneyUsd: 15000, clockS: company.clockS, shown: new Set(['p1']) });
  const model = companyModel(company, facts);
  const name = company.pilots[0].name;
  assert.equal(model.heading, 'Coast Air · 1 pilot · $428 earned');
  assert.equal(model.intro, null);
  assert.equal(model.pilots[0].title, name + ' · C-GFLA');
  assert.equal(model.pilots[0].route, 'Home dock ⇄ Fossli Landing · 6.0 km');
  assert.equal(model.pilots[0].status, 'Loading at Fossli Landing · in sight');
  assert.equal(model.pilots[0].earned, '$428 · 1 run · $428 a run');
  assert.equal(model.pilots[0].picker, undefined);
  assert.equal(model.hire.title, 'Hire pilot 2 of 3');
  assert.equal(model.hire.price, '$18,000');
  assert.equal(model.hire.note, 'Not enough money yet.');

  const editing = companyModel(company, Object.assign(facts, { editing: 'p1' }));
  assert.equal(editing.pilots[0].picker.fromId, HOME.id);
  assert.equal(editing.pilots[0].picker.toId, FOSSLI.id);

  company.pilots.push(Object.assign({}, company.pilots[0], { id: 'p2' }), Object.assign({}, company.pilots[0], { id: 'p3' }));
  const full = companyModel(company, viewFacts({ clockS: company.clockS }));
  assert.equal(full.hire, null);
  assert.ok(full.full.startsWith('Every pilot is hired'));
});
