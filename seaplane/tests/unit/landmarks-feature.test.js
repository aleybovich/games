// The landmarks feature (js/features/landmarks): names, finds and their save, and what the other features that
// know about places do with a place's kind: the career's names, words and goods, the scenic tour's sights.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, RANGE_SETTING, ROOTS, SAVE_VERSION } from '../../js/features/landmarks/config.js';
import {
  createFinds, foundCount, foundIds, isFound, isSite, landmarksInRange, markFound, parseLandmarkId, restoreFinds, serializeFinds,
} from '../../js/features/landmarks/discovery-model.js';
import {
  findReport, kindWord, landmarkName, nameRoot, sightingReport, sightOf, siteWord,
} from '../../js/features/landmarks/names-model.js';
import { KIND_GOODS, KIND_NAMES, KIND_PASSENGERS, KIND_WORDS, LIGHTHOUSE_NEEDS, PASSENGER_KINDS, SUPPLY_GOODS } from '../../js/features/career/config.js';
import { cabinName, nameForChunk } from '../../js/features/career/names-model.js';
import { discoveryReport } from '../../js/features/career/query-model.js';
import { drawJob } from '../../js/features/career/job-model.js';
import { dockOfCabin } from '../../js/features/career/dock-wiring.js';
import { SCENIC } from '../../js/features/missions/config.js';
import { pickLandmarks, planTour } from '../../js/features/missions/scenic/sights-model.js';
import { planSightsAlong, sightArea } from '../../js/features/missions/skills/skills-model.js';
import { seededRand } from './helpers/fake-terrain.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { loadTerrain } from './helpers/load-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
loadClassicScripts('js/core/landmark-sites.js');
const cabins = createCabinSiteSearch(terrainHeight);
const search = globalThis.createLandmarkSearch(terrainHeight, cabins.chunkMayHaveCabin, []);
const CHUNK_M = 1000;
const HOME = { x: -526, z: 82 };

function realLandmarks(radius) {
  const found = [];
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const landmark = search.findLandmark(cx, cz, CHUNK_M);
      if (landmark) found.push(landmark);
    }
  }
  return found;
}
const world = realLandmarks(16);

/* ---------- names ---------- */

test('every kind the core places has a word and a name pattern', () => {
  for (const kind of search.kinds) {
    assert.ok(KINDS[kind], kind);
    assert.ok(kindWord(kind).length > 3);
  }
  assert.equal(kindWord('volcano'), '');
});

test('a landmark is named after its kind and its chunk, the same every time', () => {
  assert.equal(landmarkName({ kind: 'waterfall', cx: 1, cz: -3 }), nameRoot('waterfall', 1, -3) + ' Falls');
  assert.match(landmarkName({ kind: 'wreck', cx: 6, cz: 11 }), /^Wreck of the [A-Z][a-z]+$/);
  assert.match(landmarkName({ kind: 'lighthouse', cx: -1, cz: -2 }), / Head Light$/);
  assert.match(landmarkName({ kind: 'stacks', cx: 0, cz: 0 }), /^The .+ Stacks$/);
  assert.equal(landmarkName({ kind: 'glacier', cx: -4, cz: 1 }), landmarkName({ kind: 'glacier', cx: -4, cz: 1 }));
  for (const bad of [null, {}, { kind: 'volcano', cx: 0, cz: 0 }, { kind: 'wreck', cx: 0.5, cz: 0 }]) assert.equal(landmarkName(bad), '');
});

test('the roots are all different, and the real landmarks within 12 km of each other all have different names', () => {
  assert.equal(new Set(ROOTS).size, ROOTS.length);
  const names = world.map(landmarkName);
  for (const name of names) assert.ok(name.length > 5);
  for (let i = 0; i < world.length; i++) {
    for (let j = i + 1; j < world.length; j++) {
      if (Math.hypot(world[i].x - world[j].x, world[i].z - world[j].z) > 12000) continue;
      assert.notEqual(names[i], names[j], `${world[i].id} and ${world[j].id}`);
    }
  }
});

test('the words of a find: the first and the later ones', () => {
  const fall = { kind: 'waterfall', cx: 1, cz: -3, id: '1,-3' };
  const first = findReport(fall, 1);
  assert.equal(first.toast, 'Waterfall found: ' + landmarkName(fall));
  assert.equal(first.log.detail, 'your first landmark');
  assert.equal(findReport(fall, 4).log.title, 'Waterfall found · ' + landmarkName(fall));
  assert.equal(findReport(fall, 4).log.detail, '4 landmarks found');
});

