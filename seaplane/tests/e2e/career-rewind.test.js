// Work mode, "Rewind 30 s" takes the whole journey back (PLAN row 69, ARCHITECTURE 4.18 *A rewind takes the whole
// world back*), in the running game: after a rewind to a moment the money, the job, the claims, the boards and their
// clock, the fleet, Coast Air and the docks found are what they were at that moment, in the game, in the save on disk
// and in what an export to another device sends. A delivery after that moment is not made (played again it is paid
// once); a card taken after it is on its board again (and can be had once); nothing is taken back twice. What stays is
// the price of a rewind: the job is marked (no tip), also when it is taken again. The world's part (the captains'
// aircraft, a wreck, the traffic) is tests/e2e/career-rewind-world.test.js.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { layAlongside, unloadAll } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';
import { nextBoardPostS } from '../../js/features/career/posting-model.js';

const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const TANK_KG = 260;
const BOARD_JOBS = 3;
const CROWBERRY = '-3,-1'; // Crowberry Narrows, 1.9 km west of home

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP, storage: { 'ff.set.fuel': '"real"' } });
  await begin();
});
after(() => game && game.close());

/** The work game flying at the home dock; what happens is kept (again after a reload). */
async function begin() {
  await game.evaluate(listen);
  await game.startTask('career', { seed: 7 });
  await game.advance(SETTLE_S);
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
}

/* ---------- page-side helpers ---------- */

/**
 * Keeps what the game tells, and the company's clock at the end of each frame of flight by the flight's time: a
 * rewind goes back to the start of a frame, which is the end of the one before.
 */
function listen() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  window.told = { events: [], clock: new Map() };
  for (const name of ['job:accepted', 'job:done', 'job:lost', 'career:money', 'cabin:discovered', 'company:delivered']) {
    sim.on(name, payload => window.told.events.push({ name, id: payload.job ? payload.job.id : payload.id, reason: payload.reason, change: payload.change }));
  }
  sim.on('frame', () => {
    if (sim.mode() === 'fly' && !sim.plane.crashed) window.told.clock.set(sim.plane.time, career.company().clockS);
  });
}

/** What the game holds and shows, what is saved, and what an export to another device would send. */
async function report() {
  const sim = window.SeaplaneSim;
  const career = sim.service('career');
  const move = await import('/seaplane/js/features/devicemove/payload-model.js');
  const slip = document.querySelector('.wk-slip');
  const chip = document.querySelector('.wk-chip-v');
  const toast = document.getElementById('toast');
  const text = id => document.getElementById(id).textContent;
  return {
    mode: sim.mode(),
    time: sim.plane.time,
    money: career.money(),
    job: career.job(),
    streak: career.streak(),
    jobsDone: career.jobsDone(),
    lastSlip: career.lastSlip(),
    fleet: career.hangar().fleet.map(a => a.type),
    flown: career.hangar().flown,
    company: career.company(),
    found: career.cabins().map(cabin => cabin.id),
    companyDocks: career.companyDocks().map(dock => dock.id),
    payload: sim.service('aircraft').payload(),
    fuelKg: sim.service('aircraft').fuel().kg,
    action: document.getElementById('b-act').hidden ? null : text('b-act-l'),
    objective: document.getElementById('obj').hidden ? null : text('obj-t') + ' | ' + text('obj-s'),
    chip: chip && chip.isConnected ? chip.textContent : null,
    slip: slip && !slip.hidden ? slip.innerText : null,
    toast: toast.classList.contains('on') ? toast.textContent : null,
    saved: JSON.parse(localStorage.getItem('ff.career')),
    moved: move.collectKeys(key => sim.store.get(key)).career,
    events: window.told.events.map(event => event.name + (event.id ? ' ' + event.id : '')),
    log: sim.service('flightlog').entries(40).map(entry => entry.type + ': ' + entry.title),
  };
}

/** Rewinds; -> what the core tells, with the company's clock as it was at the end of the frame gone back to. */
function rewind(seconds) {
  const info = window.SeaplaneSim.rewind(seconds);
  return info && Object.assign({}, info, { clockThenS: window.told.clock.get(info.toTime) });
}

/** The ids of the cards on a dock's board now. */
async function boardIds(dockId) {
  const board = await window.SeaplaneSim.service('career').board(dockId);
  return board.jobs.map(job => job.id);
}

