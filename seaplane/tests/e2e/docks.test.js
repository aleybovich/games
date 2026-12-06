// The wooden docks in the running game (js/core/dock-model.js, dock-view.js) and the line of sight to the
// navigation target (js/core/sightline-model.js, target-sight.js): a dock at every cabin berth, few draw calls, no
// shader compiled when one first comes into view, and the target marker hollow behind a ridge, solid over water.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const CABIN_CHUNK = [1, -1]; // the cabin nearest to home
const DRAW_CALLS_PER_DOCK = 4; // timber, roof, glass and the lamp's halo at most
const VERTICES_PER_DOCK = 40000;
const SMALL = { width: 400, height: 225 };

const games = [];
after(() => Promise.all(games.map(game => game.close())));
async function launch(options) {
  const game = await launchGame(options);
  games.push(game);
  return game;
}

/** Page side: the meshes and sprites of a group, counted as draw calls, and its vertices. */
function drawCost(group) {
  let calls = 0;
  let vertices = 0;
  group.traverse(o => {
    if (o.isMesh || o.isSprite) calls++;
    if (o.isMesh) vertices += o.geometry.attributes.position.count;
  });
  return { calls, vertices };
}

test('every cabin berth has its dock: deck at the record\'s height under the dock end, open water at the berth', async () => {
  const game = await launch({ size: SMALL });
  await game.startTask('free');
  const seen = await game.evaluate(async ([cx, cz, drawCostSrc]) => {
    /* global chunks, chunkKey, THREE, HOME_DOCK, buildMissionDock */
    const cost = new Function(`return ${drawCostSrc}`)();
    const sim = window.SeaplaneSim;
    const r = await sim.world.cabinInChunk(cx, cz);
    sim.debug.reset({ x: r.berthX, z: r.berthZ, headingDeg: (r.approachHeadingDeg + 180) % 360 });
    await sim.debug.renderFrames(10);
    await sim.debug.renderFrames(2);
    const model = chunks.get(chunkKey(cx, cz)).group.children.find(child => child.isGroup);
    model.updateMatrixWorld(true);
    const down = (x, z) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObjects(model.children.filter(child => child.isMesh))[0];
      return hit ? hit.point.y : null;
    };
    // across the dock head, and halfway along the pier
    const d = { x: Math.cos(r.waterAngle), z: Math.sin(r.waterAngle) };
    const pierX = (r.shoreX + r.dockX) / 2 - d.x * 1.5, pierZ = (r.shoreZ + r.dockZ) / 2 - d.z * 1.5;
    const mission = buildMissionDock();
    return {
      record: r,
      head: down(r.dockX + d.x * 0.3, r.dockZ + d.z * 0.3),
      headSide: down(r.dockX - d.z * 3, r.dockZ + d.x * 3),
      pier: down(pierX, pierZ),
      berth: down(r.berthX, r.berthZ),
      layers: model.layers.mask,
      cabin: cost(model),
      home: cost(HOME_DOCK.group),
      mission: cost(mission),
      homeAtStart: [HOME_DOCK.group.position.x, HOME_DOCK.group.position.z],
    };
  }, [...CABIN_CHUNK, drawCost.toString()]);
  // planks are 6 cm thick on top of the deck frame: the first thing a ray from above meets is the deck top
  assert.ok(Math.abs(seen.head - seen.record.deckY) < 0.02, `the head deck at ${seen.head} m`);
  assert.ok(Math.abs(seen.headSide - seen.record.deckY) < 0.02, 'the head reaches 3 m to the side');
  assert.ok(Math.abs(seen.pier - seen.record.deckY) < 0.02, `the pier deck at ${seen.pier} m`);
  assert.equal(seen.berth, null, 'nothing of the dock stands in the berth');
  assert.equal(seen.layers, 1, 'the dock is on the layer the camera draws');
  assert.ok(seen.cabin.calls <= DRAW_CALLS_PER_DOCK, `cabin and dock: ${seen.cabin.calls} draw calls`);
  assert.ok(seen.home.calls <= DRAW_CALLS_PER_DOCK, `home dock: ${seen.home.calls} draw calls`);
  assert.ok(seen.mission.calls <= DRAW_CALLS_PER_DOCK, `supply-run dock: ${seen.mission.calls} draw calls`);
  for (const [name, c] of Object.entries({ cabin: seen.cabin, home: seen.home, mission: seen.mission })) {
    assert.ok(c.vertices < VERTICES_PER_DOCK, `${name}: ${c.vertices} vertices`);
  }
  assert.deepEqual(seen.homeAtStart, [0, 0], 'the home dock is at the start');
  game.assertNoErrors();
});

/** Page side: draws a frame and counts the compiled programs. */
async function programsNow() {
  await window.SeaplaneSim.debug.renderFrames(1);
  return renderer.info.programs.length;
}

