// The picture against the simulation over the real map: the planter the scenery fills its tiles from (the engine's)
// and the world the helicopter flies in (the model's) are two separate things made by the same rules, and here
// they are asked the same ground and must give the same answer both ways:
//   - towns: over the whole of the three cities and a village, every drawn building is a lot the simulation has
//     solids on, and every lot of the simulation is drawn; the drawn building's corners (its shape as the scenery
//     places it) lie within HULL_TOLERANCE_M of that lot's solids, and the solids' top within it of the highest
//     corner;
//   - trees (belts, roadsides, yards, streets, marsh, and every tree of a wood): the same trees both ways, crown
//     and height within TREE_TOLERANCE_M. The planter is not told the quality: every setting draws these trees
//     near the eye (the light one leaves some of a wood's out far away: those and the rest are all of them);
//   - leaves: over woods and fields, the leaves the simulation has over a point are a drawn crown over that point,
//     no higher than it, and where no crown is drawn there are none (nothing kills in clear air);
//   - roads and railways: along their middle lines no tree reaches the rotor at any height;
//   - bases, landmarks and bridges: what the scenery draws of each (the engine's shapes of the planter's own
//     layouts) against the solids the simulation's world answers with there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { cornersOf, cornersOutside, topsInAir, brief, OPEN_TOLERANCE_M } from './solid-check.mjs';
import { quietSim } from './solid-find.mjs';
import { createSim, readySortie, MISSIONS } from '../../js/model/sim.js';
import { heliContact } from '../../js/model/obstacles.js';
import { HALF_W_M, HALF_H_M } from '../../js/model/geo.js';
import { HELI } from '../../js/model/config.js';
import { TILE_M } from '../../js/model/pattern.js';
import { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M } from '../../js/model/town-hull.js';
import { holds, CROWN } from '../../js/model/solids.js';
import { worldOf, createWorld, lotKey } from '../../js/model/world.js';
import { TREE_REACH, TREE_TOP, TREE_SUNK_M, LANE_HALF_M, TREE_MOST_H, WOOD_STEP_M } from '../../js/model/plants.js';
import { TOWNS, BASES, ASSETS } from '../../js/model/places.js';

useThreeInNode();
const { bodyOf } = await import('../../js/engine/scenery-bodies.js');
const { FAR_FOOT_M } = await import('../../js/engine/scenery-facade.js');
const { createPlanter, makeBatch, MODEL_FROM } = await import('../../js/engine/scenery-plant.js');
const { shapeGeometry } = await import('../../js/engine/scenery-parts.js');
const { buildingGeometries } = await import('../../js/engine/scenery-town.js');
const plainShapes = buildingGeometries();
const { siteShape } = await import('../../js/engine/scenery-sites.js');

const TREE_TOLERANCE_M = 0.5;
const CITY_HALF_M = 7000;             // a city is looked at over a square this far each way from its middle

const map = await realMap();
const sim = worldOf(map);
const planter = createPlanter(map);
const batch = makeBatch(24000);

/** A few corners of a drawn shape that say where it stands: the furthest each way, and the highest. */
const probed = new Map();
function probesOf(shapeAt) {
  if (probed.has(shapeAt)) return probed.get(shapeAt);
  // (the batch's kind: the plain shape of a kind, or from MODEL_FROM on a model's shape)
  const { p } = cornersOf(shapeAt >= MODEL_FROM ? shapeGeometry(shapeAt - MODEL_FROM) : plainShapes[shapeAt]);
  const picks = new Set();
  const far = score => { let best = 0, top = -Infinity; for (let i = 0; i < p.length; i += 3) { if (p[i + 1] <= NOT_SOLID_BELOW_M) continue; const v = score(p[i], p[i + 1], p[i + 2]); if (v > top) { top = v; best = i; } } picks.add(best); };
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { far((x, y, z) => a * x + b * z); far((x, y, z) => a * x + b * z + y * 0.5); }
  far((x, y) => y);
  const list = [...picks].map(i => [p[i], p[i + 1], p[i + 2]]);
  probed.set(shapeAt, list);
  return list;
}

