// Jamming (model/jam.js) and the enemy's hunt for our air defence (model/guard-hunt.js) in the endless world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { AIR, HUNT, JAM } from '../../js/model/config.js';
import { GUARDS, shootersOf } from '../../js/model/guard-posts.js';
import { hitPost, reachedBy } from '../../js/model/guard-hunt.js';
import { mendGuard } from '../../js/model/guard.js';
import { isJammable, jamPerS, loseWay } from '../../js/model/jam.js';
import { spawnAir } from '../../js/model/spawn.js';

const map = await realMap();
const idle = () => ({ sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] });
/** The endless world with nothing on the way, nobody but us, and no post but those of `kinds` with anything to use. */
function quiet(seed, kinds = []) {
  const state = createSim(map, 'world', { seed, threats: 'easy', raids: 'normal', fuel: 'off' });
  state.wing = null;
  state.ents = [];
  state.front.raidT = 1e9;
  GUARDS.forEach((post, n) => { if (!kinds.includes(post.kind)) Object.assign(state.front.guard.units[n], { outH: 1e6 }); });
  return state;
}
const run = (state, seconds, each = () => {}, dt = 1 / 15) => {
  for (let i = 0; i < seconds / dt; i++) { stepSim(state, map, idle(), dt); state.heli.hp = 100; if (each() === false) return; }
};

test('only what flies by satellites or a radio link can be jammed: no jet, no cruise missile, no helicopter', () => {
  for (const kind of ['geran3', 'kh101', 'ka52']) assert.equal(jamPerS(kind, 100), 0, kind);
  for (const kind of ['gerbera', 'geran2', 'geran2armed', 'orlan', 'lancet']) {
    assert.ok(jamPerS(kind, 100) > 0, kind);
    assert.equal(jamPerS(kind, JAM.REACH_M), 0, kind + ' at the edge');
    // the share it is said to be: added up over a flight from the edge to the station
    let sum = 0;
    for (let d = 0; d < JAM.REACH_M; d += AIR[kind].speedMs) sum += jamPerS(kind, d);
    assert.ok(Math.abs(1 - Math.exp(-sum) - JAM.KINDS[kind].share) < 0.02, kind);
  }
});

test('a jammed drone comes down beside its mark and hits no place of ours; a jammed spotter flies home', () => {
  const state = quiet(4), goal = state.assets.find(asset => asset.id === 'mykolaiv-port'), ent = spawnAir(state, map, 'geran2', goal.x + 9000, goal.z, 300, -Math.PI / 2, goal.id), { hp } = goal;
  loseWay(state, ent);
  assert.equal(isJammable(ent), false, 'once is enough');
  const off = Math.hypot(ent.ai.gx - goal.x, ent.ai.gz - goal.z);
  assert.ok(off >= JAM.DRIFT_LEAST_M && off <= JAM.DRIFT_MOST_M, `${off.toFixed(0)} m beside it`);
  const hits = [];
  run(state, 400, () => { hits.push(...state.events.filter(event => event.type === 'impact')); state.events.length = 0; return ent.alive; });
  assert.equal(ent.alive, false, 'it came down');
  assert.ok(hits.every(event => !event.asset));
  assert.equal(goal.hp, hp);
  assert.equal(state.leaks, 0);
});

test('the stations throw decoys off far more often than Gerans, and jets never', () => {
  const lost = {};
  for (const kind of ['gerbera', 'geran2', 'geran3']) {
    const state = quiet(7, ['jammer']), at = shootersOf(map)[GUARDS.findIndex(post => post.id === 'jammer-mykolaiv')], ents = [];
    for (let i = 0; i < 60; i++) ents.push(spawnAir(state, map, kind, at.x + Math.sin(i) * 14000, at.z + Math.cos(i) * 14000, 700, 0, 'mykolaiv-power'));
    run(state, 200, () => { state.events.length = 0; }, 1 / 8);
    lost[kind] = ents.filter(ent => ent.ai.lost).length;
  }
  assert.ok(lost.gerbera > 20 && lost.geran2 >= 5 && lost.geran2 < lost.gerbera * 0.7 && lost.geran3 === 0, JSON.stringify(lost));
});

