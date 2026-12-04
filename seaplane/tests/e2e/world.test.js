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
        'addFire', 'addGate', 'track', 'add', 'prepObj', 'cabins', 'cabinInChunk', 'shelterAt'].filter(name => typeof w[name] !== 'function'),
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
    /* global ENV_BLOCK, ENV_AT, hemi, sun, st */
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
        sunIntensity: sun.intensity,
        ambient: hemi.intensity,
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
  assert.equal(values.core.sunIntensity, values.sky.sunLightIntensity);
  assert.equal(values.core.ambient, values.sky.ambient);
  close(values.core.ambientSky, rgb(values.sky.ambientSkyColor), 'applied ambientSkyColor');
  close(values.core.ambientGround, rgb(values.sky.ambientGroundColor), 'applied ambientGroundColor');
  assert.deepEqual(values.aircraft, {
    emptyMassKg: 1560, payloadKg: 160, fuelKg: 180, fuelCapacityKg: 260, engine: { running: true, powerScale: 1 },
  });
  assert.equal(values.mass, 1900);
  assert.equal(values.thrustScale, 1);
  assert.equal(values.physicsMass, 1900);
});

test('no unexpected errors were logged', () => game.assertNoErrors());
