// The endless world (model/front.js): the ledger, sites that wake and sleep, the raids, the repairs, the helicopters,
// and what is kept between visits (model/front-save.js). On the real map: where things stand is half of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { idle, notFinite, ofType, run } from './sim-helpers.mjs';
import { createSim, nearestBase, stepSim, threatRings } from '../../js/model/sim.js';
import { AIR, GROUND, LOAD, STEP_S, WORLD } from '../../js/model/config.js';
import { ASSETS, BASES, LAUNCH_SITES } from '../../js/model/places.js';
import { launchersUp, newHelicopter, sitesUp, storeUp } from '../../js/model/front.js';
import { nowLine, siteFacts, standLines, whenLine } from '../../js/model/front-words.js';
import { packWorld, readWorld, resumeWorld, saveWorld, WORLD_KEY } from '../../js/model/front-save.js';
import { killEntity, damageEntity } from '../../js/model/weapons.js';
import { flyThere } from '../../js/model/autopilot.js';
import { flySortie } from '../harness/world-pilot.mjs';

const map = await realMap();
const begin = (options = {}) => createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off', ...options });
const site = id => LAUNCH_SITES.findIndex(place => place.id === id);
/** Hangs the helicopter in the air over a point, out of everybody's reach. */
function hang(state, x, z, agl = 3000) {
  Object.assign(state.heli, { x, z, landed: false, baseId: null, speed: 0, vs: 0, agl, y: map.heightAt(x, z) + agl });
}
const unitsOf = (state, i) => state.front.sites[i].units.map(unit => state.ents.find(ent => ent.id === unit.ent)).filter(Boolean);
const memory = () => {
  const kept = new Map();
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) };
};

