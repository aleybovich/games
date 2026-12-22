// The other aircraft on the nav map and the chase, the pure part (js/core/map-chase-model.js): where a mark is (on
// its place or on the rim), which mark a tap picks (a finger's 44 px), the two lines under the map and the note when
// a chase ends by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-view-model.js', 'js/core/map-chase-model.js');
const {
  defaultMapChaseConfig, mapAircraftSpot, mapAircraftHit, chaseLabel, chaseNameText, chaseAltText, chaseWhereText, chaseFlightText,
  chaseEndNote, mapRimBadgePlace, mapRimClearCorner,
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

/* ---------- the rim mark of an aircraft with a tag (a captain's): a disc a finger can see and pick ---------- */
test('the disc is large enough to see and to read a letter in, and stands inside the rim with its pointer on it', () => {
  assert.ok(CFG.badgeRadiusPx * 2 >= 16, 'at least as large as the traffic\'s mark');
  assert.ok(CFG.rimPx + CFG.badgeInPx - CFG.badgeRadiusPx >= 4, 'the whole disc is on the map');
  assert.ok(CFG.badgeGapPx >= 2 * CFG.badgeRadiusPx, 'two discs do not overlap');
});

test('a disc on the rim moves in along the line to its aircraft', () => {
  // off the map to the right of an aircraft in the middle: the rim mark at (110, 60), the angle 0
  const spots = Float32Array.from(spot(400, 60));
  mapRimBadgePlace(spots, 0, 4, CFG.badgeInPx, CFG.badgeGapPx);
  close(spots[0], 110 - CFG.badgeInPx, 1e-4, 'x');
  close(spots[1], 60, 1e-4, 'y');
});

test('two captains at the same far dock: their discs stand apart, each with a finger\'s place of its own', () => {
  const spots = new Float32Array(12);
  spots.set(spot(400, 60), 0);
  mapRimBadgePlace(spots, 0, 4, CFG.badgeInPx, CFG.badgeGapPx);
  spots.set(spot(400, 61), 4);
  mapRimBadgePlace(spots, 1, 4, CFG.badgeInPx, CFG.badgeGapPx);
  spots.set(spot(400, 59), 8);
  mapRimBadgePlace(spots, 2, 4, CFG.badgeInPx, CFG.badgeGapPx);
  const at = i => [spots[i * 4], spots[i * 4 + 1]];
  for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) {
    assert.ok(Math.hypot(at(i)[0] - at(k)[0], at(i)[1] - at(k)[1]) >= CFG.badgeGapPx - 1e-3, `${i} and ${k} are apart`);
  }
  assert.ok(at(0)[0] > at(1)[0] && at(1)[0] > at(2)[0], 'the later ones stand farther in, on the line to their aircraft');
  // one gap each and no more (on the small map a disc two gaps too far in is under the player's own mark)
  close(at(0)[0] - at(1)[0], CFG.badgeGapPx, 0.6, 'the second is one gap in');
  close(at(0)[0] - at(2)[0], 2 * CFG.badgeGapPx, 0.6, 'the third two');
  // a tap on each picks that one
  for (let i = 0; i < 3; i++) assert.equal(mapAircraftHit(spots, 3, 4, at(i)[0], at(i)[1], CFG.hitRadiusPx), i);
});

test('a disc keeps clear of a mark on the rim only: an aircraft on the map near it does not move it', () => {
  const spots = new Float32Array(8);
  spots.set([100, 60, 0, 0], 0); // on the map
  spots.set(spot(400, 60), 4);
  mapRimBadgePlace(spots, 1, 4, CFG.badgeInPx, CFG.badgeGapPx);
  close(spots[4], 110 - CFG.badgeInPx, 1e-4, 'x');
});

test('a disc keeps clear of the button in the map\'s top left corner: it moves along the rim, the shorter way', () => {
  const corner = 52, place = (x, y) => { const spots = Float32Array.from([x, y, 1, 0]); mapRimClearCorner(spots, 0, 4, corner); return [spots[0], spots[1]]; };
  assert.deepEqual(place(30, 20), [52, 20], 'on the top rim: to the right');
  assert.deepEqual(place(20, 30), [20, 52], 'on the left rim: down');
  assert.deepEqual(place(60, 20), [60, 20], 'right of the button: where it was');
  assert.deepEqual(place(20, 60), [20, 60], 'under the button: where it was');
  const spots = Float32Array.from([30, 20, 1, 0]);
  mapRimClearCorner(spots, 0, 4, 0);
  assert.deepEqual([spots[0], spots[1]], [30, 20], 'no button: where it was');
  // placed with the button there: the disc of an aircraft up and to the left comes out from under it
  const far = new Float32Array(4);
  far.set(spot(-400, -300), 0);
  mapRimBadgePlace(far, 0, 4, CFG.badgeInPx, CFG.badgeGapPx, corner);
  assert.ok(far[0] >= corner || far[1] >= corner, `clear of the corner: ${far[0]}, ${far[1]}`);
});
