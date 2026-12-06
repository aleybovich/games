// Windsocks in the running game: the one beside the start, how it turns and fills with the
// wind, that it is gone with the wind off, and the service method other features add theirs with.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const SOCK_NAME = 'windsock-sock'; // js/features/wind/windsock-view.js
const SETTLE_S = 6; // several times the sock's swing time

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page-side: picks a wind level by clicking its button in the Settings tab. */
function clickWindLevel(label) {
  const buttons = [...document.querySelectorAll('#settings [data-setting="wind"] .seg button')];
  buttons.find(button => button.textContent === label).click();
  return window.SeaplaneSim.service('wind').level();
}

/** Page-side: the windsocks as the service lists them, with the wind at the first one's mouth. */
function readSocks() {
  const sim = window.SeaplaneSim;
  const wind = sim.service('wind');
  const socks = wind.windsocks();
  const first = socks[0];
  const air = wind.sampleAt({ x: first.x, y: first.y + 10, z: first.z });
  return {
    socks,
    airKt: Math.hypot(air.x, air.z) * 1.944,
    airTowardDeg: ((Math.atan2(air.x, -air.z) * 180) / Math.PI + 360) % 360,
    home: sim.world.home,
    groundAtFirst: sim.world.heightAt(first.x, first.z),
  };
}

/** Page-side: a fresh flight in the given steady wind, run until the socks have settled. */
async function flyInWind([spec, seconds]) {
  const sim = window.SeaplaneSim;
  await sim.startTask('free');
  sim.service('wind').override(spec);
  sim.debug.advance(seconds);
}

/** Page-side: how far the sock part of the test's own windsock reaches sideways and downward, in metres. */
function sockReach() {
  /* global THREE */
  const object = window.__testSock.object;
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object.getObjectByName('windsock-sock'));
  return { acrossM: Math.max(box.max.x - box.min.x, box.max.z - box.min.z), downM: box.max.y - box.min.y };
}

const turnBetween = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('with the wind off (the default) the windsock is not shown', async () => {
  await game.startTask('free', { seed: 1 });
  await game.advance(2);
  const seen = await game.evaluate(readSocks);
  // the docks of the cabins nearby carry windsocks too (on posts, put up by the work mode): they are hidden as well
  assert.equal(seen.socks.filter(sock => sock.floating).length, 1, 'the one beside the start');
  assert.ok(seen.socks.every(sock => sock.shown === false));
  assert.equal(seen.socks[0].shown, false);
  const drawn = await game.evaluate(name => {
    let visible = 0;
    window.SeaplaneSim.world.scene.traverseVisible(object => {
      if (object.name === name) visible++;
    });
    return visible;
  }, SOCK_NAME);
  assert.equal(drawn, 0, 'nothing of it is drawn');
});

test('the windsock floats beside the start, ahead and to the right, on open water', async () => {
  assert.equal(await game.evaluate(clickWindLevel, 'Easy'), 'easy');
  const seen = await game.evaluate(readSocks);
  const sock = seen.socks[0];
  assert.equal(sock.shown, true);
  assert.equal(sock.floating, true);
  const awayM = Math.hypot(sock.x - seen.home.x, sock.z - seen.home.z);
  assert.ok(awayM > 30 && awayM < 80, `${awayM} m from the start`);
  assert.ok(sock.z < seen.home.z && sock.x > seen.home.x + 15, 'ahead of the aircraft (it faces north) and clear of its wing');
  assert.ok(seen.groundAtFirst < -2, `water under it: bottom at ${seen.groundAtFirst} m`);
});

test('the windsock points downwind and shows the strength of the wind where it stands', async () => {
  for (const spec of [{ speedKt: 12, fromDeg: 270 }, { speedKt: 12, fromDeg: 20 }, { speedKt: 5, fromDeg: 135 }]) {
    await game.evaluate(flyInWind, [spec, SETTLE_S]);
    const seen = await game.evaluate(readSocks);
    const sock = seen.socks[0];
    const where = `in ${spec.speedKt} kt from ${spec.fromDeg}`;
    assert.ok(turnBetween(sock.towardDeg, (spec.fromDeg + 180) % 360) < 12, `${where} it points to ${sock.towardDeg}`);
    assert.ok(turnBetween(sock.towardDeg, seen.airTowardDeg) < 8, `${where}: the air there goes to ${seen.airTowardDeg}`);
    assert.ok(Math.abs(sock.speedKt - seen.airKt) < 1.5, `${where} it shows ${sock.speedKt} kt, the air there has ${seen.airKt}`);
    assert.ok(sock.speedKt > spec.speedKt * 0.25 && sock.speedKt < spec.speedKt * 1.2, `${where}: ${sock.speedKt} kt`);
  }
});

