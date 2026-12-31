// The troops along the line near the helicopter (js/model/front-field.js): what can be shot at, what is only seen, and what the war hears of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { MISSIONS } from '../../js/model/missions.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { STEP_S } from '../../js/model/config.js';
import { damageEntity } from '../../js/model/weapons.js';
import { burstOnTroops, tickTroops, troopsFor, troopsOf } from '../../js/model/front-field.js';
import { attacksOf, tickWar } from '../../js/model/front-war.js';
import { lanesOf } from '../../js/model/ground/fronts.js';
import { targetComesNear } from '../../js/model/target-near.js';

const idle = () => ({ sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] });
const map = await realMap(), lanes = lanesOf('south');
/** In the air over the line in the middle of a lane, on land. */
function begin(lane = 10) {
  const state = createSim(map, 'world', { seed: 5, threats: 'easy', fuel: 'off' }), at = [0, 0];
  lanes.pointAt((lane + 0.5) * lanes.perLane, 0, at);
  Object.assign(state.heli, { x: at[0], z: at[1], y: map.heightAt(...at) + 300, landed: false });
  tickWar(state, map, 0.25);
  tickTroops(state, map);
  return state;
}
const theirs = state => state.ents.filter(ent => ent.ai.war);

test('along the line there are targets on their side and things to look at on both, on dry open ground', () => {
  const state = begin(), list = troopsOf(map).list, kinds = new Set(theirs(state).map(ent => ent.kind));
  assert.ok(theirs(state).length >= 6 && theirs(state).length <= 26, String(theirs(state).length));
  assert.ok(['tank', 'ifv', 'gunpit', 'mortar', 'nest'].filter(kind => kinds.has(kind)).length >= 3, [...kinds].join());
  assert.ok(list.some(one => one.side === 'us') && list.some(one => one.side === 'them') && list.some(one => one.kind.startsWith('trenchus')));
  for (const ent of theirs(state)) assert.ok(!map.isWater(ent.x, ent.z) && map.isOccupied(ent.x, ent.z), ent.kind);
  for (const one of list) assert.ok(!map.isWater(one.x, one.z) && map.isOccupied(one.x, one.z) === (one.side === 'them'), one.id);
});
test('a tank that is destroyed is one tank less for the lane, once, and stands there burnt when the pilot comes back', () => {
  const state = begin(), ent = theirs(state).find(one => one.kind === 'tank') || theirs(state)[0], name = ent.ai.war, lane = Number(name.split('t-')[0]);
  const armour = () => state.front.ground.fronts.find(front => front.id === 'south').lanes[lane].side[1].reduce((sum, v) => sum + v, 0), before = armour();
  damageEntity(state, ent, 1e4, 'atgm');
  tickTroops(state, map);
  const after = armour();
  assert.ok(after < before - 0.05, `${before} ${after}`);
  tickTroops(state, map);
  assert.equal(armour(), after);
  const place = { x: state.heli.x, z: state.heli.z };
  state.heli.x -= 40000;
  tickTroops(state, map);
  assert.equal(theirs(state).length, 0);
  Object.assign(state.heli, place);
  tickTroops(state, map);
  const again = theirs(state).find(one => one.ai.war === name);
  assert.ok(again && !again.alive && armour() === after);
});
test('a rocket in a trench is felt there, one in an empty field is not', () => {
  const state = begin(), trench = troopsOf(map).list.find(one => one.kind.startsWith('trenchthem')), { hits } = state.front.ground.fronts.find(front => front.id === 'south');
  assert.equal(Object.keys(hits).length, 0);
  burstOnTroops(state, map, trench.x + 3000, trench.z + 9000, 14, 60);
  assert.equal(Object.keys(hits).length, 0);
  burstOnTroops(state, map, trench.x + 10, trench.z, 14, 60);
  assert.ok(hits[trench.id][0] > 20);
});
test('a rewind and a save bring the same ones back under the same names; the picture list is no part of the state', () => {
  const state = begin(), names = theirs(state).map(ent => ent.ai.war).sort(), text = JSON.stringify(state), then = JSON.parse(text);
  assert.ok(!text.includes('trenchus'));
  damageEntity(state, theirs(state)[0], 1e4, 'gun');
  tickTroops(state, map);
  tickTroops(then, map);
  assert.deepEqual(theirs(then).map(ent => ent.ai.war).sort(), names);
  assert.ok(theirs(then).every(ent => ent.alive));
});
test('what moves goes evenly, fast time does not stop for a gun pit, and a minute over the line costs little time', () => {
  const state = begin(), input = idle(), was = new Map();
  input.lift = 0;
  let furthest = 0, worst = 0;
  for (let i = 0; i < 60 / STEP_S; i++) {
    for (const ent of theirs(state)) was.set(ent.id, [ent.x, ent.z]);
    state.heli.hp = 100;
    const began = performance.now();
    stepSim(state, map, input, STEP_S);
    worst = Math.max(worst, performance.now() - began);
    for (const ent of theirs(state)) if (was.has(ent.id)) furthest = Math.max(furthest, Math.hypot(ent.x - was.get(ent.id)[0], ent.z - was.get(ent.id)[1]));
  }
  assert.ok(furthest < 0.4, String(furthest));
  assert.ok(worst < 120, `${worst} ms`);
  const only = { heli: state.heli, ents: theirs(state).filter(ent => ent.kind === 'gunpit').map(ent => ({ ...ent, seen: true })) };
  assert.equal(targetComesNear(only, []), false);
});
test('no crop stands in a trench or round a gun, and none is missing where nobody is', () => {
  const state = begin(), trench = troopsOf(map).list.find(one => one.kind.startsWith('trenchus')), along = [Math.cos(trench.yaw), Math.sin(trench.yaw)];
  for (const far of [-40, 0, 40]) assert.ok(map.trampledM(trench.x + along[0] * far, trench.z + along[1] * far) < -5, String(far));
  assert.equal(map.trampledM(trench.x + 20000, trench.z), Infinity);
  const gun = theirs(state).find(ent => ent.kind === 'mortar' || ent.kind === 'tank');
  assert.ok(map.trampledM(gun.x, gun.z) < -5);
});
test('a mission on the same map finds its crops whole', () => {
  begin();
  assert.ok(troopsOf(map).cleared.length > 0);
  createSim(map, MISSIONS[0].id, { seed: 1 });
  assert.equal(troopsOf(map).cleared.length, 0);
});
test('one that is damaged is as damaged when the pilot comes back, and one that has replaced a wreck can be shot at', () => {
  const state = begin(), ent = theirs(state).find(one => one.kind === 'nest' || one.kind === 'ifv'), name = ent.ai.war, whole = ent.hp, home = state.heli.x;
  damageEntity(state, ent, 10, 'gun');
  const left = ent.hp;
  assert.ok(left < whole);
  tickTroops(state, map);
  state.heli.x -= 40000;
  tickTroops(state, map);
  state.heli.x = home;
  tickTroops(state, map);
  const find = () => theirs(state).find(one => one.ai.war === name);
  assert.ok(Math.abs(find().hp - left) < 0.2, `${find().hp} ${left}`);
  damageEntity(state, find(), 1e4, 'gun');
  tickTroops(state, map);
  assert.ok(!find().alive);
  state.front.ground.fronts.find(front => front.id === 'south').hits = {};
  tickTroops(state, map);
  assert.ok(find().alive && find().hp > left, 'a new one');
});
test('the same state gives the same damage whatever was looked at before, and the picture is of the moment it shows', () => {
  const state = begin(), text = JSON.stringify(state), trench = troopsOf(map).list.find(one => one.kind.startsWith('trenchthem'));
  const burst = () => { const one = JSON.parse(text); burstOnTroops(one, map, trench.x, trench.z, 14, 60); return JSON.stringify(one.front.ground); };
  const first = burst();
  assert.notEqual(first, JSON.stringify(state.front.ground));
  begin(25);
  assert.equal(burst(), first);
  const seen = troopsFor(map, JSON.parse(text));
  assert.ok(seen.list.some(one => one.id === trench.id));
});
test('a hit is forgotten after half a day by whoever stays, as by whoever goes away', () => {
  const state = begin(), nest = theirs(state).find(one => one.kind === 'nest'), whole = nest.hp;
  damageEntity(state, nest, 10, 'gun');
  tickTroops(state, map);
  assert.equal(nest.hp, whole - 10);
  for (let h = 0; h < 16; h++) { tickWar(state, map, 1, true); tickTroops(state, map); }
  const now = theirs(state).find(one => one.ai.war === nest.ai.war);
  assert.ok(!now || now.hp === whole, String(now && now.hp));
});
test('a tank that is hit on its way burns there, and is there when the pilot comes back', () => {
  const state = begin();
  let ent = null;
  for (let i = 0; i < 600 && !ent; i++) {
    tickWar(state, map, 0.25, true);
    const hot = attacksOf(state.front).find(one => one.side === 'them' && !one.crossing);
    if (!hot) continue;
    Object.assign(state.heli, { x: hot.x, z: hot.z });
    tickTroops(state, map);
    ent = theirs(state).find(one => /^\d+t-(ta|if)1\d-/.test(one.ai.war) && one.alive && one.speed > 1);
  }
  const { x, z } = ent, name = ent.ai.war, home = state.heli.x;
  damageEntity(state, ent, 1e4, 'atgm');
  tickTroops(state, map);
  state.heli.x -= 60000;
  tickTroops(state, map);
  tickWar(state, map, 0.5, true);
  state.heli.x = home;
  tickTroops(state, map);
  const again = theirs(state).find(one => one.ai.war === name);
  assert.ok(again && !again.alive && Math.hypot(again.x - x, again.z - z) < 2, again && String(Math.hypot(again.x - x, again.z - z)));
});
