// The living world in the running game: traffic around the aircraft, gone behind it, under the
// caps on a long flight, never on land or in the take-off lane, ferries, the setting, the map layer.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  game = await launchGame();
  await game.startTask('free', { seed: 1 });
});
after(() => game && game.close());

/** Page side: what the world holds now, as the service and the scene see it. */
function census() {
  const sim = window.SeaplaneSim;
  const service = sim.service('wildlife');
  const named = name => sim.world.scene.children.filter(child => child.name === name).length;
  return {
    counts: service.counts(),
    vessels: service.vessels(),
    boatMeshes: named('wildlife:boat'),
    ferryModels: named('wildlife:ferry'),
    wakeMeshes: named('wildlife:wake'),
    home: sim.world.home,
  };
}

/** Page side: picks Off or On by clicking its button in the Settings tab, like a player. */
function chooseSetting(label) {
  const buttons = [...document.querySelectorAll('#settings [data-setting="wildlife"] .seg button')];
  buttons.find(button => button.textContent === label).click();
  return window.SeaplaneSim.ui.getSetting('wildlife');
}

test('the setting is in the menu, On by default', async () => {
  const value = await game.evaluate(() => window.SeaplaneSim.ui.getSetting('wildlife'));
  assert.equal(value, 'on');
  assert.ok(await game.evaluate(() => window.SeaplaneSim.service('wildlife').enabled()));
});

test('boats appear around the aircraft at home, afloat and clear of the take-off lane', async () => {
  await game.advance(30);
  const seen = await game.evaluate(census);
  assert.ok(seen.counts.boats >= 1, 'a boat in the home bay');
  assert.equal(seen.boatMeshes, seen.counts.boats, 'one model per boat');
  assert.equal(seen.wakeMeshes, seen.counts.boats + seen.counts.ferries, 'one wake per vessel');
  const checks = await game.evaluate(vessels => {
    const sim = window.SeaplaneSim;
    const home = sim.world.home;
    const aheadX = Math.sin(home.heading);
    const aheadZ = -Math.cos(home.heading);
    return vessels.map(vessel => {
      const dx = vessel.x - home.x;
      const dz = vessel.z - home.z;
      const along = dx * aheadX + dz * aheadZ;
      const across = Math.abs(dx * aheadZ - dz * aheadX);
      return {
        id: vessel.id,
        depth: -sim.world.heightAt(vessel.x, vessel.z),
        fromHome: Math.hypot(dx, dz),
        inLane: along > 0 && along < 3000 && across < 350,
      };
    });
  }, seen.vessels);
  for (const check of checks) {
    assert.ok(check.depth > 1.5, `${check.id} is afloat (${check.depth.toFixed(1)} m of water)`);
    assert.ok(check.fromHome > 950, `${check.id} keeps clear of home`);
    assert.equal(check.inLane, false, `${check.id} keeps out of the take-off lane`);
  }
  game.assertNoErrors();
});

test('on a long flight things come and go, and the caps always hold', async () => {
  const start = await game.evaluate(census);
  const startIds = new Set(start.vessels.map(vessel => vessel.id));
  const track = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const service = sim.service('wildlife');
    const samples = [];
    for (let leg = 1; leg <= 24; leg++) {
      sim.debug.reset({ x: leg * 1200, z: -2500, headingDeg: 90, y: 1100, speed: 60 });
      sim.debug.advance(4);
      samples.push(Object.assign({ mode: sim.mode() }, service.counts()));
    }
    return samples;
  });
  assert.ok(track.every(counts => counts.mode === 'fly'), 'still flying');
  const most = { boats: 0, ferries: 0, whales: 0, flocks: 0 };
  for (const counts of track) {
    for (const kind of Object.keys(most)) most[kind] = Math.max(most[kind], counts[kind]);
  }
  assert.ok(most.boats <= 5 && most.ferries <= 1 && most.whales <= 2 && most.flocks <= 3, JSON.stringify(most));
  const end = await game.evaluate(census);
  assert.equal(end.vessels.some(vessel => startIds.has(vessel.id)), false, 'the home traffic is gone');
  assert.equal(end.boatMeshes, end.counts.boats, 'models follow');
  assert.equal(end.ferryModels, end.counts.ferries);
  assert.ok(track.some(counts => counts.boats + counts.whales + counts.flocks > 0), 'something along the way');
  game.assertNoErrors();
});

