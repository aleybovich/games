// The living world in the running game: traffic around the aircraft, gone behind it, under the
// caps on a long flight, never on land or in the take-off lane, the setting, and the map layer.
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
  const named = prefix => sim.world.scene.children.filter(child => child.name === prefix).length;
  return {
    counts: service.counts(),
    vessels: service.vessels(),
    boatMeshes: named('wildlife:boat'),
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
  assert.equal(off.boatMeshes + off.wakeMeshes, 0, 'no models left in the scene');
  await game.advance(10);
  assert.equal((await game.evaluate(census)).counts.boats, 0, 'nothing comes back while off');
  const spawned = await game.evaluate(() => window.SeaplaneSim.service('wildlife').spawn('boat', { x: 0, z: -300 }));
  assert.equal(spawned, null, 'not even by hand');
  assert.equal(await game.evaluate(chooseSetting, 'On'), 'on');
  await game.advance(10);
  assert.ok((await game.evaluate(census)).counts.boats > 0);
  game.assertNoErrors();
});

test('vessels are drawn on the nav map without errors', async () => {
  const drawn = await game.evaluate(async () => {
    /* global MAP, setMap, drawMap */
    const sim = window.SeaplaneSim;
    setMap(true);
    sim.service('wildlife').spawn('boat', { x: 150, z: -200 });
    await sim.debug.renderFrames(2);
    drawMap();
    return MAP.on;
  });
  assert.equal(drawn, true);
  game.assertNoErrors();
});