test('every launch site stands on dry open ground behind the front, and its units see out', () => {
  for (const place of LAUNCH_SITES) {
    const launchers = place.units.filter(([kind]) => kind === 'launcher').length;
    assert.ok(launchers >= 2 && launchers <= 3, place.id);
    assert.equal(place.units.filter(([kind]) => kind === 'depot').length, 1, place.id);
    if (place.km < 30) assert.ok(!place.units.some(([kind]) => GROUND[kind].sam === 'radar'), place.id + ' is near the front: no radar missiles');
    for (const [kind, east, south] of place.units) {
      assert.ok(!map.isWater(place.x + east, place.z + south) && map.isOccupied(place.x + east, place.z + south), place.id + ' ' + kind);
    }
  }
});
test('the three new bases stand on flat ground of ours, a few kilometres from the front', () => {
  for (const id of ['farp-chornobaivka', 'farp-tiahynka', 'farp-beryslav']) {
    const base = BASES.find(one => one.id === id), y = map.heightAt(base.x, base.z);
    assert.ok(!map.isWater(base.x, base.z) && !map.isOccupied(base.x, base.z), id);
    for (let k = 0; k < 8; k++) assert.ok(Math.abs(map.heightAt(base.x + Math.sin(k * 0.785) * 50, base.z + Math.cos(k * 0.785) * 50) - y) < 2, id);
    assert.ok(createSim(map, 'first-watch', { seed: 1 }).bases.some(one => one.id === id), 'it serves in every mission');
  }
});
test('a site far away is numbers; near it its units stand there; away again the damage is kept', () => {
  const state = begin(), i = site('oleshky'), place = LAUNCH_SITES[i];
  run(state, map, 5);
  assert.equal(unitsOf(state, i).length, 0);
  hang(state, place.x, place.z + 12000);
  run(state, map, 8);
  const units = unitsOf(state, i);
  assert.equal(units.length, place.units.length);
  for (const [k, ent] of units.entries()) assert.ok(Math.hypot(ent.x - place.x - place.units[k][1], ent.z - place.z - place.units[k][2]) < 1, 'it stands where the plan has it');
  killEntity(state, units[0], 'gun');
  damageEntity(state, units[1], 25, 'gun');
  run(state, map, 2);
  assert.equal(launchersUp(state.front.sites[i]), 1);
  hang(state, place.x, place.z - 60000);
  run(state, map, 3);
  assert.equal(unitsOf(state, i).length, 0);
  hang(state, place.x, place.z + 12000);
  run(state, map, 8);
  const again = unitsOf(state, i);
  assert.equal(again[0].alive, false, 'the wreck still lies there');
  assert.equal(again[1].hp, GROUND.launcher.hp - 25, 'and the other is as damaged as it was');
});
test('raids take off from the launchers one after another; without launchers nothing comes, and it is said', () => {
  const state = begin(), i = site('oleshky'), place = LAUNCH_SITES[i];
  const said = ofType(run(state, map, WORLD.FIRST_RAID_S + 3), 'radio').filter(event => /taking off/.test(event.text));
  assert.equal(said.length, 1);
  const up = state.ents.filter(ent => ent.cls === 'air');
  assert.equal(up.length, 1, 'the first is up');
  assert.ok(LAUNCH_SITES.some(one => Math.hypot(one.x - up[0].x, one.z - up[0].z) < 700));
  run(state, map, 40);
  assert.ok(state.ents.filter(ent => ent.cls === 'air').length >= 2 && state.groups.length === 1);
  hang(state, place.x, place.z + 12000);
  run(state, map, 8);
  const events = [];
  for (const ent of unitsOf(state, i)) if (ent.kind === 'launcher') killEntity(state, ent, 'gun');
  events.push(...run(state, map, 2));
  assert.equal(ofType(events, 'site').length, 1);
  assert.ok(ofType(events, 'radio').some(event => /Nothing will come from there/.test(event.text)));
  assert.equal(sitesUp(state.front), LAUNCH_SITES.length - 1);
  const later = ofType(run(state, map, 1500), 'radio').filter(event => /taking off/.test(event.text));
  assert.ok(later.length > 0 && !later.some(event => event.text.includes('Oleshky')));
});
test('with the sites out far fewer drones come than with all of them standing', () => {
  const drones = out => {
    const state = begin({ seed: 11 });
    state.wing = null;
    if (out) for (const [i, place] of LAUNCH_SITES.entries()) state.front.sites[i].units.forEach((unit, k) => { if (place.units[k][0] === 'launcher') unit.back = 1e6; });
    const seen = new Set();
    for (let k = 0; k < 40; k++) { run(state, map, 60); for (const ent of state.ents) if (ent.cls === 'air') seen.add(ent.id); }
    return seen.size;
  };
  const all = drones(false), none = drones(true);
  assert.ok(all > none * 2, `${all} with all, ${none} with none`);
  assert.ok(none > 0, 'but it is never silent for good');
});
test('what is destroyed is replaced once a lorry has brought it, never before the eyes of the pilot', () => {
  const state = begin(), i = site('hola-prystan'), place = LAUNCH_SITES[i], ledger = state.front.sites[i];
  hang(state, place.x, place.z + 4000);
  run(state, map, 8);
  for (const ent of unitsOf(state, i)) killEntity(state, ent, 'gun');
  run(state, map, 2);
  assert.ok(!launchersUp(ledger) && !storeUp(ledger) && ledger.drones === 0);
  state.front.hours += WORLD.STORE_H + 0.1;
  hang(state, place.x, place.z - 60000);
  run(state, map, 2);
  const convoy = state.front.convoys.find(one => one.to === i);
  assert.ok(convoy && convoy.units.filter(unit => unit.part >= 0).length >= 3, 'the launchers and the store are on the road');
  assert.equal(launchersUp(ledger), 0, 'and not there yet');
  convoy.at = 1e9;
  state.ents = state.ents.filter(ent => ent.cls === 'ground');
  hang(state, place.x, place.z + 4000);
  run(state, map, 3);
  assert.equal(launchersUp(ledger), 0, 'not while it is looked at');
  hang(state, place.x, place.z + 15000);
  const events = run(state, map, 8);
  assert.equal(launchersUp(ledger), 2);
  assert.ok(ofType(events, 'radio').some(event => /new launcher at Hola Prystan/.test(event.text)));
  assert.ok(unitsOf(state, i).filter(ent => ent.kind === 'launcher').every(ent => ent.alive), 'and it stands there as a unit');
});
test('what is hit on our side is mended over the hours, faster with the bridge; ports and power count', () => {
  const state = begin();
  state.wing = null;
  state.front.raidT = 1e9;
  const bridge = state.assets.find(asset => asset.kind === 'bridge'), port = state.assets.find(asset => asset.id === 'odesa-port');
  port.hp = 0;
  run(state, map, (WORLD.REPAIR_H + 0.1) * 3600 / WORLD.CLOCK);
  assert.equal(port.hp, 1);
  bridge.hp = 0;
  state.front.repairAt = 0;
  run(state, map, (WORLD.REPAIR_H + 0.1) * 3600 / WORLD.CLOCK);
  assert.equal(bridge.hp, 0, 'without the bridge it takes longer');
  for (const asset of state.assets) if (asset.kind === 'power') asset.hp = 0;
  run(state, map, 2);
  assert.ok(state.radarShare < 0.3);
  assert.equal(state.mission.result, '', 'and none of it ends anything');
});
test('a lost helicopter is replaced at the nearest base; with none in reserve the clock moves on; the world goes on', () => {
  const state = begin();
  run(state, map, 60);
  for (let k = WORLD.SPARES - 1; k >= 0; k--) {
    hang(state, LAUNCH_SITES[0].x, LAUNCH_SITES[0].z - 14000, 300);
    state.heli.hp = 0;
    state.heli.crashT = 0.01;
    state.heli.cause = 'samIr';
    const events = run(state, map, 12);
    assert.equal(ofType(events, 'down').length, 1);
    assert.equal(ofType(events, 'end').length, 0);
    newHelicopter(state, map);
    assert.equal(state.front.spares, k);
    assert.ok(state.heli.alive && state.heli.landed && state.heli.baseId === nearestBase(state, state.heli.x, state.heli.z).id);
    assert.equal(state.front.down, '');
  }
  const hours = state.front.hours, hour = state.hour;
  Object.assign(state.heli, { alive: false });
  run(state, map, 1);
  newHelicopter(state, map);
  assert.ok(state.front.hours > hours + 1 && state.front.spares === 0 && state.hour !== hour);
  run(state, map, 60);
  assert.equal(notFinite(state), '');
});
test('dry and down behind the front is a helicopter lost, not a mission', () => {
  const state = begin({ fuel: 'game' }), place = LAUNCH_SITES[0];
  Object.assign(state.heli, { x: place.x, z: place.z + 6000, fuelL: 0, engineOut: true, landed: true, baseId: null });
  const events = run(state, map, 6);
  assert.deepEqual(ofType(events, 'down').map(event => event.reason), ['front']);
  assert.equal(state.tanker, null);
});
test('the autopilot hands over before the front, and never enters the reach of known air defence', () => {
  const state = begin(), place = LAUNCH_SITES[0], { heli } = state;
  hang(state, heli.x, heli.z, 200);
  flyThere(state, place);
  for (let k = 0; k < 600 && heli.auto; k++) run(state, map, 1);
  assert.equal(heli.auto, null);
  assert.ok(!map.isOccupied(heli.x, heli.z));
  // home from behind the front it flies by itself
  hang(state, place.x, place.z - 4000, 300);
  flyThere(state, state.bases.find(base => base.id === 'farp-chornobaivka'));
  run(state, map, 60);
  assert.ok(heli.auto, 'the way home is flown');
  assert.ok(threatRings(state).some(ring => ring.kind === 'tor'), 'the big ones are on the map from the start');
});
test('it can be flown: from the base to a site, the launchers and the store destroyed, home and rearmed', () => {
  const state = createSim(map, 'world', { seed: 4 });
  let most = 0;
  const times = flySortie(state, map, 'oleshky', 1500, now => { most = Math.max(most, now.ents.length); });
  assert.ok(times.out && times.home && times.ready, JSON.stringify(times));
  assert.ok(times.handover < 300 && most < 60);
  assert.ok(state.heli.gun === LOAD.GUN_ROUNDS && state.heli.alive);
});

