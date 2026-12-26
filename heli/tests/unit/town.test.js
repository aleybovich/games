// The kinds of building (model/town.js) and the real towns built of them (model/osm-town.js), on the real map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { place } from '../../js/model/geo.js';
import { createWorld } from '../../js/model/world.js';
import { KIND, KIND_COUNT, SPEC, storeysOf } from '../../js/model/town.js';
import { BODY } from '../../js/model/osm-town.js';
import { LANDMARKS } from '../../js/model/places.js';

const map = await realMap(), world = createWorld(map);
const PLACES = { odesa: place(46.478, 30.733), mykolaiv: place(46.9659, 31.9974), stanislav: place(46.5735, 32.146) };
const TILE = 440, HALF = 880;
/** Every building of the square of two tiles each way round a place, asked for tile by tile as the picture does. */
function collect(of, at) {
  const list = [], cx = Math.floor(at.x / TILE) * TILE, cz = Math.floor(at.z / TILE) * TILE;
  for (let z = cz - HALF; z < cz + HALF; z += TILE) for (let x = cx - HALF; x < cx + HALF; x += TILE) {
    of.town.buildingsIn(x, z, x + TILE, z + TILE, (rec, i) => list.push({ kind: rec.kind[i], x: rec.x_[i], z: rec.z_[i], bx: rec.bx[i], bz: rec.bz[i], yaw: rec.byaw[i], w: rec.w[i], d: rec.d[i], eave: rec.eave[i], rise: rec.rise[i], floors: rec.floors[i] }));
  }
  return list;
}
const lists = Object.fromEntries(Object.entries(PLACES).map(([name, at]) => [name, collect(world, at)]));

test('every kind has a size, storeys and a name', () => {
  assert.equal(SPEC.length, KIND_COUNT);
  assert.equal(Object.keys(KIND).length, KIND_COUNT);
  for (const [name, kind] of Object.entries(KIND)) {
    assert.equal(SPEC[kind].name, name);
    assert.ok(SPEC[kind].halfX > 0 && SPEC[kind].halfZ > 0 && SPEC[kind].storeys >= 1 && SPEC[kind].storeyM > 2);
  }
  assert.equal(storeysOf(KIND.slab, 2), 7);
});

test('a city is old rows and flats, a village is houses, and few buildings are plain bodies', () => {
  const share = (list, ...kinds) => list.filter(b => kinds.includes(b.kind)).length / list.length;
  const homes = [KIND.gable, KIND.hip, KIND.wing, KIND.cottage];
  assert.ok(lists.odesa.length > 1500 && share(lists.odesa, KIND.oldRow, KIND.oldCorner) > 0.4, 'Odesa');
  assert.ok(lists.odesa.some(b => b.kind === KIND.khrush) && lists.odesa.some(b => b.kind === KIND.slab));
  assert.ok(lists.stanislav.length > 250 && share(lists.stanislav, ...homes) > 0.4, 'Stanislav');
  assert.equal(share(lists.stanislav, KIND.slab, KIND.tower), 0, 'no towers in a village');
});

test('each building is given once, whole numbers and all, and the same again by another world', () => {
  for (const [name, list] of Object.entries(lists)) {
    assert.equal(new Set(list.map(b => b.x.toFixed(2) + ',' + b.z.toFixed(2))).size, list.length, `${name}: none twice`);
    for (const b of list) assert.ok(Object.values(b).every(Number.isFinite) && b.w > 1 && b.d > 1 && b.eave > 1 && b.rise >= 0, `${name}: ${JSON.stringify(b)}`);
  }
  const again = createWorld(map);
  collect(again, PLACES.mykolaiv);           // (other ground first)
  assert.deepEqual(collect(again, PLACES.odesa), lists.odesa);
});

test('no building stands in water, and none has its middle on a street', () => {
  for (const [name, list] of Object.entries(lists)) {
    let onStreet = 0;
    for (const b of list) {
      assert.ok(world.ground.wetAt(b.bx, b.bz) < 0.5, `${name}: a building in water at ${b.bx.toFixed(0)}, ${b.bz.toFixed(0)}`);
      if (!map.streets.clear(b.bx, b.bz, 0)) onStreet++;
    }
    assert.ok(onStreet <= list.length * 0.005, `${name}: ${onStreet} of ${list.length} buildings on a street`);
  }
});

test('occupied knows the walls, and leaves the ground beside them free', () => {
  for (const list of Object.values(lists)) for (const b of list.slice(0, 300)) assert.ok(world.town.occupied(b.bx, b.bz, 0), `${b.bx}, ${b.bz}`);
  assert.ok(!world.town.occupied(PLACES.mykolaiv.x + 16000, PLACES.mykolaiv.z - 30000, 0));
});

test('every landmark of the map stands where it should, as its own kind of building', () => {
  assert.ok(LANDMARKS.length >= 6);
  for (const mark of LANDMARKS) {
    assert.ok(KIND[mark.kind] >= 0 && SPEC[KIND[mark.kind]].far, `${mark.name}: ${mark.kind}`);
    const at = mark.x !== undefined ? mark : place(mark.lat, mark.lon);
    let found = false;
    world.town.buildingsIn(at.x - 80, at.z - 80, at.x + 80, at.z + 80, (rec, i) => { found = found || rec.kind[i] === KIND[mark.kind]; });
    assert.ok(found, `${mark.name} stands`);
  }
});

test('the far view has a box for whatever is tall, and all of them when all are asked for', () => {
  const { x, z } = PLACES.odesa, far = new Set(), all = new Set(), standing = [];
  const into = set => (rec, i) => set.add(rec.x_[i].toFixed(1) + ',' + rec.z_[i].toFixed(1));
  world.town.skylineIn(x - 440, z - 440, x + 440, z + 440, into(far));
  world.town.skylineIn(x - 440, z - 440, x + 440, z + 440, into(all), true);
  world.town.buildingsIn(x - 440, z - 440, x + 440, z + 440, (rec, i) => standing.push([rec.x_[i].toFixed(1) + ',' + rec.z_[i].toFixed(1), rec.eave[i], rec.kind[i]]));
  for (const [key, eave, kind] of standing) {
    assert.ok(all.has(key), `${key} (${kind === BODY ? 'body' : SPEC[kind].name}) has a box`);
    if (eave > 14) assert.ok(far.has(key), `${key}, ${eave.toFixed(0)} m high, is on the skyline`);
  }
  assert.ok(far.size > 100 && far.size <= all.size);
});

test('a building that stands over the line between two tiles of the towns\' file is in the far view too', () => {
  const FILE_TILE_M = 880;
  for (const [name, at] of Object.entries(PLACES)) {
    let near = 0, far = 0;
    const x0 = Math.floor(at.x / FILE_TILE_M) * FILE_TILE_M, z0 = Math.floor(at.z / FILE_TILE_M) * FILE_TILE_M;
    for (let col = -2; col < 3; col++) for (let row = -2; row < 3; row++) {
      const x = x0 + col * FILE_TILE_M, z = z0 + row * FILE_TILE_M, box = [x, z, x + FILE_TILE_M, z + FILE_TILE_M];
      world.town.buildingsIn(...box, () => { near++; });
      world.town.skylineIn(...box, (rec, i, bx, bz, yaw, hx, hz, top, part) => { if (part === 0) far++; }, true);
    }
    assert.ok(near > 0);
    assert.equal(far, near, name);
  }
});
