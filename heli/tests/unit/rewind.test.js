// The rewind: the state is plain data, snapshots cover the last thirty seconds, poses between them are smooth,
// and flying on from a snapshot repeats exactly what would have happened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deepEqual as sameData } from 'node:assert';      // loose: JSON turns -0 into 0, which is the same number to the rules
import { REWIND, STEP_S } from '../../js/model/config.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { createHistory, record, span, poseAt, restore } from '../../js/model/rewind.js';
import { fakeMap, emptySim, airborne, addEnemy, run, idle } from './sim-helpers.mjs';

const flat = fakeMap();

/** A busy half minute: gun, missile, flares, a Tor and a drone. Records as the loop does. */
function fight(seconds) {
  const state = emptySim(flat, { seed: 11 });
  airborne(state, flat, { agl: 300, speed: 60 });
  addEnemy(state, flat, 'geran2', 0, -1500, { up: 300 });
  addEnemy(state, flat, 'geran2', 300, -2500, { up: 300 });
  addEnemy(state, flat, 'strela', 0, -6000);
  addEnemy(state, flat, 'zu23', 200, -2600);
  const history = createHistory();
  const input = idle();
  for (let i = 0; i < seconds / STEP_S; i++) {
    script(input, state);
    stepSim(state, flat, input, STEP_S);
    record(history, state);
    state.events.length = 0;
  }
  return { state, history };
}
/** What the pilot does depends only on the state, so a restored run can repeat it. */
function script(input, state) {
  const beat = Math.round(state.t / STEP_S);
  input.sx = Math.sin(state.t * 0.4) * 0.5;
  input.sy = 0.2;
  input.lift = Math.sin(state.t) * 0.3;
  input.fireGun = beat % 120 < 60;
  if (beat % 100 === 0) input.cmd.push('missile');
  if (beat % 130 === 0) input.cmd.push('flare');
}

test('the state survives JSON unchanged', () => {
  const { state } = fight(12);
  sameData(JSON.parse(JSON.stringify(state)), state);
  const fresh = createSim(flat, 'convoy', { threats: 'real' });
  sameData(JSON.parse(JSON.stringify(fresh)), fresh);
});

test('the history keeps the last thirty seconds and no more', () => {
  const { state, history } = fight(45);
  const { from, to } = span(history);
  assert.ok(to <= state.t && state.t - to < REWIND.SNAPSHOT_EVERY_S + STEP_S);
  assert.ok(Math.abs(to - from - REWIND.SECONDS) < 1);
  assert.deepEqual(span(createHistory()), { from: 0, to: 0 });
  assert.equal(poseAt(createHistory(), 1), null);
  assert.equal(restore(createHistory(), 1), null);
});

test('flying on from a snapshot repeats exactly what happened the first time', () => {
  const { history } = fight(14);
  const text = JSON.stringify(history);
  const replays = [];
  for (let n = 0; n < 2; n++) {
    const state = restore(JSON.parse(text), 6);
    assert.ok(Math.abs(state.t - 6) < REWIND.SNAPSHOT_EVERY_S + 1e-6);
    assert.deepEqual(state.events, []);
    const input = idle();
    for (let i = 0; i < 8 / STEP_S; i++) {
      script(input, state);
      stepSim(state, flat, input, STEP_S);
      state.events.length = 0;
    }
    replays.push(JSON.stringify(state));
  }
  assert.equal(replays[0], replays[1]);
  // and it is what the flight without a rewind came to
  const straight = fight(14 + REWIND.SNAPSHOT_EVERY_S);
  const again = restore(JSON.parse(text), 6);
  const input = idle();
  while (again.t < straight.state.t - STEP_S / 2) {
    script(input, again);
    stepSim(again, flat, input, STEP_S);
    again.events.length = 0;
  }
  assert.equal(JSON.stringify(again), JSON.stringify(straight.state));
});

test('restoring forgets what came after, and later changes do not reach the snapshot', () => {
  const { history } = fight(10);
  const state = restore(history, 5);
  assert.ok(span(history).to <= 5 + 1e-6);
  state.heli.x = 12345;
  assert.notEqual(restore(history, 5).heli.x, 12345);
});

test('poses between snapshots lie between them, and angles turn the short way', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300, speed: 50, yaw: 6.2 });
  const history = createHistory();
  const path = [];
  run(state, flat, 2, (input, s) => {
    input.sx = 1;
    record(history, s);
    path.push({ t: s.t, x: heli.x, z: heli.z, yaw: heli.yaw });
  });
  for (const point of path.slice(0, -20)) {
    const pose = poseAt(history, point.t);
    assert.ok(Math.hypot(pose.heli.x - point.x, pose.heli.z - point.z) < 0.6);
    const off = Math.abs(((pose.heli.yaw - point.yaw) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
    assert.ok(off < 0.05, 'yaw off by ' + off);
  }
  const pose = poseAt(history, 1);
  assert.deepEqual(Object.keys(pose).sort(), ['assets', 'bases', 'crew', 'ents', 'felled', 'fires', 'flares', 'heli', 'ruins', 'shots', 't', 'tanker']);
});

test('a replay pose carries every entity, shot and flare that was there', () => {
  const { history } = fight(14);
  const { from, to } = span(history);
  let shots = 0, flares = 0;
  for (let t = from; t <= to; t += 0.05) {
    const pose = poseAt(history, t);
    shots = Math.max(shots, pose.shots.length);
    flares = Math.max(flares, pose.flares.length);
    for (const ent of pose.ents) assert.ok(Number.isFinite(ent.x + ent.y + ent.z + ent.yaw + ent.pitch + ent.roll) && ent.kind && ent.cls);
    for (const shot of pose.shots) assert.ok(Number.isFinite(shot.x + shot.y + shot.z + shot.vx));
  }
  assert.ok(shots > 0 && flares > 0);
});