test('kept and taken up again it is the same moment, and flies on the same', () => {
  const state = begin(), storage = memory();
  hang(state, LAUNCH_SITES[0].x, LAUNCH_SITES[0].z - 15000);
  run(state, map, 200);
  assert.ok(saveWorld(storage, state));
  const again = resumeWorld(map, readWorld(storage), { threats: 'easy', fuel: 'off' });
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(state)));
  run(state, map, 60);
  run(again, map, 60);
  assert.equal(JSON.stringify(again), JSON.stringify(state));
});
test('a save of another version falls back to the ledger and a base; rubbish is no save at all', () => {
  const state = begin(), storage = memory();
  run(state, map, 100);
  state.front.sites[2].units[0].back = 5;
  state.assets[0].hp = 1;
  state.front.spares = 1;
  for (const spoil of [saved => { saved.v = 99; }, saved => { delete saved.state.heli.fuelL; }, saved => { saved.state.heli.x = null; }, saved => { delete saved.state; }, saved => { delete saved.state.mission.objectives; }, saved => { saved.state.groups = null; }, saved => { saved.state.front.sky = null; }, saved => { saved.kept.baseId = 'farp-gone'; delete saved.state; }, saved => { saved.state.bases.pop(); }, saved => { saved.state.front.sites.pop(); saved.kept.front.sites.pop(); }]) {
    const saved = JSON.parse(packWorld(state));
    spoil(saved);
    storage.setItem(WORLD_KEY, JSON.stringify(saved));
    const again = resumeWorld(map, readWorld(storage));
    assert.ok(again.heli.landed && again.heli.baseId);
    assert.equal(again.front.spares, 1);
    assert.equal(again.assets[0].hp, 1);
    assert.equal(launchersUp(again.front.sites[2]), launchersUp(state.front.sites[2]));
    assert.ok(Math.abs(again.hour - state.hour) < 0.01);
    run(again, map, 30);
    assert.equal(notFinite(again), '');
  }
  for (const text of ['', '{', 'null', '{"v":1}', '{"v":1,"kept":{"front":{},"places":null}}']) {
    storage.setItem(WORLD_KEY, text);
    assert.equal(readWorld(storage), null);
  }
  assert.equal(readWorld({ getItem() { throw new Error('no'); } }), null);
  assert.equal(saveWorld({ setItem() { throw new Error('full'); } }, state), false);
});
test('a page closed on a lost helicopter comes back with a new one', () => {
  const state = begin(), storage = memory();
  run(state, map, 10);
  state.heli.alive = false;
  saveWorld(storage, state);
  const again = resumeWorld(map, readWorld(storage));
  assert.ok(again.heli.alive && again.front.spares === WORLD.SPARES - 1 && again.front.lost === 1);
});

