// They hit back (model/front-strikes.js): howitzers and drones that close a forward base for a while, and what stops
// them. And a world kept by the version before all this goes on in the air. On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { realMap } from './real-map.mjs';
import { notFinite, ofType, run } from './sim-helpers.mjs';
import { createSim, nearestBase } from '../../js/model/sim.js';
import { GROUND, WORLD } from '../../js/model/config.js';
import { BASES, BATTERIES, LAUNCH_SITES } from '../../js/model/places.js';
import { newHelicopter } from '../../js/model/front.js';
import { gunsUp, isPlotted } from '../../js/model/front-strikes.js';
import { batteryFacts, nowLine, shutNote, standLines } from '../../js/model/front-words.js';
import { packWorld, readWorld, resumeWorld } from '../../js/model/front-save.js';
import { killEntity } from '../../js/model/weapons.js';
import { worldOf } from '../../js/model/world.js';

const map = await realMap();
const begin = (options = {}) => createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off', ...options });
const said = (events, pattern) => ofType(events, 'radio').some(event => pattern.test(event.text));
function hang(state, x, z, agl = 3000) {
  Object.assign(state.heli, { x, z, landed: false, baseId: null, speed: 0, vs: 0, agl, y: map.heightAt(x, z) + agl });
}
const baseOf = (state, id) => state.bases.find(base => base.id === id);
/** Howitzers begin on a base within the next second. */
function aim(state, b) {
  state.front.strike = { kind: 'guns', base: BATTERIES[b].shells, guns: b, at: state.t + WORLD.SHELL_WARN_S, left: WORLD.SHELLS, warned: true };
}