test('in a strong wind the sock stands straight out, in a light one half, in a calm it hangs', async () => {
  // a second sock out on open water, away from the shelter of the shore
  const reach = async spec => {
    await game.evaluate(flyInWind, [spec, SETTLE_S]);
    return game.evaluate(sockReach);
  };
  await game.evaluate(() => {
    window.__testSock = window.SeaplaneSim.service('wind').addWindsock({ x: 300, z: -900 });
  });
  const strong = await reach({ speedKt: 20, fromDeg: 270 });
  const light = await reach({ speedKt: 7, fromDeg: 270 });
  const calm = await reach({ speedKt: 0, fromDeg: 270 });
  assert.ok(strong.acrossM > 5.5 && strong.downM < 2.2, `strong: ${JSON.stringify(strong)}`);
  assert.ok(calm.acrossM < 3 && calm.downM > 4.5, `calm: ${JSON.stringify(calm)}`);
  assert.ok(light.acrossM > calm.acrossM + 0.8 && light.acrossM < strong.acrossM - 0.8, `light: ${JSON.stringify(light)}`);
  assert.ok(light.downM > strong.downM + 0.8, 'its tail still hangs');
});

test('a floating windsock rides the swell; one on a post stands where it was put', async () => {
  const seen = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    const wind = sim.service('wind');
    const ashore = wind.addWindsock({ x: 500, z: 500, y: 42 });
    await sim.startTask('free');
    const floatingHeights = [];
    const waveHeights = [];
    for (let i = 0; i < 12; i++) {
      sim.debug.advance(0.7);
      floatingHeights.push(window.__testSock.object.position.y);
      waveHeights.push(sim.world.waveAt(300, -900));
    }
    const listed = wind.windsocks();
    const result = {
      floatingHeights,
      waveHeights,
      ashoreY: ashore.object.position.y,
      ashoreTilt: Math.abs(ashore.object.rotation.x) + Math.abs(ashore.object.rotation.z),
      ashoreListed: listed.find(sock => sock.x === 500),
      count: listed.length,
      inScene: ashore.object.parent === sim.world.scene,
    };
    ashore.remove();
    ashore.remove(); // twice is harmless
    result.countAfter = wind.windsocks().length;
    result.inSceneAfter = ashore.object.parent === sim.world.scene;
    return result;
  });
  for (let i = 0; i < seen.floatingHeights.length; i++) {
    assert.ok(Math.abs(seen.floatingHeights[i] - seen.waveHeights[i]) < 1e-9, `on the water at sample ${i}`);
  }
  const range = Math.max(...seen.waveHeights) - Math.min(...seen.waveHeights);
  assert.ok(range > 0.05, `the water moved: ${range} m`);
  assert.equal(seen.ashoreY, 42);
  assert.equal(seen.ashoreTilt, 0);
  assert.equal(seen.ashoreListed.floating, false);
  assert.equal(seen.ashoreListed.y, 42);
  assert.equal(seen.count, seen.countAfter + 1, 'listed while it stands');
  assert.equal(seen.inScene, true);
  assert.ok(seen.countAfter >= 2, 'remove() takes it off the list: the one at the start and the test\'s own stay');
  assert.equal(seen.inSceneAfter, false, 'and out of the scene');
});

test('switching the wind off hides every windsock, switching it on shows them again', async () => {
  const visibleNow = () => window.__testSock.object.visible;
  assert.equal(await game.evaluate(clickWindLevel, 'Off'), 'off');
  assert.equal(await game.evaluate(visibleNow), false);
  assert.ok((await game.evaluate(readSocks)).socks.every(sock => sock.shown === false));
  const added = await game.evaluate(() => {
    const handle = window.SeaplaneSim.service('wind').addWindsock({ x: -200, z: -700 });
    const visible = handle.object.visible;
    handle.remove();
    return visible;
  });
  assert.equal(added, false, 'one added while the wind is off stays hidden too');
  assert.equal(await game.evaluate(clickWindLevel, 'Real'), 'real');
  assert.equal(await game.evaluate(visibleNow), true);
  assert.ok((await game.evaluate(readSocks)).socks.every(sock => sock.shown === true));
});

test('no errors were logged', () => game.assertNoErrors());
