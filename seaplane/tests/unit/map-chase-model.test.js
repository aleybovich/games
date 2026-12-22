// The other aircraft on the nav map and the chase, the pure part (js/core/map-chase-model.js): where a mark is (on
// its place or on the rim), which mark a tap picks (a finger's 44 px), the two lines under the map and the note when
// a chase ends by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-view-model.js', 'js/core/map-chase-model.js');
const {
  defaultMapChaseConfig, mapAircraftSpot, mapAircraftHit, chaseLabel, chaseNameText, chaseAltText, chaseWhereText, chaseFlightText,
  chaseEndNote,
} = globalThis;

const CFG = defaultMapChaseConfig();
const spot = (px, py, planeX = 60, planeY = 60) => Array.from(mapAircraftSpot(px, py, planeX, planeY, 120, 120, 10, [0, 0, 0, 0]));
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

test('a finger reaches a mark: the hit area is at least 44 px across', () => {
  assert.ok(CFG.hitRadiusPx * 2 >= 44);
});

test('an aircraft on the map has its mark on its place', () => {
  assert.deepEqual(spot(30, 90), [30, 90, 0, 0]);
  assert.deepEqual(spot(10, 110), [10, 110, 0, 0], 'on the rim line: still its place');
});

test('an aircraft off the map has its mark on the rim, on the line from the own aircraft to it', () => {
  const right = spot(300, 60);
  assert.deepEqual(right.slice(0, 3), [110, 60, 1]);
  close(right[3], 0, 1e-9, 'pointing right');
  const up = spot(60, -500);
  assert.deepEqual(up.slice(0, 3), [60, 10, 1]);
  close(up[3], -Math.PI / 2, 1e-9, 'pointing up');
  const corner = spot(1000, 1000);
  assert.deepEqual(corner.slice(0, 3), [110, 110, 1]);
  // just outside the rim, inside the canvas: on the rim too
  assert.deepEqual(spot(117, 60).slice(0, 3), [110, 60, 1]);
});

test('a map that is not square: the rim is the map\'s own, wide or tall', () => {
  const wide = (px, py) => Array.from(mapAircraftSpot(px, py, 160, 60, 320, 120, 10, [0, 0, 0, 0]));
  assert.deepEqual(wide(250, 60), [250, 60, 0, 0], 'on a wide map: on its place, past where a square map ends');
  assert.deepEqual(wide(900, 60).slice(0, 3), [310, 60, 1], 'the rim is at the wide map\'s right edge');
  assert.deepEqual(wide(160, 400).slice(0, 3), [160, 110, 1], 'and at its lower edge');
  const tall = (px, py) => Array.from(mapAircraftSpot(px, py, 60, 250, 120, 500, 10, [0, 0, 0, 0]));
  assert.deepEqual(tall(60, 480), [60, 480, 0, 0]);
  assert.deepEqual(tall(60, 900).slice(0, 3), [60, 490, 1]);
  // the own aircraft off the map: from the middle of the map as it is
  const off = Array.from(mapAircraftSpot(900, 60, -500, 60, 320, 120, 10, [0, 0, 0, 0]));
  close(off[0], 310, 1e-9, 'on the right rim');
  assert.deepEqual(off.slice(1, 3), [60, 1]);
});

test('with the own aircraft off the map too, the mark is on the line from the map\'s middle', () => {
  const s = spot(60, 900, -400, 60);
  assert.deepEqual(s.slice(0, 3), [60, 110, 1]);
  close(s[3], Math.PI / 2, 1e-9, 'pointing down');
});

test('a tap picks the nearest mark within reach, none beyond it', () => {
  const spots = Float32Array.from([30, 30, 0, 0, 60, 30, 0, 0, 110, 60, 1, 0]);
  assert.equal(mapAircraftHit(spots, 3, 4, 31, 29, 22), 0);
  assert.equal(mapAircraftHit(spots, 3, 4, 46, 30, 22), 1, 'between two: the nearer');
  assert.equal(mapAircraftHit(spots, 3, 4, 44, 30, 22), 0);
  assert.equal(mapAircraftHit(spots, 3, 4, 100, 75, 22), 2, 'a tick on the rim is a mark too');
  assert.equal(mapAircraftHit(spots, 3, 4, 30, 52, 22), 0, 'at the edge of the reach');
  assert.equal(mapAircraftHit(spots, 3, 4, 30, 53, 22), -1);
  assert.equal(mapAircraftHit(spots, 0, 4, 30, 30, 22), -1, 'no marks');
});

test('the first line names the aircraft: its type and registration, a captain by name first', () => {
  assert.equal(chaseNameText({ type: 'Beaver', registration: 'C-FKDL' }), 'Beaver C-FKDL');
  assert.equal(chaseNameText({ name: 'Aino', type: 'Sea Eagle', registration: 'C-GABC' }), 'Aino · Sea Eagle C-GABC');
  assert.equal(chaseNameText({ registration: 'LN-ABC' }), 'LN-ABC');
  assert.equal(chaseNameText({}), 'Aircraft');
});

test('the second line: distance and bearing, then height and speed, or "on water"', () => {
  assert.equal(chaseWhereText(2440, 75.2), '2.4 km · 075°');
  assert.equal(chaseWhereText(734, 359.7), '730 m · 000°');
  assert.equal(chaseFlightText({ y: 368, speedKt: 94.6, onWater: false }, CFG), '1,200 ft · 95 kt');
  assert.equal(chaseFlightText({ y: 1.9, speedKt: 7.8, onWater: true }, CFG), 'on water · 8 kt');
  assert.equal(chaseAltText(2.2, CFG), '0 ft');
  assert.equal(chaseAltText(1, CFG), '0 ft', 'never below the water');
  assert.equal(chaseAltText(32.68, CFG), '100 ft', 'counted from the floats, as the HUD\'s ALT');
});

test('a chase that ends by itself has a short note; one dropped or cleared has none', () => {
  const beaver = { type: 'Beaver', registration: 'C-FKDL' };
  assert.equal(chaseLabel(beaver), 'C-FKDL');
  assert.equal(chaseLabel({ name: 'Aino', registration: 'C-GABC' }), 'Aino');
  assert.equal(chaseEndNote(beaver, 'left'), 'C-FKDL flew out of range. Chase ended.');
  assert.equal(chaseEndNote(beaver, 'moored'), 'C-FKDL moored and went away. Chase ended.');
  assert.equal(chaseEndNote(beaver, 'wrecked'), 'C-FKDL is wrecked. Chase ended.');
  assert.equal(chaseEndNote({ name: 'Aino' }, 'gone'), 'Aino is no longer on the map. Chase ended.');
  assert.equal(chaseEndNote(beaver, 'dropped'), '');
  assert.equal(chaseEndNote(beaver, 'cleared'), '');
  for (const reason of ['left', 'moored', 'wrecked', 'gone']) assert.ok(chaseEndNote(beaver, reason).length <= 75, 'fits a toast');
});
