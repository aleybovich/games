// The second helicopter (model/wingman.js), the talk on the radio (model/chatter.js) and the shorter waits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../../js/model/sim.js';
import { newWing, orderWing } from '../../js/model/wingman.js';
import { newTalk } from '../../js/model/chatter.js';
import { createHistory, record, poseAt } from '../../js/model/rewind.js';
import { WING, HURRY, TALK } from '../../js/model/config.js';
import { fakeMap, emptySim, airborne, addEnemy, run, ofType } from './sim-helpers.mjs';

const flat = fakeMap();
/** The player up, the second helicopter beside, and nothing else. */
function pair(at = {}) {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 200, ...at });
  heli.autoTarget = false;
  state.wing = newWing(state, flat);
  state.talk = newTalk(4);
  return state;
}
const said = events => ofType(events, 'radio').map(event => event.text);

test('it flies in the missions against drones and in no other, and waits for the player to lift off', () => {
  for (const [id, flies] of [['first-watch', true], ['odesa-night', true], ['jets', true], ['long-night', true], ['convoy', false], ['delta-boats', false], ['kinburn', false], ['spotter', false]]) {
    assert.equal(Boolean(createSim(flat, id, { seed: 2 }).wing), flies, id);
  }
  const state = createSim(flat, 'first-watch', { seed: 2 });
  run(state, flat, 120);
  assert.equal(state.wing.mode, 'hold');
  assert.equal(state.wing.kills, 0);
  assert.ok(Math.hypot(state.wing.x - state.heli.x, state.wing.z - state.heli.z) < WING.HOLD_M * 2, 'it stays over the base');
});

test('it goes for a slow drone and shoots it down: its own kill, not the player\'s', () => {
  const state = pair(), ent = addEnemy(state, flat, 'geran2', 6000, -6000, { up: 300, yaw: Math.PI });
  const events = run(state, flat, 240);
  assert.equal(ent.alive, false);
  assert.equal(state.wing.kills, 1);
  assert.deepEqual([state.score, state.kills], [0, {}]);
  assert.equal(ofType(events, 'kill')[0].by, 'wing');
  assert.ok(ofType(events, 'gun').every(event => event.from === -2));
  assert.ok(said(events).some(text => text.startsWith('Two:')), 'and says so');
});

test('it leaves the jets, and the drone the player has marked and is on', () => {
  const state = pair();
  addEnemy(state, flat, 'geran3', 3000, -9000, { up: 1500, yaw: Math.PI });
  const mine = addEnemy(state, flat, 'geran2', 0, -1500, { up: 200, speed: 0 }), other = addEnemy(state, flat, 'geran2', 9000, -9000, { up: 200, speed: 0 });
  state.heli.targetId = mine.id;
  run(state, flat, 5);
  assert.equal(state.wing.targetId, other.id);
});

test('out of rounds it lands at a base, is rearmed, and comes back', () => {
  const state = pair(), base = state.bases[0];
  Object.assign(state.heli, { x: base.x + 5000, z: base.z });
  Object.assign(state.wing, { x: base.x + 3000, z: base.z, gun: 0, mode: 'cover' });
  let stood = false;
  run(state, flat, 200, (input, s) => { stood = stood || s.wing.mode === 'pad'; });
  assert.ok(stood);
  assert.equal(state.wing.gun, WING.ROUNDS);
  assert.equal(state.wing.mode, 'cover');
  assert.ok(state.wing.y > flat.heightAt(0, 0) + 50, 'in the air again');
});

test('in formation it keeps near, never under its floor, and never turns or climbs as no helicopter could', () => {
  const state = pair({ speed: 60 });
  let last = null, far = 0;
  run(state, flat, 120, (input, s, i) => {
    input.sy = 0.5; input.sx = Math.sin(i / 400) * 0.6;
    const wing = s.wing;
    if (last) assert.ok(Math.hypot(wing.x - last.x, wing.z - last.z) < 4 && Math.abs(wing.y - last.y) < 1, 'no jumps');
    last = { x: wing.x, y: wing.y, z: wing.z };
    if (i > 1800) far = Math.max(far, Math.hypot(wing.x - s.heli.x, wing.z - s.heli.z));
    assert.ok(wing.y > flat.heightAt(0, 0) + WING.FLOOR_M - 30);
  });
  assert.ok(far < 1200, `${far.toFixed(0)} m away`);
});

