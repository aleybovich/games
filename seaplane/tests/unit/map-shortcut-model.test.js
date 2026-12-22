// The buttons in the nav map's title bar that centre the map on another aircraft of the pilot's
// (js/core/map-shortcut-model.js): where they go (the bar, or a row of their own), their labels, what a tap does,
// the icon and the words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/core/map-shortcut-model.js', 'js/api/map-layers.js');
const { mapShortcutFit, mapShortcutTap, mapShortcutKey, mapShortcutIconPath, mapShortcutLabel, mapShortcutCraft } = globalThis;

const fit = (barFree, row, short, full) => ({ ...mapShortcutFit(barFree, row, short, full) });

test('the buttons stand in the title bar when they fit there, with the whole names when those fit too', () => {
  // the large map of a phone held upright: 205 px free; three buttons 126 px with letters, 230 px with names
  assert.deepEqual(fit(205, 362, 126, 230), { row: false, full: false });
  assert.deepEqual(fit(205, 362, 85, 150), { row: false, full: true }, 'two captains: their names');
  assert.deepEqual(fit(126, 362, 126, 230), { row: false, full: false }, 'an exact fit is a fit');
});

test('with no room in the bar they take a row of their own under it', () => {
  // the default panel of a phone: 168 px wide, nothing free in the bar
  assert.deepEqual(fit(-5, 156, 126, 230), { row: true, full: false });
  assert.deepEqual(fit(-5, 156, 39, 70), { row: true, full: true }, 'one captain: its name fits the row');
  assert.deepEqual(fit(125, 362, 126, 230), { row: true, full: true }, 'a pixel short of the bar: the row, where the names fit');
});

test('the result is written into the object given (nothing allocated per fit)', () => {
  const out = { row: true, full: true };
  assert.equal(mapShortcutFit(300, 300, 100, 400, out), out);
  assert.deepEqual(out, { row: false, full: false });
});

test('a tap on a button makes the map follow that aircraft; on the one followed it goes back to the pilot\'s own', () => {
  assert.equal(mapShortcutTap('captain:c1', null), 'track');
  assert.equal(mapShortcutTap('captain:c1', 'captain:c2'), 'track');
  assert.equal(mapShortcutTap('captain:c1', 'captain:c1'), 'home');
});

test('the buttons are built again only when what they show changes', () => {
  const a = { id: 'captain:c1', name: 'Jonas', tag: 'J', model: 'beaver', color: '#3fe3bd', type: 'Beaver', registration: 'C-GFLA', placed: true, x: 1, z: 2 };
  const b = { ...a, id: 'captain:c2', name: 'Ragnhild', tag: 'R' };
  const key = mapShortcutKey([a, b]);
  assert.equal(mapShortcutKey([{ ...a, x: 900, z: -40, placed: false }, b]), key, 'a place is not part of it');
  assert.notEqual(mapShortcutKey([a]), key);
  assert.notEqual(mapShortcutKey([b, a]), key);
  assert.notEqual(mapShortcutKey([{ ...a, tag: 'Jo' }, b]), key);
  assert.notEqual(mapShortcutKey([{ ...a, model: 'seaeagle' }, b]), key);
  assert.equal(mapShortcutKey([]), '');
});

test('the icon: the model\'s outline as a closed path inside its box', () => {
  for (const model of ['beaver', 'seaeagle']) {
    const outline = api.mapAircraftOutline(model);
    const d = mapShortcutIconPath(outline.points, 16, 1.5);
    assert.match(d, /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+)+Z$/);
    const numbers = d.match(/[\d.]+/g).map(Number);
    assert.equal(numbers.length, outline.points.length * 2);
    assert.ok(numbers.every(n => n >= 1.5 && n <= 14.5), `${model}: inside the box: ${d}`);
  }
  assert.equal(mapShortcutIconPath([[0, -0.5], [0.5, 0.5], [-0.5, 0.5]], 16, 2), 'M8 2L14 14L2 14Z');
});

test('the words of a button', () => {
  const a = { name: 'Jonas', type: 'Beaver', registration: 'C-GFLA' };
  assert.equal(mapShortcutCraft(a), 'Beaver C-GFLA');
  assert.equal(mapShortcutLabel(a, false), 'Show Jonas (Beaver C-GFLA) on the map');
  assert.equal(mapShortcutLabel(a, true), 'The map follows Jonas (Beaver C-GFLA). Press to go back to your aircraft');
  assert.equal(mapShortcutLabel({ name: '', type: 'Beaver', registration: '' }, false), 'Show Beaver on the map');
  assert.equal(mapShortcutLabel({ name: '', type: '', registration: '' }, false), 'Show the aircraft on the map');
});
