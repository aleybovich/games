// Tests of the town model: which kind of block a place gets, and what stands in a block and where.
import test from 'node:test';
import assert from 'node:assert/strict';
import { xToLon, zToLat } from '../../js/model/geo.js';
import { readFileSync } from 'node:fs';
import { COVER, createMapData } from '../../js/model/mapdata.js';
import { loadPictures } from './map-pictures.mjs';
import {
  QUARTER_M, BLOCK_M, STREET_M, gridU, gridV, worldX, worldZ, blockOf, createStreets,
} from '../../js/model/streets.js';
import { ROAD_VERGE_M, RAIL_VERGE_M, createRoads } from '../../js/model/roads.js';
import { KIND, KIND_COUNT, ZONE, SPEC, storeysOf, createTown } from '../../js/model/town.js';

const USABLE_M = BLOCK_M / 2 - STREET_M / 2;
const HOUSES = [KIND.gable, KIND.hip, KIND.wing, KIND.cottage];
const VILLAGE_KINDS = [...HOUSES, KIND.church, KIND.shop, KIND.culture, KIND.waterTower, KIND.market];
const line = (x0, z0, x1, z1) => [[xToLon(x0), zToLat(z0)], [xToLon(x1), zToLat(z1)]];

/** A flat land where `built(x, z)` gives the built share and `water(x, z)` says where it is wet. */
function fakeMap(built, water = () => false) {
  return {
    coverAt: (cover, x, z) => (cover === COVER.built ? built(x, z) : cover === COVER.water ? (water(x, z) ? 1 : 0) : 0),
    heightAt: () => 12,
  };
}
const within = (cx, cz, radius) => (x, z) => (Math.hypot(x - cx, z - cz) < radius ? 1 : 0);

/** A town model on a fake land, and all of it that stands in the square of `halfM` round (cx, cz). */
function build({ built, water, towns = [], lines = null, roads = null, assets = [], landmarks = [], keptOut = null }, cx, cz, halfM) {
  const map = fakeMap(built, water);
  if (roads) map.roads = roads;
  const streets = createStreets(lines, towns);
  const ground = keptOut && {
    built: (x, z) => map.coverAt(COVER.built, x, z), wet: (x, z) => map.coverAt(COVER.water, x, z), forest: () => 0, keptOut,
    roadClear: () => true,
  };
  const town = createTown({ map, streets, towns, assets, landmarks, ground });
  return { map, streets, town, list: collect(town, cx, cz, halfM) };
}
/** Every building in the square, tile by tile (tiles of half a quarter, as the engine asks for them). */
function collect(town, cx, cz, halfM) {
  const list = [];
  const tile = QUARTER_M / 2;
  const i0 = Math.floor((cx - halfM) / tile), i1 = Math.floor((cx + halfM) / tile);
  const j0 = Math.floor((cz - halfM) / tile), j1 = Math.floor((cz + halfM) / tile);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      town.buildingsIn(i * tile, j * tile, (i + 1) * tile, (j + 1) * tile, (rec, k) => list.push({
        kind: rec.kind[k], sink: rec.sink[k], x: rec.x_[k], z: rec.z_[k], y: rec.y[k], yaw: rec.yaw[k], long: rec.long[k],
        turn: rec.turn, bu: rec.bu, bv: rec.bv, zone: rec.zone, lu: rec.lu[k], lv: rec.lv[k], hu: rec.hu[k], hv: rec.hv[k], q: rec.q[k],
      }));
    }
  }
  return list;
}
const count = (list, ...kinds) => list.filter(b => kinds.includes(b.kind)).length;
const VILLAGE = { name: 'Testivka', x: 20500, z: -30300, size: 1 };
const CITY = { name: 'Testopil', x: -40200, z: 10400, size: 3 };
const village = extra => build({ built: within(VILLAGE.x, VILLAGE.z, 700), towns: [VILLAGE], ...extra }, VILLAGE.x, VILLAGE.z, 1000);
/** A city: solidly built for 1.6 km round its middle, thinly out to 4 km. */
const cityLand = (x, z) => { const d = Math.hypot(x - CITY.x, z - CITY.z); return d < 1600 ? 1 : d < 4000 ? 0.45 : 0; };
const city = extra => build({ built: cityLand, towns: [CITY], ...extra }, CITY.x, CITY.z, 2400);

