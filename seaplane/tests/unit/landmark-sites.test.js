// Where the landmarks stand (js/core/landmark-sites.js): a pure search over the terrain, tested on the game's real
// terrain: which chunks get one, that every kind turns up, and that each stands where its kind belongs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadClassicScripts } from './helpers/load-classic.js';
import { loadTerrain } from './helpers/load-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
loadClassicScripts('js/core/landmark-sites.js');
const { createLandmarkSearch } = globalThis;

const CHUNK_M = 1000;
const SURVEY_RADIUS = 20; // chunks each way from the origin
const cabins = createCabinSiteSearch(terrainHeight);
// the lane the pilot takes off along from home (js/core/chunks.js LANDMARK_KEEP_OUT)
const HOME_LANE = [{ ax: -526, az: 82, bx: -526 + Math.sin(25 * Math.PI / 180) * 3200, bz: 82 - Math.cos(25 * Math.PI / 180) * 3200, r: 220 }];
const search = createLandmarkSearch(terrainHeight, cabins.chunkMayHaveCabin, HOME_LANE);

function survey(radius) {
  const found = [];
  let gated = 0;
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      if (!search.chunkMayHaveLandmark(cx, cz)) continue;
      gated++;
      const landmark = search.findLandmark(cx, cz, CHUNK_M);
      if (landmark) found.push(landmark);
    }
  }
  return { found, gated, chunks: (2 * radius + 1) ** 2 };
}
const world = survey(SURVEY_RADIUS);
const ofKind = kind => world.found.filter(landmark => landmark.kind === kind);

function insideChunk(x, z, cx, cz, marginM) {
  const localX = x - cx * CHUNK_M, localZ = z - cz * CHUNK_M;
  return localX >= marginM && localX <= CHUNK_M - marginM && localZ >= marginM && localZ <= CHUNK_M - marginM;
}

test('a chunk that may hold a landmark has no such chunk beside it, and holds no cabin', () => {
  for (let cz = -12; cz <= 12; cz++) {
    for (let cx = -12; cx <= 12; cx++) {
      if (!search.chunkMayHaveLandmark(cx, cz)) continue;
      assert.equal(cabins.chunkMayHaveCabin(cx, cz), false, `(${cx},${cz}) may hold a cabin too`);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        assert.equal(search.chunkMayHaveLandmark(cx + dx, cz + dz), false, `(${cx},${cz}) and (${cx + dx},${cz + dz})`);
      }
    }
  }
  const share = world.gated / world.chunks;
  assert.ok(share > 0.1 && share < 0.2, `share of chunks that may hold a landmark: ${share.toFixed(3)}`);
});

test('landmarks are rare: one chunk in fourteen to twenty-two holds one', () => {
  const chunksPerLandmark = world.chunks / world.found.length;
  assert.ok(chunksPerLandmark > 14 && chunksPerLandmark < 22, `one landmark in ${chunksPerLandmark.toFixed(1)} chunks`);
});

test('a landmark is one of a kind: no two of the same kind stand within 6 km of each other', () => {
  assert.equal(search.rule.kindApartM, 6000);
  for (const a of world.found) {
    for (const b of world.found) {
      if (a === b || a.kind !== b.kind) continue;
      const apart = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(apart >= search.rule.kindApartM, `${a.kind} ${a.id} and ${b.id} are ${apart.toFixed(0)} m apart`);
    }
  }
  // what a chunk would hold alone is still there to ask for (the rule drops it, it does not move it)
  const dropped = [];
  for (let cz = -SURVEY_RADIUS; cz <= SURVEY_RADIUS; cz++) {
    for (let cx = -SURVEY_RADIUS; cx <= SURVEY_RADIUS; cx++) {
      if (search.candidateLandmark(cx, cz, CHUNK_M) && !search.findLandmark(cx, cz, CHUNK_M)) dropped.push(cx + ',' + cz);
    }
  }
  assert.ok(dropped.length > 0, 'the rule had something to drop');
});

test('a chunk that is not chosen has no landmark, whatever its terrain', () => {
  for (let cx = -30; cx <= 30; cx++) {
    if (!search.chunkMayHaveLandmark(cx, 3)) assert.equal(search.findLandmark(cx, 3, CHUNK_M), null);
  }
});

test('the world holds every kind of landmark, none of them swamping the rest', () => {
  assert.ok(world.found.length >= 50, `landmarks in the survey: ${world.found.length}`);
  for (const kind of search.kinds) {
    const count = ofKind(kind).length;
    assert.ok(count >= 3, `${kind}: ${count}`);
    assert.ok(count <= world.found.length * 0.4, `${kind}: ${count} of ${world.found.length}`);
  }
});