/** One hunt from its start to its end, with nobody to stop it: what was said, what flew. */
function hunt(seed, id) {
  const state = quiet(seed), n = GUARDS.findIndex(post => post.id === id), { guard } = state.front, flew = new Set(), said = [];
  Object.assign(guard.units[n], { outH: 0, left: 0, store: 0 });
  guard.hunt.nextH = 0;
  run(state, 5000, () => {
    guard.units[n].left = guard.units[n].store = 0;
    for (const ent of state.ents) if (ent.cls === 'air') { flew.add(ent.kind); assert.ok(Number.isFinite(ent.x + ent.y + ent.z)); }
    for (const event of state.events) if (event.type === 'radio') said.push(event.text);
    state.events.length = 0;
    return guard.hunt.post >= 0 || state.t < 5;
  });
  return { state, unit: guard.units[n], flew, said, guard };
}
test('a spotter comes, then Lancets near the front and a missile at a battery far from it; afterwards the hunt is over', () => {
  assert.equal(reachedBy(GUARDS.find(post => post.id === 'gepard-kherson')), 'lancet');
  assert.equal(reachedBy(GUARDS.find(post => post.id === 'battery-odesa')), 'missile');
  assert.equal(reachedBy(GUARDS.find(post => post.id === 'gepard-odesa')), '');
  let lancets = 0, missiles = 0, out = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const one = hunt(seed, seed % 2 ? 'gepard-kherson' : 'battery-mykolaiv');
    assert.ok(one.flew.has('orlan'));
    assert.equal(one.guard.hunt.post, -1, 'it ends');
    assert.ok(one.guard.hunt.nextH > one.state.front.hours);
    if (one.flew.has('lancet')) { lancets += 1; assert.equal(seed % 2, 1); }
    if (one.said.some(text => /ballistic/.test(text))) { missiles += 1; assert.equal(seed % 2, 0); }
    if (one.unit.outH) out += 1;
  }
  assert.ok(lancets && missiles && out < 6, `${lancets} with Lancets, ${missiles} with a missile, ${out} posts out`);
});
test('without its spotter nothing is sent', () => {
  const state = quiet(1), { guard } = state.front, n = GUARDS.findIndex(post => post.id === 'gepard-kherson');
  Object.assign(guard.units[n], { outH: 0, left: 0, store: 0 });
  guard.hunt.nextH = 0;
  run(state, 3);
  const spotter = state.ents.find(ent => ent.kind === 'orlan');
  spotter.alive = false;
  run(state, 60);
  assert.equal(guard.hunt.post, -1);
  assert.ok(!state.ents.some(ent => ent.kind === 'lancet'));
});

test('a post that is hit is out, does nothing, is kept in a save, and works again when its hour has come', () => {
  let state = null, unit = null;
  const n = GUARDS.findIndex(post => post.id === 'gepard-mykolaiv');
  for (let seed = 1; seed < 60 && !(unit && unit.wreck); seed++) {
    state = quiet(seed, ['gepard']);
    unit = state.front.guard.units[n];
    hitPost(state, 'gepard-mykolaiv', 10);
  }
  assert.ok(unit.wreck && unit.outH === state.front.hours + HUNT.NEW_H);
  assert.equal(state.fires.length, 1);
  assert.deepEqual([mendGuard(state.front.guard).units[n].outH, mendGuard(state.front.guard).units[n].wreck], [unit.outH, true]);
  const at = shootersOf(map)[n];
  spawnAir(state, map, 'geran2', at.x + 1200, at.z, 300, 0, 'mykolaiv-port');
  run(state, 5);
  assert.equal(unit.target, 0);
  state.front.hours = unit.outH + 0.01;
  state.ents = [];
  run(state, 2);
  assert.deepEqual([unit.outH, unit.wreck], [0, false]);
});
