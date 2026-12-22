// Landmarks and settlements in the running game: the models on loaded chunks, that they are solid, that nothing
// compiles a shader when one comes into view, the lighthouse's light at dusk, finding a landmark (toast, save,
// service), and the berths of a village and of an anchored boat.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

// the nearest of each kind to home (tests/unit/landmark-sites.test.js checks that the world holds every kind)
const LANDMARKS = { lighthouse: [-1, -2], glacier: [-2, 1], waterfall: [2, -3], cannery: [-2, 4], hotspring: [-5, 2], stacks: [-1, -4], wreck: [-5, -3] };
const SITES = { village: [2, 0], lighthouse: [3, 2], boat: [0, -4], research: [-2, 5] };

let game;
before(async () => {
  game = await launchGame();
  await game.startTask('free');
});
after(() => game && game.close());

/** Page side: the aircraft high over a landmark (so it is not found by the way), its chunk loaded and drawn. */
async function visitLandmark([cx, cz]) {
  /* global chunks, chunkKey, renderer */
  const sim = window.SeaplaneSim;
  const record = sim.world.landmarkInChunk(cx, cz);
  if (!record) return null;
  sim.debug.reset({ x: record.x + 30, z: record.z + 30, headingDeg: 0, y: 5000, speed: 50 });
  await sim.debug.renderFrames(2);
  const rec = chunks.get(chunkKey(cx, cz));
  const model = rec && rec.group.children.find(child => child.isGroup);
  const meshes = [];
  if (model) model.traverse(o => { if (o.isMesh) meshes.push(o.geometry.attributes.position.count); });
  return {
    record,
    loaded: sim.world.landmarks().some(l => l.id === record.id),
    onChunk: !!(rec && rec.landmark && rec.landmark.id === record.id),
    meshes,
    solids: sim.world.docksNear(record.x, record.z, 150),
    programs: renderer.info.programs.length,
  };
}

test('every kind of landmark is in the world near enough to fly to, each with a model on its chunk', async () => {
  const programsAtHome = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    await sim.debug.renderFrames(3);
    return renderer.info.programs.length;
  });
  for (const [kind, chunk] of Object.entries(LANDMARKS)) {
    const seen = await game.evaluate(visitLandmark, chunk);
    assert.ok(seen, `${kind}: a landmark in chunk ${chunk}`);
    assert.equal(seen.record.kind, kind);
    assert.ok(seen.loaded && seen.onChunk, `${kind}: its chunk carries it`);
    assert.ok(seen.meshes.length >= 1 && seen.meshes.every(count => count > 0), `${kind}: meshes ${seen.meshes}`);
    assert.equal(seen.programs, programsAtHome, `${kind}: no shader compiled when it came into view`);
    if (['lighthouse', 'stacks', 'wreck', 'cannery'].includes(kind)) assert.ok(seen.solids.length >= 1, `${kind} is solid`);
  }
  game.assertNoErrors();
});

test('a lighthouse is solid to its top: flying into the tower is a crash, flying over it is not', async () => {
  const run = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    const light = sim.world.landmarkInChunk(cx, cz);
    const fly = async height => {
      // from the south, 220 m out, level at `height`
      sim.debug.reset({ x: light.x, z: light.z + 220, headingDeg: 0, y: height, speed: 50 });
      await sim.debug.loadTerrain();
      sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, flaps: 0 });
      for (let t = 0; t < 7 && !sim.plane.crashed; t += 0.25) sim.debug.advance(0.25);
      return { crashed: sim.plane.crashed, reason: sim.plane.crashReason, z: sim.plane.pos.z - light.z, y: sim.plane.pos.y };
    };
    const top = light.groundHigh + light.heightM;
    const run = { top, into: await fly(light.groundHigh + light.heightM * 0.6), over: await fly(top + 45) };
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 }); // the controls set stay set
    return run;
  }, LANDMARKS.lighthouse);
  assert.equal(run.into.crashed, true, `at 60% of the tower's height: ${JSON.stringify(run.into)}`);
  assert.match(run.into.reason, /struck the lighthouse$/i, 'the crash names what was struck');
  assert.ok(Math.abs(run.into.z) < 25, `it crashed at the tower (z ${run.into.z.toFixed(1)})`);
  assert.equal(run.over.crashed, false, `45 m over the top: ${JSON.stringify(run.over)}`);
});

