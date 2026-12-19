// Complete (js/features/missions/shared/finish-model.js): the rest of a scene at a dock played at once ends where
// the scene would have ended by itself. Each case is run twice from the same start: once step by step at the game's
// pace to its end, and once part of the way and then finished at once; the two ends are compared. Nothing is
// finished without a float against the deck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINISH, RESCUE } from '../../js/features/missions/config.js';
import { playToEnd } from '../../js/features/missions/shared/finish-model.js';
import { cabinDeck, homeDeck, outpostDeck } from '../../js/features/missions/rescue/deck-model.js';
import {
  TRANSFER, countAboard, countAshore, createParty, deckTransfer, finishTransfer, isAboard, isAshore, placeAboard, placeOnDeck,
  startAshore, startBoarding, stepParty, wantsEngineStopped as partyWantsEngineStopped, wantsMooring as partyWantsMooring,
} from '../../js/features/missions/rescue/people-model.js';
import {
  allGone, arriveOnDeck, askAboard, createPassengers, finishPassengers, passengerTransfer, passengersMoved, putAshore, seatPassengers,
  stepPassengers, wantsEngineStopped, wantsMooring,
} from '../../js/features/missions/passengers/passengers-model.js';
import {
  MODE, PIECE, createCrew, crewAtWork, crewClear, crewWantsEngineStopped, crewWantsMooring, finishCrew, piecesToGo, startCrew, stepCrew,
} from '../../js/features/missions/cargo/crew-model.js';
import {
  CAN, JOB, createMechanic, finishMechanic, mechanicAtWork, mechanicWantsEngineStopped, mechanicWantsMooring, placeAtDock, placeInLaunch,
  stepMechanic,
} from '../../js/features/missions/mechanic/mechanic-model.js';
import { LAUNCH_STATE, createLaunch, launchStart } from '../../js/features/missions/mechanic/launch-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { openSea, seededRand } from './helpers/fake-terrain.js';

loadClassicScripts('js/core/dock-model.js');

const DT = 1 / 60;
const FLAT = () => 0;

const DECKS = {
  cabin: cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 15 }),
  home: homeDeck({ x: 60, z: -90, heading: 0.8 }),
  pier: outpostDeck({ x: 1075, z: 500, facing: Math.PI / 2 }),
};
/** Where the aircraft lies with a float against each deck, for people and for freight (deck axes, nose off its +z). */
const PEOPLE_LIE = { cabin: [0, -3.45, Math.PI / 2], home: [0, 0, Math.PI] };
const CARGO_LIE = { cabin: [0, -4.0, Math.PI / 2], home: [0, 0, Math.PI], pier: [-3.3, -11, 0] };
const MECHANIC_LIE = { cabin: [0, -4.0, Math.PI / 2], home: [0, 0, Math.PI], pier: [-3.3, -6, 0] };
/** Far out of reach of every deck. */
const OFF = [0, -40, Math.PI / 2];

function lying(deck, localX, localZ, off) {
  const cos = Math.cos(deck.facing);
  const sin = Math.sin(deck.facing);
  const x = deck.x + localX * cos + localZ * sin;
  const z = deck.z - localX * sin + localZ * cos;
  return { x, y: 2.2, z, yaw: deck.facing + Math.PI + off, pitch: 0.03, speed: 0, onWater: true };
}

const world = plane => ({ waveAt: FLAT, timeS: 0, plane, wind: null });

/** Steps at the game's pace for `seconds`, or until done(). -> the seconds it took. */
function live(step, env, seconds, done) {
  let t = 0;
  for (; t < seconds && !(done && done()); t += DT) {
    env.timeS += DT;
    step(DT);
  }
  return t;
}

/* ---------- the helper ---------- */

test('playToEnd steps a scene until it is over, never longer than its limit, and says whether the end came', () => {
  let t = 0;
  assert.equal(playToEnd(dt => { t += dt; }, () => t >= 3), true);
  assert.ok(Math.abs(t - 3) < FINISH.STEP_S + 1e-9, 'no further than the end: ' + t);
  let steps = 0;
  assert.equal(playToEnd(() => { steps++; }, () => false, { STEP_S: 0.5, MAX_S: 10 }), false, 'a scene that never ends is given up');
  assert.equal(steps, 20);
  steps = 0;
  assert.equal(playToEnd(() => { steps++; }, () => true), true);
  assert.equal(steps, 0, 'nothing is stepped once it is over');
  assert.ok(FINISH.STEP_S <= 0.25, 'no coarser than the views\' longest step');
});