test('a landmark as a sight for a tour: named, at its place, viewable from well above it', () => {
  for (const landmark of world.slice(0, 20)) {
    const sight = sightOf(landmark);
    assert.equal(sight.kind, 'landmark');
    assert.equal(sight.name, landmarkName(landmark));
    assert.equal(sight.x, landmark.x);
    assert.equal(sight.z, landmark.z);
    assert.ok(sight.y >= 20 && Number.isFinite(sight.y), `${landmark.kind}: y ${sight.y}`);
    assert.equal(sight.what, kindWord(landmark.kind).toLowerCase());
  }
});

/* ---------- finds ---------- */

test('finds: marked once, listed oldest first, saved and restored', () => {
  const state = createFinds();
  assert.equal(markFound(state, '1,-3', 2000), true);
  assert.equal(markFound(state, '-4,1', 1000), true);
  assert.equal(markFound(state, '1,-3', 3000), false, 'already found');
  assert.equal(markFound(state, 'nowhere', 3000), false);
  assert.deepEqual(foundIds(state), ['-4,1', '1,-3']);
  assert.equal(foundCount(state), 2);
  assert.equal(isFound(state, '1,-3'), true);
  assert.equal(isFound(state, '9,9'), false);
  const restored = restoreFinds(JSON.parse(JSON.stringify(serializeFinds(state))));
  assert.deepEqual(restored, state);
  assert.equal(restored.v, SAVE_VERSION);
  assert.deepEqual(parseLandmarkId('-4,1'), { cx: -4, cz: 1 });
  assert.equal(parseLandmarkId('4'), null);
});

test('a damaged save gives an empty or a cleaned state, never an error', () => {
  for (const bad of [null, undefined, 7, 'x', [], { found: 3 }, { found: [] }]) assert.deepEqual(restoreFinds(bad), createFinds());
  const cleaned = restoreFinds({ v: 1, found: { '1,2': { at: 5 }, 'x': { at: 1 }, '3,4': null, '5,6': { at: 'soon' } } });
  assert.deepEqual(cleaned.found, { '1,2': { at: 5 }, '5,6': { at: 0 } });
});

test('a landmark is found when the aircraft comes within range of it, not from high above; found ones are left out', () => {
  const state = createFinds();
  const landmarks = [{ id: '0,0', x: 500, y: 20, z: 500 }, { id: '3,0', x: 3500, y: 0, z: 500 }, { id: '0,3', x: 400, y: 0, z: 3600 }];
  assert.deepEqual(landmarksInRange(state, landmarks, { x: 0, y: 300, z: 0 }, 800).map(l => l.id), ['0,0']);
  assert.deepEqual(landmarksInRange(state, landmarks, { x: 0, y: 900, z: 0 }, 800), [], 'too high above it');
  assert.deepEqual(landmarksInRange(state, landmarks, { x: 0, z: 0 }, 300), []);
  assert.deepEqual(landmarksInRange(state, landmarks, { x: 1900, z: 500 }, 1700).map(l => l.id), ['0,0', '3,0'], 'nearest first');
  markFound(state, '0,0', 1);
  assert.deepEqual(landmarksInRange(state, landmarks, { x: 0, z: 0 }, 800), []);
  const radii = RANGE_SETTING.radiusM;
  assert.ok(radii.near < radii.normal && radii.normal < radii.far);
  for (const option of RANGE_SETTING.options) assert.ok(radii[option.value] > 0, option.value);
});

test('a settlement found from the air is kept with the finds, saved, but not counted as a landmark', () => {
  const state = createFinds();
  assert.equal(markFound(state, '2,3', 1000), true);
  assert.equal(markFound(state, '-1,4', 2000, true), true);
  assert.equal(markFound(state, '-1,4', 3000, true), false, 'already found');
  assert.equal(isSite(state, '-1,4'), true);
  assert.equal(isSite(state, '2,3'), false);
  assert.equal(isSite(state, '9,9'), false);
  assert.equal(foundCount(state), 1, 'only the landmark counts');
  assert.deepEqual(foundIds(state), ['2,3', '-1,4']);
  const restored = restoreFinds(JSON.parse(JSON.stringify(serializeFinds(state))));
  assert.deepEqual(restored, state);
  assert.equal(restoreFinds({ v: 1, found: { '1,1': { at: 4, site: 'yes' } } }).found['1,1'].site, undefined, 'only true counts');
});

