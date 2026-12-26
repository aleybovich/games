// How much of the water's own light a shadow takes away (js/core/water-shadow-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/water-shadow-model.js');
const { waterShadeDepth } = globalThis;
const cfg = vm.runInThisContext('WATER_SHADOW');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test('a shadow takes the sun\'s direct share of the water body\'s light, less as the direct light weakens', () => {
  near(waterShadeDepth(1), cfg.bodyDirectShare);
  near(waterShadeDepth(0.5), cfg.bodyDirectShare * 0.5);
  near(waterShadeDepth(0), 0);
  near(waterShadeDepth(3), cfg.bodyDirectShare);
  near(waterShadeDepth(NaN), 0);
  assert.ok(waterShadeDepth(1) < 1); // the sky still lights the water: never black
});
