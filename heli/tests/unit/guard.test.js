// Our own air defence in the endless world: where it stands, what it shoots with, and when it has nothing left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { GUARD } from '../../js/model/config.js';
import { GUARDS, guardsOf, shootersOf } from '../../js/model/guard-posts.js';
import { mendGuard, newGuard, passGuard, restGuard } from '../../js/model/guard.js';
import { spawnAir } from '../../js/model/spawn.js';
import { MISSIONS } from '../../js/model/missions.js';
import { BASES } from '../../js/model/places.js';
import { worldOf } from '../../js/model/world.js';
import { WORLD_KEY, packWorld, readWorld, resumeWorld } from '../../js/model/front-save.js';

const map = await realMap();
const idle = () => ({ sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] });
/** The endless world with nothing on the way, nobody but us, and the player far off on a pad. */
function quiet(seed = 5) {
  const state = createSim(map, 'world', { seed, threats: 'easy', raids: 'normal', fuel: 'off' });
  state.wing = null;
  state.ents = [];
  state.front.raidT = 1e9;
  return state;
}
/** A drone in the air over a point, on its way to the port. */
const drone = (state, x, z, kind = 'geran2') => spawnAir(state, map, kind, x, z, 300, 0, 'mykolaiv-port');

test('every post of our air defence stands on level open ground on our side, clear of houses, trees, roads, pads and each other', () => {
  const world = worldOf(map), near = [], things = guardsOf(map);
  assert.equal(new Set(GUARDS.map(post => post.id)).size, GUARDS.length);
  assert.equal(shootersOf(map).length, GUARDS.length);
  for (const at of things) {
    const name = at.id;
    assert.ok(!map.isWater(at.x, at.z) && !map.isOccupied(at.x, at.z), name + ' is on our side, on dry land');
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 12; i++) {
      const h = map.heightAt(at.x + Math.cos(i * Math.PI / 6) * 6, at.z + Math.sin(i * Math.PI / 6) * 6);
      low = Math.min(low, h); high = Math.max(high, h);
    }
    assert.ok(high - low < 1, `${name} stands level (${(high - low).toFixed(2)} m)`);
    assert.ok(map.roads.clear(at.x, at.z, 8, 12), name + ' is off the roads');
    for (const base of BASES) assert.ok(Math.hypot(base.x - at.x, base.z - at.z) > 300, name + ' is clear of ' + base.name);
    near.length = 0;
    world.near(null, at.x, at.z, 8, near);
    const others = near.filter(solid => !at.solids.includes(solid));
    assert.deepEqual(others.map(solid => solid.what), [], name + ' has nothing in it');
  }
});

const START = { truck: 1200, gepard: 1500, battery: 9000, team: 1500 };
test('a gun truck, a Gepard, a battery and a drone team each bring down what comes, use up what they have, load again, and get more by lorry', () => {
  for (const id of ['truck-kherson', 'gepard-mykolaiv', 'battery-odesa', 'team-inhul']) {
    const state = quiet(), n = GUARDS.findIndex(post => post.id === id), post = GUARDS[n], spec = GUARD[post.kind], at = shootersOf(map)[n], input = idle(), { guard, hours: start } = state.front;
    guard.units.forEach((unit, i) => { if (i !== n) unit.left = unit.store = 0; });
    const unit = guard.units[n], total = () => unit.left + unit.store + guard.air.length;
    let before = total(), dry = false, still = null;
    for (let i = 0; i < 15 * 2400 && !dry; i++) {
      if (!still || !still.ent.alive) {
        const ent = drone(state, at.x + START[post.kind], at.z);
        still = { ent, x: ent.x, y: ent.y, z: ent.z };
      }
      stepSim(state, map, input, 1 / 15);
      if (still.ent.alive) Object.assign(still.ent, { x: still.x, y: still.y, z: still.z });
      assert.ok(total() <= before, id + ' has no more than it had');
      assert.ok(unit.left <= spec.MAG && unit.left >= 0 && unit.store >= 0);
      before = total();
      state.events.length = 0;
      state.front.hours = start;                                   // no lorry yet
      dry = unit.left < spec.SHOT && unit.store === 0;
    }
    assert.ok(dry, `${id} runs dry in the end (${unit.left} + ${unit.store})`);
    assert.ok(guard.stopped > 0, id + ' brings some down');
    assert.equal(state.score, 0, 'and the player gets nothing for it');
    assert.ok(unit.dueH > start, 'a lorry is on the way');
    state.ents = [];
    state.front.hours = unit.dueH + 0.01;
    stepSim(state, map, input, 1 / 15);
    assert.equal(unit.store, spec.STORE, id + ' has got more');
    for (let i = 0; i < 15 * (spec.LOAD_S + 2); i++) stepSim(state, map, input, 1 / 15);
    assert.ok(unit.left > 0, id + ' is loading it');
  }
});

