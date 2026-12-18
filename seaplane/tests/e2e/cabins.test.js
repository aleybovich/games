// Shoreline cabins in the running game: the model on loaded chunks, the cleared site,
// the window glow at dusk and the marks on the nav map.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const CABIN_CHUNK = [1, -1]; // the cabin nearest to home

let game;
let cabin;
before(async () => {
  game = await launchGame();
  await game.startTask('free');
  cabin = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    const record = await sim.world.cabinInChunk(cx, cz);
    // park at the berth as a moored aircraft lies (along the dock head: nose out, tail to the dock, the float sterns
    // would be in the dock, which pushes them out), and let the terrain around it stream in (renderFrames waits for it)
    sim.debug.reset({ x: record.berthX, z: record.berthZ, headingDeg: record.berthHeadingDeg });
    await sim.debug.renderFrames(2);
    return record;
  }, CABIN_CHUNK);
});
after(() => game && game.close());

test('the berth is a place a floatplane can sit: afloat, upright, not aground', async () => {
  await game.advance(5);
  const state = await game.snapshot();
  assert.equal(state.crashed, false);
  assert.equal(state.onWater, true);
  assert.ok(Math.hypot(state.pos[0] - cabin.berthX, state.pos[2] - cabin.berthZ) < 3, 'it stays at the berth');
  assert.ok(Math.abs(state.bank) < 0.05 && Math.abs(state.pitch) < 0.15, 'floating level');
});

test('a loaded chunk carries its cabin record and a model: the full one near, the far one on coarse chunks', async () => {
  const seen = await game.evaluate(([cx, cz]) => {
    /* global chunks, chunkKey, CABIN_MODEL_MIN_SEGS, cabinMats, THREE */
    const sim = window.SeaplaneSim;
    const modelOf = rec => rec.group.children.find(child => child.isGroup) || null;
    const loaded = [];
    for (const rec of chunks.values()) {
      if (rec.cabin) loaded.push({ cx: rec.cx, cz: rec.cz, segs: rec.lod.segs, hasModel: !!modelOf(rec), far: !!(modelOf(rec) && modelOf(rec).userData.far) });
    }
    const rec = chunks.get(chunkKey(cx, cz));
    const model = modelOf(rec);
    const meshes = model.children.filter(child => child.isMesh);
    const timber = meshes.find(mesh => mesh.material === cabinMats.timber);
    timber.geometry.computeBoundingBox();
    const box = timber.geometry.boundingBox;
    return {
      loaded,
      minSegs: CABIN_MODEL_MIN_SEGS,
      record: rec.cabin,
      listed: sim.world.cabins().filter(c => c.cx === cx && c.cz === cz),
      materials: meshes.map(mesh => Object.keys(cabinMats).find(name => cabinMats[name] === mesh.material)),
      sprites: model.children.filter(child => child.isSprite).length,
      shadows: meshes.every(mesh => mesh.castShadow && mesh.receiveShadow),
      position: model.position.toArray(),
      chunkOrigin: rec.group.position.toArray(),
      // model space: +z runs along the dock, y is height above the sea
      timberBox: { minY: box.min.y, maxY: box.max.y, minZ: box.min.z, maxZ: box.max.z },
      facesWater: new THREE.Vector3(0, 0, 1).applyQuaternion(model.quaternion).toArray(),
    };
  }, CABIN_CHUNK);

  assert.deepEqual(seen.record, cabin, 'the chunk record is the record cabinInChunk gives');
  assert.deepEqual(seen.listed, [cabin], 'sim.world.cabins() lists it');
  assert.ok(seen.loaded.length >= 2, `cabins on loaded chunks: ${seen.loaded.length}`);
  for (const chunk of seen.loaded) {
    assert.equal(chunk.hasModel, true, `chunk (${chunk.cx},${chunk.cz}) has a model`);
    assert.equal(chunk.far, chunk.segs < seen.minSegs, `chunk (${chunk.cx},${chunk.cz}) at ${chunk.segs} segments: far model ${chunk.far}`);
  }

  // timber, glass and, under a slate roof, the roofing (a tiled, sod or tarred roof is timber-coloured, js/core/outpost-model.js)
  assert.ok(seen.materials.includes('timber') && seen.materials.includes('glass'), `meshes: ${seen.materials}`);
  assert.ok(seen.materials.length <= 3 && seen.materials.every(name => ['timber', 'roof', 'glass'].includes(name)), `meshes: ${seen.materials}`);
  assert.equal(seen.sprites, 1, 'and the halo of the dock lamp');
  assert.equal(seen.shadows, true);
  assert.ok(Math.abs(seen.chunkOrigin[0] + seen.position[0] - cabin.x) < 1e-6, 'placed at the cabin x');
  assert.ok(Math.abs(seen.chunkOrigin[2] + seen.position[2] - cabin.z) < 1e-6, 'placed at the cabin z');
  assert.equal(seen.position[1], 0, 'heights in the model are heights above the sea');
  assert.ok(Math.abs(seen.facesWater[0] - Math.cos(cabin.waterAngle)) < 1e-6, 'the front faces the water (x)');
  assert.ok(Math.abs(seen.facesWater[2] - Math.sin(cabin.waterAngle)) < 1e-6, 'the front faces the water (z)');

  const dockEndZ = Math.hypot(cabin.dockX - cabin.x, cabin.dockZ - cabin.z);
  assert.ok(seen.timberBox.maxZ > dockEndZ + 1 && seen.timberBox.maxZ < dockEndZ + 2, 'the dock reaches the dock end of the record');
  assert.ok(seen.timberBox.maxZ < dockEndZ + 6 - 3, 'and stops well short of the berth');
  assert.ok(seen.timberBox.minY >= -3.01 && seen.timberBox.minY < 0, 'the dock piles stand in the water');
  assert.ok(seen.timberBox.maxY > cabin.floorY + 4 && seen.timberBox.maxY < cabin.floorY + 12, `the roof, a chimney or a flagpole tops it: ${seen.timberBox.maxY - cabin.floorY}`);
});

