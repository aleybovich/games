// Frame shapes: the named figures and the grown ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../../js/rng.js';
import { CATALOGUE, SYMMETRIES, grow, hexagon, makeFrame, star, trapezoid, triangle, rhombus } from '../../js/shapes.js';
import { hasHoles, isConnected, keyOf, keySet, mapCell } from '../../js/tri.js';

test('named figures have the sizes geometry says', () => {
  assert.equal(hexagon(1, 1, 1).length, 6);
  assert.equal(hexagon(2, 2, 2).length, 24);
  assert.equal(hexagon(3, 3, 3).length, 54);
  for (let n = 1; n <= 7; n++) assert.equal(triangle(n).length, n * n);
  assert.equal(rhombus(2, 3).length, 12);
  assert.equal(trapezoid(5, 2).length, 25 - 9);
  assert.equal(star(1).length, 12);
  assert.equal(star(2).length, 48);
});

test('every catalogue figure is one connected piece without holes', () => {
  assert.ok(CATALOGUE.length > 40);
  for (const entry of CATALOGUE) {
    assert.ok(isConnected(entry.cells), entry.name);
    assert.ok(!hasHoles(entry.cells), entry.name);
    assert.equal(new Set(entry.cells.map(keyOf)).size, entry.size, entry.name);
  }
});

test('grown figures are connected and keep their symmetry', () => {
  for (const [name, symmetry] of Object.entries(SYMMETRIES)) {
    for (let seed = 1; seed <= 6; seed++) {
      const cells = grow(makeRng(seed * 31), 30, name, 1.5);
      assert.ok(isConnected(cells), `${name} seed ${seed} is connected`);
      assert.ok(cells.length >= 30 && cells.length < 30 + symmetry.maps.length, `${name} seed ${seed} has ${cells.length} cells`);
      const inside = keySet(cells);
      for (const map of symmetry.maps) {
        for (const cell of cells) assert.ok(inside.has(keyOf(mapCell(cell, map))), `${name} seed ${seed} repeats under its maps`);
      }
    }
  }
});

test('symmetry kinds have the expected number of maps', () => {
  const count = name => SYMMETRIES[name].maps.length;
  assert.deepEqual(['none', 'mirror', 'pinwheel2', 'cross', 'pinwheel3', 'trefoil', 'pinwheel6', 'rose'].map(count), [1, 2, 2, 4, 3, 6, 6, 12]);
});

test('makeFrame gives a frame of about the size asked, with a gap only when asked', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const size = 8 + seed;
    const frame = makeFrame(makeRng(seed), { size, slack: 2, kinds: { named: 1, mirror: 1, none: 1, trefoil: 1 }, gap: 0 });
    assert.ok(Math.abs(frame.cells.length - size) <= 3, `seed ${seed}: ${frame.cells.length} for ${size}`);
    assert.ok(isConnected(frame.cells));
    assert.ok(!hasHoles(frame.cells));
  }
  let gaps = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const frame = makeFrame(makeRng(seed), { size: 40, slack: 2, kinds: { mirror: 1, rose: 1, named: 1 }, gap: 1 });
    assert.ok(isConnected(frame.cells));
    if (hasHoles(frame.cells)) gaps++;
  }
  assert.ok(gaps >= 15, `${gaps} of 20 frames have a gap`);
});