test('a settlement found from the air reads like a landmark find; a plain cabin is no settlement', () => {
  for (const kind of ['village', 'lighthouse', 'logging', 'research', 'boat']) assert.ok(siteWord(kind), kind);
  assert.equal(siteWord('cabin'), '');
  assert.equal(siteWord(undefined), '');
  const named = sightingReport({ kind: 'village' }, 'Heron Harbour');
  assert.equal(named.toast, 'Fishing village found: Heron Harbour');
  assert.match(named.log.title, /Fishing village found · Heron Harbour/);
  const unnamed = sightingReport({ kind: 'boat' }, '');
  assert.equal(unnamed.toast, 'Fishing boat found');
  assert.equal(unnamed.log.title, 'Fishing boat found');
  // the same shape of report as a landmark's
  const landmark = findReport({ kind: 'waterfall', cx: 1, cz: 2, id: '1,2' }, 1);
  assert.deepEqual(Object.keys(named), Object.keys(landmark));
  assert.match(landmark.toast, /^Waterfall found: /);
});

/* ---------- the career: places that are more than a cabin ---------- */

test('a village, a lighthouse station, a camp, a station and a boat are named after what they are; a cabin as before', () => {
  const at = { cx: 2, cz: 0 };
  assert.equal(cabinName(Object.assign({ kind: 'cabin' }, at)), nameForChunk(2, 0));
  assert.equal(cabinName(at), nameForChunk(2, 0), 'a record without a kind');
  assert.equal(cabinName('2,0'), nameForChunk(2, 0), 'an id alone');
  const root = nameForChunk(2, 0).split(' ')[0];
  assert.equal(cabinName(Object.assign({ kind: 'village' }, at)), root + ' Harbour');
  assert.equal(cabinName(Object.assign({ kind: 'lighthouse' }, at)), root + ' Lighthouse');
  assert.equal(cabinName(Object.assign({ kind: 'boat' }, at)), 'MV ' + root);
  for (const kind of Object.keys(KIND_NAMES)) {
    assert.ok(KIND_WORDS[kind] && KIND_GOODS[kind].length >= 3 && KIND_PASSENGERS[kind].length >= 2, kind);
    assert.notEqual(cabinName(Object.assign({ kind }, at)), nameForChunk(2, 0));
  }
});

test('finding one says what it is; finding a cabin reads as it always did', () => {
  const home = { x: 0, z: 0 };
  const village = { id: '2,0', cx: 2, cz: 0, kind: 'village', x: 2856, z: 626 };
  const report = discoveryReport(village, 3, home);
  assert.match(report.toast, /^Fishing village found: .+ Harbour$/);
  assert.match(report.log.detail, /the 3rd place found$/);
  assert.match(report.log.title, /^Fishing village found · .+ Harbour$/);
  const cabin = discoveryReport({ id: '1,-1', cx: 1, cz: -1, kind: 'cabin', x: 1500, z: -900 }, 2, home);
  assert.match(cabin.toast, /^Cabin found: /);
  assert.match(cabin.log.detail, /the 2nd cabin found$/);
});

test('a dock knows its kind only when it is more than a cabin, and jobs to it carry what such a place needs', () => {
  const record = kind => ({ id: '2,0', cx: 2, cz: 0, kind, berthX: 10, berthZ: 20, approachHeadingDeg: 90 });
  assert.equal('kind' in dockOfCabin(record('cabin')), false);
  assert.equal(dockOfCabin(record('research')).kind, 'research');
  const origin = { id: 'home', name: 'Home', x: 0, z: 0 };
  const capacity = { cargoKg: 400, seats: 3 };
  const posting = dest => ({ id: 'j', origin, dest, capacity, special: false, newPlace: false, payFactor: 1 });
  for (let seed = 1; seed <= 40; seed++) {
    const toCabin = drawJob(seededRand(seed), posting({ id: '1,1', name: 'A', x: 3000, z: 0 }));
    const toStation = drawJob(seededRand(seed), posting({ id: '1,1', name: 'A', x: 3000, z: 0, kind: 'research' }));
    // the same draws: only the words differ
    assert.equal(toStation.kind, toCabin.kind);
    assert.equal(toStation.kg, toCabin.kg);
    assert.equal(toStation.pay, toCabin.pay);
    assert.equal('kind' in toStation.dest, false, 'the saved job keeps a site as it was');
    if (toCabin.kind === 'supply') {
      assert.ok(SUPPLY_GOODS.indexOf(toCabin.goods) >= 0);
      assert.ok(KIND_GOODS.research.indexOf(toStation.goods) >= 0, toStation.goods);
    } else {
      assert.ok(PASSENGER_KINDS.some(words => toCabin.goods.indexOf(words[0]) >= 0 || toCabin.goods.indexOf(words[1]) >= 0));
      assert.ok(KIND_PASSENGERS.research.some(words => toStation.goods.indexOf(words[0]) >= 0 || toStation.goods.indexOf(words[1]) >= 0), toStation.goods);
    }
  }
});

