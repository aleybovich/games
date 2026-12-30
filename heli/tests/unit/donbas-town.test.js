// The ruined towns and the mines on the baked Donbas map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { chooseOnce } from '../../js/model/region.js';
import { donbas } from '../../js/regions/donbas/index.js';

chooseOnce(donbas);
useThreeInNode();
const { realMap } = await import('./real-map.mjs');
const { createWorld, lotKey } = await import('../../js/model/world.js');
const { wreck } = await import('../../js/model/obstacles.js');
const { LANDMARKS, TOWNS } = await import('../../js/model/places.js');
const { KIND, SPEC } = await import('../../js/model/town.js');
const { BODY } = await import('../../js/model/osm-town.js');
const { drawnModel } = await import('./drawn-building.mjs');
const { cornersOutside, topsInAir } = await import('./solid-check.mjs');
const { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, hullSolids, RUIN_SHARE, standOfBuilding } = await import('../../js/model/town-hull.js');
const { createPlanter, makeBatch, MODEL_FROM } = await import('../../js/engine/scenery-plant.js');
const { buildingGeometries, BROKEN_BLOCK } = await import('../../js/engine/scenery-town.js');
const { shapeGeometry, shadeGeometry } = await import('../../js/engine/scenery-parts.js');
const { SEEDS, SEED_STEP } = await import('../../js/engine/scenery-facade.js');
const { hullOfShape, shapeOf, standOf } = await import('../../js/model/buildings.js');
const map = await realMap(), world = createWorld(map), picture = createPlanter(map);

test('the same houses start burnt out in the picture and the world', () => {
  assert.deepEqual(donbas.ruinedTowns, JSON.parse(readFileSync(new URL('../../data/donbas/ruined.json', import.meta.url))));
  const batch = makeBatch(100000);
  for (const [name, share] of [['Bakhmut', 0.95], ['Pokrovsk', 0.8], ['Dnipro', 0]]) {
    const { x, z } = TOWNS.find(t => t.name === name);
    const box = [x - 900, z - 900, x + 900, z + 900];
    const collect = town => {
      const list = [];
      town.buildingsIn(...box, (r, i) => {
        list.push([r.x_[i], r.z_[i], r.kind[i], !!r.burnt?.[i]]);
      });
      return list;
    };
    const all = collect(world.town), burnt = all.filter(b => b[3]);
    assert.ok(all.length > 200);
    assert.deepEqual(collect(picture.town), all);
    world.town.reset();
    assert.deepEqual(collect(world.town), all);
    assert.ok(share ? Math.abs(burnt.length / all.length - share) < 0.04 : !burnt.length, name);
    const models = new Map(all.filter(b => b[2] !== BODY).map(b => [lotKey(b[0], b[1]), b]));
    picture.setRuins(['1:1']);
    picture.setRuins([]);
    picture.models(...box, batch);
    assert.ok(batch.n < batch.capacity);
    for (let i = 0; i < batch.n; i++) {
      const [, , kind, gone] = models.get(lotKey(batch.x[i], batch.z[i]));
      assert.equal(batch.h[i], gone && kind !== KIND.ruinedFlats ? RUIN_SHARE : 1);
      if (kind === KIND.ruinedFlats) assert.equal(batch.kind[i], MODEL_FROM + shapeOf('ruinedFlats', 0));
    }
    assert.ok(batch.n >= models.size);
    if (!share) continue;
    for (const block of [true, false]) {
      const [a, b] = burnt.find(row => (row[2] === KIND.ruinedFlats) === block && row[2] !== BODY);
      const far = picture.bodies(a - 0.01, b - 0.01, a + 0.01, b + 0.01, makeBatch(16));
      assert.ok(far.n > 0 && far.g[0] >= SEEDS * SEED_STEP);
      const solids = world.lotSolids(null, a, b, []);
      assert.ok(solids.length && solids.every(s => s.own.burnt));
      assert.equal(wreck({}, solids[0]), '');
      world.town.buildingsIn(a - 0.01, b - 0.01, a + 0.01, b + 0.01, (r, i) => {
        const top = Math.max(...standOfBuilding(r, i).hull.map(p => p[5]));
        assert.ok(Math.abs(Math.max(...solids.map(s => s.y1)) - r.y[i] - top * (block ? 1 : RUIN_SHARE)) < 0.001);
      });
    }
  }
});