function townsAgree(name, x0, z0, x1, z1) {
  const found = [], lots = new Set(), tops = new Map();
  let drawn = 0, notSolid = 0, notDrawn = 0, astray = 0, tooTall = 0;
  for (let tz = Math.floor(z0 / TILE_M); tz * TILE_M < z1; tz++) {
    for (let tx = Math.floor(x0 / TILE_M); tx * TILE_M < x1; tx++) {
      const ax = tx * TILE_M, az = tz * TILE_M;
      lots.clear();
      tops.clear();
      sim.town.buildingsIn(ax, az, ax + TILE_M, az + TILE_M, (rec, i) => lots.add(lotKey(rec.x_[i], rec.z_[i])));
      // (the scenery draws them as their models and, below, the plain bodies)
      planter.models(ax, az, ax + TILE_M, az + TILE_M, batch);
      assert.ok(batch.n < batch.capacity, 'the batch holds a tile');
      // (a building put together bay by bay is an entry for each of its strips, all at its own place)
      for (let i = 0; i < batch.n; i++) {
        const kind = batch.kind[i], x = batch.x[i], y = batch.y[i], z = batch.z[i], lot = lotKey(x, z);
        let seen = tops.get(lot);
        if (!seen) {
          drawn++;
          if (!lots.delete(lot)) { notSolid++; continue; }
          tops.set(lot, seen = { top: -Infinity, out: false, x, z });
        }
        sim.lotSolids(null, x, z, found);
        if (!found.length) { seen.out = true; continue; }
        // scenery.js: an instance is its shape (the batch's kind), stood in its building (ox, oy), scaled (wide:
        // its length, negative for a mirrored model; h; deep), turned, and stood at (x, y, z)
        const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]), wide = batch.wide[i], deep = batch.deep[i], tall = batch.h[i];
        const tol = HULL_TOLERANCE_M * Math.max(1, Math.abs(wide), deep);
        for (const [px, py, pz] of probesOf(kind)) {
          const lx = (px + batch.ox[i]) * wide, lz = pz * deep;
          const wx = x + lx * cos + lz * sin, wy = y + (py + batch.oy[i]) * tall, wz = z - lx * sin + lz * cos;
          let held = false;
          for (let k = 0; k < found.length && !held; k++) held = holds(found[k], wx, wy, wz, tol);
          seen.out = seen.out || !held;
          seen.top = Math.max(seen.top, wy);
        }
      }
      // a plain body: a box to its eaves and a ridge along its length (scenery-bodies.js); not the ones that only
      // stand for a model farther off, nor a fence, which is no solid
      planter.bodies(ax, az, ax + TILE_M, az + TILE_M, batch);
      assert.ok(batch.n < batch.capacity, 'the batch holds a tile of bodies');
      for (let i = 0; i < batch.n; i++) {
        const body = bodyOf(batch.b[i]), x = batch.x[i], z = batch.z[i], eave = batch.y[i] + batch.h[i];
        if (!body || body.waits || batch.h[i] - FAR_FOOT_M <= NOT_SOLID_BELOW_M) continue;
        drawn++;
        const lot = lotKey(x, z);
        if (!lots.delete(lot)) { notSolid++; continue; }
        sim.lotSolids(null, x, z, found);
        const cos = Math.cos(batch.turn[i]), sin = Math.sin(batch.turn[i]), seen = { top: eave + body.riseM, out: false, x, z };
        tops.set(lot, seen);
        for (const [lx, y, lz] of [[-1, eave, -1], [1, eave, -1], [-1, eave, 1], [1, eave, 1], [-1, seen.top, 0], [1, seen.top, 0]]) {
          const wx = x + lx * batch.wide[i] * cos + lz * batch.deep[i] * sin, wz = z - lx * batch.wide[i] * sin + lz * batch.deep[i] * cos;
          seen.out = seen.out || !found.some(solid => holds(solid, wx, y, wz, HULL_TOLERANCE_M));
        }
      }
      for (const seen of tops.values()) {
        sim.lotSolids(null, seen.x, seen.z, found);
        if (!found.length) { notSolid++; continue; }
        let roof = -Infinity;
        for (const s of found) roof = Math.max(roof, s.y1);
        if (seen.out) astray++;
        if (roof - seen.top > HULL_TOLERANCE_M) tooTall++;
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
const count = (tx, tz) => {
  planter.nearTrees(tx, tz, batch);
  let wood = 0;
  for (let i = 0; i < batch.n; i++) wood += batch.wood[i];
  return { wood, single: batch.n - wood };
};
/** The trees the picture draws on a tile: [x, z, crown reach, top (world metres)] each. */
const drawnOn = new Map();
function drawnTrees(tx, tz) {
  const key = tx + ':' + tz;
  if (!drawnOn.has(key)) {
    planter.nearTrees(tx, tz, batch);
    const list = [];
    // scenery.js: a tree's shape is one unit tall, scaled (wide * h, h, wide * h), its foot TREE_SUNK_M under the ground
    for (let i = 0; i < batch.n; i++) list.push([batch.x[i], batch.z[i], TREE_REACH[batch.kind[i]] * batch.wide[i] * batch.h[i], batch.y[i] + TREE_SUNK_M + TREE_TOP[batch.kind[i]] * batch.h[i]]);
    // (the help tells the pilot how high the trees stand: none is taller than the planter says the tallest is)
    for (let i = 0; i < batch.n; i++) assert.ok(batch.h[i] <= TREE_MOST_H, `a tree ${batch.h[i].toFixed(1)} m tall`);
    drawnOn.set(key, list);
  }
  return drawnOn.get(key);
}

/** One tile's trees, drawn against solid: the numbers that disagree. */
function treesAgree(tx, tz) {
  const found = [], bad = { notSolid: 0, notDrawn: 0, wrongSize: 0 };
  const x0 = tx * TILE_M, z0 = tz * TILE_M;
  const drawn = drawnTrees(tx, tz), keys = new Set();
  // (a tree of a wood belongs to the tile its square of the grid lies in, and may stand just over the line)
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const t of drawnTrees(tx + i, tz + j)) keys.add(lotKey(t[0], t[1]));
  for (const [x, z, reach, top] of drawn) {
    const key = lotKey(x, z);
    sim.near(null, x, z, 0.5, found, true);
    const crown = found.find(s => s.soft === CROWN && s.own.tree === key && Math.hypot(s.x - x, s.z - z) < 0.01);
    if (!crown) { bad.notSolid++; continue; }
    if (Math.abs(crown.r - reach) > TREE_TOLERANCE_M || Math.abs(crown.y1 - top) > TREE_TOLERANCE_M) bad.wrongSize++;
  }
  // the simulation's trees of the tile: every crown whose stem stands in it
  sim.near(null, x0 + TILE_M / 2, z0 + TILE_M / 2, TILE_M, found, true);
  for (const s of found) {
    if (s.soft !== CROWN || s.x < x0 || s.x >= x0 + TILE_M || s.z < z0 || s.z >= z0 + TILE_M) continue;
    if (!keys.has(s.own.tree)) bad.notDrawn++;
  }
  return { trees: drawn.length, bad };
}

const kherson = TOWNS.find(t => t.name === 'Kherson'), mykolaiv = TOWNS.find(t => t.name === 'Mykolaiv');
const treePlaces = () => ({
  'a belt in the fields': findTile(mykolaiv.x, mykolaiv.z - 14000, 20, (tx, tz) => { const n = count(tx, tz); return n.single > 40 && n.wood === 0 && !sim.town.occupied((tx + 0.5) * TILE_M, (tz + 0.5) * TILE_M, 200); }),
  'a city street': findTile(kherson.x, kherson.z, 6, (tx, tz) => count(tx, tz).single > 30),
  'a village': findTile(mykolaiv.x + 16000, mykolaiv.z - 9000, 30, (tx, tz) => { planter.buildings(tx * TILE_M, tz * TILE_M, (tx + 1) * TILE_M, (tz + 1) * TILE_M, batch); return batch.n > 20 && count(tx, tz).single > 20; }),
  'a wood\'s edge': findTile(kherson.x + 6000, kherson.z + 9000, 40, (tx, tz) => { const n = count(tx, tz); return n.wood > 60 && n.wood < 500 && n.single > 20; }),
  'deep in a wood': findTile(kherson.x + 6000, kherson.z + 9000, 60, (tx, tz) => count(tx, tz).wood > 500),
});

test('trees: a belt, a village, a city street, a wood\'s edge and deep wood have the same trees in the picture and in the simulation', () => {
  for (const [name, tile] of Object.entries(treePlaces())) {
    assert.ok(tile, `found ${name} to look at`);
    let trees = 0;
    const bad = { notSolid: 0, notDrawn: 0, wrongSize: 0 };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const got = treesAgree(tile[0] + i, tile[1] + j);
      trees += got.trees;
      for (const k of Object.keys(bad)) bad[k] += got.bad[k];
    }
    assert.ok(trees > 20, `${name}: there are trees to look at (${trees})`);
    assert.deepEqual(bad, { notSolid: 0, notDrawn: 0, wrongSize: 0 }, `${name}: of ${trees} trees`);
  }
});