test('flying into a sea stack is striking rocks, not a dock', async () => {
  const run = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    await sim.startTask('free');
    const stacks = sim.world.landmarkInChunk(cx, cz);
    const giant = stacks.pillars[0];
    sim.debug.reset({ x: giant.x, z: giant.z + 220, headingDeg: 0, y: giant.h * 0.5, speed: 50 });
    await sim.debug.loadTerrain();
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, flaps: 0 });
    for (let t = 0; t < 7 && !sim.plane.crashed; t += 0.25) sim.debug.advance(0.25);
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
    // how far the aircraft is from the side of the nearest pillar (another may stand in the way of the giant)
    const p = sim.plane.pos;
    const clear = Math.min(...stacks.pillars.map(pillar => Math.hypot(p.x - pillar.x, p.z - pillar.z) - pillar.r));
    return { crashed: sim.plane.crashed, reason: sim.plane.crashReason, clear };
  }, LANDMARKS.stacks);
  assert.equal(run.crashed, true, JSON.stringify(run));
  assert.match(run.reason, /struck rocks$/i);
  assert.ok(run.clear < 15, `it crashed at a pillar (${run.clear.toFixed(1)} m from its side)`);
});

test('the lighthouse is dark by day and turns its light at night', async () => {
  const seen = await game.evaluate(async ([cx, cz]) => {
    /* global landmarkMats, BEACONS */
    const sim = window.SeaplaneSim;
    const light = sim.world.landmarkInChunk(cx, cz);
    const atmosphere = sim.service('atmosphere');
    sim.debug.reset({ x: light.x + 200, z: light.z + 200, headingDeg: 315, y: 2500, speed: 50 });
    const look = async hours => {
      atmosphere.setTime(hours);
      await sim.debug.renderFrames(3);
      const lit = BEACONS.filter(entry => entry.flash.visible);
      const turnA = BEACONS.length ? BEACONS[0].turn.rotation.y : 0;
      sim.debug.advance(1);
      await sim.debug.renderFrames(1);
      return { opacity: landmarkMats.beam.opacity, lit: lit.length, turned: BEACONS.length ? BEACONS[0].turn.rotation.y - turnA : 0, programs: renderer.info.programs.length };
    };
    const day = await look(13);
    const night = await look(23.5);
    atmosphere.setTime(13);
    await sim.debug.renderFrames(1);
    return { beacons: BEACONS.length, day, night };
  }, LANDMARKS.lighthouse);
  assert.ok(seen.beacons >= 1, 'a lamp is registered');
  assert.equal(seen.day.opacity, 0);
  assert.equal(seen.day.lit, 0);
  assert.ok(seen.night.opacity > 0.05, `beam opacity at night ${seen.night.opacity}`);
  assert.ok(seen.night.lit >= 1);
  assert.ok(Math.abs(seen.night.turned) > 0.1, `the beam turns (${seen.night.turned})`);
  assert.equal(seen.night.programs, seen.day.programs, 'the light compiles no shader');
});

test('flying within range finds a landmark once: a toast, the save, the service and the map layer', async () => {
  const out = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    await sim.startTask('free'); // a fresh flight: an earlier test ended in a crash
    const landmarks = sim.service('landmarks');
    const fall = sim.world.landmarkInChunk(cx, cz);
    const toasts = [], events = [];
    // the toast is up when the event comes (the feature shows it first)
    const toast = document.getElementById('toast');
    const offFound = sim.on('landmark:found', l => { events.push(l); toasts.push(toast.textContent + ' / ' + toast.dataset.kind); });
    const before = landmarks.found().length;
    // far off first, high over whatever lies there: nothing; then toward it from over the fjord at 300 m
    const headingDeg = (fall.headingDeg + 180) % 360;
    sim.debug.reset({ x: fall.x + fall.dirX * 2500, z: fall.z + fall.dirZ * 2500, headingDeg, y: 1500, speed: 50 });
    await sim.debug.loadTerrain();
    sim.debug.advance(1);
    const farFinds = events.length;
    sim.debug.reset({ x: fall.x + fall.dirX * 600, z: fall.z + fall.dirZ * 600, headingDeg, y: 300, speed: 50 });
    await sim.debug.loadTerrain();
    sim.debug.advance(1.5);
    const afterFirst = events.length;
    sim.debug.advance(2);
    await sim.debug.renderFrames(2); // the nav map draws the layer
    offFound();
    return {
      name: landmarks.nameOf(fall), before, farFinds, afterFirst, events, toasts,
      crashed: sim.plane.crashed, found: landmarks.found(), isFound: landmarks.isFound(fall.id), saved: sim.store.get('landmarks', null),
      sights: landmarks.sights(sim.world.home.x, sim.world.home.z, 5600).length,
    };
  }, LANDMARKS.waterfall);
  assert.equal(out.crashed, false);
  assert.equal(out.farFinds, 0, 'nothing found from 2.5 km away');
  assert.equal(out.afterFirst, 1, 'found on coming within range');
  assert.equal(out.events.length, 1, 'and only once');
  assert.match(out.name, / Falls$/);
  assert.equal(out.events[0].name, out.name);
  assert.equal(out.events[0].what, 'Waterfall');
  assert.deepEqual(out.toasts, ['Waterfall found: ' + out.name + ' / good']);
  assert.equal(out.isFound, true);
  assert.equal(out.found.length, out.before + 1);
  assert.ok(out.saved && out.saved.found[`${LANDMARKS.waterfall}`], 'saved');
  assert.ok(out.sights >= 3, `landmarks in reach of a scenic tour from home: ${out.sights}`);
  game.assertNoErrors();
});