test('the rubble and the mine steelwork fit their solids both ways', () => {
  for (const kind of [KIND.ruinedFlats, KIND.mineHeadframe]) {
    const r = { kind: [kind], sink: [0], long: [1], deep: [1], yaw: [0], x_: [0], y: [0], z_: [0] };
    const solids = hullSolids(r, 0, []), { p, index, place } = drawnModel(r, 0, shapeGeometry);
    assert.ok(solids.length && solids.length <= 110);
    const floor = () => NOT_SOLID_BELOW_M;
    assert.deepEqual(cornersOutside(p, solids, HULL_TOLERANCE_M, floor, place), []);
    assert.deepEqual(topsInAir(p, index, solids, HULL_TOLERANCE_M, floor, place), []);
  }
});

test('the broken blocks in Pokrovsk cost no more triangles at any distance', () => {
  const { x, z } = TOWNS.find(t => t.name === 'Pokrovsk'), plain = buildingGeometries(true);
  const broken = shapeOf('ruinedFlats', 0);
  // the plain one is ten boxes, for it shows whatever can be flown into
  assert.ok(plain[KIND.ruinedFlats].index.count / 3 <= 110);
  const inBox = (x, y, z) => BROKEN_BLOCK.some(b => x > b[0] - 1.3 && x < b[3] + 1.3 && y < b[4] + 1.3 && y > b[1] - 1.3 && z > b[2] - 1.3 && z < b[5] + 1.3);
  for (const [, x0, y0, z0, x1, y1, z1] of hullOfShape(broken)) {
    if (y0 > 15) continue;                       // (three small things on the roof)
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [Math.max(y0, 0), y1]) assert.ok(inBox(x, y, z) || Math.abs(z) > 7, `nothing drawn at ${x}, ${y}, ${z}`);
  }
  assert.ok(SPEC[KIND.ruinedFlats].far.length <= SPEC[KIND.khrush].far.length);
  let blocks = 0;
  world.town.buildingsIn(x - 1500, z - 1500, x + 1500, z + 1500, (r, i) => {
    if (r.kind[i] !== KIND.ruinedFlats) return;
    blocks++;
    const half = SPEC[KIND.khrush].halfX;
    const intact = standOf('khrush', 0, half, r.w[i] / (2 * half), 1, 5);
    for (const geometry of [shapeGeometry, shadeGeometry]) {
      const count = intact.shape.reduce((n, at) => n + geometry(at).index.count, 0);
      assert.ok(geometry(broken).index.count <= count);
    }
  });
  assert.ok(blocks > 0);
});

test('each mine stands once and its headframe is solid', () => {
  const mines = LANDMARKS.filter(m => m.kind === 'mineHeadframe');
  assert.ok(mines.length >= 6 && mines.length <= 10);
  const plain = buildingGeometries(true);
  assert.ok(plain[KIND.mineHeadframe] && plain[KIND.ruinedFlats]);
  for (const { x, z, headingDeg } of mines) {
    let count = 0, y;
    world.town.buildingsIn(x - 880, z - 880, x + 880, z + 880, (r, i) => {
      if (r.kind[i] !== KIND.mineHeadframe) return;
      count++;
      assert.deepEqual([r.x_[i], r.z_[i]], [x, z]);
      assert.ok(Math.abs(r.yaw[i] + headingDeg * Math.PI / 180) < 1e-6);
      y = r.y[i];
    });
    assert.equal(count, 1);
    const far = picture.skyline(x - 1, z - 1, x + 1, z + 1, makeBatch(16));
    assert.ok(Array.from(far.h.slice(0, far.n)).some(h => h >= 57));
    const top = world.lotSolids(null, x, z, []).sort((a, b) => b.y1 - a.y1)[0];
    assert.ok(Math.abs(top.y1 - y - 58) < 1);
    assert.equal(world.firstHit(null, top.x, top.y1 + 1, top.z, top.x, top.y1 - 1, top.z)?.solid.own.kind, KIND.mineHeadframe);
  }
});
