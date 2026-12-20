// The wooden docks in the running game (js/core/dock-model.js, dock-view.js) and the line of sight to the
// navigation target (js/core/sightline-model.js, target-sight.js): a dock at every cabin berth, few draw calls, no
// shader compiled when one first comes into view, and the target marker hollow behind a ridge, solid over water.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const CABIN_CHUNK = [1, -1]; // the cabin nearest to home: a boathouse and an L-shaped pier
const PONTOON_CHUNK = [2, 4]; // a boathouse and a floating head
const DRAW_CALLS_PER_DOCK = 4; // timber, roof, glass and the lamp's halo at most
const FLOATING_HEAD_CALLS = 2; // a floating head and its ramp ride the waves on their own, one mesh each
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

/** Page side: a cabin's dock as drawn, sampled by rays from above along its walk (dockWalk), and its cost. */
async function cabinDockSeen([cx, cz, drawCostSrc]) {
  /* global chunks, chunkKey, THREE */
  const cost = new Function(`return ${drawCostSrc}`)();
  const sim = window.SeaplaneSim;
  const r = await sim.world.cabinInChunk(cx, cz);
  sim.debug.reset({ x: r.berthX, z: r.berthZ, headingDeg: (r.approachHeadingDeg + 180) % 360 });
  await sim.debug.renderFrames(2); // the terrain streams in first
  const model = chunks.get(chunkKey(cx, cz)).group.children.find(child => child.isGroup);
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse(o => { if (o.isMesh) meshes.push(o); });
  const down = (x, z) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(meshes)[0];
    return hit ? hit.point.y : null;
  };
  // across the dock head, and halfway along every level leg of the walk on the pier
  const d = { x: Math.cos(r.waterAngle), z: Math.sin(r.waterAngle) };
  const legs = [];
  for (let i = 1; i < r.dockWalk.length - 1; i++) {
    const a = r.dockWalk[i - 1], b = r.dockWalk[i];
    if (a.y === b.y && a.y === 1.1 && Math.hypot(a.x - b.x, a.z - b.z) > 1) legs.push({ y: a.y, at: down((a.x + b.x) / 2, (a.z + b.z) / 2) });
  }
  return {
    record: r,
    head: down(r.dockX + d.x * 0.3, r.dockZ + d.z * 0.3),
    headSide: down(r.dockX - d.z * 3, r.dockZ + d.x * 3),
    legs,
    berth: down(r.berthX, r.berthZ),
    layers: model.layers.mask,
    cabin: cost(model),
  };
}

test('every cabin berth has its dock: deck at the record\'s height under the dock end, open water at the berth', async () => {
  const game = await launch({ size: SMALL });
  await game.startTask('free');
  const seen = await game.evaluate(cabinDockSeen, [...CABIN_CHUNK, drawCost.toString()]);
  const others = await game.evaluate(drawCostSrc => {
    /* global HOME_DOCK, buildMissionDock */
    const cost = new Function(`return ${drawCostSrc}`)();
    const sim = window.SeaplaneSim;
    return {
      home: cost(HOME_DOCK.group),
      mission: cost(buildMissionDock()),
      homeAtStart: [HOME_DOCK.group.position.x, HOME_DOCK.group.position.z],
      homeBerth: [sim.world.home.x, sim.world.home.z],
    };
  }, drawCost.toString());
  assert.equal(seen.record.dock, 'lpier');
  // planks are 6 cm thick on top of the deck frame: the first thing a ray from above meets is the deck top
  assert.ok(Math.abs(seen.head - seen.record.deckY) < 0.02, `the head deck at ${seen.head} m`);
  assert.ok(Math.abs(seen.headSide - seen.record.deckY) < 0.02, 'the head reaches 3 m to the side');
  assert.ok(seen.legs.length >= 3, `the L's legs: ${seen.legs.length}`);
  for (const leg of seen.legs) assert.ok(Math.abs(leg.at - leg.y) < 0.02, `the pier along the walk at ${leg.at} m`);
  assert.equal(seen.berth, null, 'nothing of the dock stands in the berth');
  assert.equal(seen.layers, 1, 'the dock is on the layer the camera draws');
  assert.ok(seen.cabin.calls <= DRAW_CALLS_PER_DOCK, `cabin and dock: ${seen.cabin.calls} draw calls`);
  // the home dock: the pier's four, and its pontoon and gangway, which ride the waves on their own
  assert.ok(others.home.calls <= DRAW_CALLS_PER_DOCK + 2, `home dock: ${others.home.calls} draw calls`);
  assert.ok(others.mission.calls <= DRAW_CALLS_PER_DOCK, `supply-run dock: ${others.mission.calls} draw calls`);
  for (const [name, c] of Object.entries({ cabin: seen.cabin, home: others.home, mission: others.mission })) {
    assert.ok(c.vertices < VERTICES_PER_DOCK, `${name}: ${c.vertices} vertices`);
  }
  assert.deepEqual(others.homeAtStart, others.homeBerth, 'the home dock is at the start');

  // a floating head rides the water at its deck height, the pier to it stands at the cabin docks' height
  const floating = await game.evaluate(cabinDockSeen, [...PONTOON_CHUNK, drawCost.toString()]);
  assert.equal(floating.record.dock, 'pontoon');
  assert.equal(floating.record.deckFloats, true);
  assert.ok(Math.abs(floating.head - floating.record.deckY) < 0.7, `the floating head at ${floating.head} m`);
  assert.ok(floating.legs.length >= 1);
  for (const leg of floating.legs) assert.ok(Math.abs(leg.at - leg.y) < 0.02, `the pier along the walk at ${leg.at} m`);
  assert.equal(floating.berth, null, 'nothing of the dock stands in the berth');
  assert.ok(floating.cabin.calls <= DRAW_CALLS_PER_DOCK + FLOATING_HEAD_CALLS, `cabin and floating dock: ${floating.cabin.calls} draw calls`);
  assert.ok(floating.cabin.vertices < VERTICES_PER_DOCK, `${floating.cabin.vertices} vertices`);
  game.assertNoErrors();
});

