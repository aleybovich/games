// What a fire put out leaves behind (js/core/burn-scar-model.js): the trees under the parts put out burnt to bare
// trunks, those around them scorched, less so farther out; nothing burnt where the water did not put the fire out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/burn-scar-model.js');
const { defaultBurnScarConfig, newBurnScar, addToBurnScar, burnScarEmpty, burnScarTree } = globalThis;

const CFG = defaultBurnScarConfig();
const tree = (scar, x, z) => burnScarTree(scar, x, z, CFG, {});

test('nothing burnt before any of the fire is put out (a miss leaves the trees as they were)', () => {
  const scar = newBurnScar(100, -50);
  assert.ok(burnScarEmpty(scar));
  addToBurnScar(scar, false, []);
  assert.ok(burnScarEmpty(scar));
  for (const [x, z] of [[100, -50], [110, -50], [100, -30]]) assert.deepEqual(tree(scar, x, z), { burnt: false, scorch: 0 });
});

test('a fire put out: every tree on it burnt, those around it scorched, less so farther out', () => {
  const scar = addToBurnScar(newBurnScar(0, 0), true, []);
  assert.ok(!burnScarEmpty(scar));
  for (const d of [0, 5, CFG.burntRadiusM - 0.1]) assert.equal(tree(scar, d, 0).burnt, true, `${d} m out`);
  const a = tree(scar, CFG.burntRadiusM + 1, 0);
  const b = tree(scar, CFG.scorchedRadiusM - 1, 0);
  assert.equal(a.burnt, false);
  assert.ok(a.scorch > b.scorch && b.scorch > 0, `scorched ${a.scorch} then ${b.scorch}`);
  assert.deepEqual(tree(scar, 0, CFG.scorchedRadiusM + 1), { burnt: false, scorch: 0 }, 'green beyond');
});

test('a partial hit: only the trees where the water put the fire out are burnt; drops add up', () => {
  const scar = addToBurnScar(newBurnScar(0, 0), false, [{ x: 10, z: 0 }, { x: 12, z: 3 }]);
  assert.equal(tree(scar, 11, 1).burnt, true, 'on the wet part');
  assert.equal(tree(scar, -12, 0).burnt, false, 'the dry part still burning: its trees stand');
  assert.equal(tree(scar, -12, 0).scorch, 0);
  const edge = tree(scar, 10 + CFG.cellReachM + 2, -8);
  assert.equal(edge.burnt, false);
  assert.ok(edge.scorch > 0, 'scorched beside the wet part');
  assert.equal(tree(scar, 30, 0).burnt, false, 'never beyond the burnt radius');
  addToBurnScar(scar, false, [{ x: -12, z: 0 }]);
  assert.equal(tree(scar, -12, 0).burnt, true, 'a second drop on the rest');
  addToBurnScar(scar, true, []);
  assert.equal(tree(scar, 0, -15).burnt, true, 'and the fire out at last: all of it');
});
