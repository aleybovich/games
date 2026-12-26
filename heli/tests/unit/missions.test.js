// Every mission can be set up and flown without a bad number anywhere, a scripted pilot wins the first one, and
// each way to win and to lose works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP_S } from '../../js/model/config.js';
import { BASES } from '../../js/model/places.js';
import { createSim, stepSim, MISSIONS, missionById } from '../../js/model/sim.js';
import { killEntity } from '../../js/model/weapons.js';
import { makeRandom } from '../../js/model/rng.js';
import { createPilot, pilotStep } from '../harness/pilot.mjs';
import { fakeMap, run, ofType, notFinite, idle } from './sim-helpers.mjs';

// roughly the real coast: Russian-held ground south of the river and on the spit, sea to the south
const coast = fakeMap({
  height: (x, z) => (z > 20000 && x < 40000 ? 0 : 35 + 6 * Math.sin(x / 900) * Math.cos(z / 1100)),
  water: (x, z) => z > 20000 && x < 40000,
  occupied: (x, z) => x > 40000 && z > -12000 || (z > 8000 && x > -30000),
});
/** Stands a landed helicopter on its feet at an open base so that the last objective can be met. */
function parkAtHome(state) {
  const heli = state.heli, base = state.bases[0];
  Object.assign(heli, { x: base.x, z: base.z, landed: true, baseId: base.id, speed: 0, vs: 0, fuelL: 1000 });
}
function killAll(state, test) {
  for (const ent of state.ents) if (ent.alive && test(ent)) killEntity(state, ent, 'other');
}

test('the list has the eight missions, each with what the screens show', () => {
  assert.deepEqual(MISSIONS.map(mission => mission.id),
    ['first-watch', 'spotter', 'odesa-night', 'jets', 'delta-boats', 'kinburn', 'convoy', 'long-night']);
  for (const mission of MISSIONS) {
    assert.ok(mission.title && mission.summary && !mission.summary.includes('\n'));
    assert.ok(mission.hour >= 0 && mission.hour < 24);
    assert.ok(BASES.some(base => base.id === mission.baseId), mission.id);
    assert.ok(mission.briefing.length >= 2 && mission.briefing.length <= 4);
    assert.equal(typeof mission.threatsNeeded, 'boolean');
    assert.equal(missionById(mission.id), mission);
  }
  assert.throws(() => createSim(coast, 'no-such-mission'));
});

test('every mission runs for a minute with nothing but finite numbers in the state', () => {
  for (const mission of MISSIONS) for (const threats of ['off', 'real']) {
    const state = createSim(coast, mission.id, { seed: 5, threats });
    assert.equal(notFinite(state), '', mission.id);
    for (let second = 0; second < 60; second++) {
      run(state, coast, 1, (input, s, i) => {
        input.lift = second < 8 ? 1 : 0;
        input.sy = 1;
        input.sx = second % 7 === 3 ? 0.6 : 0;
        input.fireGun = second % 5 === 0;
        if (i === 0) input.cmd.push(['missile', 'rockets', 'flare', 'target'][second % 4]);
      });
      assert.equal(notFinite(state), '', mission.id + ' at ' + second + ' s');
    }
  }
});

test('wild flying in every mission never breaks the state', () => {
  const commands = ['missile', 'rockets', 'flare', 'target', 'land'];
  for (const mission of MISSIONS) {
    const random = makeRandom(41);
    const state = createSim(coast, mission.id, { seed: 9, threats: 'real', fuel: 'real' });
    const input = idle();
    for (let i = 0; i < 240 / STEP_S; i++) {
      if (i % 45 === 0) {
        input.sx = random() * 2 - 1;
        input.sy = random() * 1.6 - 0.6;
        input.lift = random() * 2 - 1;
        input.fireGun = random() < 0.4;
        input.cmd.push(commands[Math.floor(random() * commands.length)]);
      }
      stepSim(state, coast, input, STEP_S);
      state.events.length = 0;
      if (i % 300 === 0) assert.equal(notFinite(state), '', mission.id);
    }
    assert.equal(notFinite(state), '', mission.id);
  }
});

test('the commands are emptied by every step', () => {
  const state = createSim(coast, 'first-watch', {});
  const input = idle();
  input.cmd.push('flare', 'missile');
  stepSim(state, coast, input, STEP_S);
  assert.equal(input.cmd.length, 0);
});

test('a scripted pilot wins the first mission: shoots the wave down, lands, and the sortie ends', () => {
  const state = createSim(coast, 'first-watch', { seed: 7 });
  const pilot = createPilot();
  const input = idle();
  const ends = [];
  while (!state.mission.result && state.t < 1500) {
    pilotStep(pilot, state, coast, input);
    stepSim(state, coast, input, STEP_S);
    ends.push(...ofType(state.events, 'end'));
    state.events.length = 0;
  }
  assert.equal(state.mission.result, 'won');
  assert.equal(ends.length, 1);
  assert.ok(state.kills.geran2 >= 3, 'kills ' + JSON.stringify(state.kills));
  assert.ok(state.heli.landed && state.heli.baseId);
  assert.ok(state.mission.objectives.every(objective => objective.done && !objective.failed));
});

test('a defended place losing its last hit loses the sortie', () => {
  const state = createSim(coast, 'first-watch', {});
  state.assets.find(asset => asset.id === 'mykolaiv-port').hp = 0;
  const events = run(state, coast, 0.1);
  assert.deepEqual(ofType(events, 'end'), [{ type: 'end', result: 'lost', reason: 'asset' }]);
});