test('the talk keeps its distance from Control, tells no small talk twice, and fills every blank', () => {
  const again = createSim(flat, 'odesa-night', { seed: 5 });
  airborne(again, flat, { x: again.heli.x, z: again.heli.z, agl: 150 });
  let at = -99;
  const idle = [];
  for (let s = 0; s < 900; s++) for (const event of ofType(run(again, flat, 1), 'radio')) {
    assert.ok(!/[{}]|undefined|NaN/.test(event.text), event.text);
    if (event.from === 'chatter') {
      assert.ok(s - at >= TALK.GAP_S - 2, `${event.text}: ${s - at} s after the last`);
      if (/moped|office|tea|week/.test(event.text)) idle.push(event.text);
    }
    at = s;
  }
  assert.equal(new Set(idle).size, idle.length);
});

test('with the sky empty and the player up, the next wave does not keep them waiting', () => {
  const state = createSim(flat, 'first-watch', { seed: 3 });
  airborne(state, flat, { x: state.heli.x, z: state.heli.z, agl: 150 });
  state.wing = null;
  run(state, flat, 5);
  const waves = state.groups.length;
  for (const ent of state.ents) ent.alive = false;
  run(state, flat, HURRY.NEXT_S + 3);
  assert.equal(state.groups.length, waves + 1);
});

test('the replay shows it where it was', () => {
  const state = pair({ speed: 40 }), history = createHistory();
  run(state, flat, 4, (input, s) => record(history, s));
  const pose = poseAt(history, 2);
  assert.ok(Number.isFinite(pose.wing.x + pose.wing.yaw) && Math.hypot(pose.wing.x - state.wing.x, pose.wing.z - state.wing.z) > 10);
});

test('nobody wins without the player: a hop and a wait on the pad, or a hover with no shot fired', () => {
  for (const [name, stick] of [['hop', (input, s) => { input.lift = s.t < 6 ? 1 : s.heli.landed ? 0 : -1; }], ['hover', (input, s) => { input.lift = s.heli.agl < 60 ? 1 : 0; }]]) {
    for (const seed of [1, 2]) {
      const state = createSim(flat, 'first-watch', { seed });
      run(state, flat, 900, stick);
      assert.ok(!state.mission.objectives[0].done, `${name}, seed ${seed}`);
      assert.ok(state.wing.kills <= WING.LEAD, `${name}, seed ${seed}: ${state.wing.kills}`);
    }
  }
});

test('the last drone is the player\'s when the player is on it, and in the air it starts beside the player', () => {
  const state = pair(), ent = addEnemy(state, flat, 'geran2', 0, -1500, { up: 200, speed: 0 });
  state.wing.mode = 'hunt';
  state.wing.targetId = ent.id;
  state.heli.targetId = ent.id;
  run(state, flat, 4, (input, s) => { s.heli.targetId = ent.id; });
  assert.equal(state.wing.targetId, 0);
  assert.equal(ent.alive, true);
  const jets = createSim(flat, 'jets', { seed: 1 });
  assert.ok(Math.hypot(jets.wing.x - jets.heli.x, jets.wing.y - jets.heli.y, jets.wing.z - jets.heli.z) < 200);
});

test('told to stay it leaves what is far from the player alone, and told to hunt it goes', () => {
  const state = pair();
  addEnemy(state, flat, 'geran2', 12000, -9000, { up: 300, yaw: 0 });
  assert.equal(orderWing(state, 'stay'), true);
  assert.equal(orderWing(state, 'stay'), false, 'it knows');
  const events = run(state, flat, 20);
  assert.equal(state.wing.targetId, 0);
  assert.ok(said(events).some(text => /staying close|on your wing/.test(text)), 'and it answers');
  orderWing(state, 'hunt');
  run(state, flat, 5);
  assert.equal(state.wing.mode, 'hunt');
});

test('sent to a place in flight it hurries there, stops most of what comes, and comes back when called', () => {
  const state = pair(), place = state.assets[0];
  state.wing.x = place.x + 9000;
  state.wing.z = place.z;
  assert.equal(orderWing(state, 'guard', 'nowhere'), false);
  assert.equal(orderWing(state, 'guard', place.id), true);
  const events = run(state, flat, 130);
  assert.ok(Math.hypot(state.wing.x - place.x, state.wing.z - place.z) < WING.HOLD_M * 3, 'nine kilometres in two minutes');
  assert.ok(said(events).some(text => text.includes(place.name)));
  for (let i = 0; i < 4; i++) addEnemy(state, flat, 'geran2', place.x + 6000 + i * 300, place.z, { up: 300, yaw: -Math.PI / 2 }).goalAsset = place.id;
  run(state, flat, 420);
  const got = state.wing.guarded[place.id].kills;
  assert.ok(got >= 1 && got <= 3, `its share of four: ${got}`);
  orderWing(state, 'stay');
  assert.equal(state.wing.post, null);
  assert.equal(state.wing.guarded[place.id].kills, got, 'what it did there stays counted there');
});

