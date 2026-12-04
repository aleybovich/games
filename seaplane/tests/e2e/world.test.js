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
        'addFire', 'addGate', 'track', 'add', 'prepObj', 'cabins', 'cabinInChunk'].filter(name => typeof w[name] !== 'function'),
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
      await sim.debug.renderFrames(8);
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

test('cabinInChunk answers without loading the chunk, the same every time, and agrees with the terrain builder', async () => {
  const result = await game.evaluate(async () => {
    /* global findCabin, buildChunkData, CH, cabinRecord */
    const sim = window.SeaplaneSim;
    const coords = [];
    for (let cx = 100; cx < 106; cx++) for (let cz = -53; cz < -47; cz++) coords.push([cx, cz]);
    const first = await Promise.all(coords.map(([cx, cz]) => sim.world.cabinInChunk(cx, cz)));
    const samePromise = sim.world.cabinInChunk(100, -53) === sim.world.cabinInChunk(100, -53);
    const onMainThread = coords.map(([cx, cz]) => {
      const found = findCabin(cx, cz, CH.size, null);
      return found ? cabinRecord(cx, cz, found) : null;
    });
    // the chunk builder must report the same cabin at every level of detail
    const built = coords.slice(0, 6).map(([cx, cz]) => [128, 64, 32].map(segs => {
      const cabin = buildChunkData(cx, cz, segs, CH.size, 0, 1, 1).out.cabin;
      return cabin ? cabinRecord(cx, cz, Array.from(cabin)) : null;
    }));
    return { first, samePromise, onMainThread, built, loaded: sim.world.cabins() };
  });
  assert.equal(result.samePromise, true, 'answers are cached');
  assert.deepEqual(result.first, result.onMainThread, 'worker and main thread agree');
  result.built.forEach((levels, i) => {
    levels.forEach(cabin => assert.deepEqual(cabin, result.first[i], 'same cabin at every detail level'));
  });
  assert.ok(Array.isArray(result.loaded));
});

test('a cabin record gives world coordinates and the end of its dock', async () => {
  const record = await game.evaluate(() => cabinRecord(3, -2, [400, 2.5, 250, Math.PI / 2]));
  assert.equal(record.cx, 3);
  assert.equal(record.cz, -2);
  assert.equal(record.x, 3400);
  assert.equal(record.y, 2.5);
  assert.equal(record.z, -1750);
  assert.equal(record.waterAngle, Math.PI / 2);
  assert.ok(Math.abs(record.dockX - 3400) < 1e-9, 'water angle pi/2 points along +z');
  assert.ok(Math.abs(record.dockZ - (-1750 + 20)) < 1e-9);
});

test('the cabin sampler reads the same heights from a finest-detail chunk grid as it computes itself', async () => {
  const difference = await game.evaluate(() => {
    /* global makeCabinGridSampler, terrainHeight, CABIN_RULE */
    const S = CH.size;
    const n = CABIN_RULE.gridSegs;
    const step = S / n;
    const W = n + 3;
    const cx = 7;
    const cz = -3;
    const grid = new Float32Array(W * W); // laid out as buildChunkData does
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) grid[j * W + i] = terrainHeight(cx * S + (i - 1) * step, cz * S + (j - 1) * step);
    const fromGrid = makeCabinGridSampler(cx, cz, S, grid);
    const lazy = makeCabinGridSampler(cx, cz, S, null);
    let worst = 0;
    for (let k = 0; k < 400; k++) {
      const x = 60 + ((k * 7919) % 880);
      const z = 60 + ((k * 104729) % 880);
      worst = Math.max(worst, Math.abs(fromGrid.hAt(x, z) - lazy.hAt(x, z)), Math.abs(fromGrid.slopeAt(x, z) - lazy.slopeAt(x, z)));
    }
    return worst;
  });
  assert.equal(difference, 0);
});

test('sim.env and sim.aircraft start with the values the core has always used', async () => {
  const values = await game.evaluate(() => {
    /* global SUN_DIR, SUN_COL, SUN_LIGHT, HOR, SUNHAZE, FOG_A, FOG_B, hemi, sun, st */
    const sim = window.SeaplaneSim;
    const wind = sim.env.wind(100, 50, -200, 12, { x: 9, y: 9, z: 9 });
    const length = Math.hypot(sim.env.sky.sunDir.x, sim.env.sky.sunDir.y, sim.env.sky.sunDir.z);
    return {
      wind,
      sea: sim.env.sea,
      sky: sim.env.sky,
      fog: sim.env.fog,
      aircraft: JSON.parse(JSON.stringify(sim.aircraft)),
      mass: sim.aircraft.totalMassKg(),
      thrustScale: sim.aircraft.thrustScale(),
      physicsMass: st.mass,
      core: {
        sunDir: [SUN_DIR.x, SUN_DIR.y, SUN_DIR.z],
        sunDirFromEnv: [sim.env.sky.sunDir.x / length, sim.env.sky.sunDir.y / length, sim.env.sky.sunDir.z / length],
        sunColor: [SUN_COL.x, SUN_COL.y, SUN_COL.z],
        sunLight: [SUN_LIGHT.r, SUN_LIGHT.g, SUN_LIGHT.b],
        sunIntensity: sun.intensity,
        horizon: HOR,
        sunHaze: SUNHAZE,
        fogDensity: FOG_A,
        fogFalloff: FOG_B,
        ambient: hemi.intensity,
        ambientSky: [hemi.color.r, hemi.color.g, hemi.color.b],
        ambientGround: [hemi.groundColor.r, hemi.groundColor.g, hemi.groundColor.b],
      },
    };
  });
  const rgb = c => [c.r, c.g, c.b];
  const close = (a, b, label) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${label}[${i}]: ${v} vs ${b[i]}`));
  assert.deepEqual(values.wind, { x: 0, y: 0, z: 0 });
  assert.deepEqual(values.sea, { swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 });
  close(values.core.sunDirFromEnv, values.core.sunDir, 'sunDir');
  close(rgb(values.sky.sunColor), values.core.sunColor, 'sunColor');
  close(rgb(values.sky.sunLightColor), values.core.sunLight, 'sunLightColor');
  assert.equal(values.sky.sunLightIntensity, values.core.sunIntensity);
  close(rgb(values.sky.horizonColor), values.core.horizon, 'horizonColor');
  close(rgb(values.sky.sunHazeColor), values.core.sunHaze, 'sunHazeColor');
  assert.equal(values.sky.ambient, values.core.ambient);
  close(rgb(values.sky.ambientSkyColor), values.core.ambientSky, 'ambientSkyColor');
  close(rgb(values.sky.ambientGroundColor), values.core.ambientGround, 'ambientGroundColor');
  assert.equal(values.sky.daylight, 1);
  assert.equal(values.fog.density, values.core.fogDensity, 'fog density follows the graphics quality');
  assert.equal(values.fog.heightFalloff, values.core.fogFalloff);
  close(rgb(values.fog.color), values.core.horizon, 'fog colour is the horizon colour');
  assert.deepEqual(values.aircraft, {
    emptyMassKg: 1560, payloadKg: 160, fuelKg: 180, fuelCapacityKg: 260, engine: { running: true, powerScale: 1 },
  });
  assert.equal(values.mass, 1900);
  assert.equal(values.thrustScale, 1);
  assert.equal(values.physicsMass, 1900);
});

test('no unexpected errors were logged', () => game.assertNoErrors());
