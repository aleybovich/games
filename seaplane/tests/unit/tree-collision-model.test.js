// The trees as solid things (js/core/tree-collision-model.js): their shape, the grid that finds the ones near the
// aircraft, and a straight part of the aircraft (a wing, the fuselage) touching one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/tree-collision-model.js');
const { defaultTreeCollisionConfig, treeRadiusAt, treeMaxRadius, buildTreeIndex, treesInIndex, segmentTreeHit } = globalThis;

const CFG = defaultTreeCollisionConfig();
const CONIFER = 0, BROADLEAF = 1, AUTUMN = 2;
const TREE_STRIDE = 7; // the numbers per tree (the model's TREE_STRIDE: a top-level const, not a global)

/** A chunk's tree list as js/core/chunks.js writes it: local x, foot y, local z, size, turn, shade, kind. */
function treeList(trees) {
  const list = new Float32Array(trees.length * TREE_STRIDE);
  trees.forEach((t, n) => list.set([t.x, t.y ?? 0, t.z, t.size, 0, 0, t.kind ?? CONIFER], n * TREE_STRIDE));
  return list;
}

test('shape: a conifer narrows to its top, a broadleaf is a trunk under a round crown', () => {
  const size = 20;
  assert.equal(treeRadiusAt(CONIFER, size, -0.1, CFG), 0, 'nothing below the foot');
  assert.equal(treeRadiusAt(CONIFER, size, 1.1, CFG), 0, 'nothing above the top');
  assert.equal(treeRadiusAt(CONIFER, size, 0.02, CFG), 0.4, 'the trunk');
  const low = treeRadiusAt(CONIFER, size, 0.1, CFG), mid = treeRadiusAt(CONIFER, size, 0.5, CFG), high = treeRadiusAt(CONIFER, size, 0.95, CFG);
  assert.ok(low > 5 && low < 6, `conifer branches ${low} m low down`);
  assert.ok(low > mid && mid > high && high < 1, 'narrowing upward');
  assert.equal(treeRadiusAt(BROADLEAF, size, 0.2, CFG), 0.4, 'a broadleaf trunk');
  const crown = treeRadiusAt(AUTUMN, size, CFG.broadCrownMid, CFG);
  assert.ok(Math.abs(crown - 0.26 * size) < 1e-9, 'the crown at its widest');
  assert.equal(treeRadiusAt(BROADLEAF, size, 0.99, CFG), 0, 'above the crown');
  for (const kind of [CONIFER, BROADLEAF]) {
    for (let share = 0; share <= 1; share += 0.05) assert.ok(treeRadiusAt(kind, size, share, CFG) <= treeMaxRadius(size, CFG));
  }
});

test('the index finds the trees within the radius, only those, and only those tall enough', () => {
  const trees = [];
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) trees.push({ x: i * 25 + 3, z: j * 25 + 7, y: 10, size: 8 + (i + j) % 10 });
  const list = treeList(trees);
  const index = buildTreeIndex(list, 1000, CFG);
  assert.equal(index.maxSizeM, 17);
  assert.equal(index.maxTopY, 27);
  const ox = 2000, oz = -1000, x = ox + 503, z = oz + 457, r = 40;
  const out = new Float64Array(5 * 64);
  const count = treesInIndex(index, list, ox, oz, x, z, r, -Infinity, out, 0, 64);
  const expected = trees.filter(t => Math.hypot(ox + t.x - x, oz + t.z - z) <= r);
  assert.equal(count, expected.length);
  for (let n = 0; n < count; n++) {
    assert.ok(Math.hypot(out[n * 5] - x, out[n * 5 + 2] - z) <= r + 1e-3);
    assert.equal(out[n * 5 + 1], 10);
  }
  const tall = treesInIndex(index, list, ox, oz, x, z, r, 10 + 15, out, 0, 64);
  assert.equal(tall, expected.filter(t => 10 + t.size >= 25).length, 'trees whose top is under the aircraft are left out');
  assert.equal(treesInIndex(index, list, ox, oz, x, z, r, 100, out, 0, 64), 0, 'above every tree');
  assert.equal(treesInIndex(index, list, ox, oz, x, z, 200, -Infinity, out, 0, 7), 7, 'never more than maxCount');
  assert.equal(treesInIndex(index, list, ox, oz, x, z, r, -Infinity, out, 3, 64), 3 + count, 'appends after the trees of other chunks');
});

test('a wing through a conifer hits it; a wing above it or beside it does not', () => {
  const tree = { x: 0, y: 5, z: 0, size: 20 }; // foot at y 5, top at 25
  const wing = (y, z) => [{ x: -7.3, y, z }, { x: 7.3, y, z }];
  const hit = (a, b) => segmentTreeHit(a, b, tree.x, tree.y, tree.z, tree.size, CONIFER, CFG);
  const t = hit(...wing(15, 0.5));
  assert.ok(Math.abs(t - 0.5) < 0.01, `hit at ${t} along the wing`);
  assert.equal(hit(...wing(26, 0)), -1, 'above the top');
  assert.equal(hit(...wing(15, 6)), -1, 'beside it, clear of its branches');
  // the wing tip 2 m into the branches low down
  const tip = hit({ x: -20, y: 8, z: 0 }, { x: -5.4 + 2, y: 8, z: 0 });
  assert.ok(tip > 0.99, 'the tip end of the wing');
  // a broadleaf: under the crown only the trunk
  assert.equal(segmentTreeHit({ x: -7, y: 7, z: 1 }, { x: 7, y: 7, z: 1 }, 0, 5, 0, 20, BROADLEAF, CFG), -1, 'under the crown, beside the trunk');
  assert.ok(segmentTreeHit({ x: -7, y: 18, z: 1 }, { x: 7, y: 18, z: 1 }, 0, 5, 0, 20, BROADLEAF, CFG) >= 0, 'through the crown');
});
