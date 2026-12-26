// Tests of the street grid: its two frames, the direction a quarter takes from roads and towns, and distances.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { xToLon, zToLat, HALF_W_M, HALF_H_M } from '../../js/model/geo.js';
import { TOWNS } from '../../js/model/places.js';
import {
  QUARTER_M, BLOCK_M, STREET_M, ROADWAY_HALF_M, TURN_STEPS, TURN_RAD, TURN_COS_SIN, gridU, gridV, worldX, worldZ, blockOf, streetDistance, createStreets,
} from '../../js/model/streets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
/** A straight line through (x, z) at `degrees` from east, as a lines.json polyline. */
function lineThrough(x, z, degrees, halfM = 6000) {
  const dx = Math.cos(degrees * Math.PI / 180) * halfM, dz = Math.sin(degrees * Math.PI / 180) * halfM;
  return [[xToLon(x - dx), zToLat(z - dz)], [xToLon(x + dx), zToLat(z + dz)]];
}

test('a point goes into a grid and back out unchanged, whichever way the grid is turned', () => {
  for (let turn = 0; turn < TURN_STEPS; turn++) {
    for (const [x, z] of [[0, 0], [1234.5, -987.6], [-50321, 40111], [88000.25, -3.5]]) {
      const u = gridU(turn, x, z), v = gridV(turn, x, z);
      near(worldX(turn, u, v), x, 1e-6);
      near(worldZ(turn, u, v), z, 1e-6);
    }
  }
});

test('a grid that is not turned runs east and south', () => {
  assert.equal(gridU(0, 7, 9), 7);
  assert.equal(gridV(0, 7, 9), 9);
});

test('blocks are counted from the origin and streets run along their edges', () => {
  assert.equal(blockOf(0), 0);
  assert.equal(blockOf(BLOCK_M - 0.01), 0);
  assert.equal(blockOf(BLOCK_M), 1);
  assert.equal(blockOf(-0.01), -1);
  assert.equal(streetDistance(0), 0);
  near(streetDistance(BLOCK_M / 2), BLOCK_M / 2);
  near(streetDistance(BLOCK_M * 3 + 5), 5);
  near(streetDistance(-5), 5);
});

test('a street has a roadway narrower than the gap between its house lines, and a block is wider than both', () => {
  assert.ok(ROADWAY_HALF_M * 2 < STREET_M && STREET_M < BLOCK_M / 4);
});

test('every point of a quarter has the same direction, and it is a whole step', () => {
  const streets = createStreets(null, []);
  for (const [qx, qz] of [[0, 0], [-7, 3], [40, -22], [-100, 60]]) {
    const first = streets.turnAt((qx + 0.5) * QUARTER_M, (qz + 0.5) * QUARTER_M);
    assert.ok(Number.isInteger(first) && first >= 0 && first < TURN_STEPS, `turn ${first}`);
    for (const [fx, fz] of [[0.01, 0.01], [0.99, 0.01], [0.5, 0.99], [0.99, 0.99]]) {
      assert.equal(streets.turnAt((qx + fx) * QUARTER_M, (qz + fz) * QUARTER_M), first);
    }
  }
});

test('the streets by a main road run along it', () => {
  for (const [degrees, turn] of [[0, 0], [30, 2], [90, 0], [-45, 3], [105, 1], [180, 0]]) {
    const streets = createStreets({ roads: [lineThrough(20000, -9000, degrees)], rails: [] }, []);
    assert.equal(streets.turnAt(20000, -9000), turn, `a road at ${degrees} degrees`);
    near(turn * TURN_RAD, ((degrees % 90) + 90) % 90 * Math.PI / 180, 1e-9);
  }
});

test('a village keeps one direction across all its quarters, the one of its road', () => {
  const village = { x: 30100, z: 14900, size: 1 };
  const streets = createStreets({ roads: [lineThrough(village.x + 300, village.z, 60)], rails: [] }, [village]);
  for (let dz = -800; dz <= 800; dz += 400) {
    for (let dx = -800; dx <= 800; dx += 400) assert.equal(streets.turnAt(village.x + dx, village.z + dz), 4);
  }
});

test('a city keeps one direction for kilometres round its middle, whatever villages and roads lie inside', () => {
  const city = { x: 30100, z: -20300, size: 3 }, village = { x: 32300, z: -21900, size: 1 };
  // a road through the village at 30 degrees, another by the city's middle at 45
  const lines = { roads: [lineThrough(village.x, village.z, 30), lineThrough(city.x, city.z, 45)], rails: [] };
  const streets = createStreets(lines, [village, city]);
  const turn = streets.turnAt(city.x, city.z);
  assert.equal(turn, 3);
  for (let z = city.z - 5000; z <= city.z + 5000; z += QUARTER_M / 2) {
    for (let x = city.x - 5000; x <= city.x + 5000; x += QUARTER_M / 2) {
      const qx = (Math.floor(x / QUARTER_M) + 0.5) * QUARTER_M, qz = (Math.floor(z / QUARTER_M) + 0.5) * QUARTER_M;
      if (Math.hypot(qx - city.x, qz - city.z) < 5000) assert.equal(streets.turnAt(x, z), turn);
    }
  }
  // the village alone lines up along its own road
  assert.equal(createStreets(lines, [village]).turnAt(village.x, village.z), 2);
});

test('with no road near, a place still gets a direction, the same each time', () => {
  const a = createStreets(null, []), b = createStreets({ roads: [], rails: [] }, []);
  const seen = new Set();
  for (let q = -60; q <= 60; q += 3) {
    const turn = a.turnAt(q * QUARTER_M + 10, q * 300 + 10);
    assert.equal(b.turnAt(q * QUARTER_M + 10, q * 300 + 10), turn);
    seen.add(turn);
  }
  assert.ok(seen.size >= 4, `the directions vary over the land (${seen.size} kinds)`);
});

