// Jets in the endless world, and who can stop them: the F-16 (model/fighter.js) and, head-on, the interceptor teams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { GUARD, WORLD } from '../../js/model/config.js';
import { GUARDS, shootersOf } from '../../js/model/guard-posts.js';
import { passGuard } from '../../js/model/guard.js';
import { createHistory, record, poseAt } from '../../js/model/rewind.js';
import { readWorld, resumeWorld, saveWorld } from '../../js/model/front-save.js';
import { spawnAir } from '../../js/model/spawn.js';

const map = await realMap();
const idle = () => ({ sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] });
/** Nothing on the way, nobody but us, and no post but those of `kinds` in order. */
function quiet(seed, kinds = []) {
  const state = createSim(map, 'world', { seed, threats: 'easy', raids: 'normal', fuel: 'off' });
  state.wing = null;
  state.ents = [];
  state.front.raidT = 1e9;
  state.front.guard.hunt.nextH = 1e9;
  GUARDS.forEach((post, n) => { if (!kinds.includes(post.kind)) state.front.guard.units[n].outH = 1e6; });
  return state;
}
const run = (state, seconds, each = () => {}, dt = 1 / 12) => {
  for (let i = 0; i < seconds / dt; i++) { stepSim(state, map, idle(), dt); state.heli.hp = 100; if (each() === false) return; }
};
/** Two jets on their way to Mykolaiv from the south-east. */
function jets(state) {
  const goal = state.assets.find(asset => asset.id === 'mykolaiv-port'), yaw = -Math.PI / 4;
  return [0, 1].map(i => { const ent = spawnAir(state, map, 'geran3', goal.x + 34000 + i * 300, goal.z + 34000, 2600, yaw, goal.id); ent.group = 900; return ent; });
}

test('an F-16 comes for jets, not for slow drones, shoots, and flies home; the next is ready hours later', () => {
  let came = 0, down = 0, shots = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const state = quiet(seed), two = jets(state), { guard } = state.front;
    let on = false;
    run(state, 700, () => {
      on = on || guard.f16.on;
      for (const one of guard.air) if (one.kind === 'aim120') { one.counted = one.counted || (shots += 1); assert.ok(Number.isFinite(one.x + one.y + one.z)); }
      state.events.length = 0;
      return state.t < 60 || guard.f16.on || two.some(ent => ent.alive);
    });
    if (!on) continue;
    came += 1;
    down += guard.stopped;
    assert.equal(guard.f16.on, false, 'it goes home');
    assert.ok(guard.f16.dueH > state.front.hours);
  }
  assert.ok(came >= 3 && came < 8, `came ${came} of 8 times`);
  assert.ok(shots >= came && down >= 3, `${shots} missiles, ${down} jets down`);
  // a second raid while the first is still about has its own throw
  const both = quiet(5);
  jets(both).forEach(ent => { ent.ai.asked = true; });
  const late = jets(both);
  late.forEach(ent => { ent.group = 901; });
  run(both, 2.5);
  assert.ok(late.every(ent => ent.ai.asked));
  const slow = quiet(3), goal = slow.assets.find(asset => asset.id === 'mykolaiv-port');
  spawnAir(slow, map, 'geran2', goal.x + 20000, goal.z, 400, 0, goal.id);
  run(slow, 40);
  assert.equal(slow.front.guard.f16.on, false);
});
test('a team tries a jet only while it comes at them, and rarely stops it', () => {
  const n = GUARDS.findIndex(post => post.kind === 'team'), at = shootersOf(map)[n];
  let tried = 0, won = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const state = quiet(seed, ['team']), { guard } = state.front;
    guard.f16.dueH = 1e9;
    guard.units.forEach((unit, k) => { if (k !== n) unit.outH = 1e6; });
    const ent = spawnAir(state, map, 'geran3', at.x, at.z + 14000, 2400, 0, 'mykolaiv-port');
    Object.assign(ent.ai, { gx: at.x, gz: at.z - 40000 });
    let sent = false;
    const ids = new Set();
    run(state, 150, () => { for (const one of guard.air) ids.add(one.id); sent = ids.size > 0; return ent.alive && ent.z > at.z - 6000; });
    if (sent) tried += 1;
    assert.ok(ids.size <= 1, 'one drone for one jet');
    if (!ent.alive) won += 1;
  }
  assert.ok(tried >= 20, `${tried} tries`);
  assert.ok(won >= 1 && won <= 9, `${won} stopped`);
  const state = quiet(4, ['team']);
  spawnAir(state, map, 'geran3', at.x, at.z - 6000, 2400, 0, 'mykolaiv-port');
  run(state, 12);
  assert.equal(state.front.guard.units[n].target, 0, 'one that flies away is left alone');
});
test('the setting says how many jets come', () => {
  const { few, normal, many } = WORLD.PACE;
  assert.ok(few.beyond * few.jets < normal.beyond * normal.jets && normal.beyond * normal.jets < many.beyond * many.jets);
});
test('the F-16 is in the replay and in a save, and is gone when hours pass; a save from before it has one', () => {
  const state = quiet(1), { guard } = state.front, history = createHistory();
  const two = jets(state);
  for (let i = 0; !guard.f16.on && i < 40; i++) { for (const ent of two) ent.ai.asked = false; run(state, 1.1); }
  assert.ok(guard.f16.on);
  record(history, state);
  run(state, 0.5);
  record(history, state);
  const times = [history.times[0], history.times[1]], pose = poseAt(history, (times[0] + times[1]) / 2);
  assert.ok(pose.guard.f16.on && Number.isFinite(pose.guard.f16.x + pose.guard.f16.yaw + pose.guard.f16.roll));
  const kept = {}, storage = { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }, removeItem: key => { delete kept[key]; } };
  saveWorld(storage, state);
  assert.equal(resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' }).front.guard.f16.on, true);
  delete state.front.guard.f16;
  saveWorld(storage, state);
  const again = resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' });
  assert.equal(again.front.guard.f16.left, GUARD.f16.MAG);
  run(again, 3);
  again.front.guard.f16.on = true;
  passGuard(again.front);
  assert.equal(again.front.guard.f16.on, false);
});
