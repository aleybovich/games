// Coast Air's legs are whole flights flown in the background (PLAN row 64, ARCHITECTURE 4.18.4): the same journey and
// the same played time give the same legs, at the same times, and the same money, whatever the step the played time
// comes in (a frame of 1/60 s, a Turbo frame of 2.7 s, a leap of 900 s) and however late the worker answers. Three
// captains on a made-up coast whose boards post on played time, as the real ones do; each flight is known only some
// steps after it is first asked for (the worker), or at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceCompany, assignCaptain, createCompany } from '../../js/features/career/company-model.js';
import { HOLD_MAX_S } from '../../js/features/career/company-config.js';
import { createWorldRewind } from '../../js/features/career/world-rewind-model.js';
import { FOSSLI, HERON, HOME, SEAL, card, routeKmOf } from './helpers/captain-world.js';

const DOCKS = [HOME, FOSSLI, HERON, SEAL];
const SLOT_S = 300;
const PLACES = 3;
const PLAYED_S = 10800;
/** After PLAYED_S every run goes on in steps of a second with every flight known at once, to this clock: caught up. */
const END_S = 12000;

function mix(...numbers) {
  let h = 0x9e3779b1;
  for (const n of numbers) {
    h = Math.imul(h ^ (n + 0x7f4a7c15), 0x85ebca77);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/** The cards dock `at` posts in the round of clock `atS`: one per place, to another dock, the pay by the round. */
function posted(at, atS) {
  const round = Math.floor(atS / SLOT_S);
  const i = DOCKS.indexOf(at);
  const cards = [];
  for (let place = 0; place < PLACES; place++) {
    const h = mix(i, round, place);
    const dest = DOCKS[(i + 1 + h % (DOCKS.length - 1)) % DOCKS.length];
    if (h % 5 === 0) continue; // a slot with nothing this round
    cards.push(card(place, at, dest, { id: `${at.id}/${round}/${place}`, pay: 150 + (h >>> 8) % 400 }));
  }
  return cards;
}

const roundOf = id => Number(id.split('/')[1]);

/** A whole flight as the worker would tell it, by the docks and the type; none from Seal Harbour to Fossli Landing. */
function flightFor(fromId, toId, type) {
  if (fromId === SEAL.id && toId === FOSSLI.id) return null;
  const km = routeKmOf(fromId, toId);
  const cruiseS = km * (type === 'seaeagle' ? 15 : 20.83);
  const outS = 70 + mix(fromId.length, toId.length, km * 100) % 90;
  return { s: outS + cruiseS + 250, rollS: outS - 20, airS: outS, finalS: outS + cruiseS, waterS: outS + cruiseS + 60, track: [] };
}

/** A worker: a flight is known `lateSteps` steps of played time after it is first asked for (0: at once). */
function workerWith(lateSteps) {
  const askedAt = new Map();
  const worker = { step: 0, lateSteps, asked: 0 };
  worker.flightOf = (fromId, toId, type) => {
    const key = [fromId, toId, type].join('|');
    if (!askedAt.has(key)) {
      askedAt.set(key, worker.step);
      worker.asked += 1;
    }
    return worker.step - askedAt.get(key) >= worker.lateSteps ? flightFor(fromId, toId, type) : undefined;
  };
  return worker;
}

/**
 * The game's rewind history for the company alone (js/core/rewind.js with the journey's rewind state, world-rewind-
 * model.js): a snapshot at most every 0.5 s of played time, 40 s of them kept; goBack(seconds) makes the company what
 * it was at the newest snapshot at least that long ago and forgets the later ones. -> the clock gone back to, or null.
 */
function historyOf(work) {
  const RECORD_EVERY_S = 0.5;
  const DEPTH_S = 40;
  const world = createWorldRewind(work, () => true);
  const kept = [];
  const clockS = () => work.company.clockS;
  return {
    record() {
      if (kept.length && clockS() - kept[kept.length - 1].atS < RECORD_EVERY_S - 1e-6) return;
      const slot = kept.length > DEPTH_S / RECORD_EVERY_S ? kept.shift().slot : world.part.create();
      world.part.capture(slot);
      kept.push({ atS: clockS(), slot });
    },
    goBack(seconds) {
      let i = kept.length - 1;
      while (i > 0 && kept[i].atS > clockS() - seconds) i--;
      if (i < 0) return null;
      kept.length = i + 1;
      world.part.restore(kept[i].slot);
      return kept[i].atS;
    },
    versionsMade: world.versionsMade,
  };
}

/**
 * The journey: three captains from home, played in steps of `stepS` with a worker `lateSteps` late. rewinds
 * ({ everyS, backS }): each time that much more played time has gone by, the game is rewound by backS, as the player
 * would do it; what the captains were told to have done after the moment gone back to did not happen.
 */
function play(stepS, lateSteps, rewinds) {
  // the journey holds the company; a rewind puts another copy of it there, so it is read from the journey each time
  const work = { company: createCompany() };
  const history = rewinds ? historyOf(work) : null;
  let rewound = 0;
  let nextRewindS = rewinds ? rewinds.everyS : Infinity;
  ['a2', 'a3', 'a4'].forEach((id, i) => assignCaptain(work.company, id, HOME, 7, i));
  const worker = workerWith(lateSteps);
  const world = {
    docks: DOCKS,
    board: (dock, atS) => posted(dock, atS).filter(job => work.company.claims.ids.indexOf(job.id) < 0),
    found: () => true,
    routeKm: routeKmOf,
    flightOf: worker.flightOf,
    typeOf: captain => (captain.aircraftId === 'a3' ? 'seaeagle' : 'beaver'),
    over: (id, clockS) => roundOf(id) < Math.floor(clockS / SLOT_S),
    holdMaxS: HOLD_MAX_S,
  };
  const events = [];
  const toldAtS = [];
  const rewind = () => {
    const backToS = history.goBack(rewinds.backS);
    nextRewindS += rewinds.everyS;
    if (backToS === null) return;
    rewound += 1;
    while (toldAtS.length && toldAtS[toldAtS.length - 1] > backToS) {
      toldAtS.pop();
      events.pop();
    }
  };
  const go = dt => {
    worker.step += 1;
    if (history) history.record(); // at the start of a frame, as the game records
    for (const event of advanceCompany(work.company, dt, world)) {
      events.push(event);
      toldAtS.push(work.company.clockS);
    }
    if (work.company.clockS >= nextRewindS) rewind();
  };
  if (rewinds) while (work.company.clockS < PLAYED_S) go(stepS);
  const steps = rewinds ? 0 : Math.round(PLAYED_S / stepS);
  for (let i = 0; i < steps; i++) go(stepS);
  const behind = events.length;
  worker.lateSteps = 0;
  while (work.company.clockS < END_S - 1) go(1);
  go(END_S - work.company.clockS);
  return { company: work.company, events, behind, asked: worker.asked, rewound, versions: history ? history.versionsMade() : 0 };
}

function told(run) {
  return run.events.map(e => (e.kind === 'delivered' ? [e.kind, e.captainId, e.atS, e.job.id, e.shareUsd]
    : [e.kind, e.captainId, e.leg.startS, e.leg.to.id, e.leg.job && e.leg.job.id, e.leg.flight.s]));
}

test('the same legs and the same money for a frame, a Turbo frame and a leap, with a quick worker and a slow one', () => {
  const base = play(1 / 60, 0);
  const jobs = base.company.jobs;
  assert.ok(jobs >= 25, 'three captains at work for three hours: ' + jobs + ' jobs');
  assert.ok(base.company.earnedUsd > 1500, 'money: ' + base.company.earnedUsd);
  assert.ok(base.events.some(e => e.kind === 'ferry'), 'ferries flown empty too');
  assert.ok(new Set(base.events.filter(e => e.kind !== 'delivered').map(e => e.leg.flight.s)).size > 5, 'flights of several lengths');
  assert.equal(base.events.some(e => e.kind !== 'delivered' && e.leg.from.id === SEAL.id && e.leg.to.id === FOSSLI.id), false,
    'the flight that does not fly is never a leg');
  const runs = { 'Turbo 2.7 s': play(2.7, 0), 'a leap of 900 s': play(900, 0), 'a frame, the worker 20 s late': play(1 / 60, 1200),
    'Turbo, the worker 30 steps late': play(2.7, 30), 'a leap, the worker a leap late': play(900, 1), 'a leap, the worker three leaps late': play(900, 3) };
  for (const [name, run] of Object.entries(runs)) {
    assert.ok(Math.abs(run.company.clockS - END_S) < 1e-6, name);
    run.company.clockS = base.company.clockS; // the sum of the steps differs in its last digits; nothing else may
    assert.deepEqual(told(run), told(base), name + ': the same legs and deliveries at the same times');
    assert.deepEqual(run.company, base.company, name + ': the same company, to the dollar');
  }
  // the slow worker really held the captains back for a while: they caught up for their own times afterwards
  assert.ok(runs['a leap, the worker three leaps late'].behind < base.behind / 2, 'behind while the answers were late');
  assert.ok(base.asked >= 8, 'flights asked for: ' + base.asked);
});

test('rewinds at odd times change nothing: the same played clock gives the same legs and the same money again', () => {
  const base = play(1 / 60, 0);
  // every 617.3 s of play back by 30 s, every 211.7 s back by 12.9 s; a frame and a Turbo frame; the worker at once
  // and late (its answers are kept through a rewind, as the session's flights are)
  const runs = {
    'a frame, back 30 s every 617.3 s': play(1 / 60, 0, { everyS: 617.3, backS: 30 }),
    'a frame, back 12.9 s every 211.7 s': play(1 / 60, 0, { everyS: 211.7, backS: 12.9 }),
    'Turbo 2.7 s, back 30 s every 617.3 s': play(2.7, 0, { everyS: 617.3, backS: 30 }),
    'Turbo 2.7 s, back 12.9 s every 211.7 s, the worker 30 steps late': play(2.7, 30, { everyS: 211.7, backS: 12.9 }),
    'a frame, back 30 s every 617.3 s, the worker 20 s late': play(1 / 60, 1200, { everyS: 617.3, backS: 30 }),
  };
  for (const [name, run] of Object.entries(runs)) {
    assert.ok(run.rewound >= 15, name + ': rewound ' + run.rewound + ' times');
    assert.ok(Math.abs(run.company.clockS - END_S) < 1e-6, name);
    run.company.clockS = base.company.clockS;
    assert.deepEqual(told(run), told(base), name + ': the same legs and deliveries at the same times, each once');
    assert.deepEqual(run.company, base.company, name + ': the same company, to the dollar');
    // the company changes when a captain does something, not with the clock: a version for each change, no more
    assert.ok(run.versions < run.events.length * 4 + run.rewound * 4, name + ': ' + run.versions + ' versions for ' + run.events.length + ' events');
  }
});