/** The journey as saved, without what a rewind is said to keep or what only follows the flight. */
function journeyOf(saved) {
  const work = JSON.parse(JSON.stringify(saved.work));
  delete work.where;
  delete work.fuelKg;
  delete work.rewoundIds;
  if (work.job) delete work.job.rewound;
  // the save at hand may be a few seconds older or newer than the moment: the clock, and the fuel an idling engine
  // burnt before the tank was filled at the berth, are tested by themselves
  delete work.company.clockS;
  delete work.fuelDueKg;
  return { sites: saved.sites, work };
}

/* ---------- the tests ---------- */

let cardId;
test('money earned, an aircraft bought and given to a captain, a job taken: a rewind to before them takes all of it back', async () => {
  const start = await game.evaluate(report);
  assert.equal(start.job, null);
  const ids = await game.evaluate(boardIds, 'home');
  assert.equal(ids.length, BOARD_JOBS);
  [cardId] = ids;

  const done = await game.evaluate(async id => {
    const career = window.SeaplaneSim.service('career');
    career.earn(30000, 'test');
    const out = [career.buy('seaeagle'), career.fly('a1'), career.assign('a2')];
    window.SeaplaneSim.debug.advance(1);
    return out.concat([!!career.accept(id)]);
  }, cardId);
  assert.deepEqual(done, [null, null, null, true]);
  await game.advance(3);
  const later = await game.evaluate(report);
  assert.deepEqual([later.fleet, later.company.captains.length, later.job.id], [['beaver', 'seaeagle'], 1, cardId]);
  assert.ok(later.company.claims.ids.includes(cardId));
  assert.ok(later.money > 20000, 'money: ' + later.money);
  assert.ok(later.payload.kg > 0 || later.job.aboard === false, 'the load is aboard, or its passengers come');
  assert.equal(later.saved.work.money, later.money);

  const info = await game.evaluate(rewind, 6);
  assert.ok(info.toTime <= start.time + 1e-9, 'back to before all of it: ' + info.toTime + ' ' + start.time);
  const back = await game.evaluate(report);
  assert.equal(back.mode, 'fly');
  assert.equal(back.money, start.money, 'the money of that moment');
  assert.deepEqual([back.fleet, back.flown], [['beaver'], 'a1'], 'the aircraft bought since is not bought');
  assert.deepEqual(back.company.captains, [], 'no captain');
  assert.equal(back.job, null, 'no job aboard');
  assert.equal(back.payload.kg, 0, 'nothing in the hold');
  assert.deepEqual(back.company.claims.ids, start.company.claims.ids, 'no card is taken');
  assert.equal(back.company.clockS, info.clockThenS, 'the clock the boards post on is that moment\'s, to the last digit');
  assert.ok(back.company.clockS < later.company.clockS - 5);
  assert.deepEqual(await game.evaluate(boardIds, 'home'), ids, 'the card is on its board again');
  // the save on disk and what an export sends are that moment too
  assert.deepEqual(journeyOf(back.saved), journeyOf(start.saved), 'the save is the journey of that moment');
  assert.deepEqual(back.moved, back.saved, 'an export to another device sends the save gone back to');
  assert.equal(back.moved.work.money, start.money);
  // what was told is told: the events happened; the money's goes with a reason of its own
  assert.deepEqual(back.events.slice(-1), ['career:money'], 'the money moved back: told');
  await game.evaluate(() => window.SeaplaneSim.debug.frame(1 / 60));
  assert.match((await game.evaluate(report)).chip, new RegExp('^\\$' + start.money + '$'), 'the chip shows it on the next frame');
  game.assertNoErrors();
});

