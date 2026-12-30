// The small drones that hunt what stands near the front (model/fpv.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { BASE, FPV, HELI } from '../../js/model/config.js';
import { BASES } from '../../js/model/places.js';
import { isHunted, tickFpv } from '../../js/model/fpv.js';
import { newHelicopter } from '../../js/model/front.js';
import { readWorld, resumeWorld, saveWorld } from '../../js/model/front-save.js';

const map = await realMap(), DT = 1 / 20;
/** On the ground at (x, z), or on a base, after a flight. */
function standing(where, options = {}) {
  const state = createSim(map, 'world', { seed: 3, threats: 'real', raids: 'normal', fuel: 'off', ...options }), { heli } = state;
  state.wing = null;
  state.ents = [];
  state.front.raidT = 1e9;
  state.front.guard.hunt.nextH = 1e9;
  state.front.strikeIn = 1e9;
  state.front.fpv.flown = true;
  Object.assign(heli, { x: where.x, z: where.z, y: map.heightAt(where.x, where.z) + HELI.GEAR_HEIGHT_M, landed: true, baseId: where.id || null, agl: 0, rotor: 1 });
  return state;
}
const base = id => BASES.find(one => one.id === id);
const drones = state => state.ents.filter(ent => ent.kind === 'fpv');
/** Runs on; lift(state): how much collective. What was said, and how many drones came. */
function run(state, seconds, lift = () => 0) {
  const said = [], seen = new Set();
  for (let i = 0; i < seconds / DT; i++) {
    stepSim(state, map, { sx: 0, sy: lift(state) ? 1 : 0, lift: lift(state), fireGun: false, cmd: [] }, DT);
    for (const event of state.events) if (event.type === 'radio') said.push(event.text);
    for (const ent of drones(state)) seen.add(ent.id);
    state.events.length = 0;
  }
  return { said, came: seen.size };
}
const warned = said => said.filter(text => /small drones/.test(text)).length;

