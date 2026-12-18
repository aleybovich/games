// The cabin placement rule (js/core/cabin-sites.js): pure search over a height function,
// tested here with simple made-up coastlines and with the game's real terrain.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadTerrain } from './helpers/load-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();

const CHUNK_M = 1000;
const DEG_TO_RAD = Math.PI / 180;

/* ---------- made-up coastlines ---------- */

/** Land north of z = 500 rising at `slope`, sea south of it deepening at the same rate. */
const straightShore = slope => (x, z) => (500 - z) * slope;
/** A round lake in the middle of chunk (0, 0), land all around. */
const roundLake = (radiusM, slope) => (x, z) => (Math.hypot(x - 500, z - 500) - radiusM) * slope;
/** A channel 80 m wide running east-west through chunk (0, 0). */
const narrowChannel = (x, z) => (Math.abs(z - 500) - 40) * 0.2;

const GENTLE_SLOPE = 0.2;

/* ---------- an independent check of what makes a site usable ---------- */

/** Unit vector of a compass heading in world axes (+x east, -z north). */
function headingVector(deg) {
  return { dx: Math.sin(deg * DEG_TO_RAD), dz: -Math.cos(deg * DEG_TO_RAD) };
}

function groundUnderCabin(site, heightAt, rule) {
  const dock = headingVector(site.dockHeadingDeg);
  const heights = [];
  for (let along = -rule.cabinDepthM / 2; along <= rule.cabinDepthM / 2; along += rule.cabinDepthM / 4) {
    for (let across = -rule.cabinWidthM / 2; across <= rule.cabinWidthM / 2; across += rule.cabinWidthM / 4) {
      heights.push(heightAt(site.x + dock.dx * along - dock.dz * across, site.z + dock.dz * along + dock.dx * across));
    }
  }
  return { low: Math.min(...heights), high: Math.max(...heights) };
}

/**
 * Everything wrong with a cabin record, as a list of sentences (empty = usable). Samples the
 * terrain more finely than the search does, so it is a check of the result, not of the code path.
 */