test('every kind has a size, storeys and a name', () => {
  assert.equal(SPEC.length, KIND_COUNT);
  assert.equal(Object.keys(KIND).length, KIND_COUNT);
  for (const [name, kind] of Object.entries(KIND)) {
    assert.equal(SPEC[kind].name, name);
    assert.ok(SPEC[kind].halfX > 0 && SPEC[kind].halfZ > 0 && SPEC[kind].storeys >= 1 && SPEC[kind].storeyM > 2);
    assert.ok(SPEC[kind].halfX <= USABLE_M && SPEC[kind].halfZ <= USABLE_M, `${name} fits in a block`);
  }
  assert.equal(storeysOf(KIND.slab, 2), 7);
});

test('open land holds no buildings', () => {
  const { list, town } = build({ built: () => 0 }, 0, 0, 1500);
  assert.equal(list.length, 0);
  assert.equal(town.zoneAt(300, 300), ZONE.none);
});

test('a village is houses on lots, with a church, a house of culture and a water tower, and no flats', () => {
  const { list } = village();
  assert.ok(count(list, ...HOUSES) > 60, `${count(list, ...HOUSES)} houses`);
  for (const b of list) assert.ok(VILLAGE_KINDS.includes(b.kind), `a ${SPEC[b.kind].name} in a village`);
  assert.equal(count(list, KIND.church), 1);
  assert.equal(count(list, KIND.culture), 1);
  assert.ok(count(list, KIND.waterTower) >= 1);
  for (const b of list) assert.equal(b.zone, ZONE.village);
});

test('a village house stands on a lot whose fence is on the street, its front toward that street', () => {
  const { list } = village();
  for (const b of list.filter(b => HOUSES.includes(b.kind))) {
    // q 0 looks toward -v and its lot reaches the block's -v edge; q 2 the other way
    assert.ok(b.q === 0 || b.q === 2);
    const edge = b.q === 0 ? b.lv - b.hv : b.lv + b.hv;
    assert.ok(Math.abs(Math.abs(edge) - USABLE_M) < 0.01 && Math.sign(edge) === (b.q === 0 ? -1 : 1), `lot edge at ${edge}`);
  }
});

test('nothing in a block overlaps anything else in it, or reaches into the street', () => {
  for (const { list } of [village(), city()]) {
    const blocks = new Map();
    for (const b of list) {
      const key = `${b.turn}/${b.bu}/${b.bv}`;
      if (!blocks.has(key)) blocks.set(key, []);
      blocks.get(key).push(b);
    }
    for (const inBlock of blocks.values()) {
      inBlock.forEach((a, i) => {
        assert.ok(Math.abs(a.lu) + a.hu <= USABLE_M + 0.02 && Math.abs(a.lv) + a.hv <= USABLE_M + 0.02, `${SPEC[a.kind].name} inside its block`);
        for (const b of inBlock.slice(i + 1)) {
          const apart = Math.abs(a.lu - b.lu) >= a.hu + b.hu - 0.06 || Math.abs(a.lv - b.lv) >= a.hv + b.hv - 0.06;
          assert.ok(apart, `${SPEC[a.kind].name} and ${SPEC[b.kind].name} overlap`);
        }
      });
    }
  }
});

test('each building is given once, in the tile its middle lies in, and where its block says', () => {
  const { list } = city();
  const seen = new Set();
  for (const b of list) {
    const key = `${b.x.toFixed(2)}/${b.z.toFixed(2)}/${b.kind}`;
    assert.ok(!seen.has(key), `twice: ${key}`);
    seen.add(key);
    const u = gridU(b.turn, b.x, b.z), v = gridV(b.turn, b.x, b.z);
    assert.ok(Math.abs(u - ((b.bu + 0.5) * BLOCK_M + b.lu)) < 0.01 && Math.abs(v - ((b.bv + 0.5) * BLOCK_M + b.lv)) < 0.01);
    assert.equal(b.y, 12);
    assert.ok(storeysOf(b.kind, b.sink) >= 1, `${SPEC[b.kind].name} keeps a storey`);
  }
});

