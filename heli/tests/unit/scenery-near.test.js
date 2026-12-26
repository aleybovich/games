// The ring of models round the eye (engine/scenery-near.js), over a made-up town whose cells hold very different
// numbers of buildings: wherever the eye goes, and however often a cell's memory is used again for another, every
// building within range that the view can show is in the ring once, in its own place and its own colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';

useThreeInNode();
const { THREE } = await import('../../js/engine/three.js');
const { createModelRing } = await import('../../js/engine/scenery-near.js');
const { makeBatch, MODEL_FROM } = await import('../../js/engine/scenery-plant.js');

const CELL_M = 110, SHAPES = 5;
/** What stands in the cell (cx, cz): from none to some four hundred, by where it is. */
const crowd = (cx, cz) => { const h = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1; return h < 0.2 ? 0 : Math.floor(h ** 4 * 400) + 1; };
const planter = {
  models(x0, z0, x1, z1, batch) {
    const n = crowd(Math.round(x0 / CELL_M), Math.round(z0 / CELL_M));
    for (let i = 0; i < n; i++) {
      batch.kind[i] = MODEL_FROM + (i * 7) % SHAPES;
      batch.x[i] = x0 + 1 + (i % 20) * 5; batch.z[i] = z0 + 1 + Math.floor(i / 20) * 5; batch.y[i] = 3;
      batch.h[i] = batch.wide[i] = batch.deep[i] = 1; batch.turn[i] = 0; batch.ox[i] = batch.oy[i] = 0;
      batch.r[i] = 1 + i; batch.g[i] = 2 + i; batch.b[i] = 3 + i;
    }
    batch.n = n;
  },
};

test('the ring holds every building in range once, in its place and its colour, however far the eye has come', () => {
  const scene = new THREE.Scene(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  geometry.userData.triangles = 12;
  const ring = createModelRing({ scene, planter, batch: makeBatch(12000), geometryOf: () => geometry, shadeOf: () => geometry, materialOf: () => material, rangeM: 250 });
  const view = { all: true, yaw: 0, half: Math.PI };
  let looked = 0;
  for (let step = 0; step < 260; step++) {
    // (there and back again, across cells that were given up)
    const x = (step < 130 ? step : 260 - step) * 190, z = Math.sin(step / 9) * 900;
    for (let k = 0; ring.update(x, z, view, 1000) > 0; k++) assert.ok(k < 50, 'the ring is done');
    const found = new Map();
    for (const mesh of scene.children) {
      if (!mesh.visible || mesh.castShadow) continue;
      const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
      for (let i = 0; i < mesh.count; i++) {
        const px = Math.round(m[i * 16 + 12] + mesh.position.x), pz = Math.round(m[i * 16 + 14] + mesh.position.z), key = px + ',' + pz;
        assert.ok(!found.has(key), `one building at ${key}`);
        found.set(key, [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]);
      }
    }
    for (let cz = Math.floor((z - 250) / CELL_M); cz * CELL_M < z + 250; cz++) for (let cx = Math.floor((x - 250) / CELL_M); cx * CELL_M < x + 250; cx++) {
      for (let i = 0; i < crowd(cx, cz); i++) {
        const px = cx * CELL_M + 1 + (i % 20) * 5, pz = cz * CELL_M + 1 + Math.floor(i / 20) * 5;
        if (Math.hypot(px - x, pz - z) > 250) continue;
        assert.deepEqual(found.get(px + ',' + pz), [1 + i, 2 + i, 3 + i], `step ${step}: the building at ${px}, ${pz}`);
        looked++;
      }
    }
  }
  assert.ok(looked > 50000, `${looked} buildings looked at`);
});
