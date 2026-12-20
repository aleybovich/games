// The mechanic who mends a fuel leak (js/features/missions/mechanic/): where his launch appears, how it runs in on
// the plane, slows, makes fast and leaves; his work on the float from the launch and from a dock (the cowling, the
// spanner, the can), at a person's pace; and when the aircraft's engine is held stopped for him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { LAUNCH, LAUNCH_STATE, clearWaterM, createLaunch, launchStart, planing } from '../../js/features/missions/mechanic/launch-model.js';
import {
  CAN, JOB, MECHANIC, createMechanic, mechanicGone, mechanicWantsEngineStopped, placeAtDock, placeInLaunch, stepMechanic,
} from '../../js/features/missions/mechanic/mechanic-model.js';
import { cabinDeck, homeDeck, outpostDeck } from '../../js/features/missions/rescue/deck-model.js';
import { DOING, toLocal } from '../../js/features/missions/rescue/journey-model.js';
import { landingNow } from '../../js/features/missions/rescue/people-model.js';
import { pierLocal } from '../../js/features/missions/rescue/pier-model.js';
import { SKIFF_MODE } from '../../js/features/missions/rescue/skiff-model.js';
import { openSea, seededRand, straightShore } from './helpers/fake-terrain.js';
import { craftConfig } from '../../js/features/missions/shared/craft-config.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const AIRFRAMES = loadClassicScripts('js/api/airframes.js').AIRFRAMES;

const DT = 1 / 60;
/** The fastest he goes on his feet, and in the middle of a long step across a gap (m/s, over what he stands on). */
const TOP_SPEED_MS = 1.5;
const TOP_STEP_MS = 1.9;

function planeAt(x, z, yaw) {
  return { x, y: 2.2, z, yaw, pitch: 0.03, speed: 0, onWater: true };
}

/** Steps the mechanic for `seconds`, or until done(); each() after every step. -> the seconds it took. */
function live(mech, env, seconds, done, each) {
  let t = 0;
  for (; t < seconds && !(done && done()); t += DT) {
    env.timeS += DT;
    stepMechanic(mech, env, DT);
    if (each) each();
  }
  return t;
}

/* ---------- where the launch appears ---------- */

test('clear water along a bearing is measured in steps, up to the most asked for', () => {
  assert.equal(clearWaterM(openSea(), 0, 0, 1, 450), 450);
  const shore = straightShore(-200, 0.1); // land north of z = -200
  assert.equal(clearWaterM(shore, 0, 0, 0, 450), 450, 'bearing 0 is along +z: out to sea');
  const toShore = clearWaterM(shore, 0, 0, Math.PI, 450);
  assert.ok(toShore >= 150 && toShore <= 210, 'toward the shore: ' + toShore);
  assert.equal(toShore % LAUNCH.CLEAR_STEP_M, 0);
});

test('the launch appears far off on open water, on the first bearing that is clear all the way', () => {
  const craft = planeAt(100, -50, 0.4);
  const open = launchStart(openSea(), craft, 2);
  assert.deepEqual([open.bearing, open.awayM], [2, LAUNCH.START_M]);
  assert.ok(Math.abs(Math.hypot(open.x - craft.x, open.z - craft.z) - LAUNCH.START_M) < 1e-6);
  const shore = straightShore(-250, 0.1);
  for (const first of [0, 1, 2, 3, 4, 5, 6]) {
    const from = launchStart(shore, craft, first);
    assert.equal(from.awayM, LAUNCH.START_M, 'a bearing with clear water was found');
    assert.ok(shore(from.x, from.z) < -1, 'it starts afloat');
    for (let outM = 0; outM <= from.awayM; outM += 15) {
      const x = craft.x + (from.x - craft.x) * outM / from.awayM;
      const z = craft.z + (from.z - craft.z) * outM / from.awayM;
      assert.ok(shore(x, z) < -1, `the run in is all water: ${outM} m out`);
    }
  }
  const pond = (x, z) => (Math.hypot(x - 100, z + 50) < 120 ? -10 : 5);
  const near = launchStart(pond, craft, 0);
  assert.ok(near.awayM < LAUNCH.START_M && near.awayM >= LAUNCH.SLOW_AT_M, 'a small water: nearer, ' + near.awayM);
});

/* ---------- from the launch ---------- */

