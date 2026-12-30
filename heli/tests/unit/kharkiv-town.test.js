// Kharkiv's landmarks on the baked map, in a process with its own region.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { chooseOnce } from '../../js/model/region.js';
import { kharkiv } from '../../js/regions/kharkiv/index.js';

chooseOnce(kharkiv);
useThreeInNode();
const { realMap } = await import('./real-map.mjs');
const { createWorld } = await import('../../js/model/world.js');
const { LANDMARKS, ASSETS } = await import('../../js/model/places.js');
const { layoutAsset } = await import('../../js/model/sites.js');
const { KIND, SPEC } = await import('../../js/model/town.js');
const { drawnModel } = await import('./drawn-building.mjs');
const { shapeGeometry } = await import('../../js/engine/scenery-parts.js');
const { shapeOf, ruleOfShape } = await import('../../js/model/buildings.js');
const { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M } = await import('../../js/model/parts-hull.js');
const { cornersOutside, topsInAir, brief } = await import('./solid-check.mjs');

test('each Kharkiv landmark stands alone on its own ground, facing its compass heading', async () => {
  const world = createWorld(await realMap());
  assert.deepEqual(LANDMARKS.map(m => m.kind), ['derzhprom', 'kharkivStation', 'kharkivCathedral', 'kharkivOpera', 'kharkivTower']);
  for (const { x, z, headingDeg, kind } of LANDMARKS) {
    const spec = SPEC[KIND[kind]], angle = headingDeg * Math.PI / 180;
    const east = Math.sin(angle), north = Math.cos(angle);
    let count = 0, y, mesh;
    world.town.buildingsIn(x - 880, z - 880, x + 880, z + 880, (r, i) => {
      if (r.kind[i] !== KIND[kind]) {
        const dx = r.bx[i] - x, dz = r.bz[i] - z;
        assert.ok(Math.abs(dx * north + dz * east) >= spec.halfX || Math.abs(dz * north - dx * east) >= spec.halfZ, kind);
        return;
      }
      count++;
      assert.deepEqual([r.x_[i], r.z_[i], r.long[i], r.deep[i]], [x, z, 1, 1]);
      const sin = Math.sin(r.yaw[i]), cos = Math.cos(r.yaw[i]);
      const at = shapeOf(kind, 0), rule = ruleOfShape(at);
      const front = rule.turned ? -1 : 1;
      assert.ok(Math.hypot(front * sin - east, front * cos + north) < 1e-6, kind);
      y = r.y[i];
      mesh = drawnModel(r, i, shapeGeometry);
    });
    assert.equal(count, 1, kind);
    const { p, index, place } = mesh;
    const floor = () => y + NOT_SOLID_BELOW_M;
    const solids = world.lotSolids(null, x, z, []);
    const outside = cornersOutside(p, solids, HULL_TOLERANCE_M, floor, place);
    const air = topsInAir(p, index, solids, HULL_TOLERANCE_M, floor, place);
    assert.equal(outside.length, 0, kind + ' outside ' + brief(outside));
    assert.equal(air.length, 0, kind + ' in air ' + brief(air));
    const top = solids.reduce((a, b) => a.y1 > b.y1 ? a : b);
    if (kind === 'kharkivTower') assert.ok(Math.abs(top.y1 - y - 121) < 1);
    const hit = world.firstHit(null, top.x, top.y1 + 1, top.z, top.x, top.y1 - 1, top.z);
    assert.equal(hit?.solid.own.kind, KIND[kind], kind);
    if (top.y1 - y > 70) assert.ok(world.tall().some(s => s.own?.kind === KIND[kind]), kind);
  }
});

test('the end of Derzhprom keeps its ground across a town tile edge', async () => {
  const map = await realMap(), { x, z } = LANDMARKS[0], { tileM } = map.towns;
  const edge = Math.ceil(x / tileM) * tileM;
  const mark = { kind: 'derzhprom', x: edge - 100, z, headingDeg: 0 };
  const world = createWorld(map, { landmarks: [mark] });
  assert.ok(world.town.occupied(edge + 35, z, 0));
  const solids = world.lotSolids(null, mark.x, z, []);
  const wing = solids.find(s => s.x > edge + 30);
  assert.ok(wing);
  assert.equal(world.firstHit(null, wing.x, wing.y1 + 1, wing.z, wing.x, wing.y0, wing.z)?.solid.own.kind, KIND.derzhprom);
  world.town.buildingsIn(edge, z - 60, edge + 45, z + 60, () => assert.fail('building under the east wing'));
});

test('a yard or a factory stands where the drones aim, on ground that needs no hill made for it, with solid banks', async () => {
  const map = await realMap(), all = ASSETS.filter(asset => asset.kind === 'works');
  assert.equal(all.length, 5);
  for (const asset of all) for (const ruined of [false, true]) {
    const site = layoutAsset(map, asset, ruined);
    assert.ok(Math.hypot(site.x - asset.x, site.z - asset.z) < 15, asset.id);
    const [, , x0, foot] = site.items[0].parts[0], out = -x0 - foot * 0.6;      // a third of the way down a bank
    assert.ok(foot > -8.5, asset.id);
    const x = site.worldX(out, 0), z = site.worldZ(out, 0), y = site.items[0].y + foot * 0.6;
    assert.ok(site.solids.some(s => s.y0 < y && s.y1 > y && Math.hypot(s.x - x, s.z - z) < s.r), asset.id);
  }
});