test('the words say what goes on', () => {
  const state = begin();
  assert.match(nowLine(state), /^Quiet\. Launch site at Oleshky: 2 launchers, 9 km behind the front$|^Quiet\. Launch site at Hola Prystan/);
  run(state, map, 60);
  assert.match(nowLine(state), /^\d drones? on the way to /);
  hang(state, LAUNCH_SITES[0].x, LAUNCH_SITES[0].z - 9000);
  assert.equal(nowLine(state), 'Oleshky: 2 launchers left, and the store');
  assert.equal(whenLine(state.front, state.hour).slice(0, 7), 'Day 1, ');
  assert.equal(siteFacts(state.front, 5).guards.join(), 'tor', 'the small guards have to be found');
  assert.ok(standLines(state).every(row => row.length === 3));
});

test('twelve hours of it: nothing grows, no step gets dearer, there are never sixty about', () => {
  const night = createSim(map, 'long-night', { seed: 3, fuel: 'off' }), state = begin({ seed: 21 }), input = idle();
  const seconds = 12 * 3600 / WORLD.CLOCK, half = Math.round(seconds / 2 / STEP_S);
  let most = 0, longest = 0;
  const stretch = () => {
    const began = performance.now();
    for (let i = 0; i < half; i++) {
      input.lift = state.heli.agl < 150 ? 1 : 0;
      stepSim(state, map, input, STEP_S);
      state.events.length = 0;
      if (i % 600 === 0) { most = Math.max(most, state.ents.length); longest = Math.max(longest, JSON.stringify(state).length); }
    }
    return (performance.now() - began) / half;
  };
  const first = stretch(), second = stretch();
  run(night, map, 900);
  assert.equal(notFinite(state), '');
  assert.ok(most < 60, `${most} entities`);
  // (26000: what the ground war of all three fronts may take of it)
  assert.ok(longest < 50000 + 26000, `${longest} characters; the long night after a quarter of an hour: ${JSON.stringify(night).length}`);
  assert.ok(second < 0.5 && second < first * 3 + 0.05, `${first.toFixed(4)} ms a step, then ${second.toFixed(4)}`);
  assert.ok(state.groups.length < 12 && state.front.raids.length < 5);
  assert.ok(state.assets.some(asset => asset.hp > 0), 'our side is not all gone');
  assert.ok(ASSETS.length === state.assets.length && Object.keys(AIR).length > 0);
});
test('Two makes room on the pad where the new helicopter is put, and the guns round a port do not hurt the pilot', () => {
  const state = begin(), base = nearestBase(state, state.heli.x, state.heli.z);
  run(state, map, 5);
  Object.assign(state.wing, { mode: 'pad', baseId: base.id, x: base.x, y: base.y + 2, z: base.z, busyT: 0 });
  Object.assign(state.heli, { alive: false });
  state.groups.push({ id: 900, goal: 'x', size: 1, alive: 0, leaked: 0, called: false, cleared: false, quiet: false, more: true });
  state.front.spares = 0;
  newHelicopter(state, map);
  assert.ok(state.groups.every(group => !group.more));
  assert.equal(ofType(state.events, 'radio').length, 1, 'one word on it, not two that disagree');
  for (let i = 0; i < 60; i++) {
    run(state, map, 1);
    assert.ok(Math.hypot(state.wing.x - state.heli.x, state.wing.y - state.heli.y, state.wing.z - state.heli.z) > 20);
  }
});
test('the quiet after a site is out lasts, also when the pilot flies home', () => {
  const state = begin();
  run(state, map, 5);
  state.front.raids.length = 0;
  state.ents = state.ents.filter(ent => ent.cls !== 'air');
  hang(state, state.heli.x, state.heli.z, 300);
  state.front.calmT = state.t + WORLD.RESPITE_S;
  state.front.raidT = state.front.calmT;
  run(state, map, 90);
  assert.ok(state.front.raidT >= state.front.calmT && state.front.raids.length === 0);
});