/** A mechanic in his launch 450 m from an aircraft stopped on open water. bearing: where he comes from (0 along +z). */
function calledOut(bearing, craftYaw = 0.5) {
  const plane = planeAt(300, -200, craftYaw);
  const from = launchStart(openSea(), plane, bearing);
  const launch = createLaunch(from.x, from.z, plane);
  const dx = from.x - plane.x;
  const dz = from.z - plane.z;
  const side = dx * Math.cos(plane.yaw) - dz * Math.sin(plane.yaw) >= 0 ? 1 : -1;
  const mech = createMechanic({ rand: seededRand(3) });
  placeInLaunch(mech, launch, side);
  return { mech, launch, env: { waveAt: () => 0, timeS: 0, plane }, plane, side };
}

test('the launch runs in on the plane, comes off it short of the aircraft and makes fast to the float on its side', () => {
  for (const bearing of [0.3, 2.2, 4.4]) {
    const { mech, launch, env, plane, side } = calledOut(bearing);
    const skiff = launch.skiff;
    assert.equal(mech.job, JOB.COMING);
    assert.equal(launch.state, LAUNCH_STATE.RUN);
    assert.equal(planing(launch), 1, 'already on the plane when it appears');
    assert.equal(mech.party.members[0].doing, DOING.IDLE);
    const states = new Set();
    let last = { x: skiff.x, z: skiff.z };
    let slowAtM = Infinity;
    const took = live(mech, env, 120, () => launch.state === LAUNCH_STATE.FAST, () => {
      states.add(launch.state);
      const moved = Math.hypot(skiff.x - last.x, skiff.z - last.z) / DT;
      assert.ok(moved <= LAUNCH.PLANE_MS + 0.5, 'never faster than a planing launch: ' + moved.toFixed(1));
      last = { x: skiff.x, z: skiff.z };
      if (launch.state === LAUNCH_STATE.CLOSE) slowAtM = Math.min(slowAtM, launch.awayM);
      if (launch.awayM < 12) assert.ok(skiff.speed <= LAUNCH.IDLE_MS + 1e-6, 'close in it idles: ' + skiff.speed.toFixed(1));
      assert.equal(mech.party.members[0].doing, DOING.SIT, 'he sits at the wheel');
      assert.equal(mechanicWantsEngineStopped(mech), true, 'no propeller turns while a boat comes alongside');
    });
    assert.equal(launch.state, LAUNCH_STATE.FAST, `from ${bearing}: on its line after ${took.toFixed(0)} s`);
    assert.ok(states.has(LAUNCH_STATE.RUN) && states.has(LAUNCH_STATE.CLOSE));
    assert.ok(took > LAUNCH.START_M / LAUNCH.PLANE_MS && took < 75, 'about three quarters of a minute: ' + took.toFixed(0) + ' s');
    assert.equal(planing(launch), 0, 'off the plane');
    const lies = toLocal(mech.party.craft, skiff.x, skiff.z, { x: 0, z: 0 });
    assert.equal(Math.sign(lies.x), side, 'on the side it came from');
    const offM = Math.hypot(skiff.x - plane.x, skiff.z - plane.z);
    assert.ok(offM < RESCUE.LINE_REACH_M + 6, 'within a throw of the line: ' + offM.toFixed(1) + ' m');
  }
});