test('the card can be had once: taken again it is marked as flown with a rewind; a second rewind in a row goes further back', async () => {
  const taken = await game.evaluate(async id => {
    const career = window.SeaplaneSim.service('career');
    const job = career.accept(id);
    return { job: career.job(), again: career.accept(id), claims: career.company().claims.ids, ok: !!job };
  }, cardId);
  assert.equal(taken.ok, true);
  assert.equal(taken.job.id, cardId);
  assert.equal(taken.job.rewound, true, 'a rewind took the job off the aircraft, not its mark: no landing tip');
  assert.equal(taken.again, null, 'not twice');
  assert.deepEqual(taken.claims.filter(id => id === cardId), [cardId], 'claimed once');
  assert.equal((await game.evaluate(boardIds, 'home')).includes(cardId), false, 'off its board');

  // two rewinds one after the other with no frame between: each is the moment it names
  await game.advance(4);
  const flown = await game.evaluate(report);
  const first = await game.evaluate(rewind, 1);
  const mid = await game.evaluate(report);
  assert.equal(mid.job.id, cardId, 'a second back: the job is aboard');
  assert.equal(mid.company.clockS, first.clockThenS);
  const second = await game.evaluate(rewind, 2);
  assert.ok(second.toTime < first.toTime - 1.4, 'further back');
  const back = await game.evaluate(report);
  assert.equal(back.company.clockS, second.clockThenS);
  assert.equal(back.job.id, cardId);
  assert.ok(flown.company.clockS - back.company.clockS > 2.9);
  assert.equal(back.saved.work.job.id, cardId);
  game.assertNoErrors();
});

test('deliver, rewind, deliver: the job is paid once, without the tip', async () => {
  const job = (await game.evaluate(report)).job;
  // a landing graded A on the way in, then a float against the destination's dock (a placement: a new history)
  await game.evaluate(() => window.SeaplaneSim.emit('landing:graded', { grade: 'A', crashed: false, touchAndGo: false }));
  await game.evaluate(layAlongside, [job.dest.id, TANK_KG - 20]);
  const arriving = await game.evaluate(report);
  await game.advance(SETTLE_S);
  assert.equal((await game.evaluate(report)).action, 'UNLOAD');
  const slip1 = await unloadAll(game);
  assert.ok(slip1, 'paid');
  await game.advance(1);
  const paid = await game.evaluate(report);
  assert.equal(paid.job, null);
  assert.equal(paid.money, arriving.money + slip1.totalUsd);
  assert.deepEqual([paid.jobsDone, paid.streak], [arriving.jobsDone + 1, arriving.streak + 1]);
  assert.equal(slip1.lines.some(line => line.id === 'landing'), false, 'no tip for a job flown with a rewind');
  assert.match(paid.slip, /PAY SLIP/i);

  // back into the unloading (the dock hands took half a minute): the job is aboard, the load in the hold, not paid
  const info = await game.evaluate(rewind, 30);
  assert.ok(info.toTime > SETTLE_S && info.toTime < paid.time - 29, 'after the arrival, before the pay: ' + info.toTime);
  const back = await game.evaluate(report);
  assert.equal(back.job.id, job.id, 'the job is aboard again');
  assert.equal(back.money, arriving.money, 'and not paid');
  assert.deepEqual([back.jobsDone, back.streak, back.lastSlip], [arriving.jobsDone, arriving.streak, arriving.lastSlip]);
  assert.equal(back.slip, null, 'the pay slip of the delivery not made is gone');
  assert.equal(back.payload.kg, arriving.payload.kg, 'the load is in the hold again, all of it');
  assert.ok(back.fuelKg > TANK_KG - 1, 'the tank was filled at the arrival, before that moment');
  assert.equal(back.saved.work.fuelDueKg, paid.saved.work.fuelDueKg + 20, 'and that fuel is to pay again');
  assert.deepEqual([back.saved.work.money, back.saved.work.job.id, back.saved.work.jobsDone], [arriving.money, job.id, arriving.jobsDone],
    'the save says so');
  assert.ok(back.company.claims.ids.includes(job.id), 'its card stays taken: it cannot be had twice');
  assert.equal(back.company.clockS, info.clockThenS);
  assert.equal(back.toast, null);

  // the unloading is called off and the berth is taken again, as after any move of the aircraft; UNLOAD again: paid once
  await game.advance(SETTLE_S);
  assert.equal((await game.evaluate(report)).action, 'UNLOAD');
  const slip2 = await unloadAll(game);
  assert.ok(slip2, 'paid');
  const again = await game.evaluate(report);
  assert.deepEqual(slip2.lines, slip1.lines, 'the same slip');
  assert.equal(again.money, arriving.money + slip2.totalUsd, 'paid once');
  assert.deepEqual([again.jobsDone, again.streak], [arriving.jobsDone + 1, arriving.streak + 1], 'one job more, not two');
  assert.deepEqual([again.saved.work.money, again.saved.work.jobsDone], [again.money, again.jobsDone]);
  // what happened is on record twice: the events, and the logbook's entries (a record of the flying, never taken back)
  assert.equal(again.events.filter(name => name === 'job:done ' + job.id).length, 2);
  assert.equal(again.log.filter(line => line.startsWith('job: ')).length, 2);
  game.assertNoErrors();
});