test('distance to a road and a railway is measured to the line, and only within reach', () => {
  const streets = createStreets({ roads: [lineThrough(0, 1000, 0)], rails: [lineThrough(5000, 0, 90)] }, []);
  near(streets.roadDistance(200, 1040, 100), 40, 0.5);
  near(streets.roadDistance(-3000, 930, 100), 70, 0.5);
  assert.equal(streets.roadDistance(200, 1200, 100), Infinity);
  near(streets.railDistance(5025, -400, 60), 25, 0.5);
  assert.equal(streets.railDistance(200, 1040, 100), Infinity);
  // past the end of the line the distance is to its end
  near(streets.roadDistance(6100, 1000, 300), 100, 1);
});

test('toStreet is zero on a street line and half a block in the middle of a block', () => {
  const streets = createStreets(null, []);
  // from the middle of a quarter, the nearest street line and the middle of the block are both in that quarter
  const x = QUARTER_M * 4.5, z = QUARTER_M * -2.5;
  const turn = streets.turnAt(x, z);
  const u = Math.round(gridU(turn, x, z) / BLOCK_M) * BLOCK_M, v = (blockOf(gridV(turn, x, z)) + 0.5) * BLOCK_M;
  near(streets.toStreet(worldX(turn, u, v), worldZ(turn, u, v)), 0, 1e-6);
  near(streets.toStreet(worldX(turn, u + BLOCK_M / 2, v), worldZ(turn, u + BLOCK_M / 2, v)), BLOCK_M / 2, 1e-6);
});

test('the bytes for the ground hold the same directions as turnAt, row by row from the north-west', () => {
  const streets = createStreets({ roads: [lineThrough(-40000, 20000, 15, 30000)], rails: [] }, [{ x: 500, z: 500, size: 2 }]);
  const bytes = streets.turnBytes();
  assert.equal(bytes.quarterM, QUARTER_M);
  assert.equal(bytes.data.length, bytes.width * bytes.height);
  for (const [i, j] of [[0, 0], [bytes.width - 1, bytes.height - 1], [bytes.width / 2, bytes.height / 2], [97, 102], [143, 80]]) {
    const x = (i - bytes.width / 2 + 0.5) * QUARTER_M, z = (j - bytes.height / 2 + 0.5) * QUARTER_M;
    assert.equal(bytes.data[j * bytes.width + i], streets.turnAt(x, z), `quarter ${i}, ${j}`);
  }
});

test('the ground\'s shader, doing its sums in 32 bits, finds the model\'s streets all over the real map', () => {
  // terrain.js, where it paints a town: which quarter, that quarter's direction from the picture of bytes, the
  // point in the grid's own axes, the distance to the nearest street's middle line. Every step rounded to 32 bits.
  const lines = JSON.parse(readFileSync(new URL('../../data/lines.json', import.meta.url), 'utf8'));
  const streets = createStreets(lines, TOWNS);
  const bytes = streets.turnBytes();
  const f = Math.fround;
  const table = TURN_COS_SIN.map(([cos, sin]) => [f(Number(cos)), f(Number(sin))]);
  const clampTo = (value, most) => Math.max(0, Math.min(most, value));
  function shaderStreet(x, z) {
    const X = f(x), Z = f(z);
    const i = clampTo(Math.floor(f(X / QUARTER_M)) + bytes.width / 2, bytes.width - 1);
    const j = clampTo(Math.floor(f(Z / QUARTER_M)) + bytes.height / 2, bytes.height - 1);
    const turn = bytes.data[j * bytes.width + i];
    const [cos, sin] = table[turn];
    const u = f(f(X * cos) + f(Z * sin)), v = f(f(X * f(-sin)) + f(Z * cos));
    const off = along => Math.abs(f(along - f(Math.floor(f(f(along / BLOCK_M) + 0.5)) * BLOCK_M)));
    return { turn, distance: Math.min(off(u), off(v)) };
  }
  const points = [];
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  // anywhere on the map, both sides of its origin
  for (let k = 0; k < 4000; k++) points.push([(random() * 2 - 1) * (HALF_W_M - 2000), (random() * 2 - 1) * (HALF_H_M - 2000)]);
  // and close to the lines where one quarter ends and the next begins, either side, far from the origin and near it
  for (let k = 0; k < 2000; k++) {
    const beside = [0.05, 0.5, 3, 40][k & 3] * (k & 4 ? 1 : -1);
    const edgeIn = half => Math.round((random() * 2 - 1) * (half - 3000) / QUARTER_M) * QUARTER_M + beside;
    const anywhereIn = half => (random() * 2 - 1) * (half - 3000);
    points.push(k & 8 ? [edgeIn(HALF_W_M), anywhereIn(HALF_H_M)] : [anywhereIn(HALF_W_M), edgeIn(HALF_H_M)]);
  }
  let otherWay = 0, worst = 0, negative = 0;
  for (const [x, z] of points) {
    const shader = shaderStreet(x, z);
    if (shader.turn !== streets.turnAt(x, z)) { otherWay++; continue; }
    worst = Math.max(worst, Math.abs(shader.distance - streets.toStreet(x, z)));
    if (x < 0 && z < 0) negative++;
  }
  assert.ok(negative > 1000);
  assert.equal(otherWay, 0, 'points where the shader takes another quarter\'s direction');
  assert.ok(worst < 0.03, `the shader's street is ${(worst * 100).toFixed(1)} cm from the model's at worst`);
});