test('the cabin stands clear of the drawn ground and its dock clear of the waves', async () => {
  const fit = await game.evaluate(([cx, cz]) => {
    /* global cabinFrame, cabinDockPlan, cabinHouseLook, walkLevels, cabinSites */
    const sim = window.SeaplaneSim;
    const site = chunks.get(chunkKey(cx, cz)).cabin;
    const frame = cabinFrame(site, sim.world.heightAt, cabinHouseLook(site));
    const levels = walkLevels(frame, cabinDockPlan(site, frame).walkEndZ);
    let lowestClearance = Infinity;
    let climbs = false;
    let tallestStep = 0;
    levels.forEach((level, i) => {
      const z = frame.porchFrontZ + (i + 0.5) * 0.3;
      lowestClearance = Math.min(lowestClearance, level - frame.ground(0, z));
      if (i > 0 && level > levels[i - 1] + 1e-9) climbs = true;
      if (i > 0) tallestStep = Math.max(tallestStep, levels[i - 1] - level);
    });
    return {
      floorY: frame.floorY,
      siteFloorY: site.floorY,
      first: levels[0],
      last: levels[levels.length - 1],
      deck: cabinSites.rule.dockDeckM,
      lowestClearance,
      climbs,
      tallestStep,
    };
  }, CABIN_CHUNK);
  assert.ok(fit.floorY >= fit.siteFloorY, 'the floor is never below the level the record gives');
  assert.ok(fit.first <= fit.floorY && fit.first > fit.floorY - 0.5, 'the steps leave the porch one step down');
  assert.equal(fit.last, fit.deck, 'and arrive at dock height');
  assert.ok(fit.deck >= 1, 'the dock deck is above the swell');
  assert.equal(fit.climbs, false, 'the walk never climbs toward the water');
  assert.ok(fit.lowestClearance > 0.2, `the walk clears the ground: ${fit.lowestClearance}`);
  assert.ok(fit.tallestStep < 0.45, `no step is taller than a step: ${fit.tallestStep}`);
});

test('trees and boulders are removed from the site and stay exactly where they were everywhere else', async () => {
  const result = await game.evaluate(async () => {
    /* global buildChunkData, CH */
    const sim = window.SeaplaneSim;
    const S = CH.size;
    const cabins = (await sim.world.cabinsWithin(0, 0, 9000)).slice(0, 8);
    const build = (cx, cz) => {
      const out = buildChunkData(cx, cz, 64, S, 2, 1, 1).out;
      return { trees: Array.from(out.trees || []), rocks: Array.from(out.rocks || []) };
    };
    const split = (list, stride) => {
      const items = [];
      for (let i = 0; i < list.length; i += stride) items.push(list.slice(i, i + stride).join(','));
      return items;
    };
    const report = [];
    for (const site of cabins) {
      const cleared = build(site.cx, site.cz);
      // the same chunk as it would be without a cabin
      const realFindSite = cabinSites.findSite;
      cabinSites.findSite = () => null;
      const untouched = build(site.cx, site.cz);
      cabinSites.findSite = realFindSite;
      const ox = site.cx * S;
      const oz = site.cz * S;
      const standsClear = (item, radiusPerSize) => {
        const v = item.split(',').map(Number);
        return cabinSites.keepsClearOfSite(site, ox + v[0], oz + v[2], v[3] * radiusPerSize);
      };
      const treesBefore = split(untouched.trees, 7);
      const rocksBefore = split(untouched.rocks, 8);
      report.push({
        chunk: [site.cx, site.cz],
        treesRemoved: treesBefore.length - cleared.trees.length / 7,
        rocksRemoved: rocksBefore.length - cleared.rocks.length / 8,
        treesAsExpected: JSON.stringify(split(cleared.trees, 7)) === JSON.stringify(treesBefore.filter(t => standsClear(t, 0.3))),
        rocksAsExpected: JSON.stringify(split(cleared.rocks, 8)) === JSON.stringify(rocksBefore.filter(r => standsClear(r, 1.3))),
      });
    }
    // the neighbours of a cabin's chunk hold none (never two side by side) and are built exactly as before
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => [cabins[0].cx + dx, cabins[0].cz + dz]);
    const plain = neighbours.map(([cx, cz]) => {
      const built = build(cx, cz);
      const realFindSite = cabinSites.findSite;
      cabinSites.findSite = () => null;
      const untouched = build(cx, cz);
      cabinSites.findSite = realFindSite;
      return { same: JSON.stringify(built) === JSON.stringify(untouched), rocks: built.rocks.length / 8 };
    });
    return { report, plain };
  });
  assert.ok(result.report.length >= 5);
  for (const chunk of result.report) {
    assert.equal(chunk.treesAsExpected, true, `trees of chunk ${chunk.chunk}`);
    assert.equal(chunk.rocksAsExpected, true, `boulders of chunk ${chunk.chunk}`);
  }
  const removed = result.report.reduce((sum, chunk) => sum + chunk.treesRemoved + chunk.rocksRemoved, 0);
  assert.ok(removed > 0, 'the sample includes sites that needed clearing');
  assert.ok(result.plain.every(chunk => chunk.same), 'chunks without a cabin are built as before');
  assert.ok(result.plain.some(chunk => chunk.rocks > 0), 'and keep their boulders');
});