test('a landmark found after the moment a rewind goes back to is not found; flown past again it is found once', async () => {
  const out = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    await sim.startTask('free');
    const landmarks = sim.service('landmarks');
    const mark = sim.world.landmarkInChunk(cx, cz);
    const toast = document.getElementById('toast');
    const events = [];
    const offFound = sim.on('landmark:found', l => events.push(l.id));
    const state = () => ({
      found: landmarks.isFound(mark.id), count: landmarks.found().length, saved: !!(sim.store.get('landmarks', null) || { found: {} }).found[mark.id],
      toast: toast.classList.contains('on') ? toast.textContent : null, events: events.length, crashed: sim.plane.crashed, time: sim.plane.time,
    });
    /** The aircraft put some 600 m from the landmark, 500 m up, then 2 s of flight. */
    const flyBy = async () => {
      sim.plane.pos.set(mark.x + 200, 500, mark.z + 200);
      await sim.debug.loadTerrain();
      sim.debug.advance(2);
    };
    // high over it: not found in 3 s of flight
    sim.debug.reset({ x: mark.x + 30, z: mark.z + 30, headingDeg: 0, y: 5000, speed: 50 });
    await sim.debug.loadTerrain();
    sim.debug.advance(3);
    const high = state();
    await flyBy();
    const found = state();
    const info = sim.rewind(3);
    const back = state();
    await flyBy();
    const again = state();
    offFound();
    return { high, found, info, back, again, y: sim.plane.pos.y };
  }, LANDMARKS.cannery); // no earlier test flew near it
  assert.deepEqual([out.high.found, out.high.saved, out.high.events], [false, false, 0], 'not found from 5 km up');
  assert.deepEqual([out.found.found, out.found.saved, out.found.events, out.found.crashed], [true, true, 1, false], 'found on the fly-by');
  assert.match(out.found.toast, / found: /);
  assert.ok(out.info.toTime < out.high.time + 0.01, 'a moment before the fly-by');
  assert.deepEqual([out.back.found, out.back.saved, out.back.count], [false, false, out.high.count], 'after the rewind it is not found, in the game and in the save');
  assert.equal(out.back.toast, null, 'and the note of the find is gone');
  assert.deepEqual([out.again.found, out.again.saved, out.again.count, out.again.events], [true, true, out.found.count, 2],
    'found again: once in the save, told each time it happened');
  game.assertNoErrors();
});

test('flying near a settlement finds it from the air, with a toast like a landmark\'s, once, and keeps it on the map', async () => {
  const out = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    await sim.startTask('free');
    const landmarks = sim.service('landmarks');
    const village = await sim.world.cabinInChunk(cx, cz);
    const toasts = [], events = [];
    // the toast is up when the event comes (the feature shows it first)
    const toast = document.getElementById('toast');
    const offFound = sim.on('settlement:found', e => { events.push(e); toasts.push(toast.textContent); });
    // over the water off it, 350 m up, flying toward it (in range, 800 m, about 8 s later)
    const outX = Math.cos(village.waterAngle), outZ = Math.sin(village.waterAngle);
    const headingDeg = (Math.atan2(-outX, outZ) * 180 / Math.PI + 360) % 360;
    sim.debug.reset({ x: village.x + outX * 1100, z: village.z + outZ * 1100, headingDeg, y: 350, speed: 50 });
    await sim.debug.loadTerrain();
    sim.debug.advance(1);
    const far = events.length;
    sim.debug.advance(11);
    await sim.debug.renderFrames(1);
    const first = events.length;
    sim.debug.advance(3);
    offFound();
    const career = sim.service('career');
    return {
      far, first, events, toasts,
      sighted: landmarks.sighted().map(site => site.id), id: village.id, saved: sim.store.get('landmarks', null),
      name: career ? career.cabinName(village) : '', crashed: sim.plane.crashed,
    };
  }, SITES.village);
  assert.equal(out.crashed, false);
  assert.equal(out.far, 0, 'not from 1.1 km out');
  assert.equal(out.first, 1, 'found on coming within range');
  assert.equal(out.events.length, 1, 'and only once');
  assert.equal(out.events[0].kind, 'village');
  assert.deepEqual(out.toasts, ['Fishing village found: ' + out.name]);
  assert.ok(out.sighted.includes(out.id));
  assert.equal(out.saved.found[out.id].site, true, 'saved as a settlement');
  game.assertNoErrors();
});

