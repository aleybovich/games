// Run by ground-line.test.js, once for each region: the ground war beside the region's real map. Says how well the two agree.
import assert from 'node:assert/strict';
import { chooseOnce } from '../../js/model/region.js';

const id = process.argv[2];
chooseOnce((await import(`../../js/regions/${id}/index.js`))[id]);
const { realMap } = await import('./real-map.mjs'), { COVER } = await import('../../js/model/mapdata.js'), { GRID_H, GRID_W, WORLD_H_M, WORLD_W_M } = await import('../../js/model/geo.js');
const places = await import('../../js/model/places.js');
const { frontLineOf, heldByThem, hotLanes, nearby, newWar, paintHeld, stepWar } = await import('../../js/model/ground/index.js'), { lanesOf } = await import('../../js/model/ground/fronts.js');
const map = await realMap(), lanes = lanesOf(id);

// the lanes are this map's
assert.deepEqual([lanes.gridW, lanes.gridH, lanes.worldWM, lanes.worldHM], [GRID_W, GRID_H, WORLD_W_M, WORLD_H_M]);
// and the places the ones of places.js as they are now: after one was moved the lanes have to be baked anew
for (const site of lanes.sites) {
  const place = [...places.DUMPS, ...places.LAUNCH_SITES, ...places.RADARS, ...places.BATTERIES, ...places.BASES, ...places.ASSETS].find(one => one.id === site.id);
  assert.ok(place && Math.hypot(place.x - site.x, place.z - site.z) < 2, `${site.id}: run node tools/bake-lanes.mjs ${id}`);
}

// ---- the first day ----
const war = newWar(1), layer = new Uint8Array(GRID_W * GRID_H), own = map.layers[COVER.occupied], water = map.layers[COVER.water];
paintHeld(war, id, layer);
let differ = 0, land = 0, far = 0;
const line = frontLineOf(war, id), cell = WORLD_W_M / GRID_W;
for (let i = 0; i < own.length; i++) {
  if (water[i] > 127) continue;
  land += 1;
  if (own[i] > 127 === layer[i] > 127) continue;
  differ += 1;
  const x = (i % GRID_W + 0.5) * cell - WORLD_W_M / 2, z = (Math.floor(i / GRID_W) + 0.5) / GRID_H * WORLD_H_M - WORLD_H_M / 2;
  if (line.every(p => Math.hypot(p[0] - x, p[1] - z) > 1300)) far += 1;
}
console.log(`${id}: ${(100 * (1 - differ / land)).toFixed(2)}% of the land agrees with the map on the first day; ${(100 * far / land).toFixed(2)}% of it differs and is not near the line (spits, islands and pockets)`);
assert.ok(differ / land < 0.005, `${(100 * differ / land).toFixed(2)}% of the land differs`);
for (const [name, x, z] of lanes.villages) { const step = lanes.locate(x, z); if (step && Math.abs(step.step) > 3) assert.equal(heldByThem(war, id, x, z), step.step < 0, name); }

// ---- what stands near the line ----
const fits = (x, z) => map.coverAt(COVER.water, x, z) < 0.2 && map.coverAt(COVER.built, x, z) < 0.35;
let seen = 0, busy = 0;
for (let d = 0; d < 12; d++) {
  stepWar(war, 31.7);
  for (const [x, z] of [...hotLanes(war, id).map(one => [one.x, one.z]), ...frontLineOf(war, id).filter((p, i) => i % 21 === 4)]) {
    const list = nearby(war, id, x, z, 6000, fits);
    assert.ok(list.length <= 60);
    assert.deepEqual(nearby(JSON.parse(JSON.stringify(war)), id, x, z, 6000, fits), list, 'the same state, the same things');
    assert.equal(new Set(list.map(one => one.id)).size, list.length, 'every id once');
    for (const one of list) {
      assert.ok(!map.isWater(one.x, one.z), `${one.id} stands in water`);
      assert.equal(heldByThem(war, id, one.x, one.z), one.side === 'them', `${one.id} stands on the wrong side`);
      assert.ok(Math.hypot(one.x - x, one.z - z) <= 6000 && one.headingDeg >= 0 && one.headingDeg < 360);
      assert.ok(['dug in', 'waiting', 'moving', 'firing', 'burnt'].includes(one.state));
    }
    seen += list.length;
    busy += list.filter(one => one.state === 'moving' || one.state === 'firing').length;
  }
}
assert.ok(seen > 1500 && busy > 20, `${seen} things, ${busy} of them busy`);