test('Off removes everything at once; On brings it back', async () => {
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 0, z: 0, headingDeg: 0 }));
  await game.advance(20);
  const before = await game.evaluate(census);
  assert.ok(before.counts.boats > 0);
  assert.equal(await game.evaluate(chooseSetting, 'Off'), 'off');
  const off = await game.evaluate(census);
  assert.deepEqual(off.counts, { boats: 0, ferries: 0, whales: 0, flocks: 0, birds: 0 });
  assert.equal(off.boatMeshes + off.ferryModels + off.wakeMeshes, 0, 'no models left in the scene');
  await game.advance(10);
  assert.equal((await game.evaluate(census)).counts.boats, 0, 'nothing comes back while off');
  const spawned = await game.evaluate(() => window.SeaplaneSim.service('wildlife').spawn('boat', { x: 0, z: -300 }));
  assert.equal(spawned, null, 'not even by hand');
  assert.equal(await game.evaluate(chooseSetting, 'On'), 'on');
  await game.advance(10);
  assert.ok((await game.evaluate(census)).counts.boats > 0);
  game.assertNoErrors();
});

test('a ferry crosses on its route with its model, wake and lights', async () => {
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0 });
    const service = sim.service('wildlife');
    const id = service.spawn('ferry', { x: -1500, z: 1500, to: { x: 1500, z: 1500 } });
    const start = service.vessels().find(vessel => vessel.id === id);
    sim.debug.advance(20);
    const later = service.vessels().find(vessel => vessel.id === id);
    const group = sim.world.scene.children.find(child => child.name === 'wildlife:ferry');
    const sprites = group ? group.children.filter(child => child.isSprite).length : 0;
    service.remove(id);
    return { start, later, hasModel: !!group, sprites, gone: !sim.world.scene.children.includes(group) };
  });
  assert.equal(seen.start.kind, 'ferry');
  assert.ok(Math.abs(seen.start.headingDeg - 90) < 1, 'heading east');
  assert.ok(seen.later.x > seen.start.x + 60, 'under way');
  assert.ok(Math.abs(seen.later.z - 1500) < 0.5, 'on its line');
  assert.equal(seen.hasModel, true);
  assert.equal(seen.sprites, 5, 'side lights, masthead and both end lights');
  assert.equal(seen.gone, true, 'removed with the ferry');
  game.assertNoErrors();
});

test('a whale surfaces, blows and dives; it is drawn only while it is up', async () => {
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0 });
    const service = sim.service('wildlife');
    const id = service.spawn('humpback', { x: 600, z: 900, surfaced: true });
    const frames = [];
    for (let i = 0; i < 160; i++) {
      sim.debug.advance(0.25);
      const whale = service.whales().find(item => item.id === id);
      const mine = name => sim.world.scene.children.find(child => child.name === name && child.userData.entityId === id);
      const model = mine('wildlife:whale');
      const blow = mine('wildlife:blow');
      frames.push({ surfaced: whale.surfaced, drawn: model.visible, blowing: blow.visible, y: model.position.y });
    }
    service.remove(id);
    const left = sim.world.scene.children.filter(child => child.userData.entityId === id);
    return { frames, left: left.length };
  });
  const { frames } = seen;
  assert.equal(frames[0].surfaced, true, 'placed surfaced');
  assert.ok(frames.some(frame => frame.blowing), 'it blows');
  assert.ok(frames.some(frame => !frame.drawn), 'and dives out of sight');
  assert.ok(frames.every(frame => frame.drawn || !frame.surfaced), 'never up without its model');
  assert.ok(frames.filter(frame => frame.surfaced).length > 10, 'up for a few seconds at a time');
  assert.equal(seen.left, 0, 'removed with the whale');
  game.assertNoErrors();
});