/** Page side: the home dock as drawn, sampled by rays from above, and the trees and boulders of the chunk it is in. */
async function homeDockSeen() {
  /* global HOME_DOCK, HOME_PLAN, START, homeToWorld, buildChunkData, CH, THREE, st */
  const sim = window.SeaplaneSim;
  await sim.startTask('free');
  await sim.debug.renderFrames(2);
  HOME_DOCK.group.updateMatrixWorld(true);
  const meshes = [];
  HOME_DOCK.group.traverse(o => { if (o.isMesh) meshes.push(o); });
  const down = (x, z) => {
    const p = homeToWorld(START, x, z);
    const hit = new THREE.Raycaster(new THREE.Vector3(p.x, 30, p.z), new THREE.Vector3(0, -1, 0)).intersectObjects(meshes)[0];
    return hit ? hit.point.y : null;
  };
  const P = HOME_PLAN;
  const cx = Math.floor(START.x / CH.size), cz = Math.floor(START.z / CH.size);
  const chunk = buildChunkData(cx, cz, 64, CH.size, 2, 1, 1).out;
  const near = (list, stride) => {
    const found = [];
    for (let i = 0; i < list.length; i += stride) {
      const x = cx * CH.size + list[i], z = cz * CH.size + list[i + 2];
      for (let s = P.platformX0; s <= P.pontoonX1; s += 1) {
        const q = homeToWorld(START, s, P.lineZ);
        if (Math.hypot(x - q.x, z - q.z) < 3) { found.push([x, z]); break; }
      }
    }
    return found;
  };
  return {
    plane: [st.pos.x, st.pos.z, st.heading],
    start: [START.x, START.z, START.heading * 180 / Math.PI],
    pier: down((P.pierX0 + P.pierX1) / 2, P.lineZ),
    platform: down((P.platformX0 + P.platformX1) / 2 + 1, P.lineZ + 2),
    pontoon: down((P.pontoonX0 + P.pontoonX1) / 2, -2),
    gangway: down(P.pierX1 + 1.8, P.lineZ),
    berth: down(0, 0),
    ahead: down(0, -12),
    inlandGround: terrainHeight(homeToWorld(START, P.platformX0, P.lineZ).x, homeToWorld(START, P.platformX0, P.lineZ).z),
    shoreM: -P.shoreX,
    trees: near(chunk.trees || [], 7),
    rocks: near(chunk.rocks || [], 8),
  };
}

test('home is a dock on the shore: the pier from the pontoon beside the aircraft to a platform on the beach', async () => {
  const game = await launch({ size: SMALL });
  const seen = await game.evaluate(homeDockSeen);
  assert.ok(Math.abs(seen.plane[0] - seen.start[0]) < 0.5 && Math.abs(seen.plane[1] - seen.start[1]) < 0.5, 'a flight starts at the home berth');
  assert.ok(Math.abs(seen.plane[2] - seen.start[2]) < 1, 'nose out along the take-off lane');
  assert.ok(seen.shoreM < 150, `the shore ${seen.shoreM.toFixed(1)} m from the berth`);
  assert.ok(Math.abs(seen.pier - 1.1) < 0.02, `the pier deck at ${seen.pier} m`);
  assert.ok(Math.abs(seen.platform - 1.1) < 0.6, `the platform (or what stands on it) at ${seen.platform} m`);
  assert.ok(seen.pontoon > -0.4 && seen.pontoon < 1.2, `the pontoon rides the water at ${seen.pontoon} m`);
  assert.ok(seen.gangway > seen.pontoon - 0.2 && seen.gangway < 1.2, `the gangway between them at ${seen.gangway} m`);
  assert.ok(seen.inlandGround > 0, 'the platform\'s inland edge on land');
  assert.equal(seen.berth, null, 'nothing of the dock under the aircraft');
  assert.equal(seen.ahead, null, 'nor ahead of it');
  assert.deepEqual(seen.trees, [], 'no tree on the pier or the platform');
  assert.deepEqual(seen.rocks, [], 'no boulder under them');
  game.assertNoErrors();
});

