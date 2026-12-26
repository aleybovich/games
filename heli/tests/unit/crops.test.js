// The fields' crops (js/model/crops.js): a pure rule, plants on their own field and off everything that is not field,
// and the shader's text written from the same table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createWorld } from '../../js/model/world.js';
import { makeBatch } from '../../js/model/plants.js';
import { createCrops, cropOf, CROPS, CROPS_GLSL, FIELD_PLANTS } from '../../js/model/crops.js';
import { latToZ, lonToX } from '../../js/model/geo.js';

const map = await realMap(), world = createWorld(map);
const make = () => createCrops({ map, ground: world.ground, keptOut: world.plants.keptOut });
const SIZE = 440 / 12, X0 = Math.floor(lonToX(31.96) / SIZE), Z0 = Math.floor(latToZ(47.246) / SIZE);

test('every field has a crop, each in about its share, and a circle under a sprinkler only the green ones or the plough', () => {
  const count = CROPS.map(() => 0);
  for (let b = 0; b < 256; b++) count[cropOf(b / 255, false)]++;
  CROPS.forEach((crop, k) => assert.ok(Math.abs(count[k] / 2.56 - crop.share) < 1, `${crop.name}: ${count[k]} of 256`));
  assert.equal(CROPS.reduce((sum, crop) => sum + crop.share, 0), 100);
  for (let b = 0; b < 256; b++) assert.ok(['corn', 'sugar beet', 'plough'].includes(CROPS[cropOf(b / 255, true)].name));
  assert.equal(CROPS_GLSL.includes('undefined') || CROPS_GLSL.includes('NaN'), false);
});

test('the same ground always grows the same plants, each in a field of its own crop, none on a road or under a tree belt', () => {
  const a = makeBatch(6000), b = makeBatch(6000), one = make(), two = make(), field = {}, kinds = new Set();
  let plants = 0, flowers = 0, most = 0;
  for (let j = 0; j < 40; j += 3) {
    for (let i = 0; i < 90; i += 3) {
      one.plantsIn((X0 + i) * SIZE, (Z0 + j) * SIZE, SIZE, a);
      two.plantsIn((X0 + i) * SIZE, (Z0 + j) * SIZE, SIZE, b);
      assert.equal(a.n, b.n);
      most = Math.max(most, a.n);
      for (let k = 0; k < a.n; k += 7) {
        assert.equal(a.x[k], b.x[k]);
        if (a.kind[k] >= FIELD_PLANTS) { assert.ok(map.roads.clear(a.x[k], a.z[k], 6, 4), 'a flower on a road'); flowers++; continue; }
        kinds.add(a.kind[k]);
        plants++;
        const there = one.fieldAt(a.x[k], a.z[k], field);
        assert.ok(there && there.crop === a.kind[k] && a.kind[k] < FIELD_PLANTS, `a ${CROPS[a.kind[k]].name} plant in ${there ? CROPS[there.crop].name : 'no field'}`);
        assert.ok(map.roads.clear(a.x[k], a.z[k], 12, 8), 'a plant on a road');
      }
    }
  }
  assert.ok(plants > 5000 && kinds.size === FIELD_PLANTS, `${plants} plants of ${kinds.size} kinds`);
  assert.ok(flowers > 100, `${flowers} clumps of flowers`);
  assert.ok(most < 3900, `${most} plants in a tile`);
});
