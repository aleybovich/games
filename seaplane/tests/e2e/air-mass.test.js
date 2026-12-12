// Wind and the air mass: the cloud layer (and its shadows) travels with the wind, in still air it keeps its slow
// drift; an aircraft placed in the air at a task start flies on in the wind chosen for that flight.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  game = await launchGame({ storage: { 'ff.set.wind': '"real"' } });
});
after(() => game && game.close());

/** Page-side: how far the clouds travel (m, x east and z south) in `seconds` of flight in the given wind. */
function cloudTravel([seconds, wind]) {
  const sim = window.SeaplaneSim;
  sim.service('wind').override(wind);
  sim.debug.advance(1); // the air at the aircraft takes up the wind
  // the frame loop moves the clouds once per drawn frame (driftClouds, sky.js); drive it directly at 10 fps
  const FRAME_S = 0.1;
  for (let t = 0; t < 60; t += FRAME_S) driftClouds(FRAME_S); // let the clouds take up the new wind
  const x0 = U.uCloudShift.value.x;
  const z0 = U.uCloudShift.value.y;
  for (let t = 0; t < seconds; t += FRAME_S) driftClouds(FRAME_S);
  return { x: U.uCloudShift.value.x - x0, z: U.uCloudShift.value.y - z0 };
}

/** Page-side: the aircraft out in the middle of the bay, where no shore shelters the air it reads (the clock runs on). */
function intoTheBay() {
  resetPlane(0, 0, 0); /* global resetPlane */
}

test('clouds drift downwind: a west wind takes them east, a north wind south', async () => {
  await game.startTask('free', { seed: 1 });
  await game.evaluate(intoTheBay); // home lies in the lee of the west shore
  const fromWest = await game.evaluate(cloudTravel, [20, { speedKt: 20, fromDeg: 270, gustKt: 20 }]);
  assert.ok(fromWest.x > 150, `east: ${JSON.stringify(fromWest)}`);
  assert.ok(Math.abs(fromWest.z) < fromWest.x * 0.35, `mostly east: ${JSON.stringify(fromWest)}`);
  await game.startTask('free', { seed: 1 });
  await game.evaluate(intoTheBay);
  const fromNorth = await game.evaluate(cloudTravel, [20, { speedKt: 20, fromDeg: 0, gustKt: 20 }]);
  assert.ok(fromNorth.z > 150, `south (+z): ${JSON.stringify(fromNorth)}`);
  assert.ok(Math.abs(fromNorth.x) < fromNorth.z * 0.35, `mostly south: ${JSON.stringify(fromNorth)}`);
  game.assertNoErrors();
});

test('in still air the clouds keep their old slow drift to the west-north-west', async () => {
  await game.startTask('free', { seed: 1 });
  const still = await game.evaluate(cloudTravel, [20, { speedKt: 0, fromDeg: 0, gustKt: 0 }]);
  assert.ok(still.x < -80 && still.z < -20, `west-north-west: ${JSON.stringify(still)}`);
  game.assertNoErrors();
});

test('a mission that starts in the air begins in balanced flight in its own wind, not in a sudden crosswind', async () => {
  // find a seed whose Real wind is strong enough to matter
  let found = null;
  for (let seed = 1; seed <= 30 && !found; seed++) {
    // the work journey is the one flight that starts in the air: leave it in flight, and start it again
    await game.startTask('career', { seed });
    await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 0, z: 0, y: 400, speed: 45, headingDeg: 90 }));
    await game.advance(1);
    await game.startTask('free');
    await game.startTask('career', { seed });
    const start = await game.evaluate(() => ({
      windKt: Math.hypot(st.wind.x, st.wind.z) * 1.9438,
      betaDeg: st.beta * 57.2958,
      heading: window.SeaplaneSim.plane.heading,
      onWater: st.onWater,
    }));
    if (start.windKt > 10 && !start.onWater) found = start;
  }
  assert.ok(found, 'a seed with a real wind');
  assert.ok(Math.abs(found.betaDeg) < 0.5, `no sideslip at the start: ${JSON.stringify(found)}`);
  await game.advance(1.5);
  const heading = await game.evaluate(() => window.SeaplaneSim.plane.heading);
  const turned = Math.abs(((heading - found.heading + 540) % 360) - 180);
  assert.ok(turned < 2, `the nose does not swing into the wind: ${turned.toFixed(1)} degrees`);
  game.assertNoErrors();
});