test('each battery stands on dry open ground behind the front, in reach of its Dnipro base, out of reach of radar missiles', () => {
  assert.equal(new Set(BATTERIES.map(place => place.shells)).size, BATTERIES.length);
  for (const place of BATTERIES) {
    const base = BASES.find(one => one.id === place.shells), away = Math.hypot(place.x - base.x, place.z - base.z);
    assert.ok(base.kind === 'farp' && away < 24000, `${place.id}: ${away}`);
    for (const [kind, east, south] of place.units) {
      const x = place.x + east, z = place.z + south;
      assert.ok(!map.isWater(x, z) && map.isOccupied(x, z), `${place.id} ${kind}`);
      assert.equal(worldOf(map).near(null, x, z, 6, [], true).length, 0, `${place.id} ${kind} stands in nothing`);
    }
  }
});
test('shells are announced a minute ahead, close the base, and it is mended slower without the bridge', () => {
  const state = begin(), base = baseOf(state, BATTERIES[1].shells);
  hang(state, base.x, base.z + 3000, 200);
  assert.ok(!isPlotted(state.front, 1), 'nobody knows where it stands');
  state.front.strikeIn = 0;
  let events = [];
  // (whichever is drawn: once a second it is tried until it is this battery)
  for (let i = 0; i < 40 && !(state.front.strike && state.front.strike.guns === 1); i++) { state.front.strike = null; state.front.raids.length = 0; state.front.strikeIn = 0; events = run(state, map, 1); }
  assert.ok(said(events, /howitzers are aiming at FARP Tiahynka/));
  assert.match(nowLine(state), /Howitzers are aiming at FARP Tiahynka|on the way|left/);
  events = run(state, map, WORLD.SHELL_WARN_S - 3);
  assert.equal(base.closedUntil, 0, 'there is time');
  events = run(state, map, WORLD.SHELLS * WORLD.SHELL_EVERY_S + 6);
  assert.ok(isPlotted(state.front, 1) && said(events, /Krynky battery is on your map/));
  assert.ok(said(events, /FARP Tiahynka is hit and closed for about 20 minutes\. Land at (FARP|Rearm point)/));
  assert.ok(base.closedUntil > state.t + 1100 && base.closedUntil < state.t + 1300);
  assert.notEqual(nearestBase(state, base.x, base.z, true).id, base.id);
  assert.match(shutNote(state, base), /^Shelled by howitzers.*The nearest open one is /);
  assert.ok(standLines(state).some(([name, value]) => name === 'Base closed' && /FARP Tiahynka, open in about \d+ minutes/.test(value)));
  state.assets.find(asset => asset.kind === 'bridge').hp = 0;
  run(state, map, 1);
  assert.ok(base.closedUntil > state.t + 1600, 'without the bridge it takes half as long again');
  state.assets.find(asset => asset.kind === 'bridge').hp = 3;
  state.front.repairAt = 0;
  state.front.shut.left = 0.02;
  assert.ok(said(run(state, map, 30), /FARP Tiahynka is open again/));
  assert.ok(base.closedUntil === 0 && !state.front.shut && state.front.strikeIn > WORLD.STRIKE_S * 0.7);
});
test('who stands on the pad is told to lift off, and is hurt only when still there', () => {
  const state = begin(), { heli } = state, b = BATTERIES.findIndex(place => place.shells === heli.baseId);
  state.wing = null;
  aim(state, b);
  run(state, map, WORLD.SHELL_WARN_S - 2);
  assert.equal(heli.hp, 100);
  run(state, map, WORLD.SHELLS * WORLD.SHELL_EVERY_S + 5);
  assert.ok(heli.hp < 100 && heli.alive, `hull ${heli.hp}`);
  assert.equal(state.front.shut.base, heli.baseId);
});
test('a battery whose howitzers are gone is silent, also when it was about to fire, and comes back after a day', () => {
  const state = begin(), b = 2, place = BATTERIES[b];
  hang(state, place.x, place.z + 5000);
  run(state, map, 6);
  aim(state, b);
  const events = [];
  for (const unit of state.front.batteries[b].units) { const ent = state.ents.find(one => one.id === unit.ent); if (ent.kind === 'artillery') killEntity(state, ent, 'gun'); }
  events.push(...run(state, map, 3));
  assert.ok(said(events, /Kakhovka battery is out\. No more shells on FARP Beryslav/) && said(events, /FARP Beryslav is spared/));
  assert.ok(state.front.anger > 1.5 && state.front.sore);
  assert.equal(gunsUp(state.front, b), 0);
  assert.match(batteryFacts(state.front, b).note, /about 3 hours of play/);
  hang(state, place.x, place.z - 60000);
  state.front.hours += WORLD.BATTERY_H;
  run(state, map, 3);
  assert.equal(gunsUp(state.front, b), 3);
});
test('drones sent at a base close it when one gets through; shot down in time they do not', () => {
  for (const through of [false, true]) {
    const state = begin({ seed: 5 }), id = 'farp-chornobaivka', base = baseOf(state, id);
    state.wing = null;
    state.front.raidT = 1e9;
    for (const battery of state.front.batteries) for (const unit of battery.units) unit.back = 1e6;
    let tries = 0;
    do { state.front.strike = null; state.front.raids.length = 0; state.ents = []; state.front.strikeIn = 0; for (const site of state.front.sites) site.drones = 8; run(state, map, 1); } while ((!state.front.strike || state.front.strike.base !== id) && tries++ < 60);
    assert.equal(state.front.strike.kind, 'drones');
    assert.ok(state.ents.some(ent => ent.goalAsset === 'base:' + id));
    let events = run(state, map, 45);
    assert.match(nowLine(state), /on the way to FARP Chornobaivka/);
    const drones = state.ents.filter(ent => ent.goalAsset === 'base:' + id);
    if (through) for (const ent of drones) { ent.ai.guns = true; Object.assign(ent, { x: base.x - 3500, z: base.z, route: [] }); }
    else for (const ent of drones) killEntity(state, ent, 'gun');
    events = run(state, map, 100);
    assert.equal(Boolean(state.front.shut), through);
    if (through) assert.ok(said(events, /minute from FARP Chornobaivka\. Lift off/) && said(events, /is hit and closed/) && state.leaks > 0);
    assert.equal(state.front.strike, null);
  }
});
test('never an airfield, never two at once; often for one who attacks, seldom for one who only defends', () => {
  const closures = anger => {
    const state = begin({ seed: 9, raids: 'many' });
    let n = 0, was = '';
    for (let i = 0; i < 180; i++) {
      state.front.anger = anger;
      run(state, map, 60);
      const closed = state.bases.filter(base => base.closedUntil > state.t);
      assert.ok(closed.length <= 1 && closed.every(base => base.kind === 'farp'));
      const now = closed.length ? closed[0].id : '';
      if (now && now !== was) n += 1;
      was = now;
    }
    return n;
  };
  const calm = closures(0), angry = closures(WORLD.ANGER_FULL);
  assert.ok(calm <= 1 && angry > calm && angry <= 5, `${calm} in three hours for a defender, ${angry} for an attacker`);
});

test('a world kept by the version before flies on in the air with all it had, and gets what is new', () => {
  const text = readFileSync(new URL('./world-save-v2.json', import.meta.url), 'utf8'), was = JSON.parse(text);
  assert.equal(was.v, 2);
  const state = resumeWorld(map, readWorld({ getItem: () => text }), {});
  assert.ok(!state.heli.landed && state.heli.x === was.state.heli.x && state.heli.gun === 700 && state.heli.aam === 2 && state.heli.fuelL === 1500 - (1500 - was.state.heli.fuelL));
  assert.equal(state.t, was.state.t);
  assert.equal(state.front.spares, 2);
  assert.equal(state.front.hours, was.state.front.hours);
  assert.deepEqual(state.front.sites, was.state.front.sites);
  assert.deepEqual(state.front.convoys, was.state.front.convoys);
  assert.equal(state.kills.geran2, 9);
  assert.equal(state.score, 1234);
  assert.equal(state.ents.length, was.state.ents.length);
  assert.equal(state.assets[2].hp, 1);
  assert.equal(state.front.batteries.length, BATTERIES.length);
  run(state, map, 90);
  assert.equal(notFinite(state), '');
  // and one that cannot fly on keeps the ledger all the same
  const spoilt = JSON.parse(text);
  delete spoilt.state.heli.hp;
  const again = resumeWorld(map, spoilt, {});
  assert.ok(again.heli.landed && again.front.spares === 2 && again.kills.geran2 === 9);
});
test('a base that is closed is so after a return, whichever way the world comes back', () => {
  const state = begin();
  state.front.shut = { base: 'farp-tiahynka', by: 'guns', left: 1.5, at: state.front.hours };
  run(state, map, 5);
  for (const spoil of [() => {}, saved => { saved.v = 99; }]) {
    const saved = JSON.parse(packWorld(state));
    spoil(saved);
    const again = resumeWorld(map, saved, {});
    run(again, map, 2);
    assert.ok(baseOf(again, 'farp-tiahynka').closedUntil > again.t + 500);
  }
  assert.ok(GROUND.artillery.hp > 0 && LAUNCH_SITES.length > 0);
});

