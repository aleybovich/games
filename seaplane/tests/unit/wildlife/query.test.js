// Hand-placed specs (manual-model.js) and what the 'wildlife' service reports (query-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MANUAL_KINDS, manualSpec } from '../../../js/features/wildlife/manual-model.js';
import { countEntities, describeKind, describeVessels, nearestOfKind } from '../../../js/features/wildlife/query-model.js';
import { createLivingWorld, spawnManual, updateWorld } from '../../../js/features/wildlife/world-model.js';
import { FERRY } from '../../../js/features/wildlife/config.js';

function worldWith(entries) {
  const world = createLivingWorld({ heightAt: () => 50, quality: 'high', home: null });
  for (const [kind, options] of entries) spawnManual(world, manualSpec(kind, options, world.clockS));
  return world;
}

test('every manual kind makes a spec; unknown kinds and missing positions make none', () => {
  for (const kind of MANUAL_KINDS) {
    const options = { x: 10, z: 20, to: { x: 500, z: 20 } };
    const spec = manualSpec(kind, options, 0);
    assert.ok(spec, kind);
    assert.ok(Number.isFinite(spec.x) && Number.isFinite(spec.z), kind);
  }
  assert.equal(manualSpec('kraken', { x: 0, z: 0 }, 0), null);
  assert.equal(manualSpec('boat', { x: 0 }, 0), null);
  assert.equal(manualSpec('ferry', { x: 0, z: 0 }, 0), null, 'a ferry needs a crossing');
});

test('a hand-placed boat or ferry with a route starts at its first point, heading for the second', () => {
  const world = worldWith([['boat', { x: 0, z: 0, to: { x: 0, z: -800 } }], ['ferry', { x: 1000, z: 0, to: { x: 3000, z: 0 } }]]);
  const [boat, ferry] = describeVessels(world);
  assert.ok(Math.hypot(boat.x, boat.z) < 1, 'boat at its start');
  assert.ok(Math.abs(boat.headingDeg) < 1 || Math.abs(boat.headingDeg - 360) < 1, 'heading north');
  assert.ok(Math.hypot(ferry.x - 1000, ferry.z) < 1, 'ferry at its start');
  assert.ok(Math.abs(ferry.headingDeg - 90) < 1, 'heading east');
  assert.equal(ferry.lengthM, FERRY.halfLengthM * 2);
});

test('a whale placed surfaced is up at once; one placed diving is down', () => {
  const world = worldWith([['humpback', { x: 0, z: 0, surfaced: true }], ['orcas', { x: 5000, z: 0, count: 3 }]]);
  updateWorld(world, 0.016, { x: 0, y: 300, z: 0 });
  const [humpback, orcas] = describeKind(world, 'whale');
  assert.equal(humpback.species, 'humpback');
  assert.equal(humpback.surfaced, true);
  assert.equal(orcas.species, 'orca');
  assert.equal(orcas.count, 3);
  assert.equal(orcas.surfaced, false);
});

test('nearest finds the closest of a kind, within a limit, or null', () => {
  const world = worldWith([
    ['boat', { x: 100, z: 0 }], ['boat', { x: 300, z: 0 }], ['gulls', { x: 40, z: 0, count: 4 }],
  ]);
  const near = nearestOfKind(world, 'boat', { x: 250, z: 0 });
  assert.equal(near.x, 300);
  assert.equal(near.distanceM, 50);
  assert.equal(nearestOfKind(world, 'boat', { x: 250, z: 0 }, 10), null);
  assert.equal(nearestOfKind(world, 'ferry', { x: 0, z: 0 }), null);
  assert.equal(nearestOfKind(world, 'birds', { x: 0, z: 0 }).count, 4);
  assert.deepEqual(describeKind(world, 'dragons'), []);
  assert.deepEqual(countEntities(world), { boats: 2, ferries: 0, whales: 0, flocks: 1, birds: 4 });
});
