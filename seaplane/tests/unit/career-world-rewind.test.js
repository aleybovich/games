// A rewind takes the whole journey back (PLAN row 69, ARCHITECTURE 4.18 *A rewind takes the whole world back*): the
// journey as rewind state (js/features/career/world-rewind-model.js) with the real models of the work game. The four
// proofs of the rule (deliver, rewind, deliver pays once; a captain paid, rewind, paid once; an aircraft lost, rewind,
// back once; a card taken, rewind, on its board and takeable by the captain or the player, not both), what a rewind
// keeps on purpose, and what a snapshot costs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimJob, isClaimed, releaseJob } from '../../js/features/career/board-claims-model.js';
import { advanceCompany, assignCaptain } from '../../js/features/career/company-model.js';
import { loseAircraft, untoldLoss } from '../../js/features/career/company-loss-model.js';
import { HOLD_MAX_S } from '../../js/features/career/company-config.js';
import { addAircraft } from '../../js/features/career/hangar-model.js';
import { acceptJob, beginWork, createWork, deliverJob, earn, noteCrash, noteRewind, restoreWork } from '../../js/features/career/work-model.js';
import { FLIGHT_PATHS, MOVING_PATHS, createWorldRewind } from '../../js/features/career/world-rewind-model.js';
import { FOSSLI, HOME, card, routeKmOf } from './helpers/captain-world.js';

/**
 * The game's rewind history for the journey alone (js/core/rewind.js): record() takes a snapshot (the game: at most
 * every 0.5 s of flight, at the start of a frame); rewindTo(n) makes the journey what it was at snapshot n and drops
 * the later ones, then does what the journey's wiring does on `rewind` (journey-wiring.js onRewind) for the marks
 * that stay. -> what was taken back.
 */
function historyOf(work) {
  const world = createWorldRewind(work, () => true);
  const kept = [];
  return {
    record() {
      const slot = world.part.create();
      world.part.capture(slot);
      kept.push(slot);
      return kept.length - 1;
    },
    rewindTo(n, crashed) {
      kept.length = n + 1;
      world.part.restore(kept[n]);
      const back = world.takeBack();
      noteRewind(work, back);
      if (crashed) work.streak = 0;
      work.crashPending = false;
      return back;
    },
    versionsMade: world.versionsMade,
  };
}

function journey() {
  const work = createWork();
  beginWork(work, 7, HOME);
  return work;
}

/** The player takes a card: aboard and claimed, as journey-wiring.js accept does. -> whether it was taken. */
function take(work, job) {
  if (work.job || !claimJob(work.company.claims, job.id)) return false;
  return acceptJob(work, job);
}

const JOB = card(0, HOME, FOSSLI, { pay: 400 });
const slipFor = job => ({ jobId: job.id, totalUsd: job.pay, lines: [{ id: 'pay', usd: job.pay }] });

test('deliver, rewind, deliver: the job is paid once', () => {
  const work = journey();
  const history = historyOf(work);
  take(work, JOB);
  const aboard = history.record();
  const before = { money: work.money, jobsDone: work.jobsDone, streak: work.streak };
  deliverJob(work, slipFor(JOB));
  history.record();
  assert.deepEqual([work.money, work.jobsDone, work.job], [before.money + 400, 1, null]);

  const back = history.rewindTo(aboard, false);
  assert.equal(back.moneyUsd, 400, 'what the rewind took back');
  assert.equal(back.changed, true);
  assert.deepEqual([work.money, work.jobsDone, work.streak, work.lastSlip], [before.money, 0, before.streak, null], 'not paid');
  assert.equal(work.job.id, JOB.id, 'the job is aboard again');
  assert.equal(work.job.rewound, true, 'marked: no tip');
  assert.equal(isClaimed(work.company.claims, JOB.id), true, 'and its card is still taken');
  deliverJob(work, slipFor(JOB));
  assert.deepEqual([work.money, work.jobsDone], [before.money + 400, 1], 'paid once, one job done');
  // what is saved after the rewind is that journey: a reload gives the same
  assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(work))), work);
});

