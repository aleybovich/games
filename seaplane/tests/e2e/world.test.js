// sim.world (scene access, terrain chunks, cabin lookups) and the default values of sim.env / sim.aircraft.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

test('sim.world offers the task helpers plus scene access', async () => {
  const world = await game.evaluate(() => {
    /* global THREE */
    const sim = window.SeaplaneSim;
    const w = sim.world;
    const marker = w.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    const inScene = marker.parent === w.scene;
    w.scene.remove(marker);
    return {
      functions: ['heightAt', 'waveAt', 'findWater', 'findShoreWater', 'findLand', 'addBuoy', 'addDock', 'addRing',
        'addFire', 'addGate', 'track', 'add', 'prepObj', 'cabins', 'cabinInChunk', 'cabinsWithin', 'shelterAt', 'crash',
      ].filter(name => typeof w[name] !== 'function'),
      isScene: w.scene instanceof THREE.Scene,
      inScene,
      chunkSize: w.chunkSize,
      home: w.home,
      seaLevelNearHome: w.heightAt(w.home.x, w.home.z) < 0,
      wave: typeof w.waveAt(10, 20),
    };
  });
  assert.deepEqual(world.functions, [], 'every documented helper is there');
  assert.equal(world.isScene, true);
  assert.equal(world.inScene, true);
  assert.equal(world.chunkSize, 1000);
  assert.equal(typeof world.home.x + typeof world.home.z + typeof world.home.heading, 'numbernumbernumber');
  assert.equal(world.seaLevelNearHome, true, 'the home position is on open water');
  assert.equal(world.wave, 'number');
});

test('objects a task tracks are removed when the task ends; sim.world.add objects stay', async () => {
  await game.startTask('free');
  const counts = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const kept = sim.world.add(new THREE.Object3D());
    const tracked = sim.world.track(new THREE.Object3D());
    sim.world.scene.add(tracked);
    const during = [kept.parent === sim.world.scene, tracked.parent === sim.world.scene];
    await sim.startTask('free');
    const afterwards = [kept.parent === sim.world.scene, tracked.parent === sim.world.scene];
    sim.world.scene.remove(kept);
    return { during, afterwards };
  });
  assert.deepEqual(counts.during, [true, true]);
  assert.deepEqual(counts.afterwards, [true, false]);
});

test('terrain streaming emits chunk:add and chunk:remove with the chunk record', async () => {
  await game.startTask('free');
  const seen = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const added = [];
    const removed = [];
    const describe = rec => ({ cx: rec.cx, cz: rec.cz, segs: rec.lod.segs, hasGroup: rec.group instanceof THREE.Group, cabin: rec.cabin || null });
    const offAdd = sim.on('chunk:add', rec => added.push(describe(rec)));
    const offRemove = sim.on('chunk:remove', rec => removed.push(describe(rec)));
    sim.debug.reset({ x: 40 * sim.world.chunkSize + 500, z: 500, headingDeg: 0 }); // far away: everything is rebuilt
    const deadline = performance.now() + 60000;
    while ((added.length < 9 || removed.length < 9) && performance.now() < deadline) {
      await sim.debug.renderFrames(1);
    }
    offAdd();
    offRemove();
    return { added, removed };
  });
  assert.ok(seen.added.length >= 9, `chunks added: ${seen.added.length}`);
  assert.ok(seen.removed.length >= 9, `chunks removed: ${seen.removed.length}`);
  assert.ok(seen.added.every(rec => Number.isInteger(rec.cx) && Number.isInteger(rec.cz) && rec.hasGroup && rec.segs > 0));
  assert.ok(seen.added.some(rec => rec.cx === 40 && rec.cz === 0), 'the chunk under the aircraft arrived');
  assert.ok(seen.removed.some(rec => rec.cx === 0 && rec.cz === 0), 'the chunk at home was let go');
});

test('a chunk asked for at another detail is not taken when the aircraft is back before it arrives', async () => {
  await game.startTask('free');
  const result = await game.evaluate(async () => {
    /* global st, chunks, pending, updateChunks, chunksOutOfDate, queryCabin */
    const sim = window.SeaplaneSim;
    await sim.debug.renderFrames(2);
    const home = { x: st.pos.x, z: st.pos.z };
    const before = new Map(chunks);
    updateChunks({ x: home.x + sim.world.chunkSize, z: home.z }); // a chunk east: the rings move, details change
    const asked = pending.size;
    const kept = [...before].filter(([key]) => chunks.has(key)); // the west edge was let go and is rebuilt anyway
    updateChunks(home); // back before the worker has answered
    // the worker answers in order: once this answer is in, so are the chunks asked for above
    await queryCabin(100000 + Math.floor(Math.random() * 100000), 7);
    await sim.debug.renderFrames(2);
    return {
      asked,
      kept: kept.length,
      replaced: kept.filter(([key, rec]) => chunks.get(key) !== rec).map(([key]) => key),
      outOfDate: chunksOutOfDate(st.pos),
    };
  });
  assert.ok(result.asked > 0, 'the move east asked for chunks');
  assert.ok(result.kept > 0);
  assert.deepEqual(result.replaced, [], 'no chunk was rebuilt from the stale answers');
  assert.equal(result.outOfDate, 0, 'every chunk at the detail of its ring');
});