test('from the launch: across onto the float, the cowling, the work, the can, back aboard, cast off and away', () => {
  const { mech, launch, env, plane, side } = calledOut(1.1);
  const party = mech.party;
  const member = party.members[0];
  const skiff = launch.skiff;
  const jobs = [];
  const did = new Set();
  const before = { x: 0, z: 0 };
  const at = { x: 0, z: 0 };
  const seen = { cowlS: 0, toolS: 0, pourS: 0, canOnFloat: false, repairedAt: null, fuelledAt: null };
  live(mech, env, 400, () => mechanicGone(mech), () => {
    if (jobs[jobs.length - 1] !== mech.job) jobs.push(mech.job);
    did.add(member.doing);
    if (mech.cowl === 1) seen.cowlS += DT;
    if (mech.tool) seen.toolS += DT;
    if (mech.can === CAN.POURING) seen.pourS += DT;
    if (mech.can === CAN.FLOAT) seen.canOnFloat = true;
    if (mech.repaired && seen.repairedAt === null) seen.repairedAt = env.timeS;
    if (mech.fuelled && seen.fuelledAt === null) seen.fuelledAt = env.timeS;
    if (mech.tool) assert.equal(mech.cowl, 1, 'the spanner is out only with the cowling open');
    if (member.frame === party.craft) {
      toLocal(party.craft, member.x, member.z, at);
      assert.equal(Math.sign(at.x), side, 'on the float the launch lies against');
      if (before.frame === party.craft) {
        const speed = Math.hypot(at.x - before.x, at.z - before.z) / DT;
        assert.ok(speed <= (member.doing === DOING.MOVE ? TOP_STEP_MS : TOP_SPEED_MS), `${member.doing}: ${speed.toFixed(2)} m/s along the float`);
      }
      if (member.doing === DOING.WORK) assert.ok(Math.abs(at.z - RESCUE.ENGINE_Z_M) < 0.05, 'at the engine: ' + at.z.toFixed(2));
      if (member.doing === DOING.POUR) assert.ok(Math.abs(at.z - RESCUE.FILLER_Z_M) < 0.05, 'at the filler: ' + at.z.toFixed(2));
      before.x = at.x;
      before.z = at.z;
    }
    before.frame = member.frame;
    if (mech.job !== JOB.DONE) assert.equal(mechanicWantsEngineStopped(mech), true, mech.job + ': the engine is held stopped');
  });
  assert.deepEqual(jobs, [JOB.COMING, JOB.BOARDING, JOB.WORKING, JOB.REFUEL, JOB.LEAVING, JOB.DONE]);
  for (const doing of [DOING.SIT, DOING.MOVE, DOING.WALK, DOING.WORK, DOING.POUR]) assert.ok(did.has(doing), 'he did ' + doing);
  assert.ok(Math.abs(seen.cowlS - (MECHANIC.OPEN_S + MECHANIC.WORK_S)) < 0.2, 'the cowling is open for the work: ' + seen.cowlS.toFixed(1) + ' s');
  assert.ok(Math.abs(seen.toolS - MECHANIC.WORK_S) < 0.2, 'the spanner: ' + seen.toolS.toFixed(1) + ' s');
  assert.ok(Math.abs(seen.pourS - MECHANIC.POUR_S) < 0.2, 'the can is tipped: ' + seen.pourS.toFixed(1) + ' s');
  assert.equal(seen.canOnFloat, true, 'the can stands on the float while he works');
  assert.ok(seen.repairedAt < seen.fuelledAt, 'the engine first, then the fuel');
  assert.deepEqual([mech.cowl, mech.tool, mech.can], [0, false, CAN.HAND], 'everything is put away');
  assert.equal(mechanicWantsEngineStopped(mech), false, 'cast off: the aircraft is the pilot\'s again');
  assert.equal(launch.state, LAUNCH_STATE.GONE);
  assert.equal(skiff.mode, SKIFF_MODE.ADRIFT);
  assert.equal(skiff.line, null, 'the line is let go');
  assert.ok(Math.hypot(skiff.x - plane.x, skiff.z - plane.z) > LAUNCH.GONE_M);
  assert.equal(planing(launch), 1, 'it left on the plane');
  assert.equal(member.frame, party.boat, 'he is in his launch');
  assert.ok(env.timeS > 60 && env.timeS < 200, 'the whole call takes ' + env.timeS.toFixed(0) + ' s');
});

/* ---------- from a dock ---------- */

/** A point of a deck's own axes in the world (the reverse of pierLocal). */
function deckPoint(deck, x, z) {
  const cos = Math.cos(deck.facing);
  const sin = Math.sin(deck.facing);
  return { x: deck.x + x * cos + z * sin, z: deck.z - x * sin + z * cos };
}

function lyingAt(deck, localX, localZ, off) {
  const at = deckPoint(deck, localX, localZ);
  return planeAt(at.x, at.z, deck.facing + Math.PI + off);
}

/**
 * The aircraft types: the missions' numbers for each (shared/craft-config.js) and how much further out than the
 * Beaver its middle line lies with a float against a dock (m; each dock's `out` is that way in its own axes).
 */
const CRAFTS = ['beaver', 'seaeagle'].map(id => ({
  id, cfg: craftConfig(AIRFRAMES[id]), outM: AIRFRAMES[id].floatOuterM - AIRFRAMES.beaver.floatOuterM,
}));