test('the light scenery: the trees a wood spares from far away and the rest are, together, every tree; only trees among trees are spared', () => {
  const list = () => { const out = []; for (let i = 0; i < batch.n; i++) out.push(batch.x[i].toFixed(2) + ' ' + batch.z[i].toFixed(2) + ' ' + batch.kind[i] + ' ' + batch.h[i].toFixed(2)); return out; };
  for (const [name, tile] of Object.entries(treePlaces())) {
    planter.nearTrees(tile[0], tile[1], batch);
    const all = list().sort();
    const at = [];
    for (let i = 0; i < batch.n; i++) at.push([batch.x[i], batch.z[i]]);
    planter.nearTrees(tile[0], tile[1], batch, true);
    const kept = list();
    // the spare ones are asked for by any box of ground: here the tile as four, as the scenery cuts it
    const spare = [], half = TILE_M / 2;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const x0 = tile[0] * TILE_M + i * half, z0 = tile[1] * TILE_M + j * half;
      planter.spareTrees(x0, z0, x0 + half, z0 + half, batch);
      for (let k = 0; k < batch.n; k++) {
        // one that is spared stands among trees: a few of the others are within two squares of the wood's grid
        let round = 0;
        for (const [x, z] of at) if (Math.hypot(x - batch.x[k], z - batch.z[k]) < 2.6 * WOOD_STEP_M) round++;
        const inside = Math.min(batch.x[k] - tile[0] * TILE_M, (tile[0] + 1) * TILE_M - batch.x[k], batch.z[k] - tile[1] * TILE_M, (tile[1] + 1) * TILE_M - batch.z[k]) > 2.6 * WOOD_STEP_M;
        if (inside) assert.ok(round - 1 >= 3, `${name}: a spared tree with ${round - 1} trees round it`);
      }
      spare.push(...list());
    }
    assert.deepEqual(kept.concat(spare).sort(), all, `${name}: kept and spare are all the trees, each once`);
    if (name === 'deep in a wood') {
      // far away a wood is drawn with well under the trees it has, and is a wood still
      assert.ok(spare.length > all.length * 0.4 && kept.length > all.length * 0.25, `${name}: ${kept.length} kept, ${spare.length} spare`);
    }
    if (name === 'a belt in the fields') assert.equal(spare.length, 0, `${name}: nothing is spared outside a wood`);
  }
  // a felled tree is not drawn, spare or not
  const tile = treePlaces()['deep in a wood'];
  planter.spareTrees(tile[0] * TILE_M, tile[1] * TILE_M, (tile[0] + 0.5) * TILE_M, (tile[1] + 0.5) * TILE_M, batch);
  const before = batch.n, x = batch.x[0], z = batch.z[0];
  planter.setFelled([lotKey(x, z)]);
  planter.spareTrees(tile[0] * TILE_M, tile[1] * TILE_M, (tile[0] + 0.5) * TILE_M, (tile[1] + 0.5) * TILE_M, batch);
  planter.setFelled([]);
  assert.equal(batch.n, before - 1);
});