test('a dock found after the moment is not found after a rewind; found again it is in the save once', async () => {
  const id = CROWBERRY;
  const berth = await game.evaluate(async cabin => {
    const sim = window.SeaplaneSim;
    const [cx, cz] = cabin.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 });
    return { x: record.berthX, z: record.berthZ };
  }, id);
  const arriving = await game.evaluate(report);
  assert.equal(arriving.found.includes(id), false, 'a dock not found before');
  await game.advance(SETTLE_S + 1);
  const found = await game.evaluate(report);
  assert.ok(found.found.includes(id), 'found by coming to its berth');
  assert.ok(found.companyDocks.includes(id), 'a dock for Coast Air too');
  assert.ok(found.saved.sites[id].discovered);
  const info = await game.evaluate(rewind, 30);
  assert.equal(info.toTime, 0, 'back to where the aircraft was put');
  const back = await game.evaluate(report);
  assert.equal(back.found.includes(id), false, 'not found yet');
  assert.equal(back.companyDocks.includes(id), false, 'no dock for Coast Air');
  assert.equal(back.saved.sites[id], undefined, 'nor in the save');
  assert.deepEqual(journeyOf(back.saved), journeyOf(arriving.saved), 'the save is the journey of that moment');
  assert.deepEqual(back.moved, back.saved, 'an export sends that');
  assert.equal(back.company.clockS, arriving.company.clockS, 'the clock of that moment');
  await game.advance(SETTLE_S + 1);
  const again = await game.evaluate(report);
  assert.ok(again.found.includes(id), 'found again');
  assert.deepEqual(again.found.filter(cabin => cabin === id), [id], 'once');
  assert.equal(again.events.filter(name => name === 'cabin:discovered ' + id).length, 2, 'told each time it happened');
  assert.ok(Math.hypot(berth.x, berth.z) > 0);
  game.assertNoErrors();
});

test('a crash rewound: the job and the money of that moment, the streak over, the clock back with the flight', async () => {
  const id = (await game.evaluate(boardIds))[0];
  assert.ok(await game.evaluate(jobId => !!window.SeaplaneSim.service('career').accept(jobId), id));
  await game.advance(6);
  const flying = await game.evaluate(report);
  assert.equal(flying.streak, 1);
  await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test pylon'));
  await game.advance(2.5);
  const crashed = await game.evaluate(report);
  assert.equal(crashed.mode, 'result');
  assert.deepEqual([crashed.saved.work.crashPending, crashed.streak], [true, 0]);
  const info = await game.evaluate(rewind, 3);
  assert.equal(info.crashed, true);
  const back = await game.evaluate(report);
  assert.equal(back.mode, 'fly');
  assert.equal(back.job.id, id);
  assert.equal(back.job.rewound, true, 'no tip');
  assert.equal(back.streak, 0, 'a crash, rewound or not, ends the streak');
  assert.deepEqual([back.saved.work.crashPending, back.saved.work.streak], [false, 0]);
  assert.equal(back.money, flying.money);
  assert.equal(back.company.clockS, info.clockThenS, 'the clock of that moment');
  assert.ok(back.company.clockS < crashed.company.clockS - 2.4);
  // a rewind with no crash before it takes the streak back with the rest: it was 0 at that moment
  await game.advance(2);
  await game.evaluate(rewind, 1);
  assert.equal((await game.evaluate(report)).streak, 0);
  game.assertNoErrors();
});