/* ---------- passengers ---------- */

function boarding(name, count) {
  const deck = DECKS[name];
  const env = world(lying(deck, ...PEOPLE_LIE[name]));
  const party = createPassengers({ count, rand: seededRand(11), scale: RESCUE.PEOPLE_SCALE });
  arriveOnDeck(party, deck, env.waveAt);
  stepPassengers(party, env, 0);
  askAboard(party);
  return { party, env };
}

/** What counts at the end of a boarding or a getting out. */
function passengerEnd(party) {
  return {
    aboard: isAboard(party),
    gone: allGone(party),
    moved: passengersMoved(party),
    inCabin: party.members.map(member => member.aboard),
    shown: party.members.map(member => member.visible),
    floatUser: party.floatUser,
    engine: wantsEngineStopped(party),
    moored: wantsMooring(party),
  };
}

test('passengers boarding: finished at any moment, all are in as at the end of the walk, the engine and the line given back', () => {
  for (const name of ['cabin', 'home']) {
    const full = boarding(name, 4);
    const tookS = live(dt => stepPassengers(full.party, full.env, dt), full.env, 200, () => isAboard(full.party));
    const want = passengerEnd(full.party);
    assert.equal(want.aboard, true, name);
    assert.deepEqual([want.moved, want.engine, want.moored], [4, false, false]);
    // at once (they still come down the dock), with the first on the float, and with one in
    for (const afterS of [0.5, tookS * 0.45, tookS * 0.8]) {
      const { party, env } = boarding(name, 4);
      live(dt => stepPassengers(party, env, dt), env, afterS);
      assert.equal(passengerTransfer(party), TRANSFER.IN, `${name} after ${afterS.toFixed(1)} s: coming aboard`);
      const before = passengersMoved(party);
      assert.ok(before < 4, 'not all in yet');
      assert.equal(finishPassengers(party, env), true, `${name} after ${afterS.toFixed(1)} s`);
      assert.deepEqual(passengerEnd(party), want, `${name} after ${afterS.toFixed(1)} s: the same end`);
      assert.equal(passengerTransfer(party), TRANSFER.NONE, 'nothing left to finish');
      assert.equal(finishPassengers(party, env), false, 'a second press does nothing');
    }
  }
});

test('passengers boarding count up one by one: the note\'s "2 of 4"', () => {
  const { party, env } = boarding('cabin', 4);
  const seen = [];
  live(dt => stepPassengers(party, env, dt), env, 200, () => {
    const moved = passengersMoved(party);
    if (seen[seen.length - 1] !== moved) seen.push(moved);
    return isAboard(party);
  });
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
});