test('leaves: what the simulation has over a point is a drawn crown over that point, and no higher; where none is drawn there is none', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let under = 0;
  for (const [name, tile] of Object.entries(treePlaces())) {
    let points = 0, leaves = 0, inAir = 0, tooHigh = 0, missed = 0;
    for (let n = 0; n < 1500; n++) {
      const x = (tile[0] + random()) * TILE_M, z = (tile[1] + random()) * TILE_M;
      const top = sim.leavesTopAt(null, x, z);
      // the tallest drawn crown over the point, on the tile and the eight round it
      let drawn = -Infinity;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        for (const t of drawnTrees(Math.floor(x / TILE_M) + i, Math.floor(z / TILE_M) + j)) if (Math.hypot(t[0] - x, t[1] - z) <= t[2] && t[3] > drawn) drawn = t[3];
      }
      points++;
      if (top === 0) { if (drawn > -Infinity) missed++; continue; }
      leaves++;
      if (drawn === -Infinity) inAir++;
      else if (map.heightAt(x, z) + top > drawn + TREE_TOLERANCE_M) tooHigh++;
    }
    under += leaves;
    // (a wood of birches and spruces is narrow crowns with air between them)
    assert.ok(!/wood/.test(name) || leaves > 40, `${name}: there are leaves to look at (${leaves} of ${points} points)`);
    assert.deepEqual({ inAir, tooHigh, missed }, { inAir: 0, tooHigh: 0, missed: 0 }, `${name}: of ${leaves} points under leaves`);
  }
  // (the six kinds' crowns are narrower than the old shapes' were: fewer of the points fall under one)
  assert.ok(under > 250, `(${under} points under leaves in all)`);
});