test('a rewind over the moment a slot posts a new card: the board of that moment, and the new card again at its time', async () => {
  const now = await game.evaluate(report);
  const dock = now.job.origin.id;
  const postS = nextBoardPostS(now.saved.work.seed, dock, BOARD_JOBS, now.company.clockS);
  assert.ok(postS - now.company.clockS <= 300, 'the next card within five minutes');
  await game.advance(postS - now.company.clockS - 4);
  const before = await game.evaluate(boardIds, dock);
  await game.advance(8);
  const posted = await game.evaluate(boardIds, dock);
  assert.notDeepEqual(posted, before, 'a slot posted a new card');
  const info = await game.evaluate(rewind, 7);
  const back = await game.evaluate(report);
  assert.ok(back.company.clockS < postS, 'before the posting: ' + back.company.clockS + ' ' + postS);
  assert.equal(back.company.clockS, info.clockThenS);
  assert.deepEqual(await game.evaluate(boardIds, dock), before, 'the board of that moment');
  await game.advance(postS - back.company.clockS + 1);
  assert.deepEqual(await game.evaluate(boardIds, dock), posted, 'the new card comes again at its time');
  game.assertNoErrors();
});

test('a rewind across a visit to the menu takes back what was done there; one from the menu too', async () => {
  // at a dock with no job: lose the job first (a tow would do the same), then stand at home
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.service('career').dropJob('test');
    sim.debug.reset({ x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI });
  });
  await game.advance(SETTLE_S + 1);
  const start = await game.evaluate(report);
  assert.equal(start.job, null);
  // in the menu: an aircraft bought (the Work tab's Hangar does this through the same service)
  const bought = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    sim.ui.openMenu('career');
    career.earn(30000, 'test');
    const out = career.buy('seaeagle');
    sim.ui.closeMenu();
    return out;
  });
  assert.equal(bought, null);
  await game.advance(2);
  const after = await game.evaluate(report);
  assert.deepEqual(after.fleet, ['beaver', 'seaeagle']);
  assert.ok(Math.abs((after.company.clockS - start.company.clockS) - (after.time - start.time)) < 1e-6, 'no played time in the menu');
  const info = await game.evaluate(rewind, 3);
  assert.ok(info.toTime <= start.time);
  const back = await game.evaluate(report);
  assert.deepEqual([back.fleet, back.money], [['beaver'], start.money], 'the purchase made in the menu is taken back');
  assert.deepEqual(journeyOf(back.saved), journeyOf(start.saved));

  // from the pause menu: what was done in this visit goes too, and the flight goes on
  await game.advance(1);
  const fromMenu = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    sim.ui.openMenu('career');
    career.earn(30000, 'test');
    career.buy('seaeagle');
    const info = sim.rewind(0.5);
    return { info, mode: sim.mode(), fleet: career.hangar().fleet.length, money: career.money() };
  });
  assert.ok(fromMenu.info);
  assert.deepEqual([fromMenu.mode, fromMenu.fleet, fromMenu.money], ['fly', 1, start.money]);
  game.assertNoErrors();
});

test('after a reload there is nothing to go back to: a rewind changes nothing, and the next one goes back within this flight', async () => {
  await game.advance(1);
  const before = await game.evaluate(report);
  await game.reload();
  await game.evaluate(listen);
  // the task started and a rewind asked for before any frame of flight
  const first = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.startTask('career');
    return { can: sim.canRewind(), info: sim.rewind(30) };
  });
  assert.deepEqual(first, { can: false, info: null }, 'no history yet');
  await game.advance(SETTLE_S);
  await game.evaluate(() => window.SeaplaneSim.service('career').whenLoaded());
  const loaded = await game.evaluate(report);
  assert.deepEqual(journeyOf(loaded.saved).work.hangar, journeyOf(before.saved).work.hangar);
  assert.deepEqual([loaded.money, loaded.jobsDone, loaded.found], [before.money, before.jobsDone, before.found]);
  const info = await game.evaluate(rewind, 30);
  assert.ok(info.seconds <= SETTLE_S + 0.01, 'as far as this flight goes: ' + info.seconds);
  const back = await game.evaluate(report);
  assert.deepEqual([back.money, back.jobsDone, back.found, back.fleet], [before.money, before.jobsDone, before.found, before.fleet]);
  assert.ok(Math.abs(back.company.clockS - (loaded.company.clockS - info.seconds)) < 1e-6, 'the clock went back with the flight');
  assert.ok(back.company.clockS > before.company.clockS - 1.5 && back.company.clockS < before.company.clockS + 0.05,
    'the clock of the save, not an older one: ' + back.company.clockS + ' ' + before.company.clockS);
  game.assertNoErrors();
});
