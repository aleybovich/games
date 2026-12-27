// The crops as they stand seen from the air (js/model/canopy.js): a surface over each tall crop's own field and nothing
// else, at its height, with a side wherever it ends; and the straw bales on the stubble.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { createWorld } from '../../js/model/world.js';
import { createCrops, onTram, CROPS, CROPS_GLSL, STUBBLE, TRAM_WHEEL_M } from '../../js/model/crops.js';
import { createCanopies, makeCanopy, BALES_MOST } from '../../js/model/canopy.js';
import { TILE_M } from '../../js/model/pattern.js';
import { latToZ, lonToX } from '../../js/model/geo.js';

const map = await realMap(), world = createWorld(map);
const make = () => createCrops({ map, ground: world.ground, keptOut: world.plants.keptOut });
const crops = make(), canopies = createCanopies({ map, crops });
const VERTICES = 5000, TRIANGLES = 4600;      // engine/scenery-canopy.js: what a tile has room for
const X0 = Math.floor(lonToX(31.85) / TILE_M), Z0 = Math.floor(latToZ(47.35) / TILE_M);

test('a crop stands over its own field at its own height, clear of the roads, the same on every call', () => {
  const a = makeCanopy(VERTICES, TRIANGLES), b = makeCanopy(VERTICES, TRIANGLES), again = createCanopies({ map, crops: make() }), field = {}, heights = new Set();
  let tops = 0, feet = 0, most = 0, area = 0, bales = 0;
  for (let j = 0; j < 14; j++) {
    for (let i = 0; i < 14; i++) {
      const x0 = (X0 + i) * TILE_M, z0 = (Z0 + j) * TILE_M, mx = x0 + TILE_M / 2, mz = z0 + TILE_M / 2;
      canopies.fill(x0, z0, TILE_M, a);
      again.fill(x0, z0, TILE_M, b);
      assert.equal(a.full, false);
      assert.deepEqual([a.vertices, a.triangles, a.bales], [b.vertices, b.triangles, b.bales]);
      assert.deepEqual(a.position.subarray(0, a.vertices * 3), b.position.subarray(0, b.vertices * 3));
      most = Math.max(most, a.triangles);
      const p = a.position, s = a.stand;
      for (let t = 0; t < a.triangles; t++) {
        const k = [a.index[t * 3], a.index[t * 3 + 1], a.index[t * 3 + 2]];
        assert.ok(k.every(v => v < a.vertices));
        if (k.some(v => s[v * 2] === 0)) { feet++; continue; }
        tops++;
        area += Math.abs((p[k[1] * 3] - p[k[0] * 3]) * (p[k[2] * 3 + 2] - p[k[0] * 3 + 2]) - (p[k[2] * 3] - p[k[0] * 3]) * (p[k[1] * 3 + 2] - p[k[0] * 3 + 2])) / 2;
        const x = mx + (p[k[0] * 3] + p[k[1] * 3] + p[k[2] * 3]) / 3, z = mz + (p[k[0] * 3 + 2] + p[k[1] * 3 + 2] + p[k[2] * 3 + 2]) / 3;
        const there = crops.fieldAt(x, z, field);
        assert.ok(there && Math.abs(CROPS[there.crop].canopyM - s[k[0] * 2 + 1]) < 1e-5, `a surface ${s[k[0] * 2 + 1]} m high over ${there ? CROPS[there.crop].name : 'no field'}`);
        assert.ok(map.roads.clear(x, z, 14, 8), 'a crop on a road');
        heights.add(there.crop);
      }
      for (let k = 0; k < a.bales * 4; k += 4) {
        const there = crops.fieldAt(mx + a.bale[k], mz + a.bale[k + 2], field);
        assert.ok(there && there.crop === STUBBLE && there.baled, 'a bale off its stubble');
        bales++;
      }
      assert.ok(a.bales <= BALES_MOST);
    }
  }
  assert.equal(heights.size, CROPS.filter(crop => crop.canopyM > 0).length);
  assert.ok(feet > 0 && tops > feet && bales > 50, `${tops} pieces of surface, ${feet} of sides, ${bales} bales`);
  assert.ok(most < TRIANGLES * 0.85, `${most} triangles in a tile`);
  // and no field is left out: it covers what a count of points finds open under a tall crop, less the tracks between
  const n = 160, side = 14 * TILE_M / n;
  let open = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = X0 * TILE_M + (i + 0.5) * side, z = Z0 * TILE_M + (j + 0.5) * side, there = crops.fieldAt(x, z, field);
      if (there && CROPS[there.crop].canopyM > 0 && crops.openM(there.district, x, z) > 0) open++;
    }
  }
  const covered = area / (open * side * side);
  assert.ok(covered > 0.90 && covered < 1.01, `${covered.toFixed(3)} of the open ground of tall crops`);
});

test('nothing grows in the wheel tracks, and the shader has them where the plants leave them', () => {
  for (let k = 0; k < CROPS.length; k++) {
    const every = CROPS[k].tramM;
    assert.equal(onTram(k, -3 * every + every / 2 + TRAM_WHEEL_M), every > 0);
    assert.equal(onTram(k, every / 2), false);
    assert.ok(Math.abs(CROPS[k].tileM / CROPS[k].rowM - Math.round(CROPS[k].tileM / CROPS[k].rowM)) < 1e-9 || CROPS[k].canopyM === 0, 'a picture is a whole number of rows wide');
  }
  assert.ok(CROPS_GLSL.includes('vec4 fieldStand(float crop)') && !CROPS_GLSL.includes('undefined') && !CROPS_GLSL.includes('NaN'));
});