test('roads and railways are lanes: along the middle line no tree reaches the helicopter, low or high', () => {
  const state = quietSim();
  const heli = state.heli, roads = map.roads;
  heli.landed = false;
  let km = 0, rails = 0, inTrees = 0, closest = Infinity;
  const found = [], hits = {};
  // every 9th piece of line, a point every 10 m, the helicopter along the line and nose down as it flies at speed
  for (let p = 0; p < roads.count; p += 9) {
    const dx = roads.x1[p] - roads.x0[p], dz = roads.z1[p] - roads.z0[p], length = Math.hypot(dx, dz);
    heli.yaw = (Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2);
    heli.pitch = -0.1; heli.roll = 0; heli.vs = 0; heli.speed = 25;
    // (the tail swings out of the lane where a line bends sharply: a helicopter's length from each end is left out)
    for (let d = 15; d < length - 15; d += 10) {
      heli.x = roads.x0[p] + dx * d / length; heli.z = roads.z0[p] + dz * d / length;
      if (Math.abs(heli.x) > HALF_W_M - 40 || Math.abs(heli.z) > HALF_H_M - 40) continue;
      km += 0.01;
      rails += roads.rail[p] * 0.01;
      sim.near(null, heli.x, heli.z, LANE_HALF_M + 12, found, true);
      for (const s of found) if (s.soft === CROWN) closest = Math.min(closest, Math.hypot(s.x - heli.x, s.z - heli.z) - s.r);
      for (const agl of [6, 10, 16, 24]) {
        heli.agl = agl;
        heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M + agl;
        const met = heliContact(state, map);
        if (met.what && met.solid && met.solid.own && met.solid.own.tree) { inTrees++; hits[met.cause] = (hits[met.cause] || 0) + 1; }
      }
    }
  }
  assert.ok(km > 60 && rails > 15, `there are roads and railways to fly along (${km.toFixed(0)} km, ${rails.toFixed(0)} of them railway)`);
  assert.equal(inTrees, 0, `${inTrees} points of ${km.toFixed(0)} km are in the trees: ${JSON.stringify(hits)}`);
  assert.ok(closest >= LANE_HALF_M - 0.1, `no leaf within ${LANE_HALF_M} m of a middle line (the nearest: ${closest.toFixed(1)} m)`);
  assert.ok(LANE_HALF_M >= HELI.ROTOR_RADIUS_M + 1, 'and the lane is wider than the rotor');
});