function siteProblems(site, heightAt, rule) {
  const problems = [];
  const expect = (ok, text) => {
    if (!ok) problems.push(text);
  };
  const FLOATS_AFLOAT_M = -1; // sea bed below this is water a taxiing floatplane can cross
  const dock = headingVector(site.dockHeadingDeg);
  const inbound = headingVector(site.approachHeadingDeg);
  // an anchored boat is its own dock: no cabin on the ground, no walk from the shore
  const boat = site.kind === 'boat';

  // the cabin: dry, not on a cliff, not far above the water
  const ground = groundUnderCabin(site, heightAt, rule);
  if (boat) {
    expect(ground.high < -rule.boatDepthM + 0.3, `the hull sits on ground at ${ground.high.toFixed(2)} m`);
    expect(site.y === 0 && site.floorY === rule.boatDeckM, 'the boat is not at the water with its deck above it');
  } else {
    expect(ground.low >= rule.highWaterM - 0.3, `ground under the cabin drops to ${ground.low.toFixed(2)} m`);
    expect(ground.high - ground.low <= rule.maxPadReliefM + 0.5, `cabin on a ${(ground.high - ground.low).toFixed(1)} m step`);
    expect(site.floorY >= ground.high, 'the floor is below the ground');
    expect(site.floorY <= rule.maxFloorM, `floor ${site.floorY.toFixed(1)} m above the sea`);
    expect(Math.abs(site.y - heightAt(site.x, site.z)) < 1e-9, 'y is not the ground height at the cabin');
  }

  // cabin, shore, dock end and berth lie on one line, in that order
  const along = (x, z) => (x - site.x) * dock.dx + (z - site.z) * dock.dz;
  const offLine = (x, z) => Math.abs((x - site.x) * dock.dz - (z - site.z) * dock.dx);
  expect(offLine(site.shoreX, site.shoreZ) < 0.01 && offLine(site.dockX, site.dockZ) < 0.01, 'the dock is not straight');
  expect(offLine(site.berthX, site.berthZ) < 0.01, 'the berth is not on the dock line');
  if (boat) {
    expect(along(site.shoreX, site.shoreZ) < 0, 'the boat lies inshore of the waterline');
    expect(along(site.dockX, site.dockZ) > 0, 'the berth side is not the seaward side');
  } else {
    expect(along(site.shoreX, site.shoreZ) > 0, 'the shore is behind the cabin');
    expect(along(site.dockX, site.dockZ) > along(site.shoreX, site.shoreZ), 'the dock ends before the shore');
  }
  expect(along(site.berthX, site.berthZ) > along(site.dockX, site.dockZ), 'the berth is not beyond the dock');
  expect(Math.abs(heightAt(site.shoreX, site.shoreZ)) < 0.3, 'shoreX/shoreZ is not on the waterline');
  expect(Math.abs(Math.atan2(dock.dz, dock.dx) - site.waterAngle) < 1e-6, 'waterAngle and dockHeadingDeg disagree');
  expect(site.id === `${site.cx},${site.cz}`, `id ${site.id} is not "cx,cz"`);
  expect(site.deckY === (boat ? rule.boatDeckM : site.dock === 'pontoon' ? rule.pontoonDeckM : rule.dockDeckM), 'deckY is not the deck height');
  // (a site straight from bestSiteInChunk has no look yet: findSite adds it)
  expect(boat || site.dock === undefined || site.deckFloats === (site.dock === 'pontoon'), 'deckFloats is not whether the head floats');

  // a moored aircraft lies along the dock head, turned toward the side it comes in from
  const moored = headingVector(site.berthHeadingDeg);
  expect(Math.abs(moored.dx * dock.dx + moored.dz * dock.dz) < 1e-6, 'berthHeadingDeg is not across the dock');
  expect(moored.dx * inbound.dx + moored.dz * inbound.dz >= -1e-6, 'berthHeadingDeg turns away from the approach');

  // the dock: ends in deep water, not absurdly long
  expect(heightAt(site.dockX, site.dockZ) < -rule.floatDepthM, 'the dock end stands in shallow water');
  expect(site.dockLengthM <= rule.maxDockLengthM, `dock ${site.dockLengthM.toFixed(0)} m long`);
  expect(boat ? site.dockLengthM === 0 : site.dockLengthM >= rule.minDockOverWaterM, 'the dock is a stub');

  // the berth: deep water all around
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    const x = site.berthX + Math.cos(a) * rule.berthClearRadiusM;
    const z = site.berthZ + Math.sin(a) * rule.berthClearRadiusM;
    expect(heightAt(x, z) < -rule.floatDepthM + 0.2, 'shallow water beside the berth');
  }

  // the approach: 150 m of clear water, tens of metres wide, leading to the berth
  expect(site.openWaterM >= rule.minLaneM, `only ${site.openWaterM} m of open water`);
  const fromBerth = Math.hypot(site.approachX - site.berthX, site.approachZ - site.berthZ);
  expect(Math.abs(fromBerth - rule.approachDistanceM) < 0.01, 'the approach point is not 150 m off the berth');
  const steerX = (site.berthX - site.approachX) / fromBerth;
  const steerZ = (site.berthZ - site.approachZ) / fromBerth;
  expect(Math.abs(steerX - inbound.dx) < 1e-6 && Math.abs(steerZ - inbound.dz) < 1e-6, 'approachHeadingDeg does not lead to the berth');
  const HALF_WIDTH_M = 20;
  for (let d = 0; d <= rule.minLaneM; d += 5) {
    for (const side of [-HALF_WIDTH_M, 0, HALF_WIDTH_M]) {
      if (d < rule.laneStartM && side !== 0) continue; // beside the berth the berth circle applies
      const x = site.berthX - inbound.dx * d + inbound.dz * side;
      const z = site.berthZ - inbound.dz * d - inbound.dx * side;
      expect(heightAt(x, z) < FLOATS_AFLOAT_M, `the approach is blocked ${d} m out`);
    }
  }

  // the runway: a straight stretch through the approach point, long enough to land and leave
  expect(site.runwayM >= rule.minRunwayM, `runway only ${site.runwayM} m`);
  const runway = headingVector(site.runwayHeadingDeg);
  let ahead = 0;
  while (ahead < 2 * site.runwayM && heightAt(site.approachX + runway.dx * (ahead + 10), site.approachZ + runway.dz * (ahead + 10)) < FLOATS_AFLOAT_M) ahead += 10;
  let behind = 0;
  while (behind < 2 * site.runwayM && heightAt(site.approachX - runway.dx * (behind + 10), site.approachZ - runway.dz * (behind + 10)) < FLOATS_AFLOAT_M) behind += 10;
  expect(ahead + behind >= rule.minRunwayM, `the runway measures only ${ahead + behind} m`);

  expect(site.shelter >= 0 && site.shelter <= 1, 'shelter is not a share');
  return problems;
}

