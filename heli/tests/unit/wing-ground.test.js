// Two in the endless world, told to come along (model/wing-ground.js): it attacks on the ground with the player, keeps
// out of the reach of the big missiles, and goes home when it is hurt. On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { ofType, run } from './sim-helpers.mjs';
import { createSim } from '../../js/model/sim.js';
import { GROUND, WING } from '../../js/model/config.js';
import { LAUNCH_SITES } from '../../js/model/places.js';
import { threatRings } from '../../js/model/ground-ai.js';
import { orderWing } from '../../js/model/wingman.js';
import { roundAbout } from '../../js/model/wing-ground.js';
import { ordersFor } from '../../js/ui/map-orders.js';

const map = await realMap();
/** The player hangs beside a launch site, Two next to them, and no raid comes. */
function over(id, aside, threats = 'easy') {
  const state = createSim(map, 'world', { seed: 7, threats, fuel: 'off' }), place = LAUNCH_SITES.find(one => one.id === id), { heli, wing } = state;
  Object.assign(state.front, { raidT: 1e9, calmT: 1e9, strikeIn: 1e9 });
  state.front.advice.rest = 1e9;
  Object.assign(heli, { x: place.x + aside.x, z: place.z + aside.z, landed: false, rotor: 1, speed: 0, autoTarget: false });
  heli.y = map.heightAt(heli.x, heli.z) + 150;
  Object.assign(wing, { x: heli.x + 80, z: heli.z, y: heli.y + 40, mode: 'cover' });
  return state;
}
/** The player's machine cannot be hurt here: this is about Two. */
const whole = (input, state) => { state.heli.hp = 100; state.heli.alive = true; };
const killsOf = events => ofType(events, 'kill').filter(event => event.by === 'wing').map(event => event.kind);

test('told to come along it takes the guards first, and what the player has marked is left to the player', () => {
  const state = over('oleshky', { x: 3500, z: -2500 });
  assert.ok(orderWing(state, 'stay'));
  const events = run(state, map, 240, whole), killed = killsOf(events);
  assert.ok(killed.length >= 1, 'nothing hit');
  assert.ok(GROUND[killed[0]].sam || GROUND[killed[0]].gunRangeM, 'first ' + killed[0]);
  assert.ok(ofType(events, 'radio').some(event => /^Two: .*(with you|on your wing)/.test(event.text)));
});
test('told to defend the coast it leaves the ground alone', () => {
  const state = over('oleshky', { x: 3500, z: -2500 });
  assert.equal(state.wing.order, 'hunt');
  assert.deepEqual(killsOf(run(state, map, 120, whole)), []);
});
test('it stays out of the reach of a standing Tor, also when the player goes in', () => {
  const state = over('skadovsk', { x: 1500, z: -1500 }), place = LAUNCH_SITES.find(one => one.id === 'skadovsk');
  Object.assign(state.wing, { x: place.x, z: place.z - 26000 });
  state.wing.y = map.heightAt(state.wing.x, state.wing.z) + 200;
  orderWing(state, 'stay');
  const tor = threatRings(state).find(ring => ring.kind === 'tor' && Math.hypot(ring.x - place.x, ring.z - place.z) < 1500), reach = tor.rangeM;
  let nearest = Infinity;
  run(state, map, 400, (input, now) => { whole(input, now); nearest = Math.min(nearest, Math.hypot(now.wing.x - tor.x, now.wing.z - tor.z)); });
  assert.ok(nearest > reach, `${Math.round(nearest)} m`);
  assert.ok(nearest < 26000, 'it did come');
});
test('hurt, it goes home, is mended on the pad and comes back: it is never lost', () => {
  const state = over('oleshky', { x: 3000, z: -9000 });
  orderWing(state, 'stay');
  state.wing.hp = WING.HURT_HP - 1;
  run(state, map, 2, whole);
  assert.equal(state.wing.mode, 'home');
  let stood = false;
  run(state, map, 500, (input, now) => { whole(input, now); stood = stood || now.wing.mode === 'pad'; });
  assert.ok(stood && state.wing.hp === 100 && !['home', 'pad'].includes(state.wing.mode), `${state.wing.mode} ${state.wing.hp}`);
});
test('a way round leads round, and a point inside only up to the edge', () => {
  const wing = { x: 0, z: -20000, keep: [{ x: 0, z: 0, r: 10000 }] }, past = { ...roundAbout(wing, 500, 20000) }, inside = { ...roundAbout(wing, 0, -100) };
  const dx = past.x - wing.x, dz = past.z - wing.z, near = Math.abs(wing.x * dz - wing.z * dx) / Math.hypot(dx, dz);
  assert.ok(near >= 9990, `passes at ${near}`);
  assert.ok(Math.abs(Math.hypot(inside.x, inside.z) - 10000) < 1);
});
test('the map offers what Two is not doing already', () => {
  const state = over('oleshky', { x: 3500, z: -2500 }), words = (...args) => ordersFor(state, ...args).map(([text]) => text);
  assert.deepEqual(words('site', ''), ['Two: come along']);
  orderWing(state, 'stay');
  assert.deepEqual(words('two', ''), ['Two: defend the coast']);
  assert.deepEqual(words('base', 'base:farp-beryslav'), ['Send Two']);
  assert.ok(orderWing(state, 'guard', 'base:farp-beryslav'));
  assert.deepEqual(words('base', 'base:farp-beryslav'), ['Two: defend the coast']);
  assert.deepEqual(words('two', ''), ['Two: come along', 'Two: defend the coast']);
});