test('cabinInChunk answers without loading the chunk, the same every time, on both threads and at every detail level', async () => {
  const result = await game.evaluate(async () => {
    /* global findCabin, buildChunkData, CH, worker */
    const sim = window.SeaplaneSim;
    const coords = [];
    for (let cx = -3; cx <= 3; cx++) for (let cz = -4; cz <= 2; cz++) coords.push([cx, cz]);
    const first = await Promise.all(coords.map(([cx, cz]) => sim.world.cabinInChunk(cx, cz)));
    const samePromise = sim.world.cabinInChunk(1, -1) === sim.world.cabinInChunk(1, -1);
    const onMainThread = coords.map(([cx, cz]) => findCabin(cx, cz, CH.size));
    // the chunk builder must report the same cabin at every level of detail, with or without trees and rocks
    const withCabin = coords.filter((c, i) => first[i]).slice(0, 3);
    const without = coords.filter((c, i) => !first[i]).slice(0, 2);
    const built = withCabin.concat(without).map(([cx, cz]) => ({
      asked: first[coords.findIndex(c => c[0] === cx && c[1] === cz)],
      levels: [[128, 2, 1], [64, 1, 1], [32, 1, 0], [16, 0, 0]].map(([segs, trees, rocks]) =>
        buildChunkData(cx, cz, segs, CH.size, trees, rocks, 1).out.cabin || null),
    }));
    return { first, samePromise, onMainThread, built, workerAlive: worker !== null, loaded: sim.world.cabins() };
  });
  assert.equal(result.workerAlive, true, 'the answers came from the terrain worker');
  assert.equal(result.samePromise, true, 'answers are cached');
  assert.deepEqual(result.first, result.onMainThread, 'worker and main thread agree');
  assert.ok(result.first.filter(Boolean).length >= 3, 'the chunks around home hold cabins');
  assert.equal(result.built.length, 5);
  for (const chunk of result.built) {
    chunk.levels.forEach(cabin => assert.deepEqual(cabin, chunk.asked, 'same cabin at every detail level'));
  }
  assert.ok(Array.isArray(result.loaded));
});

test('a cabin record says where the cabin, its dock, the berth and the way in are', async () => {
  const cabin = await game.evaluate(() => window.SeaplaneSim.world.cabinInChunk(1, -1));
  const numbers = ['cx', 'cz', 'x', 'y', 'z', 'floorY', 'padReliefM', 'waterAngle', 'dockHeadingDeg', 'shoreX', 'shoreZ', 'dockX',
    'dockZ', 'dockLengthM', 'deckY', 'berthX', 'berthZ', 'berthHeadingDeg', 'approachX', 'approachZ', 'approachHeadingDeg',
    'openWaterM', 'runwayM', 'runwayHeadingDeg', 'shelter'];
  const look = ['house', 'houseSide', 'dock', 'dockWalk', 'deckFloats']; // how it looks (ARCHITECTURE 4.7, PLAN row 46)
  assert.deepEqual(Object.keys(cabin).sort(), numbers.concat('id', 'kind', 'lots', look).sort(), 'the documented fields, no more and no less');
  assert.equal(typeof cabin.house, 'string', 'which buildings stand there');
  assert.equal(typeof cabin.dock, 'string', 'which dock');
  assert.ok(Array.isArray(cabin.dockWalk) && cabin.dockWalk.length >= 2, 'the walk from the door to the dock head');
  assert.equal(cabin.kind, 'cabin', 'what the place is: this one a plain cabin');
  assert.deepEqual(cabin.lots, [], 'a cabin has no other buildings');
  assert.equal(cabin.id, '1,-1', 'id is "cx,cz"');
  numbers.forEach(name => assert.ok(Number.isFinite(cabin[name]), name));
  assert.equal(cabin.cx, 1);
  assert.equal(cabin.cz, -1);
  assert.ok(cabin.x > 1000 && cabin.x < 2000 && cabin.z > -1000 && cabin.z < 0, 'world coordinates inside chunk (1, -1)');
  const heights = await game.evaluate(c => {
    const w = window.SeaplaneSim.world;
    return { cabin: w.heightAt(c.x, c.z), shore: w.heightAt(c.shoreX, c.shoreZ), dock: w.heightAt(c.dockX, c.dockZ), berth: w.heightAt(c.berthX, c.berthZ), approach: w.heightAt(c.approachX, c.approachZ) };
  }, cabin);
  assert.equal(heights.cabin, cabin.y, 'y is the ground height at the cabin');
  assert.ok(cabin.floorY > cabin.y && cabin.floorY < 9, 'the floor is levelled above the ground, not far above the sea');
  assert.ok(Math.abs(heights.shore) < 0.3, 'shoreX/shoreZ is on the waterline');
  assert.ok(heights.dock < -1.5 && heights.berth < -1.5 && heights.approach < -1.5, 'dock end, berth and approach point are on deep water');
  // heading convention: 0 = north = -z, 90 = east = +x; waterAngle is atan2(dz, dx) of the same direction
  const rad = cabin.dockHeadingDeg * Math.PI / 180;
  assert.ok(Math.abs(Math.cos(cabin.waterAngle) - Math.sin(rad)) < 1e-9 && Math.abs(Math.sin(cabin.waterAngle) + Math.cos(rad)) < 1e-9);
  const toBerth = Math.atan2(cabin.berthX - cabin.approachX, -(cabin.berthZ - cabin.approachZ)) * 180 / Math.PI;
  assert.ok(Math.abs(((toBerth - cabin.approachHeadingDeg + 540) % 360) - 180) < 1e-6, 'approachHeadingDeg leads from the approach point to the berth');
});