function insideChunk(x, z, cx, cz, marginM) {
  const localX = x - cx * CHUNK_M;
  const localZ = z - cz * CHUNK_M;
  return localX >= marginM && localX <= CHUNK_M - marginM && localZ >= marginM && localZ <= CHUNK_M - marginM;
}

/* ---------- the real world, searched once for all the tests below ---------- */

const REAL_RADIUS_CHUNKS = 20;
const HOME_RADIUS_M = 6000;
const realSearch = createCabinSiteSearch(terrainHeight);

function chunkHasShore(cx, cz) {
  const STEP_M = 100;
  let land = false;
  let sea = false;
  for (let z = 0; z <= CHUNK_M; z += STEP_M) {
    for (let x = 0; x <= CHUNK_M; x += STEP_M) {
      if (terrainHeight(cx * CHUNK_M + x, cz * CHUNK_M + z) > 0) land = true;
      else sea = true;
    }
  }
  return land && sea;
}

function surveyRealWorld() {
  const cabins = [];
  let chunks = 0;
  let shoreChunks = 0;
  for (let cz = -REAL_RADIUS_CHUNKS; cz <= REAL_RADIUS_CHUNKS; cz++) {
    for (let cx = -REAL_RADIUS_CHUNKS; cx <= REAL_RADIUS_CHUNKS; cx++) {
      chunks++;
      if (chunkHasShore(cx, cz)) shoreChunks++;
      const cabin = realSearch.findSite(cx, cz, CHUNK_M);
      if (cabin) cabins.push(cabin);
    }
  }
  return { cabins, chunks, shoreChunks };
}
const realWorld = surveyRealWorld();

/* ---------- tests: made-up coastlines ---------- */

test('a gentle straight shore gets a cabin facing the water with a dock, a berth and an approach', () => {
  const heightAt = straightShore(GENTLE_SLOPE);
  const search = createCabinSiteSearch(heightAt);
  const site = search.bestSiteInChunk(0, 0, CHUNK_M);
  assert.ok(site, 'a site was found');
  assert.deepEqual(siteProblems(site, heightAt, search.rule), []);
  assert.ok(Math.abs(site.dockHeadingDeg - 180) < 0.01, `the dock runs south into the water: ${site.dockHeadingDeg}`);
  assert.ok(site.approachHeadingDeg < 0.01 || site.approachHeadingDeg > 359.99, `a plane comes in heading north: ${site.approachHeadingDeg}`);
  assert.ok(site.z < 500 && site.dockZ > 500 && site.berthZ > site.dockZ, 'cabin on land, dock end and berth on the water');
  assert.ok(Math.abs(site.shoreZ - 500) < 0.2, 'the waterline is where the made-up shore is');
  assert.ok(site.floorY > site.y && site.floorY - site.y < 3, 'the floor is levelled a little above the ground');
  assert.equal(site.cx, 0);
  assert.equal(site.cz, 0);
});

