// Smooth frames (PLAN piece 16): no shader is compiled in the middle of a flight.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const games = [];
after(() => Promise.all(games.map(game => game.close())));

// small, so that rendering on High in software stays quick
const SMALL = { width: 400, height: 225 };

async function launch(quality) {
  const game = await launchGame({ size: SMALL, storage: { 'ff.q': JSON.stringify(quality) } });
  games.push(game);
  return game;
}

/** Page side: draws a frame (so anything registered late is warmed up) and counts the compiled programs. */
async function programsNow() {
  await window.SeaplaneSim.debug.renderFrames(1);
  return renderer.info.programs.length;
}

/** Page side: puts one of every kind of wildlife just ahead of the aircraft and draws a few frames. */
async function meetTheWildlife() {
  const sim = window.SeaplaneSim;
  const service = sim.service('wildlife');
  const { x, z } = sim.plane.pos;
  service.spawn('boat', { x: x + 20, z: z - 120, headingDeg: 90 });
  service.spawn('ferry', { x: x - 200, z: z - 300, to: { x: x + 200, z: z - 300 } });
  service.spawn('humpback', { x: x - 40, z: z - 200, surfaced: true });
  service.spawn('orca', { x: x + 60, z: z - 180, surfaced: true });
  service.spawn('gulls', { x, z: z - 80, count: 4 });
  service.spawn('eagle', { x: x + 30, z: z - 60, floorM: 0 });
  sim.debug.advance(1);
  await sim.debug.renderFrames(3);
  return { programs: renderer.info.programs.length, vessels: service.vessels().length, whales: service.whales().length };
}

for (const quality of ['low', 'high']) {
  test(`no shader is compiled when wildlife first comes into view (${quality})`, async () => {
    const game = await launch(quality);
    await game.startTask('free', { seed: 1 });
    const before = await game.evaluate(programsNow);
    const met = await game.evaluate(meetTheWildlife);
    assert.ok(met.vessels >= 2 && met.whales >= 2, 'the boat, the ferry and the whales are there');
    assert.equal(met.programs, before, 'every program was compiled while the game loaded');
    game.assertNoErrors();
  });
}
