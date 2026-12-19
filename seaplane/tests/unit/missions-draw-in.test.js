// A line from the dock (js/features/missions/shared/draw-in-model.js): somebody waits on a deck for a float and the
// aircraft lies a few metres off where the pilot cannot bring it in (a fuel leak keeps the engine from starting on the
// water, or the work holds it stopped). They throw a line and draw it in to the fenders. Also the one rule for
// "close enough" that the mechanic and the passengers share (people-model.js comeAlongside / canGetOut).
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import {
  JOB, createMechanic, mechanicHoldsLine, mechanicLineReady, mechanicWaitsForFloat, mechanicWantsMooring, placeAtDock,
  stepMechanic,
} from '../../js/features/missions/mechanic/mechanic-model.js';
import { cabinDeck } from '../../js/features/missions/rescue/deck-model.js';
import {
  arriveOnDeck, askAboard, createPassengers, stepPassengers, waitsForFloat as passengersWaitForFloat,
} from '../../js/features/missions/passengers/passengers-model.js';
import {
  PHASE, canGetOut, createParty, lineThrower, placeAboard, placeOnDeck, startAshore, startBoarding, stepParty, waitsForFloat,
} from '../../js/features/missions/rescue/people-model.js';
import { landingPlan, nearestGap, pierLocal, pierWorld } from '../../js/features/missions/rescue/pier-model.js';
import { DRAW_IN, LINE, decideLine, drawInTarget, lineForParty } from '../../js/features/missions/shared/draw-in-model.js';
import { seededRand } from './helpers/fake-terrain.js';

const DT = 1 / 60;
const DECK = cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 6 });

/**
 * The aircraft stopped off the head of the cabin dock, side on, a float `gapM` from the deck's edge (on this deck the
 * float's middle line lies 2.85 m nearer the dock than the aircraft's middle). turn: off side on (rad).
 */
function lyingOff(gapM, turn = 0) {
  const z = -(gapM + 2.85);
  const at = pierWorld(DECK, 0, z, { x: 0, z: 0 });
  return { x: at.x, y: 2.2, z: at.z, yaw: DECK.facing + Math.PI + Math.PI / 2 + turn, pitch: 0.03, speed: 0, onWater: true };
}

function gapOf(plane) {
  return nearestGap(DECK, plane, {}).gapM;
}

/* ---------- the decision ---------- */

test('a line is thrown only to an aircraft the pilot cannot bring in, lying a few metres off and nearly stopped', () => {
  const ask = { waiting: true, cannotTaxi: true, gapM: 2.5, speedMs: 0.1, afloat: true };
  assert.equal(decideLine(ask), LINE.DRAWING);
  assert.equal(decideLine({ ...ask, waiting: false }), LINE.NONE, 'nobody waits for a float');
  assert.equal(decideLine({ ...ask, cannotTaxi: false }), LINE.NONE, 'the pilot can taxi in');
  assert.equal(decideLine({ ...ask, afloat: false }), LINE.NONE, 'not on the water');
  assert.equal(decideLine({ ...ask, gapM: RESCUE.STEP_REACH_M }), LINE.NONE, 'within a step: alongside, no line needed');
  assert.equal(decideLine({ ...ask, gapM: RESCUE.STEP_REACH_M + 0.05 }), LINE.DRAWING, 'just past a step');
  assert.equal(decideLine({ ...ask, gapM: DRAW_IN.REACH_M }), LINE.DRAWING, 'as far as a line reaches');
  assert.equal(decideLine({ ...ask, gapM: DRAW_IN.REACH_M + 0.1 }), LINE.TOO_FAR);
  assert.equal(decideLine({ ...ask, speedMs: RESCUE.BERTH_PLANE_MAX_MS }), LINE.NONE, 'going by: no line');
  assert.ok(DRAW_IN.REACH_M >= 5 && DRAW_IN.REACH_M <= 7, 'about six metres');
});

test('the line draws the aircraft straight in, keeping its heading, until a float lies against the fenders', () => {
  for (const [gapM, turn] of [[1.6, 0], [3, 0], [5.5, 0], [2.5, 0.35], [4, -0.3]]) {
    const craft = lyingOff(gapM, turn);
    const near = nearestGap(DECK, craft, {});
    if (!turn) assert.ok(Math.abs(near.gapM - gapM) < 1e-6, 'side on: the float lies gapM off');
    const to = drawInTarget(DECK, craft, near, {});
    assert.equal(to.pullMs, DRAW_IN.PULL_MS);
    assert.ok(Math.abs(((to.headingDeg - (-craft.yaw * 180 / Math.PI)) % 360 + 360) % 360) < 1e-6, 'no turn');
    assert.ok(to.headingDeg >= 0 && to.headingDeg < 360);
    const drawn = { x: to.x, z: to.z, yaw: craft.yaw };
    const after = gapOf(drawn);
    // the nearest spot ends TO_GAP_M off; no other spot of either float comes nearer the boards
    assert.ok(after >= DRAW_IN.TO_GAP_M - 1e-6 && after <= DRAW_IN.TO_GAP_M + 0.05, `${gapM} m off, turned ${turn}: ${after.toFixed(3)} m`);
    assert.ok(after <= RESCUE.STEP_REACH_M, 'within a step: alongside');
    const moved = Math.hypot(to.x - craft.x, to.z - craft.z);
    assert.ok(moved <= near.gapM - DRAW_IN.TO_GAP_M + 1e-6, 'moved no farther than the gap closed');
  }
});