test('a wide lake gets a fully sheltered cabin; a lake too small to take off from gets none', () => {
  const wide = roundLake(400, GENTLE_SLOPE);
  const search = createCabinSiteSearch(wide);
  const site = search.bestSiteInChunk(0, 0, CHUNK_M);
  assert.ok(site, 'a site on the wide lake');
  assert.deepEqual(siteProblems(site, wide, search.rule), []);
  assert.equal(site.shelter, 1, 'land in every direction');
  assert.ok(site.runwayM >= search.rule.minRunwayM && site.runwayM <= 800, `runway across the lake: ${site.runwayM}`);

  const small = createCabinSiteSearch(roundLake(250, GENTLE_SLOPE));
  assert.equal(small.bestSiteInChunk(0, 0, CHUNK_M), null, 'there is room to taxi but not to fly');
});

test('cliffs, mud flats, narrow channels, open sea and dry land get no cabin', () => {
  const cases = {
    cliff: straightShore(2),
    'mud flat (deep water too far out for a dock)': straightShore(0.03),
    'narrow channel (no straight way in)': narrowChannel,
    'open sea': () => -30,
    'dry land': () => 40,
    'level at the waterline': () => 0,
  };
  for (const [name, heightAt] of Object.entries(cases)) {
    const search = createCabinSiteSearch(heightAt);
    assert.equal(search.bestSiteInChunk(0, 0, CHUNK_M), null, name);
  }
});

test('the site keeps inside its chunk, so one chunk owns the cabin, the dock and the clearing', () => {
  // the same shore seen from two chunks: each may only use the part that lies inside it
  const heightAt = (x, z) => (500 - z) * GENTLE_SLOPE;
  const search = createCabinSiteSearch(heightAt);
  for (const cx of [-1, 0, 3]) {
    const site = search.bestSiteInChunk(cx, 0, CHUNK_M);
    assert.ok(site, `chunk ${cx}`);
    assert.ok(insideChunk(site.x, site.z, cx, 0, search.rule.edgeMarginM), 'cabin inside');
    assert.ok(insideChunk(site.dockX, site.dockZ, cx, 0, search.rule.edgeMarginM), 'dock end inside');
  }
  // a shore right on the chunk border leaves no room
  const borderShore = createCabinSiteSearch((x, z) => (20 - z) * GENTLE_SLOPE);
  assert.equal(borderShore.bestSiteInChunk(0, 0, CHUNK_M), null);
});

test('trees and boulders are kept off the cabin, the dock and the berth, and nowhere else', () => {
  const search = createCabinSiteSearch(straightShore(GENTLE_SLOPE));
  const site = search.bestSiteInChunk(0, 0, CHUNK_M);
  const midDockX = (site.shoreX + site.dockX) / 2;
  const midDockZ = (site.shoreZ + site.dockZ) / 2;
  assert.equal(search.keepsClearOfSite(site, site.x, site.z, 0), false, 'in the cabin');
  assert.equal(search.keepsClearOfSite(site, midDockX, midDockZ, 0), false, 'on the dock');
  assert.equal(search.keepsClearOfSite(site, site.berthX, site.berthZ, 0), false, 'in the berth');
  assert.equal(search.keepsClearOfSite(site, site.x + 9, site.z, 0), true, 'a sapling 9 m beside the cabin stays');
  assert.equal(search.keepsClearOfSite(site, site.x + 9, site.z, 4), false, 'a big tree there would overhang it');
  assert.equal(search.keepsClearOfSite(site, site.x + 40, site.z, 6), true, 'far to the side');
  assert.equal(search.keepsClearOfSite(site, site.x, site.z - 40, 6), true, 'far behind');
});

/* ---------- tests: which chunks, determinism ---------- */

test('one chunk in five may hold a cabin, and never two side by side', () => {
  const search = createCabinSiteSearch(() => -30);
  const SPAN = 60;
  let allowed = 0;
  for (let cz = -SPAN; cz < SPAN; cz++) {
    for (let cx = -SPAN; cx < SPAN; cx++) {
      if (!search.chunkMayHaveCabin(cx, cz)) continue;
      allowed++;
      assert.equal(search.chunkMayHaveCabin(cx + 1, cz), false, `(${cx},${cz}) and its east neighbour`);
      assert.equal(search.chunkMayHaveCabin(cx, cz + 1), false, `(${cx},${cz}) and its south neighbour`);
    }
  }
  const share = allowed / (4 * SPAN * SPAN);
  assert.ok(share > 0.18 && share < 0.22, `share of chunks that may hold a cabin: ${share}`);
});

