// The picture against the simulation over the real map: the planter the scenery fills its tiles from (the engine's)
// and the world the helicopter flies in (the model's) are two separate things made by the same rules, and here
// they are asked the same ground and must give the same answer both ways:
//   - towns: over the whole of the three cities and a village, every drawn building is a lot the simulation has
//     solids on, and every lot of the simulation is drawn; the drawn building's corners (its shape as the scenery
//     places it) lie within HULL_TOLERANCE_M of that lot's solids, and the solids' top within it of the highest
//     corner;
//   - single trees (belts, roadsides, yards, streets, marsh): the same trees both ways, crown and height within
//     TREE_TOLERANCE_M, whatever the quality;
//   - woods: on either quality every drawn tree of closed wood stands wholly inside the canopy the simulation has,
//     and the canopy is nowhere further than WOOD_GAP_M from a drawn tree (inside closed wood the simulation has
//     the canopy, not the trees: the spaces between them count as leaves); the trees of a wood's ragged edge are
//     single trees, the same on every quality;
//   - bases, landmarks and bridges: the simulation's solids are the layout's that the scenery draws
//     (solid-shapes.test.js holds each layout's drawing to them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { cornersOf } from './solid-check.mjs';
import { TILE_M } from '../../js/model/pattern.js';
import { SPEC, KIND_COUNT } from '../../js/model/town.js';
import { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M } from '../../js/model/town-hull.js';
import { holds, CROWN } from '../../js/model/solids.js';
import { createStreets } from '../../js/model/streets.js';
import { worldOf, lotKey } from '../../js/model/world.js';
import { TREE_REACH, TREE_TOP, TREE_SUNK_M, WOOD_STEP_M } from '../../js/model/plants.js';
import { TOWNS, BASES, ASSETS } from '../../js/model/places.js';

useThreeInNode();
const { createPlanter, makeBatch } = await import('../../js/engine/scenery-plant.js');
const { buildingGeometries } = await import('../../js/engine/scenery-town.js');

const TREE_TOLERANCE_M = 0.5;
const WOOD_GAP_M = 45;                // no point of a wood's canopy is further than this from a drawn tree of it, on the coarsest quality
const WOOD_STEPS = [14, 19];          // scenery.js: how far apart a wood's trees stand on high and on low
const CITY_HALF_M = 7000;             // a city is looked at over a square this far each way from its middle

const map = await realMap();
const sim = worldOf(map);
const planter = createPlanter(map, createStreets(map.lines, TOWNS));
const batch = makeBatch(12000);

/** A few corners of each kind's drawn shape that say where it stands: the furthest each way, and the highest. */
const probes = buildingGeometries().map(geometry => {
  const { p } = cornersOf(geometry);
  const picks = new Set();
  const far = score => { let best = 0, top = -Infinity; for (let i = 0; i < p.length; i += 3) { if (p[i + 1] <= NOT_SOLID_BELOW_M) continue; const v = score(p[i], p[i + 1], p[i + 2]); if (v > top) { top = v; best = i; } } picks.add(best); };
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { far((x, y, z) => a * x + b * z); far((x, y, z) => a * x + b * z + y * 0.5); }
  far((x, y) => y);
  return [...picks].map(i => [p[i], p[i + 1], p[i + 2]]);
});

function townsAgree(name, x0, z0, x1, z1) {
  const found = [], lots = new Set();
  let drawn = 0, notSolid = 0, notDrawn = 0, astray = 0, tooTall = 0;
  for (let tz = Math.floor(z0 / TILE_M); tz * TILE_M < z1; tz++) {
    for (let tx = Math.floor(x0 / TILE_M); tx * TILE_M < x1; tx++) {
      const ax = tx * TILE_M, az = tz * TILE_M;
      lots.clear();
      sim.town.buildingsIn(ax, az, ax + TILE_M, az + TILE_M, (rec, i) => lots.add(lotKey(rec.x_[i], rec.z_[i])));
      planter.buildings(ax, az, ax + TILE_M, az + TILE_M, batch);
      drawn += batch.n;
      for (let i = 0; i < batch.n; i++) {
        const kind = batch.kind[i], x = batch.x[i], y = batch.y[i], z = batch.z[i];
        if (!lots.delete(lotKey(x, z))) { notDrawn += 0; notSolid++; continue; }
        sim.lotSolids(null, x, z, found);
        if (!found.length) { notSolid++; continue; }
        // scenery.js: an instance is its shape scaled (wide, h, deep), turned, and stood at (x, y, z)
        const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]), wide = batch.wide[i], tall = batch.h[i];
        let top = -Infinity, roof = -Infinity, out = false;
        for (const [px, py, pz] of probes[kind]) {
          const wx = x + px * wide * cos + pz * sin, wy = y + py * tall, wz = z - px * wide * sin + pz * cos;
          let held = false;
          for (let k = 0; k < found.length && !held; k++) held = holds(found[k], wx, wy, wz, HULL_TOLERANCE_M);
          out = out || !held;
          top = Math.max(top, wy);
        }
        for (const s of found) roof = Math.max(roof, s.y1);
        if (out) astray++;
        if (roof - top > HULL_TOLERANCE_M) tooTall++;
      }
      notDrawn += lots.size;
    }
  }
  assert.ok(drawn > 0, `${name}: there are buildings to look at`);
  assert.deepEqual({ notSolid, notDrawn, astray, tooTall }, { notSolid: 0, notDrawn: 0, astray: 0, tooTall: 0 },
    `${name}: of ${drawn} drawn buildings, ${notSolid} can be flown through, ${notDrawn} of the simulation's are not drawn, ${astray} stand outside their solids, ${tooTall} have solids standing over them`);
  return drawn;
}

