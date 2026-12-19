// Work mode: the windsocks at the cabin docks (dock-sock-model.js): where one stands, which docks get one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCK_SOCK } from '../../js/features/career/config.js';
import { sockCabins, sockChanges, sockHeight, sockSpot } from '../../js/features/career/dock-sock-model.js';

/** A cabin whose dock runs toward `waterAngle` (radians, atan2(dz, dx)) and ends at (dockX, dockZ). */
function cabin(id, dockX, dockZ, waterAngle) {
  return { id, dockX, dockZ, waterAngle: waterAngle || 0, deckY: 1.1 };
}

test('the windsock stands on the deck, beside the dock line and a little toward the shore', () => {
  // a dock running east (+x): its head lies north-south, the shore is to the west
  const east = sockSpot(cabin('0,0', 100, 50, 0));
  assert.equal(east.y, 1.1);
  assert.ok(Math.abs(east.x - (100 - DOCK_SOCK.backM)) < 1e-9, 'toward the shore');
  assert.ok(Math.abs(Math.abs(east.z - 50) - DOCK_SOCK.sideM) < 1e-9, 'to one side of the dock line');
  // a dock running south (+z)
  const south = sockSpot(cabin('0,1', 100, 50, Math.PI / 2));
  assert.ok(Math.abs(south.z - (50 - DOCK_SOCK.backM)) < 1e-9);
  assert.ok(Math.abs(Math.abs(south.x - 100) - DOCK_SOCK.sideM) < 1e-9);
});

test('whichever way the dock runs, the windsock is on the dock head and off the berth', () => {
  const HEAD_HALF_WIDTH_M = 3.5;
  const HEAD_HALF_DEPTH_M = 1.3;
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const spot = sockSpot(cabin('a', -300, 700, angle));
    const dx = spot.x + 300;
    const dz = spot.z - 700;
    const along = dx * Math.cos(angle) + dz * Math.sin(angle);
    const across = -dx * Math.sin(angle) + dz * Math.cos(angle);
    assert.ok(along < 0 && along > -HEAD_HALF_DEPTH_M, `on the shoreward half of the head (${along})`);
    assert.ok(Math.abs(across) < HEAD_HALF_WIDTH_M - 0.5, `inside the piles (${across})`);
    assert.ok(Math.abs(across) > 1.5, 'clear of the walk down the middle');
  }
  // always the same side, seen from the cabin: the one the dock lamp is not on
  const a = sockSpot(cabin('a', 0, 0, 0));
  const b = sockSpot(cabin('a', 0, 0, Math.PI));
  assert.ok(a.z < 0 && b.z > 0);
});

test('only the nearest docks get a windsock', () => {
  const cabins = [cabin('far', 3000, 0), cabin('near', 100, 0), cabin('mid', 0, -900)];
  assert.deepEqual(sockCabins(cabins, 0, 0, 2).map(c => c.id), ['near', 'mid']);
  assert.deepEqual(sockCabins(cabins, 2900, 0, 1).map(c => c.id), ['far']);
  assert.deepEqual(sockCabins(cabins, 0, 0, 6).length, 3);
  assert.deepEqual(sockCabins([], 0, 0, 6), []);
  assert.deepEqual(cabins.map(c => c.id), ['far', 'near', 'mid'], 'the list handed in is left alone');
});

test('a dock that keeps its windsock is left alone; new ones go up, gone ones come down', () => {
  const wanted = [cabin('a', 0, 0), cabin('b', 0, 0)];
  assert.deepEqual(sockChanges([], wanted), { add: wanted, remove: [] });
  assert.deepEqual(sockChanges(['a', 'c'], wanted), { add: [wanted[1]], remove: ['c'] });
  assert.deepEqual(sockChanges(['a', 'b'], wanted), { add: [], remove: [] });
  assert.deepEqual(sockChanges(['a'], []), { add: [], remove: ['a'] });
});

test('on a floating head the sock rides the head\'s heave; on a fixed dock it stays', () => {
  const spot = { x: 1, y: 0.5, z: 2 };
  assert.equal(sockHeight({ deckFloats: true }, spot, 0.3), 0.8);
  assert.equal(sockHeight({ deckFloats: true }, spot, -0.25), 0.25);
  assert.equal(sockHeight({ deckFloats: false }, spot, 0.3), 0.5);
  assert.equal(sockHeight({}, spot, 0.3), 0.5);
  assert.equal(sockHeight({ deckFloats: true }, spot, NaN), 0.5, 'no heave known: where it was put');
});