test('findSite searches only the chunks that may hold a cabin', () => {
  const heightAt = straightShore(GENTLE_SLOPE); // every chunk along z = 500 has a usable shore
  const search = createCabinSiteSearch(heightAt);
  let withCabin = 0;
  for (let cx = -40; cx < 40; cx++) {
    const site = search.findSite(cx, 0, CHUNK_M);
    assert.equal(site !== null, search.chunkMayHaveCabin(cx, 0), `chunk ${cx}`);
    if (site) withCabin++;
  }
  assert.ok(withCabin > 5, `cabins along the shore: ${withCabin}`);
});

test('the answer depends only on the chunk: repeatable, and the same whatever was asked before', () => {
  const first = createCabinSiteSearch(terrainHeight);
  const second = createCabinSiteSearch(terrainHeight);
  const coords = [];
  for (let cz = -6; cz <= 6; cz++) for (let cx = -6; cx <= 6; cx++) coords.push([cx, cz]);
  const forward = coords.map(([cx, cz]) => first.findSite(cx, cz, CHUNK_M));
  const backward = coords.slice().reverse().map(([cx, cz]) => second.findSite(cx, cz, CHUNK_M)).reverse();
  assert.deepEqual(forward, backward);
  assert.deepEqual(coords.map(([cx, cz]) => first.findSite(cx, cz, CHUNK_M)), forward, 'asking again');
  assert.ok(forward.filter(Boolean).length >= 3, 'the sample holds cabins');
  const fromWideSurvey = coords.map(([cx, cz]) => realWorld.cabins.find(c => c.cx === cx && c.cz === cz) || null);
  assert.deepEqual(forward, fromWideSurvey);
});

test('the search is self-contained: its source text alone gives the same answers (this is how the worker gets it)', () => {
  const context = vm.createContext({ terrainHeight });
  const inWorker = vm.runInContext(`(${createCabinSiteSearch.toString()})(terrainHeight)`, context);
  const sample = realWorld.cabins.slice(0, 12);
  assert.ok(sample.length >= 5);
  for (const cabin of sample) {
    const again = inWorker.findSite(cabin.cx, cabin.cz, CHUNK_M);
    assert.deepEqual(JSON.parse(JSON.stringify(again)), cabin);
  }
});

/* ---------- tests: the real terrain ---------- */

test('every cabin of the real world is one a floatplane can use', () => {
  assert.ok(realWorld.cabins.length > 50, `cabins in the sample: ${realWorld.cabins.length}`);
  for (const cabin of realWorld.cabins) {
    assert.deepEqual(siteProblems(cabin, terrainHeight, realSearch.rule), [], `cabin of chunk (${cabin.cx},${cabin.cz})`);
    assert.ok(insideChunk(cabin.x, cabin.z, cabin.cx, cabin.cz, realSearch.rule.edgeMarginM), 'cabin inside its chunk');
    assert.ok(insideChunk(cabin.dockX, cabin.dockZ, cabin.cx, cabin.cz, realSearch.rule.edgeMarginM), 'dock end inside its chunk');
  }
});

/* ---------- tests: what a site is (a cabin, a village, a lighthouse station, a camp, a station, a boat) ---------- */

const SETTLED_KINDS = ['village', 'lighthouse', 'logging', 'research'];

test('every site says what it is, and the world holds every kind', () => {
  const count = {};
  for (const site of realWorld.cabins) count[site.kind] = (count[site.kind] || 0) + 1;
  for (const kind of ['cabin', 'boat', ...SETTLED_KINDS]) assert.ok(count[kind] >= 1, `${kind}: ${count[kind] || 0}`);
  assert.equal(Object.keys(count).length, 6, `kinds: ${Object.keys(count).join(', ')}`);
  // plain cabins stay the most common place
  assert.ok(count.cabin > realWorld.cabins.length * 0.3, `cabins: ${count.cabin} of ${realWorld.cabins.length}`);
});

