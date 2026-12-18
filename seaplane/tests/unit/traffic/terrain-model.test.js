// Keeping clear of the ground, on made-up terrain: an east-west wall 800 m high from 1 km north on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHeadingDeg, groundAheadM, terrainFloorM, wayBlocked } from '../../../js/features/traffic/terrain-model.js';
import { TERRAIN } from '../../../js/features/traffic/config.js';

const wall = (x, z) => (z < -1000 ? 800 : -10);

test('the ground ahead and the floor to hold over it', () => {
  assert.equal(groundAheadM(wall, 0, 0, 0, 60, TERRAIN), 800, 'flying north at 60 m/s it sees the wall');
  assert.equal(groundAheadM(wall, 0, 0, 180, 60, TERRAIN), 0, 'south only water (counted as 0)');
  assert.equal(terrainFloorM(wall, 0, 0, 0, 60, TERRAIN), 800 + TERRAIN.CLEARANCE_M);
});

test('the way is blocked where the ground rises faster than the aircraft can climb', () => {
  assert.equal(wayBlocked(wall, 0, 0, 0, 300, TERRAIN.ESCAPE_LOOK_M, TERRAIN), true);
  assert.equal(wayBlocked(wall, 0, 0, 180, 300, TERRAIN.ESCAPE_LOOK_M, TERRAIN), false);
  assert.equal(wayBlocked(wall, 0, 0, 0, 900, TERRAIN.ESCAPE_LOOK_M, TERRAIN), false, 'high enough');
});

test('the way out: none needed when open; the smallest open turn otherwise, kept while it stays open', () => {
  assert.equal(escapeHeadingDeg(wall, 0, 0, 180, 180, 300, TERRAIN, null), null);
  const out = escapeHeadingDeg(wall, 0, 0, 0, 0, 300, TERRAIN, null);
  assert.ok(out === 90 || out === 270, String(out));
  assert.equal(escapeHeadingDeg(wall, 0, 0, 0, 0, 300, TERRAIN, 270), 270, 'the way taken before');
});

test('the ground close ahead on the track: the turn is from the track, whatever the heading wanted', () => {
  // flying north 300 m short of the wall, wanting to go south-east (open): turn away now from north
  const out = escapeHeadingDeg(wall, 0, -700, 135, 0, 300, TERRAIN, null);
  assert.ok(out === 90 || out === 270 || out === 120 || out === 240, String(out));
});

test('a heading held only a while (turning away from the player) is looked along only as far as the close ground', () => {
  // the wall is 2 km off along the wanted heading: blocked on a long look, open on the close one
  const far = (x, z) => (z < -2000 ? 800 : -10);
  assert.notEqual(escapeHeadingDeg(far, 0, 0, 0, 90, 300, TERRAIN, null), null);
  assert.equal(escapeHeadingDeg(far, 0, 0, 0, 90, 300, TERRAIN, null, TERRAIN.CLOSE_LOOK_M), null);
});