test('the same land gives the same town, also after other blocks have used the memory', () => {
  const a = city(), b = city();
  assert.deepEqual(a.list, b.list);
  collect(a.town, CITY.x + 9000, CITY.z, 3000);
  assert.deepEqual(collect(a.town, CITY.x, CITY.z, 2400), a.list);
});

test('a city has an old middle of joined houses, flats and houses farther out, and more than one church', () => {
  const { list, town } = city();
  assert.equal(town.zoneAt(CITY.x + 100, CITY.z + 100), ZONE.centre);
  assert.equal(town.zoneAt(CITY.x + 800, CITY.z), ZONE.old);
  const middle = list.filter(b => Math.hypot(b.x - CITY.x, b.z - CITY.z) < 380);
  assert.ok(count(middle, KIND.oldRow, KIND.oldCorner) > 80, 'old houses in the middle');
  assert.equal(count(middle, ...HOUSES, KIND.khrush, KIND.slab, KIND.garages, KIND.works), 0);
  const ring = list.filter(b => { const d = Math.hypot(b.x - CITY.x, b.z - CITY.z); return d > 1250 && d < 1500; });
  assert.equal(count(ring, KIND.oldRow, KIND.oldCorner), 0);
  assert.ok(count(ring, KIND.khrush, KIND.slab, KIND.tower) > 20, 'flats outside the old town');
  const edge = list.filter(b => Math.hypot(b.x - CITY.x, b.z - CITY.z) > 1900);
  assert.ok(count(edge, ...HOUSES) > 100, 'houses where the city thins out');
  assert.equal(count(edge, KIND.slab, KIND.tower, KIND.oldRow), 0);
  assert.ok(count(list, KIND.church) >= 2);
  assert.ok(count(list, KIND.school) >= 1);
  // tall flats only where the model says flats (or, a few, in the very middle)
  for (const b of list.filter(b => b.kind === KIND.slab || b.kind === KIND.khrush)) assert.ok(b.zone === ZONE.flats5 || b.zone === ZONE.flats9);
  for (const b of list.filter(b => b.kind === KIND.tower)) assert.ok(b.zone === ZONE.flats9 || b.zone === ZONE.centre);
});

test('industry stands along the railway, and nothing stands on the track or on a main road', () => {
  const lines = { roads: [line(CITY.x - 5000, CITY.z + 1500, CITY.x + 5000, CITY.z + 1500)], rails: [line(CITY.x + 1500, CITY.z - 5000, CITY.x + 1500, CITY.z + 5000)] };
  const { list, town, streets } = city({ lines });
  assert.equal(town.zoneAt(CITY.x + 1560, CITY.z - 700), ZONE.industry);
  const byRail = list.filter(b => Math.abs(b.x - (CITY.x + 1500)) < 120);
  assert.ok(count(byRail, KIND.works, KIND.warehouse, KIND.elevator, KIND.garages) > 6, 'works by the rail');
  assert.equal(count(byRail, ...HOUSES, KIND.oldRow, KIND.slab, KIND.church, KIND.school), 0);
  for (const b of list) {
    const across = Math.min(b.hu, b.hv);
    assert.ok(streets.roadDistance(b.x, b.z, 400) >= across + ROAD_VERGE_M - 0.5, `${SPEC[b.kind].name} on the road`);
    assert.ok(streets.railDistance(b.x, b.z, 400) >= across + RAIL_VERGE_M - 0.5, `${SPEC[b.kind].name} on the rails`);
  }
});