/** A made-up coast with one job a round from home to Fossli, and the captain's flights known at once. */
function coast(work) {
  return {
    docks: [HOME, FOSSLI],
    board: (dock, atS) => (dock.id === HOME.id ? [card(0, HOME, FOSSLI, { id: 'home/' + Math.floor(atS / 300) + '/0', pay: 400 })] : [])
      .filter(job => !isClaimed(work.company.claims, job.id)),
    found: () => true,
    routeKm: routeKmOf,
    flightOf: () => ({ s: 240, rollS: 50, airS: 70, finalS: 180, waterS: 200, track: [] }),
    typeOf: () => 'beaver',
    over: (id, clockS) => Number(id.split('/')[1]) < Math.floor(clockS / 300),
    holdMaxS: HOLD_MAX_S,
  };
}

/** Played time in frames of 0.5 s with a snapshot before each, as the game; the wiring's part: a share paid is earned. */
function play(work, history, seconds, told) {
  const world = coast(work);
  for (let s = 0; s < seconds; s += 0.5) {
    history.record();
    for (const event of advanceCompany(work.company, 0.5, world)) {
      told.push(event.kind);
      if (event.kind === 'delivered') earn(work, event.shareUsd);
    }
  }
}

test('a captain paid, rewind, paid again: the share is paid once, and the captain does the same again', () => {
  const work = journey();
  addAircraft(work.hangar, 'beaver', 'C-GFLA');
  const history = historyOf(work);
  assignCaptain(work.company, 'a2', HOME, work.seed, 0);
  const told = [];
  const start = work.money;
  play(work, history, 300, told);
  assert.deepEqual(told.filter(kind => kind === 'delivered'), ['delivered'], 'one delivery in five minutes');
  const paid = JSON.parse(JSON.stringify(work));
  assert.equal(paid.money, start + 100, 'the 25 % of $400');
  const snapshots = 600;
  // back 40 s: before the delivery (the leg takes 30 s of loading and 240 s of flight)
  history.rewindTo(snapshots - 1 - 80, false);
  assert.ok(Math.abs(work.company.clockS - 259.5) < 1e-9, 'the clock of that snapshot: ' + work.company.clockS);
  assert.deepEqual([work.money, work.company.jobs, work.company.earnedUsd], [start, 0, 0], 'not delivered, not paid');
  assert.ok(work.company.captains[0].leg.job, 'the captain is on the leg again');
  play(work, history, 40.5, told);
  assert.deepEqual(told.filter(kind => kind === 'delivered').length, 2, 'it happened twice');
  assert.deepEqual(work, paid, 'and the journey is the same as the first time, to the dollar and the second');
});

test('an aircraft lost, rewind, back once: the fleet, the captain and its leg; no loss to tell', () => {
  const work = journey();
  addAircraft(work.hangar, 'seaeagle', 'C-GFLA');
  const history = historyOf(work);
  assignCaptain(work.company, 'a2', HOME, work.seed, 0);
  const told = [];
  play(work, history, 20, told);
  const flying = history.record();
  const before = JSON.parse(JSON.stringify(work));
  const lost = loseAircraft(work.company, work.hangar, 'c1', { cause: 'wreck', doing: 'takeoff', place: 'Home dock' });
  history.record();
  assert.ok(lost.loss);
  assert.deepEqual([work.hangar.fleet.length, work.company.captains.length, work.company.losses.length], [1, 0, 1]);
  assert.ok(untoldLoss(work.company), 'the card would show');

  history.rewindTo(flying, false);
  assert.deepEqual(work, before, 'the journey of that moment');
  assert.deepEqual(work.hangar.fleet.map(a => a.registration), ['C-GFLT', 'C-GFLA'], 'the aircraft is in the fleet once');
  assert.deepEqual(work.company.captains.map(c => c.id), ['c1'], 'with its captain, once');
  assert.equal(untoldLoss(work.company), null, 'no card');
  // again: nothing doubles
  history.rewindTo(flying, false);
  assert.deepEqual(work, before);
});