test('cabinsWithin lists the cabins around a point, nearest first; three or more lie within 6 km of home', async () => {
  const result = await game.evaluate(async () => {
    const w = window.SeaplaneSim.world;
    const near = await w.cabinsWithin(w.home.x, w.home.z, 6000);
    const one = await w.cabinInChunk(near[0].cx, near[0].cz);
    const none = await w.cabinsWithin(w.home.x, w.home.z, 200);
    return { near, one, none, home: w.home };
  });
  const distances = result.near.map(cabin => Math.hypot(cabin.x - result.home.x, cabin.z - result.home.z));
  assert.ok(result.near.length >= 3, `cabins within 6 km of home: ${result.near.length}`);
  assert.ok(distances.every(d => d <= 6000));
  assert.deepEqual(distances, distances.slice().sort((a, b) => a - b), 'nearest first');
  assert.deepEqual(result.one, result.near[0], 'the same records cabinInChunk gives');
  assert.deepEqual(result.none, [], 'none on the open water at home');
});

test('sim.env and sim.aircraft start with the values the core has always used', async () => {
  const values = await game.evaluate(() => {
    /* global ENV_BLOCK, ENV_AT, hemi, sun, st, LIGHT_UNITS */
    const sim = window.SeaplaneSim;
    const wind = sim.env.wind(100, 50, -200, 12, { x: 9, y: 9, z: 9 });
    const block = (name, size) => Array.from(ENV_BLOCK.slice(ENV_AT[name], ENV_AT[name] + size));
    return {
      wind,
      sea: sim.env.sea,
      sky: sim.env.sky,
      fog: sim.env.fog,
      aircraft: JSON.parse(JSON.stringify(sim.aircraft)),
      mass: sim.aircraft.totalMassKg(),
      thrustScale: sim.aircraft.thrustScale(),
      physicsMass: st.mass,
      // what the renderer has taken over from sim.env: the uniform block and the lights
      core: {
        sunDir: block('SUN_DIR', 3),
        sunColor: block('SUN_COLOR', 3),
        zenith: block('SKY_ZENITH', 3),
        mid: block('SKY_MID', 3),
        horizon: block('SKY_HORIZON', 3),
        sunHaze: block('SUN_HAZE', 3),
        fogColor: block('FOG_COLOR', 3),
        fogDensity: block('FOG_DENSITY', 1)[0],
        fogFalloff: block('FOG_FALLOFF', 1)[0],
        cloudEdge: block('CLOUD_EDGE', 1)[0],
        light: block('LIGHT', 3),
        sunLight: [sun.color.r, sun.color.g, sun.color.b],
        // three.js's lights are physical: the core hands a strength over times LIGHT_UNITS (js/core/lights.js)
        sunIntensity: sun.intensity / LIGHT_UNITS,
        ambient: hemi.intensity / LIGHT_UNITS,
        ambientSky: [hemi.color.r, hemi.color.g, hemi.color.b],
        ambientGround: [hemi.groundColor.r, hemi.groundColor.g, hemi.groundColor.b],
      },
    };
  });
  const rgb = c => [c.r, c.g, c.b];
  const close = (a, b, label) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${label}[${i}]: ${v} vs ${b[i]}`));
  const sunLength = Math.hypot(-0.55, 0.40, -0.73);
  assert.deepEqual(values.wind, { x: 0, y: 0, z: 0 });
  assert.deepEqual(values.sea, { swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 });
  // the original sun, sky and haze ...
  close([values.sky.sunDir.x, values.sky.sunDir.y, values.sky.sunDir.z], [-0.55, 0.40, -0.73], 'sunDir');
  close(rgb(values.sky.sunColor), [1.0, 0.86, 0.70], 'sunColor');
  close(rgb(values.sky.sunLightColor), [1.0, 0.91, 0.80], 'sunLightColor');
  assert.equal(values.sky.sunLightIntensity, 2.8);
  close(rgb(values.sky.zenithColor), [0.05, 0.14, 0.42], 'zenithColor');
  close(rgb(values.sky.midColor), [0.15, 0.32, 0.66], 'midColor');
  close(rgb(values.sky.horizonColor), [0.52, 0.65, 0.81], 'horizonColor');
  close(rgb(values.sky.sunHazeColor), [1.0, 0.80, 0.58], 'sunHazeColor');
  assert.equal(values.sky.horizonGlow, 0);
  assert.equal(values.sky.cloudCover, 0.5);
  assert.equal(values.sky.ambient, 0.52);
  close(rgb(values.sky.ambientSkyColor), [0.52, 0.64, 0.85], 'ambientSkyColor');
  close(rgb(values.sky.ambientGroundColor), [0.27, 0.25, 0.20], 'ambientGroundColor');
  assert.equal(values.sky.daylight, 1);
  assert.equal(values.fog.density, 0.00022, 'fog density follows the graphics quality (Fast here)');
  assert.equal(values.fog.heightFalloff, 1 / 1100);
  close(rgb(values.fog.color), rgb(values.sky.horizonColor), 'fog colour is the horizon colour');
  // ... and the renderer uses exactly these
  close(values.core.sunDir, [-0.55 / sunLength, 0.40 / sunLength, -0.73 / sunLength], 'applied sunDir');
  close(values.core.sunColor, rgb(values.sky.sunColor), 'applied sunColor');
  close(values.core.zenith, rgb(values.sky.zenithColor), 'applied zenithColor');
  close(values.core.mid, rgb(values.sky.midColor), 'applied midColor');
  close(values.core.horizon, rgb(values.sky.horizonColor), 'applied horizonColor');
  close(values.core.sunHaze, rgb(values.sky.sunHazeColor), 'applied sunHazeColor');
  close(values.core.fogColor, rgb(values.fog.color), 'applied fog colour');
  close([values.core.fogDensity, values.core.fogFalloff], [values.fog.density, values.fog.heightFalloff], 'applied fog');
  close([values.core.cloudEdge], [0.53], 'cloud threshold of the original sky');
  assert.deepEqual(values.core.light, [1, 1, 1], 'the default day is the reference for unlit surfaces');
  close(values.core.sunLight, rgb(values.sky.sunLightColor), 'applied sunLightColor');
  close([values.core.sunIntensity, values.core.ambient], [values.sky.sunLightIntensity, values.sky.ambient], 'applied light strengths');
  close(values.core.ambientSky, rgb(values.sky.ambientSkyColor), 'applied ambientSkyColor');
  close(values.core.ambientGround, rgb(values.sky.ambientGroundColor), 'applied ambientGroundColor');
  assert.deepEqual(values.aircraft, {
    airframe: 'beaver', emptyMassKg: 1560, payloadKg: 160, fuelKg: 180, fuelCapacityKg: 260, engine: { running: true, powerScale: 1, idleHold: null, switchedOff: false, idleStart: false, roughness: 0 },
    moor: null, liftScale: 1, dragScale: 1,
  });
  assert.equal(values.mass, 1900);
  assert.equal(values.thrustScale, 1);
  assert.equal(values.physicsMass, 1900);
});

test('sim.world.crash ends a flight with the reason given, once, and only while flying', async () => {
  await game.startTask('free', { seed: 1 });
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const events = [];
    const onCrash = event => events.push(event.reason);
    sim.on('crash', onCrash);
    const first = sim.world.crash('Hit a test object');
    const second = sim.world.crash('Hit it again');
    sim.debug.advance(3);
    sim.off('crash', onCrash);
    return { first, second, events, reason: sim.plane.crashReason, mode: sim.mode() };
  });
  assert.equal(seen.first, true);
  assert.equal(seen.second, false, 'one crash per flight');
  assert.deepEqual(seen.events, ['Hit a test object']);
  assert.equal(seen.reason, 'Hit a test object');
  assert.equal(seen.mode, 'result', 'the result screen follows');
  const shown = await game.evaluate(() => document.body.innerText.includes('Hit a test object.'));
  assert.equal(shown, true, 'the reason is on the result screen');
  const afterwards = await game.evaluate(() => window.SeaplaneSim.world.crash('Hit a test object'));
  assert.equal(afterwards, false, 'nothing to crash outside a flight');
});

test('no unexpected errors were logged', () => game.assertNoErrors());