test('who stays on a rearm point is warned, then hit once, and lives', () => {
  for (const id of ['point-kizomys', 'point-sadove', 'point-lvove', 'point-zmiivka', 'point-solonchaky', 'farp-tiahynka', 'farp-beryslav']) {
    const state = standing(base(id)), first = run(state, FPV.TIMES.real.WARN_S - 3);
    assert.deepEqual([warned(first.said), first.came], [0, 0], id);
    const alert = run(state, 5);
    assert.match(state.mission.objectives[0].text, /lift off/);
    const then = run(state, 60);
    assert.deepEqual([warned(alert.said) + warned(then.said), then.came], [1, 1], id);
    assert.ok(state.heli.alive && state.heli.crashT === 0);
    assert.equal(drones(state).filter(ent => ent.alive).length, 0);
    if (id.startsWith('point-')) assert.ok(state.heli.hp < HELI.HP * 0.75 && state.heli.hp > HELI.HP * 0.4, `${id}: ${state.heli.hp} left`);
    assert.doesNotMatch(state.mission.objectives[0].text, /lift off/);
    const more = run(state, 120);
    assert.deepEqual([warned(more.said), more.came], [0, 0], 'once for each landing');
  }
});
test('loading takes less than the wait, and lifting off at the warning is enough', () => {
  assert.ok(BASE.REARM_S + 8 < FPV.TIMES.real.WARN_S && HELI.FUEL_L / BASE.FUEL_L_PER_S + 8 < FPV.TIMES.real.WARN_S);
  for (const wait of [2, 10]) {
    const state = standing(base('point-lvove'));
    run(state, FPV.TIMES.real.WARN_S + wait);
    run(state, 90, () => 1);
    assert.equal(state.heli.hp, HELI.HP, `off ${wait} s after the warning`);
    assert.equal(drones(state).filter(ent => ent.alive).length, 0, 'it does not stay about');
  }
});
test('none far from the front, none with threats off, later on easy, none before the first flight or with the tanks dry', () => {
  const far = standing(base('farp-koblevo'));
  assert.equal(run(far, 120).came, 0);
  const off = standing(base('point-lvove'), { threats: 'off' });
  assert.deepEqual([run(off, 120).came], [0]);
  const easy = standing(base('point-lvove'), { threats: 'easy' });
  assert.equal(warned(run(easy, FPV.TIMES.easy.WARN_S - 3).said), 0);
  assert.equal(run(easy, 50).came, 1);
  const fresh = standing(base('point-lvove'));
  fresh.front.fpv.flown = false;
  assert.equal(run(fresh, 120).came, 0);
  const dry = standing({ x: base('point-lvove').x + 900, z: base('point-lvove').z - 900 }, { fuel: 'game' });
  dry.heli.fuelL = 0;
  assert.equal(run(dry, 80).came, 0);
});
test('a save from before them flies on, and one with a drone on its way too', () => {
  const kept = {}, storage = { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }, removeItem: key => { delete kept[key]; } };
  const state = standing(base('point-lvove'));
  run(state, FPV.TIMES.real.WARN_S + FPV.COMES_S + 3);
  assert.equal(drones(state).length, 1);
  saveWorld(storage, state);
  run(resumeWorld(map, readWorld(storage), { threats: 'real', fuel: 'off' }), 40);
  delete state.front.fpv;
  saveWorld(storage, state);
  const old = resumeWorld(map, readWorld(storage), { threats: 'real', fuel: 'off' });
  assert.ok(Math.abs(old.t - state.t) < 0.1 && old.t > 40 && Math.hypot(old.heli.x - state.heli.x, old.heli.z - state.heli.z) < 1, 'the flight itself goes on');
  run(old, 40);
  assert.ok(old.front.fpv);
});
test('one on its way leaves alone who switches threats off, runs dry, or has just got another helicopter', () => {
  const coming = (options = {}) => {
    const state = standing(base('point-lvove'), options);
    run(state, FPV.TIMES.real.WARN_S + FPV.COMES_S + 4);
    assert.equal(drones(state).filter(ent => ent.alive).length, 1);
    return state;
  };
  const off = coming();
  off.options.threats = 'off';
  run(off, 40);
  assert.equal(off.heli.hp, HELI.HP);
  assert.doesNotMatch(off.mission.objectives[0].text, /lift off/);
  const other = coming();
  other.front.spares = 2;
  newHelicopter(other, map);
  assert.equal(drones(other).length, 0);
  assert.equal(run(other, 80).came, 0, 'not before it has flown');
});
test('low to another place counts as a new landing, a hop does not', () => {
  const move = (state, where) => Object.assign(state.heli, { x: where.x, z: where.z, y: map.heightAt(where.x, where.z) + HELI.GEAR_HEIGHT_M, baseId: where.id });
  const state = standing(base('point-lvove'));
  run(state, 40);
  move(state, base('point-sadove'));
  assert.equal(warned(run(state, 40).said), 0);
  assert.equal(warned(run(state, 8).said), 1);
  // (what counts is where it last stood, not where it flew by)
  const spot = base('point-lvove'), back = standing(spot), at = (dx, landed) => { Object.assign(back.heli, { x: spot.x + dx, landed, agl: landed ? 0 : 10, baseId: null }); };
  tickFpv(back, map, 1);
  for (const dx of [130, 310, 400]) { at(dx, false); tickFpv(back, map, 1); }
  at(520, true);
  for (let i = 0; i < 40; i++) tickFpv(back, map, 1);
  assert.equal(back.front.fpv.standS, 40);
  for (const dx of [300, 150]) { at(dx, false); tickFpv(back, map, 1); }
  at(120, true);
  tickFpv(back, map, 1);
  assert.equal(back.front.fpv.standS, 1);
  for (const dx of [320, 520]) { at(dx - 100, false); tickFpv(back, map, 1); at(dx, true); tickFpv(back, map, 1); }
  assert.equal(back.front.fpv.standS, 3, 'two short hops in a row are still hops');
  Object.assign(back.front.fpv, { told: true, near: true });
  assert.ok(isHunted(back));
  back.front.fpv.near = false;
  assert.equal(isHunted(back), false, 'a hop out of their reach ends it');
  const hop = standing(base('point-lvove'));
  run(hop, 40);
  hop.heli.landed = false;
  run(hop, 1);
  Object.assign(hop.heli, { landed: true, agl: 0, vs: 0, speed: 0 });
  assert.equal(warned(run(hop, 8).said), 1);
  const low = standing(base('point-lvove'));
  low.front.fpv.flown = false;
  run(low, 2);
  move(low, base('point-sadove'));
  assert.equal(run(low, 60).came, 1, 'a first flight all the way down low counts');
});