test('a missile and an interceptor fly the same at a short step as at a long one', () => {
  const run = (id, from, dt) => {
    const state = quiet(), n = GUARDS.findIndex(post => post.id === id), at = shootersOf(map)[n], { guard } = state.front;
    guard.units.forEach((unit, i) => { if (i !== n) unit.left = unit.store = 0; });
    const ent = drone(state, at.x + from, at.z), spot = { x: ent.x, y: ent.y, z: ent.z };
    for (let t = 0; t < 120; t += dt) {
      stepSim(state, map, idle(), dt);
      Object.assign(ent, spot);
      if (guard.air.length && (guard.air[0].tries || !ent.alive)) return guard.air[0].t;
      if (guard.stopped) return state.t - guard.units[n].shotAt;
    }
    return Infinity;
  };
  for (const [id, from, most] of [['team-inhul', 3000, 60], ['battery-odesa', 9000, 20]]) {
    const fine = run(id, from, 1 / 60), rough = run(id, from, 1 / 15);
    assert.ok(fine < most && Math.abs(fine - rough) < 2, `${id}: ${fine.toFixed(1)} s and ${rough.toFixed(1)} s`);
  }
});

test('an interceptor whose target is gone comes down, also from its climb', () => {
  const state = quiet(), n = GUARDS.findIndex(post => post.id === 'team-inhul'), at = shootersOf(map)[n], { guard } = state.front, ent = drone(state, at.x + 1500, at.z);
  for (let i = 0; i < 600 && !guard.air.length; i++) stepSim(state, map, idle(), 1 / 50);
  assert.equal(guard.air.length, 1);
  ent.alive = false;
  for (let i = 0; i < 50 * 40 && guard.air.length; i++) { stepSim(state, map, idle(), 1 / 50); if (guard.air.length) assert.equal(guard.air[0].target, 0); }
  assert.equal(guard.air.length, 0);
});

test('hours that go by at once load no more than their time', () => {
  const front = { hours: 8, guard: newGuard() }, n = GUARDS.findIndex(post => post.kind === 'battery'), unit = front.guard.units[n];
  unit.left = 0;
  passGuard(front);
  for (let i = 0; i < 3; i++) { front.hours += 0.17; restGuard(front, 0.17); }       // 229 seconds of loading
  assert.deepEqual([unit.left, unit.store], [2, GUARD.battery.STORE - 2]);
});

test('nobody spares a drone the player is after', () => {
  const state = quiet(), n = GUARDS.findIndex(post => post.id === 'gepard-mykolaiv'), at = shootersOf(map)[n], ent = drone(state, at.x + 1200, at.z);
  state.heli.targetId = ent.id;
  let aimed = false;
  for (let i = 0; i < 15 * 3; i++) { stepSim(state, map, idle(), 1 / 15); aimed = aimed || state.front.guard.units[n].target === ent.id; }
  assert.ok(aimed);
});

test('a mission has no air defence, and none of its walls', () => {
  const at = shootersOf(map)[0], world = worldOf(map), near = [], mission = createSim(map, MISSIONS[0].id, { seed: 1 });
  world.near(quiet(), at.x, at.z, 3, near);
  assert.ok(near.some(solid => solid.guard));
  world.near(mission, at.x, at.z, 3, near);
  assert.ok(!near.some(solid => solid.guard));
  const line = [at.x - 20, at.y + 1, at.z, at.x + 20, at.y + 1, at.z];
  assert.ok(world.firstHit(quiet(), ...line).solid.guard);
  assert.ok(!world.firstHit(mission, ...line), 'a bullet meets nothing');
  assert.ok(world.topIn(quiet(), at.x, at.z, 3) > at.y && !(world.topIn(mission, at.x, at.z, 3) > at.y));
});

test('a game saved before there was an air defence, or with other posts, still opens', () => {
  const state = createSim(map, 'world', { seed: 3, threats: 'easy', raids: 'normal', fuel: 'off' });
  const saved = JSON.parse(packWorld(state)), store = { getItem: key => (key === WORLD_KEY ? JSON.stringify(saved) : null), setItem() {}, removeItem() {} };
  const strip = value => { if (value && typeof value === 'object') { if (value.border && value.guard) delete value.guard; Object.values(value).forEach(strip); } };
  strip(saved);
  const back = resumeWorld(map, readWorld(store));
  assert.ok(back, 'it opens');
  assert.equal(back.front.guard.units.length, GUARDS.length);
  assert.deepEqual(mendGuard({ units: 'x' }), newGuard());
  const used = newGuard();
  Object.assign(used.units[2], { left: 24, store: 100, dueH: 11, target: 7, burst: 1 });
  used.air.push({ id: 1 });
  const mended = mendGuard({ ...used, units: used.units.slice(1) });
  assert.deepEqual([mended.units[2].left, mended.units[2].store, mended.units[2].dueH, mended.units[2].target, mended.air.length], [24, 100, 11, 0, 0]);
});