test('new players meet landmarks early: every kind within 5 km of home, three of them within 3 km', () => {
  const kindsWithin = radiusM => new Set(world.found.filter(landmark => Math.hypot(landmark.x + 526, landmark.z - 82) <= radiusM).map(landmark => landmark.kind));
  assert.equal(kindsWithin(5000).size, search.kinds.length, `kinds within 5 km: ${[...kindsWithin(5000)].join(', ')}`);
  assert.ok(kindsWithin(3000).size >= 3, `kinds within 3 km: ${[...kindsWithin(3000)].join(', ')}`);
});

test('the answer depends only on the chunk: asked again, in another order, by a fresh search', () => {
  const again = createLandmarkSearch(terrainHeight, cabins.chunkMayHaveCabin, HOME_LANE);
  for (const landmark of world.found.slice().reverse().slice(0, 25)) {
    assert.deepEqual(again.findLandmark(landmark.cx, landmark.cz, CHUNK_M), landmark);
  }
});

test('the search is self-contained: its source text alone gives the same answers (this is how the worker gets it)', () => {
  const context = vm.createContext({ terrainHeight, mayHaveCabin: cabins.chunkMayHaveCabin, keepOut: HOME_LANE });
  const inWorker = vm.runInContext(`(${createLandmarkSearch.toString()})(terrainHeight, mayHaveCabin, keepOut)`, context);
  for (const landmark of world.found.slice(0, 14)) {
    assert.deepEqual(JSON.parse(JSON.stringify(inWorker.findLandmark(landmark.cx, landmark.cz, CHUNK_M))), JSON.parse(JSON.stringify(landmark)));
  }
});

test('every landmark has an id, a kind and a place inside its own chunk', () => {
  for (const landmark of world.found) {
    assert.equal(landmark.id, `${landmark.cx},${landmark.cz}`);
    assert.ok(search.kinds.indexOf(landmark.kind) >= 0, landmark.kind);
    assert.ok(insideChunk(landmark.x, landmark.z, landmark.cx, landmark.cz, search.rule.edgeMarginM - 1), `${landmark.kind} ${landmark.id} inside its chunk`);
    assert.ok(Number.isFinite(landmark.y));
  }
});

test('a lighthouse stands on dry ground by the water', () => {
  for (const light of ofKind('lighthouse')) {
    assert.ok(terrainHeight(light.x, light.z) >= search.rule.lightMinGroundM - 0.01, `lighthouse ${light.id} on ground at ${terrainHeight(light.x, light.z).toFixed(1)} m`);
    assert.ok(light.groundHigh - light.groundLow <= search.rule.lightMaxReliefM + 0.01, `lighthouse ${light.id} on a step`);
    assert.equal(light.heightM, search.rule.lightHeightM);
    let water = false;
    for (let k = 0; k < 24; k++) water = water || terrainHeight(light.x + Math.cos(k / 24 * 6.2832) * 60, light.z + Math.sin(k / 24 * 6.2832) * 60) < 0;
    assert.ok(water, `lighthouse ${light.id} is by the water`);
  }
});

test('sea stacks are pillars standing in water, clear of the home take-off lane', () => {
  const rule = search.rule;
  for (const stacks of ofKind('stacks')) {
    assert.ok(stacks.pillars.length >= 2, `stacks ${stacks.id}: ${stacks.pillars.length} pillars`);
    // one giant and smaller ones of different heights: never a row of equals
    const heights = stacks.pillars.map(pillar => pillar.h);
    assert.equal(heights[0], rule.stacksMaxHeightM);
    assert.ok(Math.max(...heights.slice(1)) < heights[0] * 0.75, `stacks ${stacks.id}: heights ${heights.join(', ')}`);
    if (stacks.arch) {
      for (const [x, z] of [[stacks.arch.x, stacks.arch.z], [stacks.arch.x1, stacks.arch.z1]]) {
        assert.ok(terrainHeight(x, z) < 0, `stacks ${stacks.id}: a leg of the arch stands on land`);
        assert.ok(insideChunk(x, z, stacks.cx, stacks.cz, stacks.arch.r), 'arch inside the chunk');
      }
    }
    for (const pillar of stacks.pillars) {
      assert.ok(terrainHeight(pillar.x, pillar.z) < 0, `stacks ${stacks.id}: a pillar stands on land`);
      assert.ok(pillar.r >= rule.stacksMinRadiusM && pillar.r <= rule.stacksMaxRadiusM, `radius ${pillar.r}`);
      assert.ok(pillar.h >= rule.stacksMinHeightM && pillar.h <= rule.stacksMaxHeightM, `height ${pillar.h}`);
      assert.ok(insideChunk(pillar.x, pillar.z, stacks.cx, stacks.cz, pillar.r), 'pillar inside the chunk');
      const lane = HOME_LANE[0];
      const t = Math.max(0, Math.min(1, ((pillar.x - lane.ax) * (lane.bx - lane.ax) + (pillar.z - lane.az) * (lane.bz - lane.az)) / (3200 * 3200)));
      const off = Math.hypot(pillar.x - lane.ax - (lane.bx - lane.ax) * t, pillar.z - lane.az - (lane.bz - lane.az) * t);
      assert.ok(off > lane.r, 'pillar in the take-off lane');
    }
  }
});