test('an order while it rearms waits until it is done', () => {
  const state = pair();
  Object.assign(state.wing, { mode: 'pad', busyT: 0, baseId: state.bases[0].id });
  orderWing(state, 'guard', state.assets[0].id);
  assert.equal(state.wing.mode, 'pad');
  run(state, flat, WING.REARM_S + 5);
  assert.equal(state.wing.mode, 'cover');
  assert.equal(state.wing.post.goal, state.assets[0].id);
});

test('on guard it does its part of every wave, not of the first alone', () => {
  const state = pair(), place = state.assets[0], stopped = [];
  Object.assign(state.wing, { x: place.x, z: place.z });
  orderWing(state, 'guard', place.id);
  for (let wave = 0; wave < 4; wave++) {
    const before = state.wing.kills;
    for (let i = 0; i < 4; i++) addEnemy(state, flat, 'geran2', place.x + 6000 + i * 400, place.z, { up: 300, yaw: -Math.PI / 2 }).goalAsset = place.id;
    state.wing.gun = WING.ROUNDS;
    run(state, flat, 300);
    state.ents.length = 0;
    stopped.push(state.wing.kills - before);
  }
  assert.ok(stopped[2] >= 1 && stopped[3] >= 1, stopped.join(' '));
});

test('it goes nowhere before the player lifts off, whatever it is told, and says so', () => {
  const state = createSim(flat, 'first-watch', { seed: 2 }), asset = state.assets[0];
  run(state, flat, 10);
  orderWing(state, 'guard', asset.id);
  const events = run(state, flat, 60);
  assert.ok(said(events).some(text => /as you are up|you lift off/.test(text)), said(events).join('|'));
  assert.ok(Math.hypot(state.wing.x - state.heli.x, state.wing.z - state.heli.z) < WING.HOLD_M * 2);
  assert.equal(state.wing.kills, 0);
});

test('an order is answered also when there is something to shoot at', () => {
  const state = pair();
  addEnemy(state, flat, 'geran2', 3000, -3000, { up: 300, yaw: 0 });
  orderWing(state, 'stay');
  assert.ok(said(run(state, flat, 15)).some(text => /staying close|I stay there/.test(text)));
});

test('sent after one drone it leaves the nearer ones, shoots it down, and goes back to its order', () => {
  const state = pair(), far = addEnemy(state, flat, 'orlan', 9000, -9000, { up: 2300, speed: 0 }), near = addEnemy(state, flat, 'geran2', 2500, -2500, { up: 300, speed: 0 });
  orderWing(state, 'stay');
  assert.equal(orderWing(state, 'take', far.id), true);
  assert.equal(orderWing(state, 'take', far.id), false, 'once is enough');
  const events = run(state, flat, 25);
  assert.equal(state.wing.targetId, far.id);
  assert.ok(said(events).some(text => /^Two: .*Orlan/.test(text)), said(events).join(' | '));
  run(state, flat, 420, () => { near.x = 60000; });
  assert.equal(far.alive, false);
  assert.deepEqual([state.wing.prey, state.wing.order], [0, 'stay']);
});
test('it is not sent after a jet or a gunship, and can be called off', () => {
  const state = pair(), jet = addEnemy(state, flat, 'geran3', 3000, -9000, { up: 900 }), ka52 = addEnemy(state, flat, 'ka52', 3000, -9000, { up: 300 }), slow = addEnemy(state, flat, 'geran2', 9000, -9000, { up: 300, speed: 0 });
  assert.equal(orderWing(state, 'take', jet.id), false);
  assert.equal(orderWing(state, 'take', ka52.id), false);
  assert.equal(orderWing(state, 'take', slow.id), true);
  assert.equal(orderWing(state, 'take', 0), true);
  assert.deepEqual([state.wing.prey, state.wing.targetId, state.wing.order], [0, 0, 'hunt']);
  run(state, flat, 5);
  assert.equal(state.wing.targetId, 0, 'called off, it does not pick the same one again');
  orderWing(state, 'take', slow.id);
  assert.equal(orderWing(state, 'hunt'), true, 'the button frees it too');
  assert.equal(state.wing.prey, 0);
});