test('a settlement has lots for its buildings: dry, level enough, off the cabin and the dock, inside its chunk', () => {
  const rule = realSearch.rule;
  for (const site of realWorld.cabins) {
    if (SETTLED_KINDS.indexOf(site.kind) < 0) {
      assert.deepEqual(site.lots, [], `${site.kind} ${site.id} has no lots`);
      continue;
    }
    const least = site.kind === 'lighthouse' ? rule.lighthouseLotsMin : 1; // a lighthouse's lantern may stand on its house
    assert.ok(site.lots.length >= least, `${site.kind} ${site.id} has lots`);
    for (const lot of site.lots) {
      const where = `${site.kind} ${site.id}, lot at ${lot.x.toFixed(0)},${lot.z.toFixed(0)}`;
      assert.ok(terrainHeight(lot.x, lot.z) >= rule.highWaterM, `${where}: dry`);
      assert.ok(lot.y >= terrainHeight(lot.x, lot.z) - 1e-9 && lot.y <= rule.maxLotGroundM, `${where}: y is its highest ground`);
      assert.ok(Math.hypot(lot.x - site.x, lot.z - site.z) >= rule.lotSpacingM * 0.9, `${where}: off the cabin`);
      assert.ok(insideChunk(lot.x, lot.z, site.cx, site.cz, 0), `${where}: inside the chunk`);
      assert.equal(realSearch.keepsClearOfSite(site, lot.x, lot.z, 1), false, `${where}: trees keep off it`);
    }
    const spacing = [];
    for (const a of site.lots) for (const b of site.lots) if (a !== b) spacing.push(Math.hypot(a.x - b.x, a.z - b.z));
    if (spacing.length) assert.ok(Math.min(...spacing) >= rule.lotSpacingM - 0.01, `${site.kind} ${site.id}: lots apart`);
  }
});

test('a village is the largest settlement', () => {
  const rule = realSearch.rule;
  const villages = realWorld.cabins.filter(site => site.kind === 'village');
  for (const village of villages) {
    assert.ok(village.lots.length >= rule.villageLotsMin && village.lots.length <= rule.villageLotsMax, `village ${village.id}: ${village.lots.length} lots`);
  }
});

test('an anchored boat floats clear of the shore with its berth alongside', () => {
  const rule = realSearch.rule;
  const boats = realWorld.cabins.filter(site => site.kind === 'boat');
  for (const boat of boats) {
    const fromHull = Math.hypot(boat.berthX - boat.x, boat.berthZ - boat.z);
    // the aircraft's centre lies a wing's half span and more from the hull's middle... no: beside the hull's low
    // side deck; what matters is that it is off the hull and close enough to step aboard
    assert.ok(fromHull > rule.boatBeamM / 2 + 3 && fromHull < rule.boatBeamM / 2 + 8, `boat ${boat.id}: berth ${fromHull.toFixed(1)} m from the hull's middle`);
    assert.ok(terrainHeight(boat.x, boat.z) < -rule.boatDepthM, `boat ${boat.id}: afloat`);
    // nothing of a boat is cleared on land
    assert.equal(realSearch.keepsClearOfSite(boat, boat.shoreX, boat.shoreZ, 1), true);
  }
});

test('cabin density: one for every 6 to 10 chunks that contain shoreline', () => {
  const shoreChunksPerCabin = realWorld.shoreChunks / realWorld.cabins.length;
  const perThousandChunks = realWorld.cabins.length / realWorld.chunks * 1000;
  assert.ok(shoreChunksPerCabin >= 6 && shoreChunksPerCabin <= 10,
    `${realWorld.cabins.length} cabins in ${realWorld.shoreChunks} shoreline chunks (${realWorld.chunks} chunks): one per ${shoreChunksPerCabin.toFixed(1)}`);
  assert.ok(perThousandChunks > 50 && perThousandChunks < 130, `cabins per 1000 chunks: ${perThousandChunks.toFixed(0)}`);
});