test('gulls wheel over the water and an eagle soars, drawn as instances that go with the setting', async () => {
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 0, z: 0, headingDeg: 0 });
    const service = sim.service('wildlife');
    const gullsId = service.spawn('gulls', { x: 200, z: -300, count: 4 });
    const eagleId = service.spawn('eagle', { x: -300, z: 200, floorM: 0 });
    const meshes = sim.world.scene.children.filter(child => child.name === 'wildlife:birds');
    const drawn = () => meshes.reduce((sum, mesh) => sum + mesh.count, 0);
    const where = () => {
      const flock = service.birds().find(item => item.id === gullsId);
      return { x: flock.x, y: flock.y, z: flock.z };
    };
    const positions = [];
    for (let i = 0; i < 20; i++) {
      sim.debug.advance(0.5);
      const point = { x: 0, y: 0, z: 0 };
      const first = meshes.find(mesh => mesh.count > 0);
      if (first) {
        const m = first.instanceMatrix.array;
        point.x = m[12];
        point.y = m[13];
        point.z = m[14];
      }
      positions.push(point);
    }
    const flockAt = where();
    const onSetting = drawn();
    const birds = service.birds().filter(item => item.id === gullsId || item.id === eagleId);
    const click = label => [...document.querySelectorAll('#settings [data-setting="wildlife"] .seg button')]
      .find(button => button.textContent === label).click();
    click('Off');
    const offDrawn = drawn();
    click('On');
    return { meshes: meshes.length, onSetting, offDrawn, positions, flockAt, birds };
  });
  assert.equal(seen.meshes, 3, 'one mesh per wing pose');
  assert.ok(seen.onSetting >= 5, `four gulls and an eagle drawn (${seen.onSetting})`);
  assert.equal(seen.birds.length, 2);
  assert.ok(seen.birds.find(item => item.species === 'eagle').y > seen.birds.find(item => item.species === 'gull').y, 'the eagle flies higher');
  const moved = seen.positions.slice(1).some((point, i) => Math.hypot(point.x - seen.positions[i].x, point.z - seen.positions[i].z) > 1);
  assert.ok(moved, 'they fly');
  assert.ok(seen.positions.every(point => point.y > 1), 'in the air');
  assert.equal(seen.offDrawn, 0, 'Off clears them at once');
  game.assertNoErrors();
});

test('vessels are drawn on the nav map without errors', async () => {
  const drawn = await game.evaluate(async () => {
    /* global MAP, setMap, drawMap */
    const sim = window.SeaplaneSim;
    setMap(true);
    sim.service('wildlife').spawn('boat', { x: 150, z: -200 });
    sim.service('wildlife').spawn('ferry', { x: -400, z: -600, to: { x: 400, z: -600 } });
    await sim.debug.renderFrames(2);
    drawMap();
    return MAP.on;
  });
  assert.equal(drawn, true);
  game.assertNoErrors();
});

/** Page side: taxis straight ahead from home at the given throttle for up to maxS seconds, past or into what is there. */
async function taxiAhead([throttle, maxS]) {
  const sim = window.SeaplaneSim;
  const crashes = [];
  const onCrash = event => crashes.push(event.reason);
  sim.on('crash', onCrash);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle });
  let seconds = 0;
  while (seconds < maxS && !sim.plane.crashed) {
    sim.debug.advance(0.5);
    seconds += 0.5;
  }
  const home = sim.world.home;
  const ahead = (sim.plane.pos.x - home.x) * Math.sin(home.heading) - (sim.plane.pos.z - home.z) * Math.cos(home.heading);
  const state = { crashed: sim.plane.crashed, reason: sim.plane.crashReason, ahead, onWater: sim.plane.onWater, kt: sim.plane.kt };
  sim.debug.setControls(null);
  sim.debug.advance(3);
  sim.off('crash', onCrash);
  return { ...state, crashes, mode: sim.mode() };
}

