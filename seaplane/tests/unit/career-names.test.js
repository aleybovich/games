// Work mode W1: cabin names from cabin ids (js/features/career/names-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOMESTEAD_ROOTS, HOMESTEAD_SUFFIXES, NAME_CYCLE, NATURE_ROOTS, ROOTS, UNIQUE_NAME_RADIUS_CHUNKS, UNIQUE_ROOT_RADIUS_CHUNKS,
  WATER_SUFFIXES,
} from '../../js/features/career/config.js';
import { cabinName, nameForChunk, parseCabinId, rootIndex, suffixTurn } from '../../js/features/career/names-model.js';
import { loadTerrain } from './helpers/load-terrain.js';

const CHUNK_M = 1000;

test('ids parse into chunk coordinates; anything else is refused', () => {
  assert.deepEqual(parseCabinId('1,-1'), { cx: 1, cz: -1 });
  assert.deepEqual(parseCabinId('-12,40'), { cx: -12, cz: 40 });
  for (const bad of ['1', '1,2,3', 'a,b', '1.5,2', '', null, undefined, 7, {}]) {
    assert.equal(parseCabinId(bad), null, String(bad));
  }
});

test('a name is a root and a suffix of the matching kind, the same every time', () => {
  for (let cx = -30; cx <= 30; cx += 3) {
    for (let cz = -30; cz <= 30; cz += 4) {
      const name = nameForChunk(cx, cz);
      assert.equal(nameForChunk(cx, cz), name, 'deterministic');
      const [root, suffix, extra] = name.split(' ');
      assert.equal(extra, undefined, name);
      const suffixes = HOMESTEAD_ROOTS.includes(root) ? HOMESTEAD_SUFFIXES : WATER_SUFFIXES;
      assert.ok(ROOTS.includes(root), name);
      assert.ok(suffixes.includes(suffix), name);
    }
  }
});

test('records, ids and plain chunk coordinates name the same cabin', () => {
  const name = nameForChunk(1, -1);
  assert.equal(cabinName('1,-1'), name);
  assert.equal(cabinName({ id: '1,-1', cx: 1, cz: -1, x: 1400, z: -400 }), name);
  assert.equal(cabinName('nonsense'), '');
  assert.equal(cabinName(null), '');
  assert.equal(cabinName({ cx: 1.5, cz: 0 }), '');
});

test('every root is used, both kinds of name occur, and the roots are all different', () => {
  assert.equal(new Set(ROOTS).size, ROOTS.length, 'no root twice');
  assert.equal(ROOTS.length, NATURE_ROOTS.length + HOMESTEAD_ROOTS.length);
  const used = new Set();
  const suffixes = new Set();
  for (let cx = 0; cx < 9; cx++) {
    for (let cz = 0; cz < 9; cz++) {
      used.add(rootIndex(cx, cz));
      suffixes.add(nameForChunk(cx, cz).split(' ')[1]);
    }
  }
  assert.equal(used.size, ROOTS.length, 'a block of 9 x 9 chunks uses every root');
  assert.ok(suffixes.size >= 8, `suffixes vary: ${[...suffixes]}`);
  assert.ok(rootIndex(-1, -1) >= 0 && rootIndex(-100, 3) < ROOTS.length, 'negative chunks wrap');
});

/** Calls check(cx, cz, ox, oz) for every chunk near home and every other chunk within radius of it. */
function eachPairWithin(radius, check) {
  for (let cx = -12; cx <= 12; cx++) {
    for (let cz = -12; cz <= 12; cz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if ((dx === 0 && dz === 0) || dx * dx + dz * dz > radius * radius) continue;
          check(cx, cz, cx + dx, cz + dz);
        }
      }
    }
  }
}

test('two chunks within the unique root radius never share a root', () => {
  eachPairWithin(UNIQUE_ROOT_RADIUS_CHUNKS, (cx, cz, ox, oz) => {
    if (rootIndex(cx, cz) === rootIndex(ox, oz)) assert.fail(`(${cx},${cz}) and (${ox},${oz}) share a root`);
  });
});

test('two chunks within the unique name radius never share a name', () => {
  assert.ok(HOMESTEAD_SUFFIXES.length >= NAME_CYCLE && WATER_SUFFIXES.length >= NAME_CYCLE, 'a turn of suffixes never repeats');
  eachPairWithin(UNIQUE_NAME_RADIUS_CHUNKS, (cx, cz, ox, oz) => {
    if (nameForChunk(cx, cz) === nameForChunk(ox, oz)) assert.fail(`(${cx},${cz}) and (${ox},${oz}): ${nameForChunk(cx, cz)}`);
  });
  const turns = new Set();
  for (let cz = 0; cz < 40; cz++) turns.add(suffixTurn(0, cz));
  assert.equal(turns.size, NAME_CYCLE, 'every turn occurs');
});

test('the real coast: cabins near home have different names, none closer than 17 km share one', () => {
  const { terrainHeight, createCabinSiteSearch } = loadTerrain();
  const search = createCabinSiteSearch(terrainHeight);
  const cabins = [];
  for (let cx = -8; cx <= 8; cx++) {
    for (let cz = -8; cz <= 8; cz++) {
      const cabin = search.findSite(cx, cz, CHUNK_M);
      if (cabin) cabins.push(cabin);
    }
  }
  assert.ok(cabins.length >= 15, `cabins found: ${cabins.length}`);
  for (let i = 0; i < cabins.length; i++) {
    for (let j = i + 1; j < cabins.length; j++) {
      if (cabinName(cabins[i]) !== cabinName(cabins[j])) continue;
      const apart = Math.hypot(cabins[i].x - cabins[j].x, cabins[i].z - cabins[j].z);
      assert.ok(apart > 17000, `${cabinName(cabins[i])} twice, ${Math.round(apart)} m apart`);
    }
  }
});