function gettingOut(name, count) {
  const deck = DECKS[name];
  const env = world(lying(deck, ...PEOPLE_LIE[name]));
  const party = createPassengers({ count, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
  seatPassengers(party);
  stepPassengers(party, env, 0);
  putAshore(party, deck, env.waveAt);
  return { party, env };
}

test('passengers getting out: finished at any moment, all have stepped up, walked off up the dock and gone', () => {
  for (const name of ['cabin', 'home']) {
    const full = gettingOut(name, 4);
    const tookS = live(dt => stepPassengers(full.party, full.env, dt), full.env, 200, () => allGone(full.party));
    const want = passengerEnd(full.party);
    assert.equal(want.gone, true, name);
    assert.deepEqual([want.moved, want.engine, want.moored], [4, false, false]);
    for (const afterS of [0.5, tookS * 0.3, tookS * 0.6]) {
      const { party, env } = gettingOut(name, 4);
      live(dt => stepPassengers(party, env, dt), env, afterS);
      if (!passengerTransfer(party)) continue; // all on the deck already: they only walk off, nothing is offered
      assert.equal(passengerTransfer(party), TRANSFER.OUT);
      assert.equal(finishPassengers(party, env), true, `${name} after ${afterS.toFixed(1)} s`);
      assert.deepEqual(passengerEnd(party), want, `${name} after ${afterS.toFixed(1)} s: the same end`);
      assert.ok(party.members.every(member => member.opacity === 0 && !member.leaving), 'faded out, nobody left walking');
    }
  }
});

test('passengers getting out count up as each steps onto the deck', () => {
  const { party, env } = gettingOut('cabin', 3);
  const seen = [];
  live(dt => stepPassengers(party, env, dt), env, 200, () => {
    const moved = passengersMoved(party);
    if (seen[seen.length - 1] !== moved) seen.push(moved);
    return allGone(party);
  });
  assert.deepEqual(seen, [0, 1, 2, 3]);
});

test('with no float against the dock nothing is finished: passengers wait on the deck, or in the cabin', () => {
  const deck = DECKS.cabin;
  const env = world(lying(deck, ...OFF));
  const waiting = createPassengers({ count: 3, rand: seededRand(11), scale: RESCUE.PEOPLE_SCALE });
  arriveOnDeck(waiting, deck, env.waveAt);
  askAboard(waiting);
  live(dt => stepPassengers(waiting, env, dt), env, 20);
  assert.equal(passengerTransfer(waiting), TRANSFER.NONE);
  assert.equal(finishPassengers(waiting, env), false);
  assert.equal(passengersMoved(waiting), 0, 'nobody is put in the cabin');
  const seated = createPassengers({ count: 3, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE });
  seatPassengers(seated);
  stepPassengers(seated, env, 0);
  putAshore(seated, deck, env.waveAt);
  live(dt => stepPassengers(seated, env, dt), env, 5);
  assert.equal(finishPassengers(seated, env), false);
  assert.equal(allGone(seated), false);
  assert.equal(passengersMoved(seated), 0, 'nobody is put on the deck');
});

test('not asked aboard yet (the aircraft has not stopped for them), nothing is finished though a float lies there', () => {
  const deck = DECKS.cabin;
  const env = world(lying(deck, ...PEOPLE_LIE.cabin));
  const party = createPassengers({ count: 3, rand: seededRand(11), scale: RESCUE.PEOPLE_SCALE });
  arriveOnDeck(party, deck, env.waveAt);
  live(dt => stepPassengers(party, env, dt), env, 30);
  assert.equal(finishPassengers(party, env), false);
  assert.equal(isAboard(party), false);
});

/* ---------- survivors at a dock ---------- */

function survivorsOnDeck(name) {
  const deck = DECKS[name];
  const env = world(lying(deck, ...PEOPLE_LIE[name]));
  const party = createParty({ count: 3, rand: seededRand(9), scale: RESCUE.PEOPLE_SCALE });
  placeOnDeck(party, deck, env.waveAt);
  stepParty(party, env, 0);
  startBoarding(party);
  return { party, env, deck };
}

function survivorEnd(party) {
  return {
    aboard: isAboard(party),
    ashore: isAshore(party),
    in: countAboard(party),
    floatUser: party.floatUser,
    engine: partyWantsEngineStopped(party),
    moored: partyWantsMooring(party),
  };
}

test('survivors at a dock: boarding and getting out finished at once end as the walk does', () => {
  for (const name of ['cabin', 'home']) {
    const full = survivorsOnDeck(name);
    const tookS = live(dt => stepParty(full.party, full.env, dt), full.env, 200, () => isAboard(full.party));
    const want = survivorEnd(full.party);
    assert.deepEqual([want.aboard, want.in, want.engine, want.moored], [true, 3, false, false], name);

    const { party, env, deck } = survivorsOnDeck(name);
    live(dt => stepParty(party, env, dt), env, tookS * 0.4);
    assert.equal(deckTransfer(party), TRANSFER.IN);
    assert.equal(finishTransfer(party, env), true);
    assert.deepEqual(survivorEnd(party), want, name + ': aboard, the same end');

    // put down at the same deck: the walk, and the same finished after the first is out
    startAshore(full.party, deck, full.env.waveAt);
    const outS = live(dt => stepParty(full.party, full.env, dt), full.env, 200, () => isAshore(full.party));
    startAshore(party, deck, env.waveAt);
    live(dt => stepParty(party, env, dt), env, outS * 0.4);
    assert.equal(deckTransfer(party), TRANSFER.OUT);
    assert.ok(countAshore(party) < 3, 'not all out yet');
    assert.equal(finishTransfer(party, env), true);
    assert.equal(isAshore(party), true, name + ': all stand on the deck');
    assert.equal(countAshore(party), 3);
    assert.equal(countAshore(full.party), 3);
    assert.deepEqual(survivorEnd(party), survivorEnd(full.party), name + ': ashore, the same end');
    party.members.forEach((member, index) => {
      const other = full.party.members[index];
      const apartM = Math.hypot(member.localX - other.localX, member.localZ - other.localZ);
      assert.ok(apartM < 0.1, `${name}: ${index} stands where they would have walked to (${apartM.toFixed(2)} m off)`);
    });
  }
});

test('survivors: nothing to finish in the cabin, nor with the float off the deck', () => {
  const env = world(lying(DECKS.cabin, ...OFF));
  const party = createParty({ count: 2, rand: seededRand(9), scale: RESCUE.PEOPLE_SCALE });
  placeAboard(party);
  assert.equal(finishTransfer(party, env), false);
  startAshore(party, DECKS.cabin, env.waveAt);
  live(dt => stepParty(party, env, dt), env, 5);
  assert.equal(finishTransfer(party, env), false);
  assert.equal(countAshore(party), 0);
});

/* ---------- freight ---------- */

function crewAt(name, mode, count) {
  const deck = DECKS[name];
  const crew = createCrew({ count, kinds: ['crate', 'carton'], mode, deck, rand: seededRand(7), waveAt: FLAT });
  return { crew, env: world(lying(deck, ...CARGO_LIE[name])) };
}

function crewEnd(crew) {
  return {
    done: crew.done,
    moved: crew.moved,
    toGo: piecesToGo(crew),
    pieces: crew.pieces.map(piece => piece.state),
    holders: crew.pieces.map(piece => piece.holder),
    holding: crew.party.members.map(member => member.holding),
    clear: crewClear(crew),
    stuck: crew.stuck,
    engine: crewWantsEngineStopped(crew),
    moored: crewWantsMooring(crew),
  };
}

for (const mode of [MODE.LOAD, MODE.UNLOAD]) {
  test(`freight, ${mode}: finished at any moment, every piece is where the chain would have put it and the float hand is back on the deck`, () => {
    for (const name of ['cabin', 'home', 'pier']) {
      const full = crewAt(name, mode, 6);
      startCrew(full.crew);
      const tookS = live(dt => stepCrew(full.crew, full.env, dt), full.env, 300, () => crewClear(full.crew));
      const want = crewEnd(full.crew);
      const where = mode === MODE.LOAD ? PIECE.ABOARD : PIECE.STACK;
      assert.deepEqual([want.done, want.moved, want.toGo, want.clear, want.engine, want.moored], [true, 6, 0, true, false, false], name);
      assert.ok(want.pieces.every(state => state === where), name + ': all ' + where);
      for (const share of [0.02, 0.35, 0.7]) {
        const { crew, env } = crewAt(name, mode, 6);
        startCrew(crew);
        live(dt => stepCrew(crew, env, dt), env, tookS * share);
        assert.equal(crewAtWork(crew), true, `${name} at ${share}: at work`);
        const before = crew.moved;
        assert.ok(before < 6, 'not all moved yet');
        assert.equal(finishCrew(crew, env), true, `${name} at ${share}`);
        assert.deepEqual(crewEnd(crew), want, `${name} at ${share}: the same end`);
        assert.equal(finishCrew(crew, env), false, 'a second press does nothing');
      }
    }
  });
}

test('freight: nothing is finished before the work is asked for, nor with no float against the deck', () => {
  const unasked = crewAt('cabin', MODE.UNLOAD, 4);
  live(dt => stepCrew(unasked.crew, unasked.env, dt), unasked.env, 5);
  assert.equal(finishCrew(unasked.crew, unasked.env), false, 'UNLOAD not pressed');
  assert.equal(unasked.crew.moved, 0);
  const crew = createCrew({ count: 4, kinds: ['sack'], mode: MODE.LOAD, deck: DECKS.cabin, rand: seededRand(7), waveAt: FLAT });
  const env = world(lying(DECKS.cabin, ...OFF));
  startCrew(crew);
  live(dt => stepCrew(crew, env, dt), env, 10);
  assert.equal(crewAtWork(crew), false);
  assert.equal(finishCrew(crew, env), false);
  assert.equal(crew.moved, 0, 'the load is still on the dock');
});

/* ---------- the mechanic ---------- */

function mechanicEnd(mech) {
  return {
    job: mech.job,
    repaired: mech.repaired,
    fuelled: mech.fuelled,
    cowl: mech.cowl,
    tool: mech.tool,
    can: mech.can,
    floatUser: mech.party.floatUser,
    engine: mechanicWantsEngineStopped(mech),
    moored: mechanicWantsMooring(mech),
  };
}

function mechanicAt(name) {
  const deck = DECKS[name];
  const mech = createMechanic({ rand: seededRand(5) });
  const env = world(lying(deck, ...MECHANIC_LIE[name]));
  placeAtDock(mech, deck, env.waveAt);
  return { mech, env };
}

test('the mechanic at a dock: finished on his way, at the engine or at the filler, the leak is mended, the tank filled and he is back on the deck', () => {
  for (const name of ['cabin', 'home', 'pier']) {
    const full = mechanicAt(name);
    const tookS = live(dt => stepMechanic(full.mech, full.env, dt), full.env, 300, () => full.mech.job === JOB.DONE);
    const want = mechanicEnd(full.mech);
    assert.deepEqual(want, { job: JOB.DONE, repaired: true, fuelled: true, cowl: 0, tool: false, can: CAN.HAND, floatUser: -1, engine: false, moored: false }, name);
    for (const share of [0.03, 0.4, 0.8]) {
      const { mech, env } = mechanicAt(name);
      live(dt => stepMechanic(mech, env, dt), env, tookS * share);
      assert.equal(mechanicAtWork(mech), true, `${name} at ${share}: ${mech.job}`);
      assert.equal(finishMechanic(mech, env), true, `${name} at ${share}`);
      assert.deepEqual(mechanicEnd(mech), want, `${name} at ${share}: the same end`);
      assert.equal(mech.party.members[0].frame, mech.party.dock, 'on the deck');
      assert.equal(finishMechanic(mech, env), false, 'a second press does nothing');
    }
  }
});

test('the mechanic waiting on the deck for a float is not finished: the pilot has to bring it in', () => {
  const mech = createMechanic({ rand: seededRand(5) });
  const env = world(lying(DECKS.cabin, ...OFF));
  placeAtDock(mech, DECKS.cabin, env.waveAt);
  live(dt => stepMechanic(mech, env, dt), env, 10);
  assert.equal(mechanicAtWork(mech), false);
  assert.equal(finishMechanic(mech, env), false);
  assert.deepEqual([mech.job, mech.repaired], [JOB.WAITING, false]);
});

function calledOut() {
  const plane = { x: 300, y: 2.2, z: -200, yaw: 0.5, pitch: 0.03, speed: 0, onWater: true };
  const from = launchStart(openSea(), plane, 1.1);
  const launch = createLaunch(from.x, from.z, plane);
  const dx = from.x - plane.x;
  const dz = from.z - plane.z;
  const side = dx * Math.cos(plane.yaw) - dz * Math.sin(plane.yaw) >= 0 ? 1 : -1;
  const mech = createMechanic({ rand: seededRand(3) });
  placeInLaunch(mech, launch, side);
  return { mech, launch, env: { waveAt: FLAT, timeS: 0, plane } };
}

test('the mechanic from his launch: not finished while it is still coming; once he is on the float, the work is done and he has cast off', () => {
  const { mech, launch, env } = calledOut();
  live(dt => stepMechanic(mech, env, dt), env, 5);
  assert.equal(mech.job, JOB.COMING);
  assert.equal(finishMechanic(mech, env), false, 'the launch is not brought in at once');
  assert.equal(mech.job, JOB.COMING);
  live(dt => stepMechanic(mech, env, dt), env, 400, () => mech.job === JOB.WORKING);
  assert.equal(mechanicAtWork(mech), true);
  assert.equal(finishMechanic(mech, env), true);
  assert.deepEqual([mech.job, mech.repaired, mech.fuelled, mech.cowl, mech.tool, mech.can], [JOB.DONE, true, true, 0, false, CAN.HAND]);
  assert.equal(launch.state, LAUNCH_STATE.DEPART, 'cast off: the launch goes home by itself');
  assert.equal(launch.skiff.line, null, 'the line is let go');
  assert.equal(mechanicWantsEngineStopped(mech), false, 'the engine is the pilot\'s again');
});

/* ---------- how long it takes ---------- */

test('finishing the longest scenes takes a blink, not a frame budget\'s worth of seconds', () => {
  const eight = boarding('home', 8);
  const { crew, env } = crewAt('pier', MODE.UNLOAD, 10);
  startCrew(crew);
  live(dt => stepCrew(crew, env, dt), env, 3);
  live(dt => stepPassengers(eight.party, eight.env, dt), eight.env, 1);
  const startMs = performance.now();
  assert.equal(finishPassengers(eight.party, eight.env), true);
  assert.equal(finishCrew(crew, env), true);
  const tookMs = performance.now() - startMs;
  assert.ok(tookMs < 400, `eight passengers and ten pieces down a pier: ${tookMs.toFixed(0)} ms`);
});
