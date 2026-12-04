// The living world as a whole on the game's real coast: populating around the aircraft,
// despawning behind it, caps, the setting, clearing around a reset and hand-placed things.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAround, clearManual, createLivingWorld, findCollision, removeManual, setWorldEnabled, spawnManual, updateWorld,
} from '../../../js/features/wildlife/world-model.js';
import { manualSpec } from '../../../js/features/wildlife/manual-model.js';
import { homeKeepOut, insideKeepOut } from '../../../js/features/wildlife/placement-model.js';
import { AIRCRAFT, CAPS, DESPAWN_RADIUS_M, POPULATE_INTERVAL_S } from '../../../js/features/wildlife/config.js';
import { loadTerrain } from '../helpers/load-terrain.js';

const { terrainHeight } = loadTerrain();
const HOME = { x: 0, z: 0, heading: 0 };
const KINDS = ['boat', 'ferry', 'pod', 'flock'];
const SETTLE_S = 40; // long enough to plan every cell in reach
const ON_WATER_Y = AIRCRAFT.floatDepthM;

function newWorld(quality = 'high') {
  const world = createLivingWorld({ heightAt: terrainHeight, quality, home: HOME });
  const log = { spawned: [], despawned: [] };
  world.listeners.spawn = entity => log.spawned.push(entity);
  world.listeners.despawn = entity => log.despawned.push(entity);
  return { world, log };
}

function run(world, aircraft, seconds) {
  const steps = Math.round(seconds / POPULATE_INTERVAL_S);
  for (let i = 0; i < steps; i++) updateWorld(world, POPULATE_INTERVAL_S, aircraft);
}

function total(world) {
  return KINDS.reduce((sum, kind) => sum + world.lists[kind].length, 0);
}

function assertUnderCaps(world, caps) {
  for (const kind of KINDS) assert.ok(world.lists[kind].length <= caps[kind], `${kind}: ${world.lists[kind].length}`);
}

test('the world fills in around the aircraft at home, under the caps, with nothing in the home lane', () => {
  const { world, log } = newWorld();
  const aircraft = { x: 0, y: ON_WATER_Y, z: 0 };
  run(world, aircraft, SETTLE_S);
  assert.ok(world.lists.boat.length >= 1, 'boats');
  assert.ok(world.lists.flock.length >= 1, 'birds');
  assertUnderCaps(world, CAPS.high);
  assert.equal(log.spawned.length - log.despawned.length, total(world));
  const keepOut = homeKeepOut(HOME);
  for (const vessel of world.lists.boat.concat(world.lists.ferry)) {
    assert.equal(insideKeepOut(vessel.x, vessel.z, keepOut), false, vessel.id);
    assert.ok(terrainHeight(vessel.x, vessel.z) < -1.5, `${vessel.id} afloat`);
  }
});

test('things behind a long flight go, things ahead come, and the caps always hold', () => {
  const { world } = newWorld();
  const aircraft = { x: 0, y: 300, z: 0 };
  run(world, aircraft, SETTLE_S);
  const first = new Set(world.lists.boat.map(boat => boat.id));
  const legS = 2;
  for (let leg = 0; leg < 60; leg++) {
    aircraft.x += 400;
    run(world, aircraft, legS);
    assertUnderCaps(world, CAPS.high);
    for (const kind of KINDS) {
      for (const entity of world.lists[kind]) {
        const x = kind === 'flock' ? entity.homeX : entity.x;
        const z = kind === 'flock' ? entity.homeZ : entity.z;
        assert.ok(Math.hypot(x - aircraft.x, z - aircraft.z) <= DESPAWN_RADIUS_M[kind] + 400, `${entity.id} is near`);
      }
    }
  }
  for (const boat of world.lists.boat) assert.equal(first.has(boat.id), false, 'the boats of home are gone');
  assert.ok(world.plans.size > 0);
});