test('the spotter mission is lost when the strike comes and won when the Orlan and the Lancets are down', () => {
  const lost = createSim(coast, 'spotter', { fuel: 'off' });
  // the helicopter waits in the air, out of the way
  Object.assign(lost.heli, { landed: false, baseId: null, y: 900, agl: 800, x: lost.heli.x - 20000 });
  assert.equal(ofType(run(lost, coast, 420), 'end')[0].reason, 'strike');
  const won = createSim(coast, 'spotter', {});
  run(won, coast, 125);              // (the Lancets come 85 to 120 seconds in)
  killAll(won, () => true);
  parkAtHome(won);
  assert.equal(ofType(run(won, coast, 5), 'end')[0].result, 'won');
});

test('boats that reach the bank count, and the third one loses the mission', () => {
  const state = createSim(coast, 'delta-boats', { threats: 'off' });
  run(state, coast, 1);
  const boats = state.ents.filter(ent => ent.kind === 'boat');
  assert.equal(boats.length, 3);
  for (const boat of boats) boat.ai.arrived = true;
  assert.equal(ofType(run(state, coast, 1), 'end')[0].reason, 'boats');
});

test('the ground missions can be won with threats off, when nothing can shoot back', () => {
  for (const [id, wanted] of [['kinburn', ['launcher', 'radar', 'depot']], ['convoy', ['truck']], ['delta-boats', ['boat']]]) {
    const state = createSim(coast, id, { threats: 'off' });
    run(state, coast, 150);
    assert.ok(!state.ents.some(ent => ['tor', 'pantsir', 'strela', 'manpads', 'zu23', 'ka52'].includes(ent.kind)), id);
    killAll(state, ent => wanted.includes(ent.kind));
    parkAtHome(state);
    assert.equal(ofType(run(state, coast, 5), 'end')[0].result, 'won', id);
  }
});

test('the Ka-52s lift only after the first shot at the spit', () => {
  const state = createSim(coast, 'kinburn', { threats: 'real' });
  const gunships = () => state.ents.filter(ent => ent.kind === 'ka52').length;
  run(state, coast, 200);
  assert.equal(gunships(), 0);
  state.firstShotT = state.t;
  run(state, coast, 125);
  assert.equal(gunships(), 2);
});

test('the long night keeps coming, grows, and ends when three places are gone', () => {
  const state = createSim(coast, 'long-night', { seed: 2, fuel: 'off' });
  const sizes = [];
  let groups = 0, ended = null;
  while (!ended && state.t < 3600) {
    const events = run(state, coast, 5);
    if (state.groups.length > groups) sizes.push(state.groups[groups].size);
    groups = state.groups.length;
    ended = ofType(events, 'end')[0] || null;
  }
  assert.equal(ended && ended.reason, 'assets');
  assert.ok(sizes.length > 5 && sizes[sizes.length - 1] > sizes[0]);
  assert.equal(state.assets.filter(asset => asset.hp <= 0).length, 3);
});

test('a step with sixty enemies about costs well under a millisecond', () => {
  const state = createSim(coast, 'long-night', { seed: 2, threats: 'real', fuel: 'off' });
  state.mission.flags.wave = 12;
  for (let i = 0; i < 6; i++) {
    state.mission.flags.nextT = 0;
    run(state, coast, 0.1);
  }
  assert.ok(state.ents.length >= 50, 'entities ' + state.ents.length);
  run(state, coast, 2);
  const started = performance.now();
  run(state, coast, 20);
  const perStep = (performance.now() - started) / (20 / STEP_S);
  assert.ok(perStep < 1, 'ms a step: ' + perStep);
});

test('no two flights are alike, the same seed is the same flight, and the script still holds', () => {
  const MINUTES = 10;
  const firstSeen = (id, seed) => {
    const state = createSim(coast, id, { seed, threats: 'real', fuel: 'off' });
    Object.assign(state.heli, { landed: false, baseId: null, y: 900, agl: 800, x: -60000, z: 60000 });
    const seen = new Map();
    for (let t = 0; t < MINUTES * 60 && !state.mission.result; t += 1) {
      run(state, coast, 1);
      for (const ent of state.ents) if (ent.cls === 'air' && !seen.has(ent.id)) seen.set(ent.id, { kind: ent.kind, x: Math.round(ent.x), z: Math.round(ent.z), goal: ent.goalAsset });
    }
    return [...seen.values()];
  };
  const kindsOf = list => list.map(ent => ent.kind).sort().join();
  for (const id of ['first-watch', 'spotter', 'jets']) {
    const one = firstSeen(id, 11), again = firstSeen(id, 11), other = firstSeen(id, 12);
    assert.deepEqual(again, one, id + ': a seed is one flight');
    const apart = Math.min(...other.map(ent => Math.hypot(ent.x - one[0].x, ent.z - one[0].z)));
    assert.ok(apart > 200, `${id}: nothing starts where it did last time (${Math.round(apart)} m)`);
    if (one.length === other.length) assert.equal(kindsOf(other), kindsOf(one), id + ': the same drones, as the briefing says');
  }
});

test('a pilot who stays on the ground does not win against drones', () => {
  for (const id of ['first-watch', 'jets']) for (const seed of [1, 2, 3]) {
    const state = createSim(coast, id, { seed });
    const events = run(state, coast, 1500);
    const end = ofType(events, 'end')[0];
    assert.ok(end && end.result === 'lost' && ['through', 'asset'].includes(end.reason), `${id}, seed ${seed}: ${JSON.stringify(end)}`);
  }
});

test('the jets come as high as the briefing says', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const state = createSim(coast, 'jets', { seed });
    run(state, coast, 0.1);
    for (const ent of state.ents) if (ent.kind === 'geran3') assert.ok(ent.ai.alt >= 2500 && ent.ai.alt <= 3500, `seed ${seed}: ${ent.ai.alt}`);
  }
});