test('pierWorld is pierLocal backward, and the nearest gap is the nearest of the spots landingPlan weighs', () => {
  const local = pierLocal(DECK, 12.5, -3.25, { x: 0, z: 0 });
  const back = pierWorld(DECK, local.x, local.z, { x: 0, z: 0 });
  assert.ok(Math.abs(back.x - 12.5) < 1e-9 && Math.abs(back.z + 3.25) < 1e-9);
  for (const [gapM, turn] of [[2, 0], [0.9, 0.3], [4, -0.4]]) {
    const craft = lyingOff(gapM, turn);
    const near = nearestGap(DECK, craft, {});
    const landing = landingPlan(DECK, craft, {});
    // landingPlan takes, of the spots about as near, the one nearest the door
    assert.ok(near.gapM <= landing.gapM + 1e-9 && landing.gapM - near.gapM < 0.3, `${gapM} m, turned ${turn}`);
    assert.ok([1, -1].includes(near.side));
  }
});

/* ---------- a party at a deck ---------- */

function passengersOnDeck(plane) {
  const party = createParty({ count: 2, rand: seededRand(3), calm: true });
  placeOnDeck(party, DECK, () => 0);
  startBoarding(party);
  const env = { waveAt: () => 0, timeS: 0, plane };
  stepParty(party, env, DT);
  return { party, env };
}

test('the line is COMING until the one who throws it stands at the edge, then draws; where it is made fast is kept', () => {
  const { party, env } = passengersOnDeck(lyingOff(3));
  assert.equal(waitsForFloat(party), true, 'boarding from a deck: they wait for a float');
  assert.equal(lineForParty(party, true, true, false), null);
  assert.equal(party.line, LINE.COMING);
  const to = lineForParty(party, true, true, true);
  assert.equal(party.line, LINE.DRAWING);
  assert.ok(to && to.pullMs === DRAW_IN.PULL_MS);
  const at = { ...party.lineAt };
  env.plane.x += 0.4; // drawn a little way in: the line stays made fast where it was
  stepParty(party, env, DT);
  lineForParty(party, true, true, true);
  assert.deepEqual({ ...party.lineAt }, at);
  assert.equal(lineForParty(party, true, false, true), null, 'the engine runs again: the pilot brings it in');
  assert.equal(party.line, LINE.NONE);
  env.plane = lyingOff(DRAW_IN.REACH_M + 1);
  stepParty(party, env, DT);
  assert.equal(lineForParty(party, true, true, true), null);
  assert.equal(party.line, LINE.TOO_FAR);
});

test('somebody on the deck throws it: passengers once the first is down on it; nobody on the deck, no line', () => {
  // passengers coming down from the cabin: asked aboard, they wait for a float, but nobody throws a line until the
  // first of them stands on the deck
  const deck = cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 15 });
  const party = createPassengers({ count: 3, rand: seededRand(11) });
  const env = { waveAt: () => 0, timeS: 0, plane: { ...lyingOff(3), x: 0, z: 0 } };
  arriveOnDeck(party, deck, env.waveAt);
  askAboard(party);
  assert.equal(passengersWaitForFloat(party), true);
  assert.equal(lineThrower(party), null, 'all still on the way down');
  let firstDownS = null;
  for (let t = 0; t < 120 && firstDownS === null; t += DT) {
    env.timeS += DT;
    stepPassengers(party, env, DT);
    if (lineThrower(party)) firstDownS = t;
  }
  assert.ok(firstDownS > 1, 'the first is down on the deck after ' + firstDownS);
  const thrower = lineThrower(party);
  assert.equal(thrower.frame, party.dock);
  // getting out at a deck with nobody up on it yet: nobody waits there to throw a line (the leak's REPAIR brings one)
  const out = createParty({ count: 2, rand: seededRand(3) });
  placeAboard(out);
  stepParty(out, { waveAt: () => 0, timeS: 0, plane: lyingOff(3) }, DT);
  startAshore(out, DECK, () => 0);
  assert.equal(out.phase, PHASE.ASHORE);
  assert.equal(waitsForFloat(out), false);
  assert.equal(lineForParty(out, waitsForFloat(out), true), null);
  assert.equal(out.line, LINE.NONE);
});