test('bases, landmarks and bridges: what the scenery draws of each stands in the solids the simulation answers with', () => {
  const found = [];
  // the picture's own layouts (the planter's world), drawn by the engine as the scenery draws them
  const drawnSites = planter.world.sites;
  const layouts = [...drawnSites.bases, ...drawnSites.assets, ...drawnSites.ruins, ...drawnSites.crossings].filter(Boolean);
  assert.equal(drawnSites.bases.length, BASES.length);
  assert.equal(drawnSites.assets.filter(Boolean).length, ASSETS.length);
  let parts = 0;
  for (const layout of layouts) {
    const { p, index } = cornersOf(siteShape(layout, [], false).build());
    const place = (x, y, z) => [x + layout.x, y + layout.y, z + layout.z];
    const floor = layout.kind === 'bridge' ? () => layout.y + NOT_SOLID_BELOW_M : (x, z) => map.heightAt(x, z) + NOT_SOLID_BELOW_M;
    // what the simulation's world answers with wherever the picture has a part of the site
    const there = new Set();
    for (const part of layout.solids) {
      sim.near(null, part.x, part.z, 1, found);
      for (const s of found) there.add(s);
    }
    const solids = [...there];
    parts += solids.length;
    const name = `${layout.kind} at ${Math.round(layout.x)}, ${Math.round(layout.z)}`;
    const out = cornersOutside(p, solids, HULL_TOLERANCE_M, floor, place);
    assert.equal(out.length, 0, `${name}: drawn corners outside the simulation's solids: ${brief(out)}`);
    // and the other way: nothing of the site's that the simulation has stands where nothing is drawn
    const own = solids.filter(s => layout.solids.includes(s));
    assert.equal(own.length, layout.solids.length, `${name}: every part of it is in the simulation's world`);
    const air = topsInAir(p, index, own, s => (s.open ? OPEN_TOLERANCE_M : HULL_TOLERANCE_M), floor, place);
    assert.equal(air.length, 0, `${name}: the simulation's solids with nothing drawn there: ${brief(air)}`);
  }
  assert.ok(layouts.length > 60 && parts > 2000, `(${layouts.length} sites, ${parts} solids)`);
});

test('the world keeps what was asked about last: with no more room the longest unasked pieces go, a few at a time, and come back the same', () => {
  const town = TOWNS.find(t => t.name === 'Odesa');
  const out = [];
  const shape = list => list.map(s => [s.what, s.x.toFixed(2), s.z.toFixed(2), s.y0.toFixed(2), s.y1.toFixed(2), s.soft].join(' ')).sort();
  const first = shape(sim.near(null, town.x, town.z, 150, out, true));
  assert.ok(first.length > 20, 'there is a town to ask about');
  // far more ground than is kept, asked about a piece at a time, coming back to the first place at the end
  const limits = sim.kept();
  let least = Infinity, asked = 0;
  for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) {
    sim.near(null, town.x + i * TILE_M, town.z + j * TILE_M, 30, out, true);
    asked++;
    const now = sim.kept();
    // (room is made before a question, and one question may need a few pieces)
    assert.ok(now.chunks <= limits.mostChunks + 9 && now.tiles <= limits.mostTiles + 9, 'never more than there is room for');
    if (asked > limits.mostChunks) least = Math.min(least, now.chunks / limits.mostChunks, now.tiles / limits.mostTiles);
  }
  assert.ok(asked > limits.mostChunks * 1.3, `more was asked about than is kept (${asked})`);
  assert.ok(least > 0.8, `the caches were never emptied: at their lowest ${(least * 100).toFixed(0)}% full`);
  // the place asked about just now is still there: asking again works nothing out
  const before = sim.kept();
  sim.near(null, town.x + 9 * TILE_M, town.z + 9 * TILE_M, 30, out, true);
  assert.deepEqual(sim.kept(), before);
  // and the first place, long gone, comes back as it was
  assert.deepEqual(shape(sim.near(null, town.x, town.z, 150, out, true)), first);
});

test('before the first step of a sortie the ground round the start and along the first of the way out is worked out', () => {
  for (const mission of MISSIONS) {
    const state = createSim(map, mission.id, { seed: 2 });
    const heli = state.heli;
    assert.equal(sim.prepare(heli.x, heli.z, heli.x, heli.z), 0, `${mission.id}: nothing is left to work out round the pad`);
    // a kilometre round the pad no question finds new ground
    const ready = sim.kept();
    for (let k = 0; k < 8; k++) sim.near(state, heli.x + Math.sin(k) * 700, heli.z + Math.cos(k) * 700, 60, [], true);
    assert.deepEqual(sim.kept(), ready, `${mission.id}: the ground within 700 m of the pad was ready`);
  }
});