/** Page side: flies to a cabin far from home, waits for its model (full or far) and looks at its dock. */
async function meetFarDocks() {
  const sim = window.SeaplaneSim;
  const sites = (await sim.world.cabinsWithin(9000, -6000, 4000));
  const r = sites[0];
  const h = r.approachHeadingDeg * Math.PI / 180;
  sim.debug.reset({ x: r.berthX - Math.sin(h) * 120, z: r.berthZ + Math.cos(h) * 120, headingDeg: r.approachHeadingDeg });
  const modelOf = () => {
    const rec = chunks.get(chunkKey(r.cx, r.cz));
    return rec && rec.group.children.find(child => child.isGroup);
  };
  for (let i = 0; i < 60 && !(modelOf() && pending.size === 0 && chunkArrivalsWaiting() === 0); i++) await sim.debug.renderFrames(1);
  await sim.debug.renderFrames(2);
  let farModels = 0;
  for (const rec of chunks.values()) if (rec.group.children.some(child => child.isGroup && child.userData.far)) farModels++;
  return { programs: renderer.info.programs.length, model: !!modelOf(), farModels };
}

for (const quality of ['low', 'high']) {
  test(`no shader is compiled when a dock first comes into view (${quality})`, async () => {
    const game = await launch({ size: SMALL, storage: { 'ff.q': JSON.stringify(quality) } });
    await game.startTask('free', { seed: 1 });
    const before = await game.evaluate(programsNow);
    const met = await game.evaluate(meetFarDocks);
    assert.ok(met.model, 'the cabin and its dock were built');
    assert.ok(met.farModels >= 1, `far cabins carry the far level of detail: ${met.farModels}`);
    assert.equal(met.programs, before, 'every program the docks use was compiled while the game loaded');
    // the supply run's dock
    await game.startTask('cargo', { seed: 3 });
    const mission = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const dock = MAP.marks.find(m => m.k === 'dock');
      sim.debug.reset({ x: dock.x, z: dock.z + 40, headingDeg: 0 });
      await sim.debug.renderFrames(3);
      return renderer.info.programs.length;
    });
    assert.equal(mission, before, 'nor for the supply-run dock');
    game.assertNoErrors();
  });
}

/** Page side: the marker, heading box and nav map state for a target at (x, z) seen from the aircraft at (ax, az). */
async function sightOf([ax, az, tx, tz]) {
  const sim = window.SeaplaneSim;
  const headingDeg = (Math.atan2(tx - ax, -(tz - az)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset({ x: ax, z: az, headingDeg });
  sim.map.setTarget({ x: tx, z: tz, label: 'Test' }, 'test');
  await sim.debug.renderFrames(4);
  const mk = document.getElementById('mk');
  const hint = document.getElementById('mk-s');
  const dist = document.getElementById('h-dist');
  return {
    shown: !mk.hidden,
    edge: mk.classList.contains('edge'),
    markerHidden: mk.classList.contains('los-hidden'),
    chipHidden: document.getElementById('h-brg').classList.contains('los-hidden'),
    glyph: getComputedStyle(dist, '::before').content,
    hint: hint.hidden ? null : hint.textContent,
    mapHidden: targetHidden(),
    diamondFill: getComputedStyle(mk.querySelector('.d')).backgroundColor,
  };
}

/** Page side: a point about 2.5 km west of home with high ground between (the real terrain, sampled finely). */
function pointBehindRidge() {
  for (let deg = 200; deg <= 340; deg += 5) {
    const a = deg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);
    for (let d = 1500; d <= 4000; d += 250) {
      const x = dx * d, z = dz * d;
      if (terrainHeight(x, z) > -2) continue; // the target is on the water
      let highest = -Infinity;
      for (let s = 50; s < d - 50; s += 5) highest = Math.max(highest, terrainHeight(dx * s, dz * s));
      if (highest > 80) return { x, z, highest };
    }
  }
  return null;
}

test('the target marker is solid over open water and hollow, with a mountain, behind a ridge', async () => {
  const game = await launch({ size: 'phone' });
  await game.startTask('free');
  const open = await game.evaluate(sightOf, [0, 0, 0, -1500]);
  assert.equal(open.shown, true);
  assert.equal(open.edge, false);
  assert.equal(open.markerHidden, false, 'in view');
  assert.equal(open.chipHidden, false);
  assert.equal(open.glyph, 'none', 'no mountain by the distance');
  assert.equal(open.hint, null);
  assert.equal(open.mapHidden, false);
  assert.notEqual(open.diamondFill, 'rgba(0, 0, 0, 0)', 'a solid diamond');

  const ridge = await game.evaluate(pointBehindRidge);
  assert.ok(ridge, 'there is a ridge near home to hide behind');
  const behind = await game.evaluate(sightOf, [0, 0, ridge.x, ridge.z]);
  assert.equal(behind.shown, true);
  assert.equal(behind.markerHidden, true, `hidden behind ${Math.round(ridge.highest)} m of terrain`);
  assert.equal(behind.chipHidden, true, 'the heading box says so too');
  assert.notEqual(behind.glyph, 'none', 'with a mountain by the distance');
  assert.match(behind.hint, /^clear above [\d,]+ ft$/);
  assert.equal(behind.mapHidden, true, 'and the nav map');

  // climbing to the altitude the hint gives brings it into view
  const ft = Number(behind.hint.replace(/[^\d]/g, ''));
  const above = await game.evaluate(async ([x, z, y]) => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 0, headingDeg: (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360, y, speed: 50 });
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.7, flaps: 0 });
    await sim.debug.renderFrames(2);
    return document.getElementById('mk').classList.contains('los-hidden');
  }, [ridge.x, ridge.z, ft / 3.281 + 2.2 + 5]);
  assert.equal(above, false, `in view from ${ft} ft`);
  game.assertNoErrors();
});
