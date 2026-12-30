// Roads and railways (model/roads.js): the table finds the same nearest line a plain search of every piece
// does, corners come out round, and water crossings are found bank to bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoads, roundCorners, findCrossings, roadsideStands, ROAD_REACH_M, ROAD_LIST_W } from '../../js/model/roads.js';
import { xToLon, zToLat } from '../../js/model/geo.js';
import { ihash } from '../../js/model/pattern.js';

const lines = JSON.parse(readFileSync(new URL('../../data/lines.json', import.meta.url), 'utf8'));
const roads = createRoads(lines);
const lonLat = (x, z) => [xToLon(x), zToLat(z)];

function plainSearch(x, z, rail) {
  let best = Infinity;
  for (let p = 0; p < roads.count; p++) {
    if (roads.rail[p] !== rail) continue;
    const abx = roads.x1[p] - roads.x0[p], abz = roads.z1[p] - roads.z0[p], apx = x - roads.x0[p], apz = z - roads.z0[p];
    const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / (abx * abx + abz * abz)));
    best = Math.min(best, Math.hypot(apx - abx * t, apz - abz * t));
  }
  return best > ROAD_REACH_M ? Infinity : best;
}

test('a world without lines has no roads and still answers', () => {
  const none = createRoads(null);
  assert.equal(none.count, 0);
  assert.equal(none.near(100, 200, {}).road, Infinity);
  assert.equal(none.clear(100, 200, 10, 10), true);
  assert.equal(none.list.length, ROAD_LIST_W * 4);
});

test('the map has its roads and railways, and the table fits what the shader can read', () => {
  assert.ok(roads.count > 2000 && roads.count < 65536, `${roads.count} pieces`);
  assert.ok(roads.busiest <= 96, `the busiest cell holds ${roads.busiest} pieces`);
  assert.ok(roads.rail.includes(1) && roads.rail.includes(0));
  assert.equal(roads.list.length, ROAD_LIST_W * roads.listRows * 4);
});

test('near() finds what a search of every piece finds, beside the lines and away from them', () => {
  const out = {};
  let beside = 0;
  for (let k = 0; k < 3000; k++) {
    // every third point is thrown down beside a piece, the rest anywhere
    let x = (ihash(k, 11) / 2 ** 32 - 0.5) * 250000, z = (ihash(k, 12) / 2 ** 32 - 0.5) * 137000;
    if (k % 3 !== 2) {
      const p = ihash(k, 13) % roads.count, t = ihash(k, 14) / 2 ** 32;
      x = roads.x0[p] + (roads.x1[p] - roads.x0[p]) * t + (ihash(k, 15) / 2 ** 32 - 0.5) * 80;
      z = roads.z0[p] + (roads.z1[p] - roads.z0[p]) * t + (ihash(k, 16) / 2 ** 32 - 0.5) * 80;
    }
    if (Math.abs(x) > 126000 || Math.abs(z) > 69000) continue;
    roads.near(x, z, out);
    const road = plainSearch(x, z, 0), rail = plainSearch(x, z, 1);
    if (road === Infinity) assert.equal(out.road, Infinity); else assert.ok(Math.abs(out.road - road) < 1e-6);
    if (rail === Infinity) assert.equal(out.rail, Infinity); else assert.ok(Math.abs(out.rail - rail) < 1e-6);
    if (road < Infinity || rail < Infinity) beside++;
    assert.equal(roads.clear(x, z, 12, 9), !(road < 12 || rail < 9));
  }
  assert.ok(beside > 1500, `${beside} points were near a line`);
});

test('a map with far more pieces than the south has: every piece is still found', () => {
  // straight lines of ten kilometres in 125 m pieces, one beside the other
  const many = [];
  for (let n = 0; n < 900; n++) {
    const x = -120000 + (n % 20) * 12000, z = -65000 + n * 140;
    many.push(Array.from({ length: 81 }, (unused, i) => lonLat(x + i * 125, z + (i % 2))));
  }
  const big = createRoads({ roads: many }), out = {};
  assert.ok(big.count > 70000, `${big.count} pieces`);
  for (let p = 0; p < big.count; p += 97) {
    const x = (big.x0[p] + big.x1[p]) / 2, z = (big.z0[p] + big.z1[p]) / 2;
    assert.ok(big.near(x, z, out).road < 0.01 && out.roadPiece === p, `piece ${p}`);
  }
});

test('piecesIn() gives every piece that comes near a box, each once', () => {
  const out = [];
  for (let k = 0; k < 60; k++) {
    const p = ihash(k, 21) % roads.count;
    const left = roads.x0[p] - 200, top = roads.z0[p] - 200;
    roads.piecesIn(left, top, left + 440, top + 440, out);
    assert.ok(out.includes(p));
    assert.equal(new Set(out).size, out.length);
  }
});

test('a corner is rounded into short pieces that stay close to it, and a straight line is left alone', () => {
  const bent = roundCorners([[0, 0], [2000, 0], [2000, 2000]], 400);
  assert.ok(bent.length > 8);
  assert.deepEqual(bent[0], [0, 0]);
  assert.deepEqual(bent[bent.length - 1], [2000, 2000]);
  for (let i = 1; i < bent.length - 1; i++) {
    const a = bent[i - 1], b = bent[i], c = bent[i + 1];
    const turn = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
    assert.ok(turn < 0.16, `no piece turns sharply (${turn})`);
    assert.ok(b[0] <= 2000.001 && b[1] >= -0.001 && Math.hypot(b[0] - 2000, b[1]) < 2000);
  }
  assert.equal(roundCorners([[0, 0], [1000, 0], [2000, 0]], 400).length, 3);
  // a hairpin too tight to round keeps its corner
  assert.equal(roundCorners([[0, 0], [100, 0], [0, 1]], 400).length, 3);
});

test('a road over a river is one crossing from bank to bank; a puddle and a sea are none', () => {
  const road = createRoads({ roads: [[lonLat(-5000, 0), lonLat(5000, 0)]], rails: [[lonLat(-5000, 900), lonLat(5000, 900)]] });
  // a river 300 m wide with an island 60 m wide in it, a ditch 12 m wide, and open sea beyond x = 2000
  const isWater = (x, z) => (x > -400 && x < -100 && !(x > -280 && x < -220)) || (x > 800 && x < 812) || (x > 2000 && z < 500);
  const found = findCrossings(road, isWater);
  assert.equal(found.length, 2);
  const byRoad = found.find(c => !c.rail), byRail = found.find(c => c.rail);
  assert.ok(Math.abs(byRoad.ax + 400) < 12 && Math.abs(byRoad.bx + 100) < 12 && Math.abs(byRoad.lengthM - 300) < 25);
  assert.ok(Math.abs(byRail.az - 900) < 1 && Math.abs(byRail.lengthM - 300) < 25);
});

test('roadside trees stand along most stretches, and the answer is the same each time', () => {
  let standing = 0;
  for (let k = 0; k < 400; k++) {
    const stands = roadsideStands(k % 20, k & 1, k * 300);
    assert.equal(roadsideStands(k % 20, k & 1, k * 300 + 10), stands);
    standing += stands ? 1 : 0;
  }
  assert.ok(standing > 200 && standing < 320, `${standing} of 400`);
});