test('with the roads as the ground paints them, no wall or fence reaches a road\'s verge or a railway\'s', () => {
  // a road with a corner in it: the ground rounds the corner, and it is the rounded road the buildings keep off
  const lines = {
    roads: [[...line(CITY.x - 3000, CITY.z + 700, CITY.x + 400, CITY.z + 700), ...line(CITY.x + 400, CITY.z + 700, CITY.x + 1800, CITY.z - 2500).slice(1)]],
    rails: [line(CITY.x - 900, CITY.z - 3000, CITY.x - 900, CITY.z + 3000)],
  };
  const roads = createRoads(lines);
  const { list } = city({ lines, roads });
  assert.ok(list.length > 1000);
  const probe = {};
  for (const b of list) {
    const spec = SPEC[b.kind], hx = spec.halfX * b.long, hz = spec.halfZ, cos = Math.cos(b.yaw), sin = Math.sin(b.yaw);
    for (let lx = -hx; lx <= hx; lx += hx / 4) {
      for (const lz of [-hz, 0, hz]) {
        roads.near(b.x + lx * cos + lz * sin, b.z - lx * sin + lz * cos, probe);
        assert.ok(probe.road >= ROAD_VERGE_M - 0.5, `${spec.name} ${probe.road.toFixed(1)} m from a road's middle`);
        assert.ok(probe.rail >= RAIL_VERGE_M - 0.5, `${spec.name} ${probe.rail.toFixed(1)} m from a railway's middle`);
      }
    }
  }
});

test('where two grids meet, every building stands wholly on its own grid, and the edge is nearly as built up as elsewhere', () => {
  // a city built solid far beyond the part that keeps one direction: out there the grids change every few quarters
  const map = fakeMap(within(CITY.x, CITY.z, 9000));
  const streets = createStreets(null, [CITY]);
  const town = createTown({ map, streets, towns: [CITY] });
  // the buildings within a block's width of the edge between two quarters (the edge runs south from (x, z0))
  const strip = (x, z0) => {
    const list = [];
    for (const side of [-1, 0]) {
      for (const half of [0, 1]) {
        town.buildingsIn(x + side * QUARTER_M / 2, z0 + half * QUARTER_M / 2, x + (side + 1) * QUARTER_M / 2, z0 + (half + 1) * QUARTER_M / 2, (rec, k) => {
          if (Math.abs(rec.x_[k] - x) < BLOCK_M) list.push({ x: rec.x_[k], z: rec.z_[k], yaw: rec.yaw[k], hx: SPEC[rec.kind[k]].halfX * rec.long[k], hz: SPEC[rec.kind[k]].halfZ, turn: rec.turn });
        });
      }
    }
    return list;
  };
  let edges = 0, plain = 0, onEdges = 0, onPlain = 0;
  for (let qz = -10; qz <= 10; qz++) {
    for (let qx = -10; qx <= 10; qx++) {
      const x = (Math.floor(CITY.x / QUARTER_M) + qx) * QUARTER_M, z0 = (Math.floor(CITY.z / QUARTER_M) + qz) * QUARTER_M;
      const d = Math.hypot(x - CITY.x, z0 + QUARTER_M / 2 - CITY.z);
      if (d < 5600 || d > 8000) continue;
      const list = strip(x, z0);
      if (streets.turnAt(x - 10, z0 + 10) === streets.turnAt(x + 10, z0 + 10)) { plain++; onPlain += list.length; continue; }
      edges++;
      onEdges += list.length;
      for (const b of list) {
        const cos = Math.cos(b.yaw), sin = Math.sin(b.yaw);
        for (let c = 0; c < 4; c++) {
          const lx = c & 1 ? b.hx : -b.hx, lz = c & 2 ? b.hz : -b.hz;
          assert.equal(streets.turnAt(b.x + lx * cos + lz * sin, b.z - lx * sin + lz * cos), b.turn, 'a corner on the other grid');
        }
      }
    }
  }
  assert.ok(edges > 10 && plain > 10, `${edges} edges where the grid turns, ${plain} where it does not`);
  assert.ok(onEdges / edges > 0.8 * onPlain / plain, `${(onEdges / edges).toFixed(1)} buildings by an edge, ${(onPlain / plain).toFixed(1)} elsewhere`);
});