const DOCKS = [
  { name: 'a cabin dock', deck: cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 6 }), lie: [0, -4.0, Math.PI / 2], out: [0, -1] },
  { name: 'the home pontoon', deck: homeDeck({ x: 60, z: -90, heading: 0.8 }), lie: [0, 0, Math.PI], out: [1, 0] },
  { name: 'an outpost pier', deck: outpostDeck({ x: 1075, z: 500, facing: Math.PI / 2 }), lie: [-3.3, -6, 0], out: [-1, 0] },
];

test('at a dock: down the deck, onto the float against it, the work, and back to where he came from', () => {
  for (const { name, deck, lie, craft } of DOCKS.flatMap(dock => CRAFTS.map(c => ({ ...dock, name: `${dock.name}, ${c.id}`, craft: c })))) {
    const out = DOCKS.find(dock => dock.deck === deck).out;
    const mech = createMechanic({ rand: seededRand(5), cfg: craft.cfg });
    const env = { waveAt: () => 0, timeS: 0, plane: lyingAt(deck, lie[0] + out[0] * craft.outM, lie[1] + out[1] * craft.outM, lie[2]) };
    placeAtDock(mech, deck, env.waveAt);
    const party = mech.party;
    const member = party.members[0];
    const start = pierLocal(deck, member.x, member.z, { x: 0, z: 0 });
    assert.ok(Math.abs(start.x - deck.start.x) < 1e-6 && Math.abs(start.z - deck.start.z) < 1e-6, `${name}: he sets off from the shore end`);
    assert.equal(mech.job, JOB.WAITING);
    assert.equal(mech.launch, null);
    const jobs = [];
    let lowest = Infinity;
    let last = null;
    live(mech, env, 300, () => mech.job === JOB.DONE, () => {
      if (jobs[jobs.length - 1] !== mech.job) jobs.push(mech.job);
      lowest = Math.min(lowest, member.baseY);
      if (last) {
        const speed = Math.hypot(member.x - last.x, member.z - last.z) / DT;
        assert.ok(speed <= TOP_STEP_MS, `${name}: ${member.doing} at ${speed.toFixed(2)} m/s`);
      }
      last = { x: member.x, z: member.z };
      if (member.frame === party.craft) assert.equal(mechanicWantsEngineStopped(mech), true, 'on the float: the engine is stopped');
    });
    assert.deepEqual(jobs, [JOB.WAITING, JOB.BOARDING, JOB.WORKING, JOB.REFUEL, JOB.LEAVING, JOB.DONE], name);
    assert.ok(lowest > 0, `${name}: he keeps his feet dry (${lowest.toFixed(2)} m)`);
    assert.deepEqual([mech.repaired, mech.fuelled, mech.cowl, mech.tool, mech.can], [true, true, 0, false, CAN.HAND]);
    assert.equal(mechanicGone(mech), true, 'on foot he is gone as soon as he is off the float');
    assert.equal(mechanicWantsEngineStopped(mech), false);
    assert.equal(member.frame, party.dock, 'back on the deck');
    live(mech, env, 60);
    const end = pierLocal(deck, member.x, member.z, { x: 0, z: 0 });
    assert.ok(Math.hypot(end.x - deck.start.x, end.z - deck.start.z) < 0.05, `${name}: he walks back up the deck`);
    assert.ok(env.timeS < 150, `${name}: ${env.timeS.toFixed(0)} s in all`);
  }
});

test('at a dock he waits on the deck until a float lies against it; the engine is the pilot\'s until then', () => {
  const { deck } = DOCKS[0];
  const mech = createMechanic({ rand: seededRand(5) });
  const env = { waveAt: () => 0, timeS: 0, plane: lyingAt(deck, 0, -12, Math.PI / 2) };
  placeAtDock(mech, deck, env.waveAt);
  live(mech, env, 20);
  assert.equal(landingNow(mech.party, deck).ok, false, 'too far off for a step');
  assert.equal(mech.job, JOB.WAITING);
  assert.equal(mechanicWantsEngineStopped(mech), false);
  assert.equal(mech.party.members[0].frame, mech.party.dock);
  assert.ok(RESCUE.STEP_REACH_M <= 1.3, 'a step, not a leap');
  env.plane = lyingAt(deck, 0, -4.0, Math.PI / 2);
  live(mech, env, 300, () => mech.job === JOB.DONE);
  assert.equal(mech.job, JOB.DONE, 'brought alongside, the work is done');
});