test('windows and the dock lamp light up as daylight falls below 0.5 and are fully lit at 0.2', async () => {
  const glow = await game.evaluate(async () => {
    /* global cabinGlowLevel, CABIN_GLOW */
    const sim = window.SeaplaneSim;
    const read = () => ({ emissive: cabinMats.glass.emissiveIntensity, halo: cabinMats.halo.visible, haloOpacity: cabinMats.halo.opacity });
    const at = async daylight => {
      sim.env.sky.daylight = daylight;
      await sim.debug.renderFrames(2);
      return read();
    };
    const result = {
      levels: [1, 0.5, 0.35, 0.2, 0].map(cabinGlowLevel),
      full: CABIN_GLOW.emissiveIntensity,
      day: read(),
      dusk: await at(0.35),
      night: await at(0.1),
      dayAgain: await at(1),
    };
    return result;
  });
  const expected = [0, 0, 0.5, 1, 1];
  glow.levels.forEach((level, i) => assert.ok(Math.abs(level - expected[i]) < 1e-9, `glow ${level} instead of ${expected[i]}`));
  assert.deepEqual(glow.day, { emissive: 0, halo: false, haloOpacity: 0 }, 'dark windows in the default daylight');
  assert.ok(glow.dusk.emissive > 0 && glow.dusk.emissive < glow.full && glow.dusk.halo, 'half lit at dusk');
  assert.equal(glow.night.emissive, glow.full, 'fully lit when dark');
  assert.deepEqual(glow.dayAgain, glow.day, 'and dark again in the morning');
});

test('the nav map marks every loaded cabin with a square and a tick along its dock', async () => {
  const drawn = await game.evaluate(() => {
    /* global drawMapCabins, drawMap, setMap, MAP, mapView */
    const sim = window.SeaplaneSim;
    const calls = { rect: 0, lineTo: [], fill: 0, hulls: 0 };
    let inHull = false; // an anchored boat is drawn as a hull, between save() and restore()
    const recorder = {
      beginPath() {}, moveTo() {}, stroke() {}, translate() {}, rotate() {}, closePath() {},
      save() { inHull = true; calls.hulls++; },
      restore() { inHull = false; },
      lineTo(x, y) { if (!inHull) calls.lineTo.push([x, y]); },
      rect() { calls.rect++; },
      fill() { if (!inHull) calls.fill++; },
    };
    const project = (x, z) => [x, z];
    drawMapCabins(recorder, project, () => true, 1);
    // and the real map draws without complaint, with the nearest cabin inside the view
    setMap(true);
    drawMap();
    const onMap = sim.world.cabins().filter(c => mapView.inside(mapView.project(c.x, c.z), 0)).length;
    const ashore = sim.world.cabins().filter(c => c.kind !== 'boat');
    return {
      calls, cabins: ashore.map(c => [c.dockX, c.dockZ]), onMap, mapOn: MAP.on,
      boats: sim.world.cabins().length - ashore.length,
      lots: ashore.reduce((sum, c) => sum + c.lots.length, 0),
      settlements: ashore.filter(c => c.lots.length).length,
    };
  });
  assert.ok(drawn.cabins.length >= 2);
  assert.equal(drawn.calls.rect, drawn.cabins.length + drawn.lots, 'one square per cabin and per building of a settlement');
  assert.equal(drawn.calls.fill, drawn.cabins.length + drawn.settlements);
  assert.deepEqual(drawn.calls.lineTo, drawn.cabins, 'one tick per cabin, ending at its dock end');
  assert.equal(drawn.calls.hulls, drawn.boats, 'an anchored boat is a hull');
  assert.equal(drawn.mapOn, true);
  assert.ok(drawn.onMap >= 1, 'the cabin next to the aircraft is on the map');
});

test('no unexpected errors were logged', () => game.assertNoErrors());