/**
 * Page side: a free flight from the home berth, full power at once (with `flaps`, and `yaw` rudder held),
 * rotating at 55 kt and climbing at 8 degrees for `seconds`. Reports how close any part of the aircraft came to the
 * home dock's solids (js/core/dock-collision.js): the deepest float or fuselage probe in them, and the least room
 * between the wing's chord line (and the fin top) and any solid under it.
 */
async function takeOffFromHome([seed, flaps, yaw, seconds]) {
  /* global collectDockSolids, playerShape, dockProbeDepth */
  const sim = window.SeaplaneSim;
  await sim.startTask('free', { seed });
  const home = sim.world.home;
  const solids = [], way = { nx: 0, nz: 0 };
  const v = new THREE.Vector3();
  let deepest = 0, leastRoom = Infinity, rotated = false, solidsNear = 0;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > 55) rotated = true;
    return { pitch: rotated ? Math.max(-0.5, Math.min(0.5, (8 * Math.PI / 180 - plane.pitch) * 3)) : 0, roll: 0, yaw, throttle: 1, flaps };
  });
  for (let t = 0; t < seconds && !sim.plane.crashed; t += 0.1) {
    sim.debug.advance(0.1);
    const p = sim.plane;
    const n = collectDockSolids(p.pos.x, p.pos.z, 14, solids);
    solidsNear = Math.max(solidsNear, n);
    for (const probe of playerShape().dockProbes) {
      v.copy(probe.p).applyQuaternion(p.q).add(p.pos);
      for (let k = 0; k < n; k++) deepest = Math.max(deepest, dockProbeDepth(solids[k], v.x, v.y, v.z, probe.r, probe.hh, way));
    }
    for (const point of playerShape().strikePts) {
      v.copy(point.p).applyQuaternion(p.q).add(p.pos);
      for (let k = 0; k < n; k++) {
        const s = solids[k];
        // a thin probe swept down from the wing point: the room left above the solid when it is under the point
        if (dockProbeDepth(s, v.x, s.cy, v.z, 0.05, s.hy + 0.01, way) > 0) leastRoom = Math.min(leastRoom, v.y - (s.cy + s.hy));
      }
    }
  }
  sim.debug.setPilot(null);
  const p = sim.plane;
  return {
    crashed: p.crashed, reason: p.crashReason, deepest, leastRoom, solidsNear, airborne: !p.onWater,
    from: Math.hypot(p.pos.x - home.x, p.pos.z - home.z),
  };
}

test('a full-power take-off from the home berth never touches the pontoon, the gangway, the pier, the shed or the lamp', async () => {
  const game = await launch({ size: SMALL });
  for (const [seed, flaps] of [[1, 1], [2, 1], [3, 0], [4, 2], [5, 1]]) {
    const run = await game.evaluate(takeOffFromHome, [seed, flaps, 0, 40]);
    const what = `seed ${seed}, flaps ${flaps}: ${JSON.stringify(run)}`;
    assert.equal(run.crashed, false, what);
    assert.ok(run.solidsNear > 0, 'the home dock is solid: ' + what);
    assert.equal(run.deepest, 0, 'no float or the fuselage against it: ' + what);
    assert.ok(run.leastRoom > 0.5, 'the wing well clear over it: ' + what);
    assert.ok(run.airborne && run.from > 400, 'off and away: ' + what);
  }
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
    game.assertNoErrors();
  });
}

/** Page side: the marker and nav map state for a target at (x, z) seen from the aircraft at (ax, az). */
async function sightOf([ax, az, tx, tz]) {
  const sim = window.SeaplaneSim;
  const headingDeg = (Math.atan2(tx - ax, -(tz - az)) * 180 / Math.PI + 360) % 360;
  sim.debug.reset({ x: ax, z: az, headingDeg });
  sim.map.setTarget({ x: tx, z: tz, label: 'Test' }, 'test');
  await sim.debug.renderFrames(4);
  const mk = document.getElementById('mk');
  const hint = document.getElementById('mk-s');
  const dist = document.getElementById('mk-k');
  return {
    shown: !mk.hidden,
    edge: mk.classList.contains('edge'),
    markerHidden: mk.classList.contains('los-hidden'),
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
  assert.equal(open.glyph, 'none', 'no mountain by the distance');
  assert.equal(open.hint, null);
  assert.equal(open.mapHidden, false);
  assert.notEqual(open.diamondFill, 'rgba(0, 0, 0, 0)', 'a solid diamond');

  const ridge = await game.evaluate(pointBehindRidge);
  assert.ok(ridge, 'there is a ridge near home to hide behind');
  const behind = await game.evaluate(sightOf, [0, 0, ridge.x, ridge.z]);
  assert.equal(behind.shown, true);
  assert.equal(behind.markerHidden, true, `hidden behind ${Math.round(ridge.highest)} m of terrain`);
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