test('a port draws industry round it in a city', () => {
  const port = { kind: 'port', x: CITY.x + 600, z: CITY.z + 1700 };
  const { town } = city({ assets: [port] });
  assert.equal(town.zoneAt(port.x + 200, port.z - 200), ZONE.industry);
  assert.notEqual(town.zoneAt(port.x + 200, port.z - 1200), ZONE.industry);
});

test('nothing stands in water, off the painted town, or where a site keeps the ground', () => {
  const water = (x, z) => x > CITY.x + 900;
  const keptOut = (x, z, margin) => Math.hypot(x - (CITY.x - 600), z - CITY.z) < 250 + margin;
  const { list } = city({ water, keptOut });
  assert.ok(list.length > 500);
  for (const b of list) {
    assert.ok(b.x < CITY.x + 900, `${SPEC[b.kind].name} in the water`);
    assert.ok(Math.hypot(b.x - (CITY.x - 600), b.z - CITY.z) >= 250, `${SPEC[b.kind].name} on the site`);
  }
  const edge = build({ built: within(CITY.x, CITY.z, 600), towns: [CITY] }, CITY.x, CITY.z, 1500);
  for (const b of edge.list) assert.ok(Math.hypot(b.x - CITY.x, b.z - CITY.z) < 600, 'only on ground painted as town');
});

test('a landmark has the block it falls in to itself, and a cathedral stands among old streets', () => {
  // each in the middle of a block that lies in the middle of a quarter, so the whole of it is in one grid
  const grid = createStreets(null, [CITY]);
  const blockMiddle = (x, z) => {
    const qx = (Math.floor(x / QUARTER_M) + 0.5) * QUARTER_M, qz = (Math.floor(z / QUARTER_M) + 0.5) * QUARTER_M;
    const turn = grid.turnAt(qx, qz);
    const u = (blockOf(gridU(turn, qx, qz)) + 0.5) * BLOCK_M, v = (blockOf(gridV(turn, qx, qz)) + 0.5) * BLOCK_M;
    return { x: worldX(turn, u, v), z: worldZ(turn, u, v) };
  };
  const mark = { kind: 'cathedral', ...blockMiddle(CITY.x + 1400, CITY.z + 300) };
  const tower = { kind: 'mast', ...blockMiddle(CITY.x - 1350, CITY.z + 200) };
  const { list, town } = city({ landmarks: [mark, tower] });
  for (const [placed, kind] of [[mark, KIND.cathedral], [tower, KIND.mast]]) {
    const found = list.filter(b => b.kind === kind);
    assert.equal(found.length, 1, SPEC[kind].name);
    assert.ok(Math.hypot(found[0].x - placed.x, found[0].z - placed.z) < BLOCK_M, 'in the block of its place');
    const sharing = list.filter(b => b !== found[0] && b.turn === found[0].turn && b.bu === found[0].bu && b.bv === found[0].bv);
    assert.equal(sharing.length, 0, 'alone in its block');
  }
  // without the cathedral this far out is flats; with it, old houses
  assert.equal(town.zoneAt(mark.x + 150, mark.z + 150), ZONE.old);
  assert.notEqual(city().town.zoneAt(mark.x + 150, mark.z + 150), ZONE.old);
  assert.notEqual(town.zoneAt(tower.x + 150, tower.z + 150), ZONE.old);
});

test('every landmark of the real map names a kind of building', async () => {
  const { LANDMARKS } = await import('../../js/model/places.js');
  assert.ok(LANDMARKS.length >= 6);
  for (const mark of LANDMARKS) assert.ok(KIND[mark.kind] >= 0 && SPEC[KIND[mark.kind]].far, `${mark.name}: ${mark.kind}`);
});