test('new players meet cabins early: at least three within 6 km of home', () => {
  const distances = realWorld.cabins.map(cabin => Math.hypot(cabin.x, cabin.z)).sort((a, b) => a - b);
  const near = distances.filter(d => d <= HOME_RADIUS_M);
  assert.ok(near.length >= 3, `cabins within 6 km: ${near.length}; nearest five at ${distances.slice(0, 5).map(d => Math.round(d)).join(', ')} m`);
  assert.ok(distances[0] > 300, 'none in the middle of the home bay');
});

test('most cabins are sheltered: coves are preferred over headlands', () => {
  const shelters = realWorld.cabins.map(cabin => cabin.shelter).sort((a, b) => a - b);
  const median = shelters[Math.floor(shelters.length / 2)];
  assert.ok(median >= 0.6, `median shelter ${median}`);
});

/* ---------- tests: how an outpost looks (its main building, its dock, the walk from the door to the dock head) ---------- */

const DOCK_STYLES = ['jetty', 'lpier', 'quay', 'pontoon'];
const outposts = realWorld.cabins.filter(site => site.kind !== 'boat');
/** A world point of a site in its model space: x along the shore, z out along the dock line. */
function toModel(site, p) {
  const dirX = Math.cos(site.waterAngle);
  const dirZ = Math.sin(site.waterAngle);
  const dx = p.x - site.x;
  const dz = p.z - site.z;
  return { x: dx * dirZ - dz * dirX, y: p.y, z: dx * dirX + dz * dirZ };
}

test('every outpost has a main building, a side for its other buildings and a dock; a boat has none', () => {
  const rule = realSearch.rule;
  for (const site of outposts) {
    assert.ok(rule.houseSizes[site.house], `${site.id}: house ${site.house}`);
    assert.ok(site.houseSide === 1 || site.houseSide === -1, `${site.id}: side ${site.houseSide}`);
    assert.ok(DOCK_STYLES.includes(site.dock), `${site.id}: dock ${site.dock}`);
    if (site.kind === 'lighthouse') assert.ok(['keeper', 'cabin'].includes(site.house), `${site.id}: a lighthouse's house is the keeper's`);
    else assert.notEqual(site.house, 'keeper');
    if (site.kind !== 'cabin') assert.ok(['cabin', 'twostorey', 'store', 'keeper'].includes(site.house), `${site.id}: a settlement's main building leaves its lots and beach to it`);
    if (site.kind === 'village' || site.kind === 'logging') assert.ok(['jetty', 'quay'].includes(site.dock), `${site.id}: boats and rafts lie along a straight pier`);
  }
  for (const boat of realWorld.cabins.filter(site => site.kind === 'boat')) assert.equal(boat.dockWalk, undefined);
});

test('the walk runs from the door down to the middle of the dock head, square to the dock line, never climbing', () => {
  const rule = realSearch.rule;
  for (const site of outposts) {
    const walk = site.dockWalk.map(p => toModel(site, p));
    const first = walk[0];
    const last = walk[walk.length - 1];
    assert.ok(Math.abs(first.x) < 1e-6 && Math.abs(first.z - rule.cabinDepthM / 2) < 1e-6 && first.y === site.floorY, `${site.id}: starts at the door`);
    assert.ok(Math.hypot(site.dockWalk[site.dockWalk.length - 1].x - site.dockX, site.dockWalk[site.dockWalk.length - 1].z - site.dockZ) < 1e-6, `${site.id}: ends at the dock end`);
    assert.equal(last.y, site.deckY, `${site.id}: on the head`);
    for (let i = 1; i < walk.length; i++) {
      const a = walk[i - 1];
      const b = walk[i];
      assert.ok(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.z - b.z) < 1e-6, `${site.id}: leg ${i} runs along or across the dock line`);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.05, `${site.id}: leg ${i} has a length`);
      assert.ok(b.y <= a.y + 1e-9, `${site.id}: leg ${i} never climbs`);
      assert.ok(b.z >= a.z - 1e-9, `${site.id}: leg ${i} never turns back`);
    }
    // the pier is at the dock deck's height, a floating head lower
    for (const p of walk.slice(2, -1)) assert.ok(p.y === rule.dockDeckM || p.y === site.deckY, `${site.id}: on the pier at ${p.y}`);
    if (site.dock === 'lpier') {
      const corner = walk.find(p => Math.abs(p.x) > 0.5);
      assert.ok(corner && Math.abs(corner.x - rule.lOffsetM) < 1e-6, `${site.id}: the L turns to the end of the head`);
      assert.ok(terrainHeight(site.dockWalk[walk.indexOf(corner)].x, site.dockWalk[walk.indexOf(corner)].z) < rule.dockDeckM - 0.5, `${site.id}: its corner stands over the water`);
    }
  }
});