/** Somebody who has just hit a site, some kilometres behind the front. */
function angry(options = {}) {
  const state = begin(options);
  state.wing = null;
  state.front.raidT = 1e9;
  state.front.strikeIn = 1e9;
  state.front.anger = WORLD.ANGER_FULL * 1.5;
  state.front.patrol.wait = 5;
  hang(state, LAUNCH_SITES[0].x + 9000, LAUNCH_SITES[0].z - 1000, 400);
  return state;
}
const gunships = state => state.ents.filter(ent => ent.alive && ent.kind === 'ka52');
test('a pair of Ka-52s comes for one who has done damage, is announced before it can shoot, and stays on its side', () => {
  const state = angry({ threats: 'real' });
  let told = 0, first = Infinity, events = [];
  for (let i = 0; i < 420 && gunships(state).length === 0; i++) run(state, map, 1);
  const pair = gunships(state);
  assert.equal(pair.length, 2);
  assert.ok(pair.every(ent => map.isOccupied(ent.x, ent.z) && Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z) > 12000));
  for (let i = 0; i < 300 && first === Infinity; i++) {
    events = run(state, map, 1);
    if (!told && said(events, /two Ka-52 gunships \d+ km .* of you, looking for you/)) { told = state.t; assert.match(nowLine(state), /^Two Ka-52 gunships, \d+ km from you/); }
    if (ofType(events, 'launch').some(event => event.owner !== -1)) first = state.t;
    state.heli.hp = 100;
  }
  assert.ok(told && first - told > 20, `told ${told}, first shot ${first}`);
  // home over the river: they do not follow far
  const base = baseOf(state, 'farp-chornobaivka');
  hang(state, base.x, base.z, 300);
  let deepest = 0;
  for (let i = 0; i < 700 && gunships(state).length; i++) {
    run(state, map, 1);
    for (const ent of gunships(state)) {
      let near = Infinity;
      for (let k = 0; k < 16; k++) for (let r = 0; r <= 8000; r += 500) if (r < near && map.isOccupied(ent.x + Math.sin(k * 0.393) * r, ent.z + Math.cos(k * 0.393) * r)) near = r;
      deepest = Math.max(deepest, near);
    }
  }
  assert.ok(deepest <= 6000, `${deepest} m`);
  assert.equal(gunships(state).length, 0, 'and go home');
  assert.ok(state.front.patrol.ids.length === 0 && state.front.patrol.wait > 100);
});
test('nobody hunts who only defends, nor with the threats off; both shot down, the next are long in coming', () => {
  const calm = angry();
  calm.front.anger = 0.5;
  run(calm, map, 300);
  assert.equal(gunships(calm).length, 0);
  const off = angry({ threats: 'off' });
  run(off, map, 200);
  assert.equal(gunships(off).length, 0);
  const state = angry();
  for (let i = 0; i < 300 && !gunships(state).length; i++) run(state, map, 1);
  for (const ent of gunships(state)) killEntity(state, ent, 'r60');
  assert.ok(said(run(state, map, 2), /both gunships are down/));
  assert.ok(state.front.patrol.wait > WORLD.PATROL_AGAIN_S - 5);
});
test('with the threats off no shell hurts and no howitzer begins; a new helicopter is not put where shells are coming', () => {
  const off = begin({ threats: 'off' });
  aim(off, 0);
  Object.assign(off.front.strike, { at: off.t + 1 });
  run(off, map, 60);
  assert.equal(off.heli.hp, 100);
  const state = begin(), base = baseOf(state, BATTERIES[0].shells);
  assert.equal(state.heli.baseId, base.id);
  aim(state, 0);
  state.front.strike.at = state.t + 5;
  Object.assign(state.heli, { alive: false });
  newHelicopter(state, map);
  assert.ok(state.heli.baseId !== base.id);
  run(state, map, 60);
  assert.equal(state.heli.hp, 100);
});
test('once the gunships are gone Control has words for other things again', () => {
  const state = begin();
  Object.assign(state.front.patrol, { ids: [123456], told: true });
  run(state, map, 2);
  assert.ok(!state.front.patrol.told && !state.front.patrol.ids.length);
});