/**
 * Lives the mechanic at the cabin dock with the aircraft `gapM` off and its engine dead, the core's side played here:
 * a line made fast draws the aircraft toward it at most at its pullMs, a mooring holds it. -> what was seen.
 */
function mechanicWithDeadEngine(gapM, seconds = 300) {
  const mech = createMechanic({ rand: seededRand(5) });
  const env = { waveAt: () => 0, timeS: 0, plane: lyingOff(gapM) };
  placeAtDock(mech, DECK, env.waveAt);
  const seen = { lines: [], fastest: 0, nearest: Infinity, jobs: [], heldLine: false, drawnBeforeEdge: false };
  for (let t = 0; t < seconds && mech.job !== JOB.DONE; t += DT) {
    env.timeS += DT;
    stepMechanic(mech, env, DT);
    const to = lineForParty(mech.party, mechanicWaitsForFloat(mech), true, mechanicLineReady(mech));
    if (seen.lines[seen.lines.length - 1] !== mech.party.line) seen.lines.push(mech.party.line);
    if (seen.jobs[seen.jobs.length - 1] !== mech.job) seen.jobs.push(mech.job);
    if (mechanicHoldsLine(mech)) seen.heldLine = true;
    if (to && !mech.atEdge && mech.job === JOB.WAITING) seen.drawnBeforeEdge = true;
    if (to) {
      const dx = to.x - env.plane.x;
      const dz = to.z - env.plane.z;
      const step = Math.min(Math.hypot(dx, dz), to.pullMs * DT);
      const d = Math.hypot(dx, dz) || 1;
      env.plane.x += dx / d * step;
      env.plane.z += dz / d * step;
      env.plane.speed = step / DT;
      seen.fastest = Math.max(seen.fastest, env.plane.speed);
    } else {
      env.plane.speed = 0; // stopped, or held by the mooring (mechanicWantsMooring)
    }
    seen.nearest = Math.min(seen.nearest, gapOf(env.plane));
  }
  seen.job = mech.job;
  seen.mech = mech;
  return seen;
}

test('the owner\'s case: a leak, the engine dead, 1-6 m off the dock, he throws a line, draws it in and mends it', () => {
  for (const gapM of [1.3, 2, 4, 5.8]) {
    const seen = mechanicWithDeadEngine(gapM);
    assert.equal(seen.job, JOB.DONE, `${gapM} m off: the leak is mended (${seen.jobs.join(' > ')})`);
    assert.deepEqual(seen.lines.slice(0, 3), [LINE.COMING, LINE.DRAWING, LINE.NONE], `${gapM} m: ${seen.lines.join(' > ')}`);
    assert.equal(seen.drawnBeforeEdge, false, 'the line is thrown from the edge, not from up the deck');
    assert.equal(seen.heldLine, true, 'he holds the line at the edge');
    assert.ok(seen.fastest <= DRAW_IN.PULL_MS + 1e-9, 'drawn in at a person\'s pace');
    assert.ok(seen.nearest >= DRAW_IN.TO_GAP_M - 0.02, `never into the boards: ${seen.nearest.toFixed(2)} m`);
  }
});

test('too far off for a line, he waits on the deck and says so; the line is never thrown', () => {
  const seen = mechanicWithDeadEngine(DRAW_IN.REACH_M + 1.5, 40);
  assert.equal(seen.job, JOB.WAITING);
  assert.deepEqual(seen.lines, [LINE.TOO_FAR]);
  assert.equal(seen.mech.atEdge, false, 'he does not go down for nothing');
  assert.equal(mechanicWantsMooring(seen.mech), false);
});

/* ---------- one rule for close enough ---------- */

test('the mechanic and the passengers find a float close enough by the same rule', () => {
  for (const [gapM, turn] of [[0.6, 0], [0.95, 0.2], [1.15, 0], [1.3, 0], [2, 0], [0.9, -0.5]]) {
    const plane = lyingOff(gapM, turn);
    const { party, env } = passengersOnDeck({ ...plane });
    const mech = createMechanic({ rand: seededRand(5) });
    const menv = { waveAt: () => 0, timeS: 0, plane: { ...plane } };
    placeAtDock(mech, DECK, menv.waveAt);
    for (let t = 0; t < 0.5; t += DT) {
      env.timeS += DT;
      menv.timeS += DT;
      stepParty(party, env, DT);
      stepMechanic(mech, menv, DT);
    }
    const label = `${gapM} m off, turned ${turn}`;
    assert.equal(mech.party.alongside, party.alongside, label + ': alongside');
    assert.equal(canGetOut(mech.party), canGetOut(party), label + ': may step out');
    assert.equal(party.alongside, gapOf(plane) <= RESCUE.STEP_REACH_M, label);
    assert.equal(mechanicWantsMooring(mech), mech.party.alongside, label + ': moored while a float is against the deck for him');
  }
});