test('towns: every drawn building is solid and every solid building is drawn, over three whole cities and a village', () => {
  let all = 0;
  for (const town of TOWNS.filter(t => t.size === 3)) all += townsAgree(town.name, town.x - CITY_HALF_M, town.z - CITY_HALF_M, town.x + CITY_HALF_M, town.z + CITY_HALF_M);
  const village = TOWNS.filter(t => t.size === 1)[0] || TOWNS[TOWNS.length - 1];
  all += townsAgree(village.name, village.x - 2500, village.z - 2500, village.x + 2500, village.z + 2500);
  assert.ok(all > 20000, `a real share of the map's buildings was looked at (${all})`);
});

/** The first tile round a point that passes: looked for outward in rings. */
function findTile(x, z, reachTiles, passes) {
  const cx = Math.floor(x / TILE_M), cz = Math.floor(z / TILE_M);
  for (let r = 0; r <= reachTiles; r++) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) === r && passes(cx + i, cz + j)) return [cx + i, cz + j];
    }
  }
  return null;
}
const count = (tx, tz, step) => {
  planter.nearTrees(tx, tz, step, batch);
  let wood = 0;
  for (let i = 0; i < batch.n; i++) wood += batch.wood[i];
  return { wood, single: batch.n - wood };
};

/** One tile's single trees, drawn against solid: the numbers that disagree. allDrawn: the keys of every single tree drawn round about. */
function treesAgree(tx, tz, allDrawn) {
  const found = [], bad = { notSolid: 0, notDrawn: 0, wrongSize: 0 };
  const x0 = tx * TILE_M, z0 = tz * TILE_M;
  let single = 0;
  for (const step of WOOD_STEPS) {
    planter.nearTrees(tx, tz, step, batch);
    for (let i = 0; i < batch.n; i++) {
      if (batch.wood[i]) continue;
      if (step === WOOD_STEPS[0]) single++;
      const x = batch.x[i], z = batch.z[i], key = lotKey(x, z);
      sim.near(null, x, z, 0.5, found, true);
      const crown = found.find(s => s.soft === CROWN && s.own.tree === key && Math.hypot(s.x - x, s.z - z) < 0.01);
      if (!crown) { bad.notSolid++; continue; }
      // scenery.js: a tree's shape is one unit tall, scaled (wide * h, h, wide * h), its foot TREE_SUNK_M under the ground
      const reach = TREE_REACH[batch.kind[i]] * batch.wide[i] * batch.h[i], top = batch.y[i] + TREE_SUNK_M + TREE_TOP * batch.h[i];
      if (Math.abs(crown.r - reach) > TREE_TOLERANCE_M || Math.abs(crown.y1 - top) > TREE_TOLERANCE_M) bad.wrongSize++;
    }
  }
  // the simulation's trees of the tile: every crown whose stem stands in it
  sim.near(null, x0 + TILE_M / 2, z0 + TILE_M / 2, TILE_M, found, true);
  for (const s of found) {
    if (s.soft !== CROWN || s.x < x0 || s.x >= x0 + TILE_M || s.z < z0 || s.z >= z0 + TILE_M) continue;
    if (!allDrawn.has(s.own.tree)) bad.notDrawn++;
  }
  return { single, bad };
}