test('some sea stacks have an arch beside them', () => {
  assert.ok(ofKind('stacks').some(stacks => stacks.arch), 'an arch somewhere');
});

test('a waterfall drops from a lip well above the fjord to its foot at the water', () => {
  for (const fall of ofKind('waterfall')) {
    assert.ok(fall.dropM >= search.rule.fallMinDropM - 0.01, `waterfall ${fall.id}: drop ${fall.dropM} m`);
    assert.ok(Math.abs(Math.hypot(fall.dirX, fall.dirZ) - 1) < 0.01, 'its direction is a unit vector');
    assert.ok(Math.abs(terrainHeight(fall.x, fall.z)) < 3, `waterfall ${fall.id}: foot at ${terrainHeight(fall.x, fall.z).toFixed(1)} m`);
    const lip = terrainHeight(fall.x - fall.dirX * fall.runM, fall.z - fall.dirZ * fall.runM);
    assert.ok(lip > fall.dropM * 0.6, `waterfall ${fall.id}: ground at the lip ${lip.toFixed(0)} m for a drop of ${fall.dropM} m`);
  }
});

test('a glacier comes down a valley and ends in the water, with icebergs off its front', () => {
  for (const glacier of ofKind('glacier')) {
    const path = glacier.path;
    assert.ok(path.length >= 4, `glacier ${glacier.id}: ${path.length} points`);
    assert.ok(terrainHeight(path[0].x, path[0].z) < 0, 'its front is in the water');
    const top = path[path.length - 1];
    assert.ok(terrainHeight(top.x, top.z) > 60, `glacier ${glacier.id}: top at ${terrainHeight(top.x, top.z).toFixed(0)} m`);
    for (const point of path) {
      assert.ok(point.w > 5, 'it has a width');
      assert.ok(insideChunk(point.x, point.z, glacier.cx, glacier.cz, 0), `glacier ${glacier.id} leaves its chunk`);
    }
    for (const berg of glacier.bergs) assert.ok(terrainHeight(berg.x, berg.z) < -1, 'an iceberg floats');
  }
});

test('a wreck lies on a beach, a cannery stands over the shore, a hot spring on a hillside', () => {
  for (const wreck of ofKind('wreck')) {
    assert.ok(Math.abs(terrainHeight(wreck.x, wreck.z)) < 3, `wreck ${wreck.id} at ${terrainHeight(wreck.x, wreck.z).toFixed(1)} m`);
    assert.ok(Math.abs(wreck.heelDeg) <= 40);
    // on a shore, not a shoal out in the water: land goes back from the beach behind it
    const inX = -Math.cos(wreck.waterAngle), inZ = -Math.sin(wreck.waterAngle);
    assert.ok(terrainHeight(wreck.x + inX * 110, wreck.z + inZ * 110) > 0, `wreck ${wreck.id}: dry land behind its beach`);
  }
  for (const cannery of ofKind('cannery')) {
    assert.ok(Math.abs(terrainHeight(cannery.shoreX, cannery.shoreZ)) < 0.5, `cannery ${cannery.id}: its shore point is on the waterline`);
    assert.ok(Math.hypot(cannery.x - cannery.shoreX, cannery.z - cannery.shoreZ) < 40);
  }
  for (const spring of ofKind('hotspring')) {
    assert.ok(terrainHeight(spring.x, spring.z) > 2, `hot spring ${spring.id} on land`);
    assert.ok(spring.radiusM > 10 && spring.reachM > spring.radiusM * 3, 'pools down the hill');
  }
});

test('trees and boulders keep off a landmark: nothing may stand at its middle, and far away everything may', () => {
  for (const landmark of world.found) {
    if (landmark.kind === 'stacks') continue; // in the water: nothing grows there anyway
    const at = landmark.kind === 'glacier' ? landmark.path[2] : landmark;
    assert.equal(search.keepsClearOfLandmark(landmark, at.x, at.z, 1), false, `${landmark.kind} ${landmark.id}`);
    assert.equal(search.keepsClearOfLandmark(landmark, landmark.x + 5000, landmark.z, 1), true);
  }
});

test('nothing is put in the water where the pilot takes off: a keep-out lane removes what stood in it', () => {
  const stacks = ofKind('stacks')[0];
  const lane = [{ ax: stacks.x - 300, az: stacks.z, bx: stacks.x + 300, bz: stacks.z, r: 250 }];
  const guarded = createLandmarkSearch(terrainHeight, cabins.chunkMayHaveCabin, lane);
  const there = guarded.findLandmark(stacks.cx, stacks.cz, CHUNK_M);
  assert.ok(!there || there.kind !== 'stacks' || Math.hypot(there.x - stacks.x, there.z - stacks.z) > 100, 'the stacks are gone or moved');
});