test('a burnt-out block is burnt out on the far skyline too: as low as the simulation has left it, and dark', () => {
  const town = TOWNS.find(t => t.name === 'Odesa');
  const size = TILE_M * 2, x0 = Math.floor(town.x / size) * size, z0 = Math.floor(town.z / size) * size;
  const boxes = () => {
    planter.skyline(x0, z0, x0 + size, z0 + size, batch);
    const list = [];
    for (let i = 0; i < batch.n; i++) list.push({ x: batch.x[i], z: batch.z[i], h: batch.h[i], r: batch.r[i] });
    return list;
  };
  const whole = boxes();
  assert.ok(whole.length > 5, 'the quarter has a skyline');
  // the tallest box that stands on a lot of the simulation's
  const out = [];
  const tall = whole.slice().sort((a, b) => b.h - a.h).find(box => sim.near(null, box.x, box.z, 2, out).some(s => s.own && s.own.lot));
  assert.ok(tall, 'found a tall building on the skyline');
  // (houses stand wall to wall: of the lots within reach, the one that is as tall as the box)
  const lot = out.filter(s => s.own && s.own.lot).reduce((a, b) => (a.y1 > b.y1 ? a : b)).own;
  const standing = Math.max(...sim.lotSolids(null, lot.x, lot.z, []).map(s => s.y1));
  planter.setRuins([lot.lot]);
  const after = boxes();
  planter.setRuins([]);
  assert.equal(after.length, whole.length);
  let changed = 0;
  for (let i = 0; i < whole.length; i++) {
    if (after[i].h === whole[i].h && after[i].r === whole[i].r) continue;
    changed++;
    assert.ok(Math.hypot(after[i].x - lot.x, after[i].z - lot.z) < 100, 'only the burnt lot changed');
    assert.ok(after[i].h < whole[i].h * 0.7 && after[i].r < whole[i].r * 0.5, 'its box is lower and darker');
  }
  assert.ok(changed >= 1, 'the burnt block changed on the skyline');
  // and it is about as high as what the simulation has left standing there
  const state = { ruins: { mark: 1, list: [{ lot: lot.lot, x: lot.x, y: lot.y, z: lot.z, h: 5, t: 0 }] }, felled: { mark: 0, list: [] }, assets: [] };
  const left = Math.max(...sim.lotSolids(state, lot.x, lot.z, []).map(s => s.y1));
  assert.ok(left < standing, 'the simulation has it lower too');
  const box = after.find((one, i) => one.h !== whole[i].h && Math.hypot(one.x - tall.x, one.z - tall.z) < 1);
  assert.ok(box && Math.abs(lot.y + box.h - left) < 8, `the box stands ${(lot.y + (box ? box.h : 0) - left).toFixed(1)} m off what is left`);
});

test('the ground of a sortie can be made ready a piece at a time while the briefing is read: starting then waits for nothing, and nothing is changed by it', () => {
  // a world of its own, so that nothing is ready yet
  const fresh = createWorld(map);
  const state = createSim(map, 'odesa-night', { seed: 4, ready: false });
  const heli = state.heli, port = state.assets.find(asset => asset.id === 'odesa-port');
  let calls = 0, pieces = 0;
  for (; calls < 2000; calls++) {
    const made = fresh.prepare(heli.x, heli.z, port.x, port.z, 2);
    assert.ok(made <= 2, 'never more in a call than was asked for');
    pieces += made;
    if (made < 2) break;
  }
  assert.ok(pieces > 10 && calls >= pieces / 2 - 1, `it took its time over it (${pieces} pieces in ${calls + 1} calls)`);
  assert.equal(fresh.prepare(heli.x, heli.z, port.x, port.z), 0, 'and then all of it was ready');
  // the game's way of doing it, a piece a call, for every mission: afterwards a sortie that starts has its ground
  for (const mission of MISSIONS) {
    let guard = 0;
    while (readySortie(map, mission.id, 1) > 0) assert.ok(++guard < 2000, mission.id);
    const started = createSim(map, mission.id, { seed: 9, ready: false });
    const before = sim.kept();
    for (let k = 0; k < 8; k++) sim.near(started, started.heli.x + Math.sin(k) * 700, started.heli.z + Math.cos(k) * 700, 60, [], true);
    assert.deepEqual(sim.kept(), before, `${mission.id}: the ground within 700 m of the pad was ready`);
    // and a sortie is the same sortie whichever way its ground was made ready
    assert.deepEqual(JSON.parse(JSON.stringify(started)), JSON.parse(JSON.stringify(createSim(map, mission.id, { seed: 9 }))), mission.id);
  }
});


test('without the towns\' file the land is still there to draw, with no buildings on it', () => {
  const bare = createPlanter({ ...map, towns: null, streets: null }), { x, z } = TOWNS[0];
  for (const what of ['models', 'buildings', 'bodies', 'skyline']) assert.equal(bare[what](x, z, x + TILE_M, z + TILE_M, batch).n, 0, what);
});