test('a village has houses on its lots, all solid, and a berth a floatplane can sit at; the career names it a harbour', async () => {
  const out = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    const village = await sim.world.cabinInChunk(cx, cz);
    sim.debug.reset({ x: village.berthX, z: village.berthZ, headingDeg: village.berthHeadingDeg }); // moored as the career leaves it (a nose-out pose puts the float sterns inside the deck skirt)
    await sim.debug.renderFrames(2);
    const programs = renderer.info.programs.length;
    sim.debug.advance(6);
    const p = sim.plane;
    const solidAt = lot => sim.world.docksNear(lot.x, lot.z, 6).length;
    const career = sim.service('career');
    return {
      kind: village.kind, lots: village.lots.length, solidLots: village.lots.filter(lot => solidAt(lot) > 0).length,
      crashed: p.crashed, onWater: p.onWater, moved: Math.hypot(p.pos.x - village.berthX, p.pos.z - village.berthZ),
      name: career ? career.cabinName(village) : '', programs,
    };
  }, SITES.village);
  assert.equal(out.kind, 'village');
  assert.ok(out.lots >= 4, `${out.lots} lots`);
  assert.ok(out.solidLots >= out.lots - 1, `${out.solidLots} of ${out.lots} lots hold something solid`);
  assert.equal(out.crashed, false);
  assert.equal(out.onWater, true);
  assert.ok(out.moved < 3, 'the aircraft stays at the berth');
  assert.match(out.name, / Harbour$/);
});

test('an anchored fishing boat: the aircraft sits alongside without touching it, and cannot taxi through its hull', async () => {
  const out = await game.evaluate(async ([cx, cz]) => {
    const sim = window.SeaplaneSim;
    const boat = await sim.world.cabinInChunk(cx, cz);
    sim.debug.reset({ x: boat.berthX, z: boat.berthZ, headingDeg: boat.berthHeadingDeg });
    await sim.debug.renderFrames(2);
    sim.debug.advance(8);
    const p = sim.plane;
    const alongside = { crashed: p.crashed, reason: p.crashReason, moved: Math.hypot(p.pos.x - boat.berthX, p.pos.z - boat.berthZ) };
    // from 40 m out to sea, straight at the hull's middle, slowly
    const outX = Math.cos(boat.waterAngle), outZ = Math.sin(boat.waterAngle);
    const headingDeg = (Math.atan2(-outX, outZ) * 180 / Math.PI + 360) % 360;
    sim.debug.reset({ x: boat.x + outX * 40, z: boat.z + outZ * 40, headingDeg });
    let nearest = Infinity;
    sim.debug.setPilot(() => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.1, flaps: 0 }));
    for (let t = 0; t < 60 && !sim.plane.crashed; t += 0.5) {
      sim.debug.advance(0.5);
      nearest = Math.min(nearest, (sim.plane.pos.x - boat.x) * outX + (sim.plane.pos.z - boat.z) * outZ);
    }
    sim.debug.setPilot(null);
    const career = sim.service('career');
    return { kind: boat.kind, alongside, nearest, solids: sim.world.docksNear(boat.x, boat.z, 20).length, name: career ? career.cabinName(boat) : '' };
  }, SITES.boat);
  assert.equal(out.kind, 'boat');
  assert.equal(out.alongside.crashed, false, out.alongside.reason);
  assert.ok(out.alongside.moved < 3, `it stays at the berth (moved ${out.alongside.moved.toFixed(1)} m)`);
  assert.ok(out.solids >= 3, `${out.solids} solids`);
  // the aircraft's centre never gets nearer the hull's middle than half the beam and its own nose
  assert.ok(out.nearest > 3, `the aircraft's centre got to ${out.nearest.toFixed(1)} m from the hull's centre line`);
  assert.match(out.name, /^MV /);
});

test('the other settlements are what their chunks say, each with a model that compiles nothing', async () => {
  for (const [kind, chunk] of Object.entries(SITES)) {
    const seen = await game.evaluate(async ([cx, cz]) => {
      const sim = window.SeaplaneSim;
      const before = renderer.info.programs.length;
      const site = await sim.world.cabinInChunk(cx, cz);
      sim.debug.reset({ x: site.berthX, z: site.berthZ, headingDeg: (site.approachHeadingDeg + 180) % 360 });
      await sim.debug.renderFrames(2);
      const rec = chunks.get(chunkKey(cx, cz));
      return { kind: site.kind, model: !!rec.group.children.find(child => child.isGroup), before, after: renderer.info.programs.length };
    }, chunk);
    assert.equal(seen.kind, kind);
    assert.ok(seen.model, `${kind}: a model`);
    assert.equal(seen.after, seen.before, `${kind}: no shader compiled`);
  }
  game.assertNoErrors();
});