test('coming back finds the same traffic in the same bay', () => {
  const { world } = newWorld();
  const aircraft = { x: 0, y: 300, z: 0 };
  run(world, aircraft, SETTLE_S);
  const before = world.lists.boat.map(boat => boat.id).sort();
  aircraft.x = 30000;
  run(world, aircraft, SETTLE_S);
  aircraft.x = 0;
  run(world, aircraft, SETTLE_S);
  assert.deepEqual(world.lists.boat.map(boat => boat.id).sort(), before);
});

test('Fast graphics keeps fewer things', () => {
  const { world } = newWorld('fast');
  run(world, { x: 0, y: 300, z: 0 }, SETTLE_S);
  assertUnderCaps(world, CAPS.fast);
  assert.equal(world.caps, CAPS.fast);
});

test('switching off removes everything at once, hand-placed things too, and nothing can be hit', () => {
  const { world, log } = newWorld();
  const aircraft = { x: 0, y: ON_WATER_Y, z: 0 };
  run(world, aircraft, SETTLE_S);
  spawnManual(world, manualSpec('boat', { x: 0, z: 0 }, world.clockS));
  assert.ok(findCollision(world, aircraft));
  setWorldEnabled(world, false);
  assert.equal(total(world), 0);
  assert.equal(log.spawned.length, log.despawned.length, 'every view was told');
  assert.equal(findCollision(world, aircraft), null);
  run(world, aircraft, 5);
  assert.equal(total(world), 0, 'nothing comes back while off');
  setWorldEnabled(world, true);
  run(world, aircraft, 5);
  assert.ok(total(world) > 0, 'and it comes back when switched on');
});

test('a reset clears boats and whales around the aircraft and keeps them away until it has left', () => {
  const { world } = newWorld();
  const far = { x: 0, y: 300, z: 0 };
  run(world, far, SETTLE_S);
  const boat = world.lists.boat[0];
  const spot = { x: boat.x, y: ON_WATER_Y, z: boat.z };
  clearAround(world, spot.x, spot.z, 320);
  assert.equal(world.lists.boat.includes(boat), false);
  run(world, spot, 10);
  for (const other of world.lists.boat) assert.ok(Math.hypot(other.x - spot.x, other.z - spot.z) > 100, 'nothing on top of the aircraft');
  assert.ok(boat.spec.suppressed, 'kept away');
});

test('hand-placed things take a place under the cap and stay until removed', () => {
  const { world } = newWorld();
  const aircraft = { x: 0, y: 300, z: 0 };
  run(world, aircraft, SETTLE_S);
  const ids = [];
  for (let i = 0; i < CAPS.high.boat + 2; i++) {
    const entity = spawnManual(world, manualSpec('boat', { x: 50000 + i * 30, z: 0 }, world.clockS));
    if (entity) ids.push(entity.id);
  }
  assert.equal(ids.length, CAPS.high.boat, 'only as many as the cap');
  assert.equal(world.lists.boat.length, CAPS.high.boat);
  run(world, aircraft, 5);
  assert.equal(world.lists.boat.length, CAPS.high.boat, 'far from the aircraft, but kept');
  assert.equal(removeManual(world, ids[0]), true);
  assert.equal(removeManual(world, ids[0]), false);
  clearManual(world);
  assert.equal(world.lists.boat.some(boat => boat.spec.manual), false);
});

test('the aircraft hits a boat it taxies into, and boats give way to it', () => {
  const { world } = newWorld();
  const aircraft = { x: 9000, y: ON_WATER_Y, z: 9000 };
  const boat = spawnManual(world, manualSpec('boat', { x: 9000, z: 9100, to: { x: 9000, z: 8000 } }, world.clockS));
  run(world, aircraft, 30);
  assert.equal(boat.givingWay, true, 'it stops for the aircraft ahead of it');
  assert.ok(Math.hypot(boat.x - aircraft.x, boat.z - aircraft.z) > 20, 'short of the aircraft');
  assert.equal(findCollision(world, aircraft), null);
  aircraft.z = boat.z;
  aircraft.x = boat.x;
  const hit = findCollision(world, aircraft);
  assert.equal(hit.kind, 'boat');
  assert.equal(hit.entity, boat);
});