test('the world has every main building and every dock, and the plain jetty is no longer the rule', () => {
  const houses = {};
  const docks = {};
  for (const site of outposts) {
    houses[site.house] = (houses[site.house] || 0) + 1;
    docks[site.dock] = (docks[site.dock] || 0) + 1;
  }
  for (const house of Object.keys(realSearch.rule.houseSizes)) assert.ok(houses[house] >= 3, `${house}: ${houses[house] || 0}`);
  for (const dock of DOCK_STYLES) assert.ok(docks[dock] >= 8, `${dock}: ${docks[dock] || 0}`);
  assert.ok(docks.jetty < outposts.length * 0.7, `jetties: ${docks.jetty} of ${outposts.length}`);
  assert.ok(houses.cabin < outposts.length * 0.4, `plain cabins: ${houses.cabin} of ${outposts.length}`);
});

test('a boathouse has a beach beside the dock and stays shoreward of the head; trees keep off it', () => {
  const rule = realSearch.rule;
  for (const site of outposts.filter(s => s.house === 'boathouse')) {
    const headZ = Math.hypot(site.dockX - site.x, site.dockZ - site.z);
    const waterline = realSearch.boathouseWaterline(site, site.houseSide, headZ);
    assert.ok(waterline !== null, `${site.id}: a waterline for the boathouse`);
    const dirX = Math.cos(site.waterAngle);
    const dirZ = Math.sin(site.waterAngle);
    const x = site.houseSide * rule.boathouseSideM;
    assert.equal(realSearch.keepsClearOfSite(site, site.x + x * dirZ + waterline * dirX, site.z - x * dirX + waterline * dirZ, 1), false, `${site.id}: cleared`);
  }
});

test('lighthouses stand on capes: every cape site is a lighthouse unless its chunk wished for a village or a boat', () => {
  const rule = realSearch.rule;
  const lighthouses = outposts.filter(site => site.kind === 'lighthouse');
  assert.ok(lighthouses.length >= 8, `lighthouses: ${lighthouses.length}`);
  assert.ok(lighthouses.some(site => site.lots.length === 0), 'some carry their lantern on the keeper\'s house');
  assert.ok(lighthouses.some(site => site.lots.length > 0), 'some have a tower of their own');
  for (const site of outposts) {
    const cape = realSearch.seawardShare(site.x, site.z) >= rule.capeShare;
    if (site.kind === 'lighthouse') assert.ok(cape, `${site.id}: a lighthouse on a cape`);
    else if (cape) assert.ok(['village', 'boat'].includes(realSearch.kindWish(site.cx, site.cz)), `${site.id}: a ${site.kind} on a cape`);
  }
  // a straight shore is no cape, a cove still less
  const straight = createCabinSiteSearch(straightShore(GENTLE_SLOPE));
  assert.ok(straight.seawardShare(500, 450) < rule.capeShare, 'a straight shore');
  const lake = createCabinSiteSearch(roundLake(400, GENTLE_SLOPE));
  assert.ok(lake.seawardShare(500, 80) < 0.5, 'the shore of a lake');
});
