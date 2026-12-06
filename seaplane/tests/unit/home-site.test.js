// Where home is (js/core/home-site.js), checked on the game's real terrain: the berth every flight starts at lies in
// open water off the west shore of the start bay, with a take-off lane ahead, and the home dock's pier reaches the
// shore from the pontoon beside it. The golden flights' start, the middle of the bay, stays open water.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadTerrain } from './helpers/load-terrain.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
loadClassicScripts('js/core/dock-model.js', 'js/core/home-site.js');
const START = vm.runInThisContext('START');
const PLAN = vm.runInThisContext('HOME_PLAN');
const CLEARING = vm.runInThisContext('HOME_CLEARING');
const { homeToWorld, homePileGroundAt, defaultDockConfig } = globalThis;
const CFG = defaultDockConfig();

const USABLE_WATER_M = -1.5; // sea bed at least this deep: a floatplane can use it (cabin-sites.js RULE.floatDepthM)
const CHUNK_M = 1000;
const MAX_PIER_M = 150; // from the berth to the shore: a pier of reasonable length

/** World point of home model space (x to the aircraft's right, -z ahead). */
const at = (x, z) => homeToWorld(START, x, z);
const heightHome = (x, z) => {
  const p = at(x, z);
  return terrainHeight(p.x, p.z);
};

test('the home berth is open water, deep enough all round a moored floatplane', () => {
  assert.ok(Number.isFinite(START.x) && Number.isFinite(START.z) && Number.isFinite(START.heading));
  for (let a = 0; a < 360; a += 15) {
    for (const r of [0, 4, 9]) {
      const x = START.x + Math.sin(a * Math.PI / 180) * r, z = START.z - Math.cos(a * Math.PI / 180) * r;
      assert.ok(terrainHeight(x, z) < USABLE_WATER_M, `water ${r} m from the berth at ${a} degrees`);
    }
  }
});

test('ahead of the berth, a take-off lane 40 m wide and 3 km long, with no high ground in the climb-out', () => {
  for (let d = 0; d <= 3000; d += 10) {
    for (let s = -20; s <= 20; s += 5) assert.ok(heightHome(s, -d) < USABLE_WATER_M, `water ${d} m ahead, ${s} m aside`);
  }
  for (let d = 3000; d <= 5000; d += 20) assert.ok(heightHome(0, -d) < 0.03 * d, `a gentle climb clears the ground ${d} m ahead`);
});

test('the pier reaches the shore on the left from the pontoon, straight and short', () => {
  assert.ok(PLAN, 'a shore within the pier\'s reach');
  assert.ok(-PLAN.shoreX < MAX_PIER_M, `the shore ${(-PLAN.shoreX).toFixed(1)} m from the berth`);
  assert.ok(-PLAN.shoreX > 20, 'not so close that the wing and the camera meet the bank');
  // along the pier line: water from the pontoon to the waterline, then the beach under the platform
  for (let x = PLAN.pierX1; x > PLAN.shoreX + 0.5; x -= 0.5) assert.ok(heightHome(x, PLAN.lineZ) < 0, `water under the pier at x ${x}`);
  assert.ok(heightHome(PLAN.platformX0, PLAN.lineZ) > 0, 'the platform\'s inland edge on land');
  assert.ok(Math.abs(PLAN.platformX1 - PLAN.shoreX) < 3, 'the platform on the beach, its seaward edge at the waterline');
  // nothing of the dock lies ahead of the aircraft or to its right: the take-off lane stays clear
  assert.ok(PLAN.pierX1 < CFG.home.innerXM - CFG.home.widthM && PLAN.platformZ0 > -2);
});

test('the platform stands just above the beach as drawn and as computed, its piles reaching the drawn ground', () => {
  const deckY = CFG.home.pier.deckM;
  const pileGround = homePileGroundAt(START, CHUNK_M);
  for (let x = PLAN.platformX0; x <= PLAN.platformX1; x += 0.5) {
    for (let z = PLAN.platformZ0; z <= PLAN.platformZ1; z += 0.6) {
      assert.ok(heightHome(x, z) < deckY - 0.15, `the deck above the ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      assert.ok(pileGround(x, z) <= heightHome(x, z) + 1e-9, 'piles reach at least the exact ground');
    }
  }
});

test('trees and boulders are kept off the dock: the clearing covers the pier, the platform and the shed', () => {
  assert.equal(CLEARING.length, 2);
  const covered = (x, z) => CLEARING.some(c => {
    const abX = c.bx - c.ax, abZ = c.bz - c.az, len2 = abX * abX + abZ * abZ;
    const t = Math.max(0, Math.min(1, ((x - c.ax) * abX + (z - c.az) * abZ) / len2));
    return Math.hypot(x - c.ax - abX * t, z - c.az - abZ * t) < c.r;
  });
  for (let x = PLAN.platformX0; x <= PLAN.pontoonX1; x += 1) {
    const p = at(x, PLAN.lineZ);
    assert.ok(covered(p.x, p.z), `cleared at x ${x}`);
  }
  for (const [x, z] of [[PLAN.platformX0, PLAN.platformZ0], [PLAN.platformX0, PLAN.platformZ1], [PLAN.platformX1, PLAN.platformZ0], [PLAN.platformX1, PLAN.platformZ1]]) {
    const p = at(x, z);
    assert.ok(covered(p.x, p.z), 'a corner of the platform');
  }
});

test('the middle of the bay, where the golden flights start, is still deep open water; no cabin crowds home', () => {
  assert.ok(terrainHeight(0, 0) < -50);
  const search = createCabinSiteSearch(terrainHeight);
  const cx = Math.floor(START.x / CHUNK_M), cz = Math.floor(START.z / CHUNK_M);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const site = search.findSite(cx + dx, cz + dz, CHUNK_M);
      if (site) assert.ok(Math.hypot(site.berthX - START.x, site.berthZ - START.z) > 500, `cabin ${site.id} keeps its distance`);
    }
  }
});