test('a lighthouse station on its cape is supplied with food and building materials, and nothing else', () => {
  const origin = { id: 'home', name: 'Home', x: 0, z: 0 };
  const capacity = { cargoKg: 400, seats: 3 };
  const dest = { id: '3,2', name: 'Skarvøy Lighthouse', x: 3000, z: 900, kind: 'lighthouse' };
  const seen = { food: new Set(), building: new Set() };
  for (let seed = 1; seed <= 120; seed++) {
    const job = drawJob(seededRand(seed), { id: 'j', origin, dest, capacity, special: false, newPlace: false, payFactor: 1 });
    if (job.kind !== 'supply') continue;
    const need = LIGHTHOUSE_NEEDS.food.indexOf(job.goods) >= 0 ? 'food' : LIGHTHOUSE_NEEDS.building.indexOf(job.goods) >= 0 ? 'building' : null;
    assert.ok(need, `${job.goods} is food or building material`);
    seen[need].add(job.goods);
  }
  assert.ok(seen.food.size >= 3 && seen.building.size >= 3, `food: ${[...seen.food]}; building: ${[...seen.building]}`);
  assert.deepEqual(KIND_GOODS.lighthouse, LIGHTHOUSE_NEEDS.food.concat(LIGHTHOUSE_NEEDS.building));
  assert.match(cabinName({ kind: 'lighthouse', cx: 3, cz: 2 }), / Lighthouse$/);
});

/* ---------- the scenic tour ---------- */

test('a scenic tour takes up to two landmarks near its route, drawn by the seed, and keeps their names', () => {
  const sights = world.map(sightOf);
  const picked = new Set();
  let routes = 0;
  for (const landmark of world.slice(0, 30)) {
    const from = { x: landmark.x - 2500, z: landmark.z - 600 };
    const to = { x: landmark.x + 2500, z: landmark.z + 600 };
    const area = sightArea(from, to);
    const near = sights.filter(sight => Math.hypot(sight.x - area.x, sight.z - area.z) <= area.radiusM);
    const tour = planSightsAlong(terrainHeight, from, to, seededRand(routes + 1), undefined, near);
    const landmarks = tour.filter(sight => sight.kind === 'landmark');
    if (tour[0].kind === 'view') continue; // too little around to name: plain viewpoints
    routes++;
    assert.ok(landmarks.length >= 1 && landmarks.length <= SCENIC.LANDMARK_SIGHTS, `${landmark.id}: ${landmarks.length} landmarks`);
    for (const sight of landmarks) {
      picked.add(sight.name);
      assert.ok(near.some(s => s.name === sight.name), 'a landmark near the route');
    }
    assert.equal(new Set(tour.map(sight => sight.name)).size, tour.length, 'every sight has its own name');
  }
  assert.ok(routes >= 10, `routes with a tour: ${routes}`);
  assert.ok(picked.size >= 3, `different tours show different landmarks: ${[...picked].join(', ')}`);
});

test('without landmarks a tour is the tour it always was', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    assert.deepEqual(planTour(terrainHeight, HOME, seededRand(seed), SCENIC, []), planTour(terrainHeight, HOME, seededRand(seed), SCENIC));
    const far = [{ kind: 'landmark', what: 'glacier', name: 'Far Glacier', x: 90000, z: 0, y: 100 }];
    assert.deepEqual(planTour(terrainHeight, HOME, seededRand(seed), SCENIC, far), planTour(terrainHeight, HOME, seededRand(seed), SCENIC), 'out of reach');
  }
  assert.deepEqual(pickLandmarks(HOME, [], () => { throw new Error('no draw'); }, SCENIC), []);
});

test('a find is taken back (a rewind to before it): not found, and it can be found again', async () => {
  const { unfind } = await import('../../js/features/landmarks/discovery-model.js');
  const state = createFinds();
  assert.equal(markFound(state, '1,-3', 2000), true);
  assert.equal(markFound(state, '-4,1', 3000, true), true);
  assert.equal(unfind(state, '-4,1'), true);
  assert.deepEqual([isFound(state, '-4,1'), isSite(state, '-4,1'), foundCount(state)], [false, false, 1]);
  assert.equal(unfind(state, '-4,1'), false, 'not found: nothing to take back');
  assert.equal(markFound(state, '-4,1', 4000), true, 'found again');
  assert.deepEqual(foundIds(state), ['1,-3', '-4,1']);
});
