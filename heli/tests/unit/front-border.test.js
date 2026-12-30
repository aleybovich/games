// Staying safe in the endless world (model/front-border.js): a word before the front, drones met on our side, and how
// many of them come. On the real map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { ofType, run } from './sim-helpers.mjs';
import { createSim } from '../../js/model/sim.js';
import { WORLD, DEFENCE, HELI, SAM } from '../../js/model/config.js';
import { LAUNCH_SITES } from '../../js/model/places.js';
import { CRASH, heliContact } from '../../js/model/obstacles.js';
import { flyThere } from '../../js/model/autopilot.js';
import { waitFor } from '../../js/model/front-border.js';
import { launchAtHeli } from '../../js/model/weapons.js';
import { spawnAir } from '../../js/model/spawn.js';
import { packWorld, resumeWorld } from '../../js/model/front-save.js';

const map = await realMap();
const begin = (options = {}) => createSim(map, 'world', { seed: 7, threats: 'easy', fuel: 'off', ...options });
function hang(state, x, z, agl = 200) {
  Object.assign(state.heli, { x, z, landed: false, baseId: null, speed: 0, vs: 0, agl, y: map.heightAt(x, z) + agl });
}
const quiet = state => { state.front.raidT = 1e9; state.wing = null; };

test('before the front there is a word, not over and over, and none for who flies away from it', () => {
  const state = begin(), said = events => ofType(events, 'radio').filter(event => /front is just ahead/.test(event.text)).length;
  quiet(state);
  const site = LAUNCH_SITES[0];
  let z = site.z;
  while (map.isOccupied(site.x, z)) z -= 200;
  hang(state, site.x, z - 1200);
  Object.assign(state.heli, { yaw: Math.PI, speed: 60 });
  assert.equal(said(run(state, map, 2)), 1);
  hang(state, site.x, z - 1200);
  Object.assign(state.heli, { yaw: Math.PI, speed: 60 });
  assert.equal(said(run(state, map, 2)), 0);
  const other = begin();
  quiet(other);
  hang(other, site.x, z - 1200);
  Object.assign(other.heli, { yaw: 0, speed: 60 });
  assert.equal(said(run(other, map, 5)), 0);
});
test('sent to a drone that is still over their ground the autopilot waits on our side, and is there when it comes', () => {
  const state = begin(), site = LAUNCH_SITES[0], goal = state.assets.find(asset => asset.id === 'mykolaiv-power');
  quiet(state);
  state.heli.autoTarget = true;
  hang(state, state.heli.x, state.heli.z);
  const ent = spawnAir(state, map, 'geran2', site.x, site.z + 6000, 200, 0, goal.id);
  ent.seen = true;
  const wait = waitFor(map, ent, goal);
  assert.ok(wait && !map.isOccupied(wait.x, wait.z));
  flyThere(state, { x: ent.x, z: ent.z, ent: ent.id, name: 'Geran-2' });
  let contact = false, told = 0;
  for (let i = 0; i < 900 && !contact; i++) {
    const events = run(state, map, 1);
    contact = ofType(events, 'auto').some(event => event.what === 'contact');
    told += ofType(events, 'auto').filter(event => event.what === 'waits').length;
    assert.ok(!map.isOccupied(state.heli.x, state.heli.z), 'never over the line');
    if (map.isOccupied(ent.x, ent.z) && Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z) > WORLD.LEAVE_M) assert.notEqual(state.heli.targetId, ent.id, 'nor picked as the target there');
  }
  assert.ok(contact && told <= 1 && !map.isOccupied(ent.x, ent.z));
  const range = Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z);
  assert.ok(range > 1500, `handed over ${range} m from it, with time to aim`);
});
test('few, normal, many; no armed drones on Easy; a missile costs less there', () => {
  const most = {};
  for (const raids of ['few', 'normal', 'many']) {
    const state = begin({ raids });
    hang(state, state.heli.x, state.heli.z, 3000);
    state.wing = null;
    state.front.hours = 6;
    most[raids] = 0;
    for (let i = 0; i < 60; i++) {
      run(state, map, 20);
      hang(state, state.heli.x, state.heli.z, 3000);
      const up = state.ents.filter(ent => ent.alive && ent.cls === 'air' && ent.goalAsset);
      assert.ok(up.every(ent => ent.kind !== 'geran2armed'));
      most[raids] = Math.max(most[raids], up.length);
    }
  }
  assert.ok(most.few < most.normal && most.normal < most.many && most.normal <= 10 && most.few <= 6, JSON.stringify(most));
  const state = begin();
  quiet(state);
  hang(state, state.heli.x, state.heli.z, 300);
  const ent = spawnAir(state, map, 'gerbera', state.heli.x + 900, state.heli.z, 300, 0, state.assets[0].id);
  launchAtHeli(state, 'samIr', ent, 0);
  run(state, map, 6);
  assert.ok(state.heli.hp > 100 - SAM.ir.DAMAGE && state.heli.hp <= 100 - SAM.ir.DAMAGE * DEFENCE.EASY_MISSILE_FACTOR + 1, String(state.heli.hp));
});
test('a world kept before this goes on in the air', () => {
  const state = begin();
  hang(state, state.heli.x, state.heli.z, 400);
  run(state, map, 30);
  const saved = JSON.parse(packWorld(state));
  delete saved.state.front.border;
  delete saved.state.options.raids;
  const again = resumeWorld(map, saved, { threats: 'easy', raids: 'few', fuel: 'off' });
  assert.ok(!again.heli.landed && Math.abs(again.t - state.t) < 0.01 && again.front.border && again.options.raids === 'few');
});
test('what shot the helicopter down is known: from the ground, or their Ka-52', () => {
  const state = begin();
  quiet(state);
  hang(state, state.heli.x, state.heli.z, 300);
  const ent = spawnAir(state, map, 'ka52', state.heli.x + 900, state.heli.z, 300, 0, '');
  state.heli.hp = 5;
  launchAtHeli(state, 'samIr', ent, 0);
  run(state, map, 4);
  assert.equal(state.heli.cause, 'ka52');
});
test('a helicopter kept standing where there is a tent now goes on from the pad, and can lift off', () => {
  const state = begin(), base = state.bases.find(one => one.id === 'farp-koblevo');
  quiet(state);
  let bad = null;
  for (let a = 0; a < 360 && !bad; a += 5) {
    const x = base.x + Math.sin(a * Math.PI / 180) * 32, z = base.z + Math.cos(a * Math.PI / 180) * 32;
    Object.assign(state.heli, { x, z, y: map.heightAt(x, z) + HELI.GEAR_HEIGHT_M, agl: 0, landed: true, baseId: base.id });
    if (heliContact(state, map).what === CRASH) bad = { x, z };
  }
  assert.ok(bad);
  const again = resumeWorld(map, JSON.parse(packWorld(state)), { fuel: 'off' });
  assert.ok(Math.hypot(again.heli.x - base.x, again.heli.z - base.z) < 1);
  run(again, map, 8, input => { input.lift = 1; });
  assert.ok(again.heli.alive && again.heli.agl > 5);
});