test('a card taken, rewind: it is on its board again, and the captain or the player takes it, not both', () => {
  const work = journey();
  addAircraft(work.hangar, 'beaver', 'C-GFLA');
  const history = historyOf(work);
  const empty = history.record();
  assert.equal(take(work, JOB), true);
  history.record();
  history.rewindTo(empty, false);
  assert.equal(work.job, null, 'not aboard');
  assert.equal(isClaimed(work.company.claims, JOB.id), false, 'on its board again');
  assert.deepEqual(work.rewoundIds, [JOB.id], 'remembered as flown with a rewind');
  // the captain takes it (a captain's claim, as advanceCompany makes it): the player cannot
  assert.equal(claimJob(work.company.claims, JOB.id), true);
  assert.equal(take(work, JOB), false, 'taken by the captain: not the player\'s');
  assert.equal(work.job, null);
  // the captain's leg is stopped and the card released: now the player takes it, and the captain cannot
  releaseJob(work.company.claims, JOB.id);
  assert.equal(take(work, JOB), true);
  assert.equal(claimJob(work.company.claims, JOB.id), false, 'taken by the player: not a captain\'s');
  assert.equal(work.job.rewound, true, 'taken again it keeps the mark: no landing tip');
  assert.deepEqual(work.company.claims.ids, [JOB.id], 'claimed once');
});

test('what a rewind keeps on purpose: the mark on the job and the end of the streak after a crash', () => {
  const work = journey();
  const history = historyOf(work);
  take(work, JOB);
  work.streak = 3;
  const flying = history.record();
  noteCrash(work);
  assert.deepEqual([work.streak, work.crashPending], [0, true]);
  history.rewindTo(flying, true);
  assert.deepEqual([work.streak, work.crashPending, work.job.rewound], [0, false, true], 'a crash, rewound or not, ends the streak');
  // no crash: the streak of that moment comes back, the mark is made all the same
  work.streak = 2;
  const later = history.record();
  work.streak = 5;
  history.rewindTo(later, false);
  assert.deepEqual([work.streak, work.job.rewound], [2, true]);
  // the ids remembered are the newest twelve, and survive a rewind to before they were noted
  const other = journey();
  const past = historyOf(other);
  const first = past.record();
  for (let i = 0; i < 14; i++) {
    take(other, card(0, HOME, FOSSLI, { id: 'home/' + i + '/0' }));
    past.record();
    past.rewindTo(first, false);
  }
  assert.equal(other.rewoundIds.length, 12);
  assert.deepEqual(other.rewoundIds.slice(-1), ['home/13/0']);
  assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(other))).rewoundIds, other.rewoundIds, 'saved with the journey');
});

test('a snapshot is a reference to the journey\'s version and the numbers that move: a version only when it changed', () => {
  const work = journey();
  work.event = { kind: 'gust', flownS: 0, atS: 60 };
  const history = historyOf(work);
  const slots = [];
  for (let i = 0; i < 80; i++) {
    work.company.clockS += 0.5; // the played clock, the event's time: every frame
    work.event.flownS += 0.5;
    work.where = { kind: 'air', x: i, y: 300, z: -i }; // the pose, the fuel, the trouble: copied from the flight at a save
    work.fuelKg = 200 - i * 0.01;
    work.trouble = { kind: 'rough', ranS: i };
    slots.push(history.record());
  }
  assert.equal(history.versionsMade(), 1, '40 s of flight with nothing done: one version');
  earn(work, 50);
  history.record();
  assert.equal(history.versionsMade(), 2, 'money moved: one more');
  history.rewindTo(slots[39], false);
  assert.equal(work.company.clockS, 20, 'the clock of that snapshot');
  assert.equal(work.event.flownS, 20);
  assert.equal(work.money, 300);
  assert.equal(MOVING_PATHS.length, 4);
  assert.deepEqual(FLIGHT_PATHS.map(path => path.join('.')), ['where', 'fuelKg', 'trouble']);
});

test('a snapshot taken outside the work game holds nothing, and going back to it changes nothing', () => {
  const work = journey();
  let working = false;
  const world = createWorldRewind(work, () => working);
  const slot = world.part.create();
  world.part.capture(slot);
  assert.equal(slot.version, null);
  working = true;
  earn(work, 10);
  world.part.restore(slot);
  assert.equal(work.money, 310);
  assert.equal(world.takeBack(), null);
});
