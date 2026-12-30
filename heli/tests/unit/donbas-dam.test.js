// The dam on the baked Donbas map, in a process with its own region.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { chooseOnce } from '../../js/model/region.js';
import { donbas } from '../../js/regions/donbas/index.js';

chooseOnce(donbas);
useThreeInNode();
const { realMap } = await import('./real-map.mjs');
const { ASSETS } = await import('../../js/model/places.js');
const { place } = await import('../../js/model/geo.js');
const { layoutAsset } = await import('../../js/model/sites.js');
const { siteShape } = await import('../../js/engine/scenery-sites.js');
const { holds } = await import('../../js/model/solids.js');
const { HULL_TOLERANCE_M } = await import('../../js/model/parts-hull.js');
const { cornersOf, cornersOutside, brief } = await import('./solid-check.mjs');

for (const ruined of [false, true]) test('Zaporizhzhia dam ' + (ruined ? 'breached' : 'whole'), async () => {
  const map = await realMap(), asset = ASSETS.find(a => a.id === 'zaporizhzhia-dam');
  const site = layoutAsset(map, asset, ruined), origin = place(47.8690, 35.0868);
  assert.equal(asset.kind, 'power');
  assert.deepEqual([asset.x, asset.z], [origin.x + 72, origin.z + 63]);
  assert.deepEqual([site.x, site.y, site.z], [asset.x, 2.4, asset.z]);
  const angle = 213 * Math.PI / 180, heading = site.items[0].heading;
  assert.ok(Math.hypot(-Math.sin(heading) - Math.sin(angle), Math.cos(heading) + Math.cos(angle)) < 1e-9);
  for (const box of site.solids) {
    assert.ok(site.keepOut.some(k => Math.hypot(box.x - k.x, box.z - k.z) + box.r <= k.r));
    assert.equal(box.own.asset, asset.id);
    assert.ok(map.streets.boxClear(box.x, box.z, box.cos, box.sin, box.hx, box.hz));
    assert.ok(map.roads.clear(box.x, box.z, box.r + 8, box.r + 6));
  }
  function held(x, y, z) {
    return site.solids.some(b => holds(b, site.worldX(-x, z), site.y + y, site.worldZ(-x, z)));
  }
  assert.ok(held(-446.6, 25, 178.5));
  assert.ok(held(516 * Math.sin(0.4), 25, 515 - 516 * Math.cos(0.4)));
  assert.ok(held(8.125, 41, -60));
  assert.equal(held(0, 35, -61), !ruined);
  assert.equal(held(0, 44, -60), true);
  assert.equal(held(0, 44, -75), false);
  assert.equal(held(0, 44, -45), false);
  const breach = -7.5 * 16.25 / 575;
  assert.equal(held(575 * Math.sin(breach), 44, 515 - 575 * Math.cos(breach)), !ruined);
  const geometry = siteShape(site).build(), { p, index } = cornersOf(geometry);
  for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
  assert.ok(index.length > 0 && index.length / 3 <= 9000);
  const outside = cornersOutside(p, site.solids, HULL_TOLERANCE_M, () => -Infinity, (x, y, z) => [site.x + x, site.y + y, site.z + z]);
  assert.equal(outside.length, 0, brief(outside));
});

test('the dam holds its water: level to the wall, and the low river at the foot of it', async () => {
  const map = await realMap(), site = layoutAsset(map, ASSETS.find(a => a.id === 'zaporizhzhia-dam'), false);
  const at = (alongM, outM) => { const a = alongM / 575, x = (575 + outM) * Math.sin(a), z = 515 - (575 + outM) * Math.cos(a); return [site.worldX(-x, z), site.worldZ(-x, z)]; };
  const HIGH = 41.4, LOW = 2.4;
  for (let s = -540; s <= 540; s += 20) {
    for (let out = 5; out < 700; out += 15) assert.ok(map.heightAt(...at(s, out)) > HIGH - 0.1, `a hole in the water at ${s}, ${out}`);
    // where the ground before the wall is lower than the water there is a wall
    const [x, z] = at(s, 1), ground = map.heightAt(x, z);
    if (ground < HIGH - 1) assert.ok(site.solids.some(b => holds(b, x, HIGH - 0.5, z)), `nothing holds the water at ${s}`);
  }
  // the edge of the reservoir is water, whatever the map's cells say
  assert.ok(map.isWater(-108790, 47815) && map.heightAt(-108790, 47815) === HIGH);
  // a bank that rises over the water is the bank
  assert.ok(map.heightAt(-107597.14, 48373.21) > 50);
  for (let s = -180; s <= 200; s += 20) for (const out of [-30, -90]) {
    assert.ok(map.heightAt(...at(s, out)) < LOW + 3, `the wall is buried at ${s}, ${out}`);
    if (s > -100) assert.ok(map.isWater(...at(s, out)));
  }
});
