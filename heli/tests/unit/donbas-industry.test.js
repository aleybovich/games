// The heavy works on the baked Donbas map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { chooseOnce } from '../../js/model/region.js';
import { donbas } from '../../js/regions/donbas/index.js';

chooseOnce(donbas);
useThreeInNode();
const { realMap } = await import('./real-map.mjs');
const { ASSETS } = await import('../../js/model/places.js');
const { layoutAsset } = await import('../../js/model/sites.js');
const { siteShape } = await import('../../js/engine/scenery-sites.js');
const { holds } = await import('../../js/model/solids.js');
const { HULL_TOLERANCE_M } = await import('../../js/model/parts-hull.js');
const { cornersOf, cornersOutside, brief } = await import('./solid-check.mjs');

for (const id of ['prydniprovska-power', 'sloviansk-power', 'zaporizhzhia-steel']) {
  for (const ruined of [false, true]) test(id + (ruined ? ' ruined' : ' whole'), async () => {
    const map = await realMap(), asset = ASSETS.find(a => a.id === id);
    const site = layoutAsset(map, asset, ruined), bed = site.items[0], lamps = [];
    const geometry = siteShape(site, lamps).build(), { p, index } = cornersOf(geometry);
    assert.equal(bed.type, 'industry');
    assert.ok(index.length > 0 && index.length / 3 <= 7000);
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    if (!ruined) assert.ok(lamps.length);
    assert.equal(site.fires.length, ruined ? 2 : 0);
    for (const box of site.solids) {
      assert.equal(box.own.asset, id);
      assert.ok(site.keepOut.some(k => Math.hypot(box.x - k.x, box.z - k.z) + box.r <= k.r));
    }
    const outside = cornersOutside(p, site.solids, HULL_TOLERANCE_M, () => -Infinity, (x, y, z) => [x + site.x, y + site.y, z + site.z]);
    assert.equal(outside.length, 0, brief(outside));
    const [, , , foot, , w, , d] = bed.parts[0], bank = -2 * foot;
    assert.ok(bank <= 16.5);
    assert.ok(map.streets.boxClear(site.x, site.z, Math.cos(site.yaw), -Math.sin(site.yaw), w + bank, d + bank));
    for (let i = -100; i <= 100; i++) for (let j = -100; j <= 100; j++) {
      const u = i * (w + bank) / 100, v = j * (d + bank) / 100;
      const x = site.worldX(u, v), z = site.worldZ(u, v), h = map.heightAt(x, z);
      assert.ok(!map.isWater(x, z) && map.roads.clear(x, z, 10, 8));
      assert.ok(h > bed.y + foot && h < bed.y);
    }
    const held = (x, y, z) => site.solids.some(b => holds(b, site.worldX(x, -z), bed.y + y, site.worldZ(x, -z)));
    if (asset.kind === 'power') {
      assert.equal(held(-30, 249, -52), !ruined);
      // the cooling tower is a wall with air inside it
      for (let a = 0; a < 6.28; a += 0.3) assert.equal(held(112 + 22 * Math.sin(a), 80, 18 + 22 * Math.cos(a)), !ruined);
      const radius = y => 21.5 * Math.sqrt(1 + ((y - 68) / (y > 68 ? 52 : 46)) ** 2);
      for (let y = 9; y < 40; y += 0.7) for (let a = 0; a < 6.28; a += 0.09) for (const off of [-3.3, 1.5]) {
        assert.ok(!held(112 + (radius(y) + off) * Math.sin(a), y, 18 + (radius(y) + off) * Math.cos(a)) || y < 10.5 || (off > 0 && Math.abs(Math.sin(a)) < 0.1), `nothing drawn ${off} m off the wall at ${y} m, ${a}`);
      }
      for (const y of [10, 35, 60, 80, 95]) assert.ok(!held(112, y, 18) && !held(125, y, 25));
      assert.equal(held(-45, 20, -14), !ruined);
      assert.ok(!held(65, 20, 18));
    } else {
      assert.equal(held(172, 100, 30), !ruined);
      assert.equal(held(-20, 18, 66), !ruined);
      assert.ok(held(52, 40, -20));
      assert.ok(!held(-30, 30, -20));
    }
  });
}

test('the high stacks reach the flight path and the halls burn when lost', async () => {
  const { createSim } = await import('../../js/model/sim.js');
  const { worldOf } = await import('../../js/model/world.js');
  const { hitAsset } = await import('../../js/model/obstacles.js');
  const map = await realMap(), state = createSim(map, 'world', { ready: false }), world = worldOf(map);
  for (const [i, asset] of ASSETS.entries()) {
    const site = world.sites.assets[i];
    if (asset.id === 'kramatorsk-works') assert.equal(site.items[0].type, 'factory');
    if (!asset.model) continue;
    assert.deepEqual([site.x, site.z], [asset.x, asset.z]);
    if (asset.kind === 'power') {
      const top = world.topIn(state, site.worldX(-30, 52), site.worldZ(-30, 52), 1, 249);
      assert.equal(top, site.items[0].y + 250);
    }
    hitAsset(state, asset.id, asset.hp);
    for (const p of world.sites.wreckOf(i).fires) {
      assert.ok(state.fires.some(f => f.x === p.x && f.y === p.y && f.z === p.z));
    }
  }
});