test('taxiing past a boat is fine; taxiing into one ends the flight with what was hit', async () => {
  await game.startTask('free', { seed: 1 });
  const placed = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('wildlife');
    const home = sim.world.home;
    service.clearSpawned();
    // a drifting boat lying across the way, 30 m to the side of the path, 90 m ahead
    const sin = Math.sin(home.heading), cos = Math.cos(home.heading);
    return service.spawn('boat', { x: home.x + sin * 90 + cos * 30, z: home.z - cos * 90 + sin * 30, headingDeg: home.heading * 180 / Math.PI + 90 });
  });
  assert.ok(placed);
  const past = await game.evaluate(taxiAhead, [0.35, 40]);
  assert.equal(past.crashed, false, 'a wingtip clears a boat 30 m off');
  assert.ok(past.ahead > 120, 'and the aircraft got past it');
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('wildlife');
    const home = sim.world.home;
    service.clearSpawned();
    service.spawn('boat', { x: home.x + Math.sin(home.heading) * 90, z: home.z - Math.cos(home.heading) * 90, headingDeg: home.heading * 180 / Math.PI + 90 });
  });
  const into = await game.evaluate(taxiAhead, [0.35, 60]);
  assert.equal(into.crashed, true);
  assert.equal(into.reason, 'Collided with a fishing boat');
  assert.deepEqual(into.crashes, ['Collided with a fishing boat'], 'one crash event');
  assert.equal(into.onWater, true, 'while taxiing');
  assert.ok(into.ahead > 75 && into.ahead < 95, `at the boat (${into.ahead.toFixed(1)} m ahead)`);
  assert.equal(into.mode, 'result', 'the result screen follows');
  game.assertNoErrors();
  await game.startTask('free', { seed: 1 });
});

/**
 * Page side: puts the aircraft at rest beside the boat `boatId` lying alongside it, the wing's line through the boat's
 * mast `outM` to the right of the aircraft's middle, gives it the airframe `airframe` and lets a second go by.
 */
function besideMast([boatId, airframe, outM]) {
  const sim = window.SeaplaneSim;
  const boat = sim.service('wildlife').vessels().find(vessel => vessel.id === boatId);
  const h = boat.headingDeg * Math.PI / 180;
  const MAST_AHEAD_M = 3; // a boat of layout 0 (variant 0) has its mast 3 m ahead of its middle (config BOAT_SHAPE)
  const WING_AFT_M = 0.55; // the wing's line behind the aircraft's reference point (both types, within 0.2 m)
  const mastX = boat.x + Math.sin(h) * MAST_AHEAD_M;
  const mastZ = boat.z - Math.cos(h) * MAST_AHEAD_M;
  // the aircraft heads as the boat does: its right is (cos h, sin h), its tail (-sin h, cos h)
  const x = mastX - Math.cos(h) * outM + Math.sin(h) * WING_AFT_M;
  const z = mastZ - Math.sin(h) * outM - Math.cos(h) * WING_AFT_M;
  sim.debug.reset({ x, z, headingDeg: boat.headingDeg });
  if (airframe !== 'beaver') sim.service('aircraft').fit({ airframe, look: { model: airframe } });
  const crashes = [];
  const stop = sim.on('crash', event => crashes.push(event.reason));
  sim.debug.advance(1);
  stop();
  return { airframe: sim.aircraft.airframe, crashed: sim.plane.crashed, reason: sim.plane.crashReason, crashes };
}

test('a boat\'s mast 9.3 m out: it passes the Beaver\'s wingtip and strikes the Sea Eagle\'s outer wing', async () => {
  await game.startTask('free', { seed: 1 });
  const boatId = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const service = sim.service('wildlife');
    const home = sim.world.home;
    service.clearSpawned();
    // a drifting boat in the open water of the take-off lane, 400 m ahead of home
    const sin = Math.sin(home.heading), cos = Math.cos(home.heading);
    return service.spawn('boat', { x: home.x + sin * 400, z: home.z - cos * 400, headingDeg: home.heading * 180 / Math.PI, variant: 0 });
  });
  assert.ok(boatId);
  const beaver = await game.evaluate(besideMast, [boatId, 'beaver', 9.3]);
  assert.deepEqual(beaver, { airframe: 'beaver', crashed: false, reason: beaver.reason, crashes: [] }, 'the Beaver\'s 14.5 m wing clears it');
  const seaEagle = await game.evaluate(besideMast, [boatId, 'seaeagle', 9.3]);
  assert.equal(seaEagle.airframe, 'seaeagle');
  assert.equal(seaEagle.crashed, true, 'the Sea Eagle\'s 19.6 m wing does not');
  assert.equal(seaEagle.reason, 'Collided with a fishing boat');
  assert.deepEqual(seaEagle.crashes, ['Collided with a fishing boat'], 'one crash event');
  game.assertNoErrors();
  await game.startTask('free', { seed: 1 });
});