test('single trees: a belt, a village, a city street and a wood\'s edge have the same trees in the picture and in the simulation', () => {
  const kherson = TOWNS.find(t => t.name === 'Kherson'), mykolaiv = TOWNS.find(t => t.name === 'Mykolaiv');
  const places = {
    'a belt in the fields': findTile(mykolaiv.x, mykolaiv.z - 14000, 20, (tx, tz) => { const n = count(tx, tz, 14); return n.single > 40 && n.wood === 0 && !sim.town.occupied((tx + 0.5) * TILE_M, (tz + 0.5) * TILE_M, 200); }),
    'a city street': findTile(kherson.x, kherson.z, 6, (tx, tz) => count(tx, tz, 14).single > 30),
    'a village': findTile(mykolaiv.x + 16000, mykolaiv.z - 9000, 30, (tx, tz) => { planter.buildings(tx * TILE_M, tz * TILE_M, (tx + 1) * TILE_M, (tz + 1) * TILE_M, batch); return batch.n > 20 && count(tx, tz, 14).single > 20; }),
    'a wood\'s edge': findTile(kherson.x + 6000, kherson.z + 9000, 40, (tx, tz) => { const n = count(tx, tz, 14); return n.wood > 60 && n.wood < 500 && n.single > 20; }),
  };
  for (const [name, tile] of Object.entries(places)) {
    assert.ok(tile, `found ${name} to look at`);
    // every single tree drawn on the tile, the eight round it and the ring round those, on either quality (a
    // tree of a wood's edge belongs to the tile its square of the grid lies in, and may stand just over the line)
    const allDrawn = new Set();
    for (const step of WOOD_STEPS) {
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        planter.nearTrees(tile[0] + i, tile[1] + j, step, batch);
        for (let k = 0; k < batch.n; k++) if (!batch.wood[k]) allDrawn.add(lotKey(batch.x[k], batch.z[k]));
      }
    }
    let single = 0;
    const bad = { notSolid: 0, notDrawn: 0, wrongSize: 0 };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const got = treesAgree(tile[0] + i, tile[1] + j, allDrawn);
      single += got.single;
      for (const k of Object.keys(bad)) bad[k] += got.bad[k];
    }
    assert.ok(single > 20, `${name}: there are trees to look at (${single})`);
    assert.deepEqual(bad, { notSolid: 0, notDrawn: 0, wrongSize: 0 }, `${name}: of ${single} single trees`);
  }
});

test('woods: every drawn tree of a wood stands inside the canopy, and the canopy is never far from a drawn tree', () => {
  const kherson = TOWNS.find(t => t.name === 'Kherson');
  // a wood's edge: a tile with a good many wood trees that is not all wood (the pine plantations south of the Dnipro)
  const edge = findTile(kherson.x + 6000, kherson.z + 9000, 40, (tx, tz) => {
    const n = count(tx, tz, 14).wood;
    return n > 60 && n < 500;
  });
  assert.ok(edge, 'found a wood edge to look at');
  let trees = 0, outside = 0, overTop = 0, cells = 0, bare = 0, worstGap = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const tx = edge[0] + i, tz = edge[1] + j;
    for (const step of WOOD_STEPS) {
      planter.nearTrees(tx, tz, step, batch);
      for (let k = 0; k < batch.n; k++) {
        if (!batch.wood[k]) continue;
        trees++;
        const x = batch.x[k], z = batch.z[k], reach = TREE_REACH[batch.kind[k]] * batch.wide[k] * batch.h[k];
        const tops = [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dz]) => sim.woodTopAt(x + dx, z + dz));
        if (tops.some(top => top === 0)) outside++;
        else if (batch.y[k] + TREE_SUNK_M + TREE_TOP * batch.h[k] > map.heightAt(x, z) + tops[0] + HULL_TOLERANCE_M) overTop++;
      }
    }
  }
  // the canopy the other way, on the coarsest quality: the middle tile's cells against the drawn trees of it and its neighbours
  const drawn = [];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    planter.nearTrees(edge[0] + i, edge[1] + j, WOOD_STEPS[1], batch);
    for (let k = 0; k < batch.n; k++) drawn.push([batch.x[k], batch.z[k]]);
  }
  for (let z = edge[1] * TILE_M + WOOD_STEP_M / 2; z < (edge[1] + 1) * TILE_M; z += WOOD_STEP_M) {
    for (let x = edge[0] * TILE_M + WOOD_STEP_M / 2; x < (edge[0] + 1) * TILE_M; x += WOOD_STEP_M) {
      if (sim.woodTopAt(x, z) === 0) continue;
      cells++;
      let gap = Infinity;
      for (const [tx, tz] of drawn) gap = Math.min(gap, Math.hypot(tx - x, tz - z));
      worstGap = Math.max(worstGap, gap);
      if (gap > WOOD_GAP_M) bare++;
    }
  }
  assert.ok(trees > 100 && cells > 20, `there is a wood to look at (${trees} trees, ${cells} squares of canopy)`);
  assert.deepEqual({ outside, overTop, bare }, { outside: 0, overTop: 0, bare: 0 },
    `of ${trees} drawn wood trees ${outside} reach outside the canopy and ${overTop} stand over it; of ${cells} squares of canopy ${bare} have no drawn tree within ${WOOD_GAP_M} m (worst ${Math.round(worstGap)} m)`);
});

test('bases, landmarks and bridges: the simulation has the very solids the scenery draws from', () => {
  const found = [];
  const sites = planter.world.sites, mine = sim.sites;
  assert.equal(sites, mine, 'the picture and the simulation hold the same layouts of the map');
  let solids = 0;
  for (const layout of [...mine.bases, ...mine.assets, ...mine.ruins, ...mine.crossings].filter(Boolean)) {
    for (const solid of layout.solids) {
      sim.near(null, solid.x, solid.z, 1, found);
      assert.ok(found.includes(solid), `${layout.kind}: ${solid.what} is in the world at ${Math.round(solid.x)}, ${Math.round(solid.z)}`);
      solids++;
    }
  }
  assert.ok(solids > 2000, `(${solids} solids)`);
  assert.equal(mine.bases.length, BASES.length);
  assert.equal(mine.assets.filter(Boolean).length, ASSETS.length);
});