test('on the real map, with its real roads, every landmark stands, alone in its block', async () => {
  const { LANDMARKS, TOWNS, ASSETS } = await import('../../js/model/places.js');
  const lines = JSON.parse(readFileSync(new URL('../../data/lines.json', import.meta.url), 'utf8'));
  const map = createMapData(loadPictures(), lines);
  const streets = createStreets(lines, TOWNS);
  const town = createTown({ map, streets, towns: TOWNS, assets: ASSETS, landmarks: LANDMARKS });
  assert.equal(LANDMARKS.length, 10);
  for (const mark of LANDMARKS) {
    const turn = streets.turnAt(mark.x, mark.z);
    const rec = town.blockAt(turn, blockOf(gridU(turn, mark.x, mark.z)), blockOf(gridV(turn, mark.x, mark.z)));
    assert.equal(rec.n, 1, `${mark.name}: ${rec.n} buildings in its block`);
    assert.equal(rec.kind[0], KIND[mark.kind], `${mark.name} is a ${SPEC[rec.kind[0]].name}`);
    assert.ok(Math.hypot(rec.x_[0] - mark.x, rec.z_[0] - mark.z) < BLOCK_M, `${mark.name} stands where the map says`);
    assert.ok(!map.isWater(rec.x_[0], rec.z_[0]), `${mark.name} stands in water`);
  }
});

test('occupied knows the walls and the roadway, and leaves yards free', () => {
  const { list, town } = village();
  const house = list.find(b => b.kind === KIND.gable);
  const solid = SPEC[KIND.gable].solid;
  // the house is toward the street from the lot's middle: `solid[2]` along the building's own z
  const hx = house.x + solid[2] * Math.sin(house.yaw), hz = house.z + solid[2] * Math.cos(house.yaw);
  assert.equal(town.occupied(hx, hz, 0), true);
  // the far end of its lot is garden
  const gx = house.x + 18 * Math.sin(house.yaw), gz = house.z + 18 * Math.cos(house.yaw);
  assert.equal(town.occupied(gx, gz, 0), false);
  // out through the fence is the street
  const sx = house.x - (SPEC[KIND.gable].halfZ + STREET_M / 2) * Math.sin(house.yaw), sz = house.z - (SPEC[KIND.gable].halfZ + STREET_M / 2) * Math.cos(house.yaw);
  assert.equal(town.occupied(sx, sz, 0), false);
  assert.equal(town.occupied(sx, sz, 0, 3.5), true);
});

test('the far view gets a box for each tall thing and one for each street side of an old block', () => {
  const { town } = city();
  const boxes = [];
  const tile = QUARTER_M;
  for (let j = -3; j <= 2; j++) {
    for (let i = -3; i <= 2; i++) {
      const x0 = Math.floor(CITY.x / tile + i) * tile, z0 = Math.floor(CITY.z / tile + j) * tile;
      town.skylineIn(x0, z0, x0 + tile, z0 + tile, (rec, k, x, z, yaw, halfX, halfZ, top, part) => boxes.push({ kind: k < 0 ? -1 : rec.kind[k], x, z, halfX, halfZ, top, part }));
    }
  }
  const rows = boxes.filter(b => b.kind === -1);
  assert.ok(rows.length > 40, `${rows.length} old-town rows`);
  for (const b of rows) assert.ok(b.top > 5 && b.top < 18 && b.halfX <= USABLE_M + 0.01);
  for (const b of boxes.filter(b => b.kind >= 0)) {
    assert.ok(SPEC[b.kind].far, `${SPEC[b.kind].name} has a far shape`);
    assert.ok(b.top > 5 && b.halfX > 0 && b.halfZ > 0);
  }
  assert.ok(boxes.some(b => b.kind === KIND.slab) && boxes.some(b => b.kind === KIND.church));
  // asking for the far view first does not leave the near view without its houses
  const fresh = city();
  const before = fresh.list.length;
  fresh.town.reset();
  fresh.town.skylineIn(CITY.x + 2000, CITY.z, CITY.x + 2000 + tile, CITY.z + tile, () => {});
  assert.equal(collect(fresh.town, CITY.x, CITY.z, 2400).length, before);
  // a slab built two storeys lower is that much lower far away too
  assert.ok(boxes.filter(b => b.kind === KIND.slab).every(b => b.top <= SPEC[KIND.slab].far[0][4] + 0.01));
});
