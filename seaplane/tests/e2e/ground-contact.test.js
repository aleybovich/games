// The aircraft against the land and what grows on it: floats on a beach (friction, running aground), the wing and
// the propeller in a tree, steering on the water at low speed, and the power lever while a mission holds the engine.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

// A gentle beach (sand to a low bank) and a shore that rises steeply to a hill, both reached from open water.
const BEACH = { x: 180, z: 2240, headingDeg: 129 };
// from home, the shore is about 711 m along heading 290, and rises steeply to a hill
const HILL = { x: Math.sin(290 * Math.PI / 180) * 711, z: -Math.cos(290 * Math.PI / 180) * 711, headingDeg: 290 };

/**
 * Page-side: puts the aircraft `backM` short of the point (x, z) heading toward it, holds `throttle` for `seconds`
 * and reports the run: how far along it got (0 at the point), the highest ground under it, how it ended.
 */
async function runAshore([spot, backM, throttle, seconds]) {
  const sim = window.SeaplaneSim;
  const a = spot.headingDeg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);
  const start = { x: spot.x - dx * backM, z: spot.z - dz * backM, headingDeg: spot.headingDeg };
  sim.debug.reset(start);
  await sim.debug.loadTerrain();
  sim.debug.reset(start);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle, flaps: 0 });
  let furthest = -Infinity, highestGround = -Infinity;
  const track = []; // how far along, each second
  for (let t = 0; t < seconds && !sim.plane.crashed; t += 0.25) {
    sim.debug.advance(0.25);
    const p = sim.plane.pos;
    const along = (p.x - spot.x) * dx + (p.z - spot.z) * dz;
    furthest = Math.max(furthest, along);
    if (Math.abs((t + 0.25) % 1) < 1e-6) track.push(along);
    highestGround = Math.max(highestGround, sim.world.heightAt(p.x, p.z));
  }
  sim.debug.setControls(null);
  const p = sim.plane;
  return {
    furthest, highestGround, crashed: p.crashed, reason: p.crashReason, groundSpeed: p.groundSpeed, track,
  };
}

test('taxiing slowly onto a beach: the floats ground and hold it there, no climbing up the shore', async () => {
  await game.startTask('free', { seed: 1 });
  const run = await game.evaluate(runAshore, [BEACH, 25, 0.12, 40]);
  assert.equal(run.crashed, false, run.reason);
  // nosed on by 20 s; after that the waves rock it, but it stays put (power still on)
  const crept = run.track[39] - run.track[19];
  assert.ok(Math.abs(crept) < 1.5, `moved ${crept} m in the last 20 s`);
  assert.ok(run.furthest < 3, `ran ${run.furthest} m past the waterline point`);
  assert.ok(run.highestGround < 0.5, `ground ${run.highestGround} m above the water under the aircraft`);
  game.assertNoErrors();
});

test('full power at a beach: it stops or runs aground within metres; at a hill, never up it', async () => {
  await game.startTask('free', { seed: 1 });
  const beach = await game.evaluate(runAshore, [BEACH, 12, 1, 20]);
  assert.ok(beach.furthest < 6, `${beach.furthest} m past the waterline point`);
  assert.ok(beach.highestGround < 1, `ground ${beach.highestGround} m up under it`);
  if (beach.crashed) assert.match(beach.reason, /aground|struck the bottom/);
  else assert.ok(Math.abs(beach.track.at(-1) - beach.track.at(-6)) < 1.5, 'held by the beach');

  await game.startTask('free', { seed: 1 });
  const hill = await game.evaluate(runAshore, [HILL, 25, 1, 40]);
  assert.equal(hill.crashed, true, 'ends in a grounding');
  assert.match(hill.reason, /aground|struck the bottom/);
  assert.ok(hill.highestGround < 2, `ground ${hill.highestGround} m up under it: it climbed the hill`);
  game.assertNoErrors();
});

/** Page-side: the tallest conifer near (x, z), from the scenery's own trees. */
async function tallConifer([x, z]) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x, z, headingDeg: 0, y: 200, speed: 40 });
  await sim.debug.loadTerrain();
  const trees = sim.world.treesNear(x, z, 60).filter(tree => tree.kind === 'conifer');
  trees.sort((a, b) => b.heightM - a.heightM);
  return trees[0] || null;
}

/** Page-side: flies level and east at the tree, `side` metres south of it, at 45 % of its height; how it ends. */
async function flyAtTree([tree, side]) {
  const sim = window.SeaplaneSim;
  const start = { x: tree.x - 80, z: tree.z + side, headingDeg: 90, y: tree.y + tree.heightM * 0.45, speed: 36 };
  sim.debug.reset(start);
  await sim.debug.loadTerrain();
  sim.debug.reset(start);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.6, flaps: 0 });
  for (let t = 0; t < 4 && !sim.plane.crashed; t += 0.1) sim.debug.advance(0.1);
  sim.debug.setControls(null);
  return { crashed: sim.plane.crashed, reason: sim.plane.crashReason, past: sim.plane.pos.x - tree.x };
}

test('trees are solid: a wingtip or the propeller into one is a crash, and the crash says so', async () => {
  await game.startTask('free', { seed: 1 });
  const tree = await game.evaluate(tallConifer, [1138, 2340]);
  assert.ok(tree && tree.heightM > 15, 'a tall conifer by the lake');
  assert.ok(tree.crownRadiusM > 3 && tree.crownRadiusM < tree.heightM * 0.4, `crown ${tree.crownRadiusM} m`);

  await game.startTask('free', { seed: 1 });
  const tip = await game.evaluate(flyAtTree, [tree, -5.5]);
  assert.equal(tip.reason, 'Wingtip hit a tree');
  assert.ok(Math.abs(tip.past) < 8, `at the tree: ${tip.past} m past it`);

  await game.startTask('free', { seed: 1 });
  const nose = await game.evaluate(flyAtTree, [tree, 0]);
  assert.match(nose.reason, /^(Propeller|Fuselage) hit a tree$/);

  game.assertNoErrors();
});

/** Page-side: full rudder at a fixed power in open water; seconds for a full turn (or null). */
function fullTurn(throttle) {
  const sim = window.SeaplaneSim;
  sim.debug.reset({ x: 100, z: 0, headingDeg: 0 }); // clear of the home dock
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 1, throttle, flaps: 0 });
  let turned = 0, last = sim.plane.heading;
  for (let t = 0; t < 60; t += 0.25) {
    sim.debug.advance(0.25);
    turned += ((sim.plane.heading - last + 540) % 360) - 180;
    last = sim.plane.heading;
    if (turned >= 360) {
      sim.debug.setControls(null);
      return t + 0.25;
    }
  }
  sim.debug.setControls(null);
  return null;
}

test('steering on the water at low speed: a full turn at idle in well under 40 s', async () => {
  await game.evaluate(() => window.SeaplaneSim.service('wind')?.override({ speedKt: 0, fromDeg: 0 }));
  await game.startTask('free', { seed: 1 });
  await game.evaluate(() => window.SeaplaneSim.service('wind')?.override({ speedKt: 0, fromDeg: 0 }));
  const idle = await game.evaluate(fullTurn, 0);
  assert.ok(idle !== null && idle < 40, `360 degrees at idle in ${idle} s`);
  const power = await game.evaluate(fullTurn, 0.3);
  assert.ok(power !== null && power < 20, `360 degrees at 30 % power in ${power} s`);
  game.assertNoErrors();
});

test('an engine a mission stops: the lever goes to idle and stays there, says why, and the engine restarts at idle', async () => {
  await game.startTask('free', { seed: 1 });
  const throttle = () => game.evaluate(() => window.SeaplaneSim.debug.snapshot().throttle);
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.debug.reset({ x: 100, z: 0, headingDeg: 0 });
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.8, flaps: 0 });
  });
  await game.advance(1);
  assert.equal(await throttle(), 0.8);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  await game.evaluate(async () => {
    const { createEngineHold } = await import('./js/features/missions/shared/engine.js');
    window.__hold = createEngineHold(window.SeaplaneSim);
    window.__hold.set(true);
  });
  await game.advance(0.5);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), false);
  assert.equal(await throttle(), 0, 'the lever is at idle');

  // the pilot pushes it up: it stays at idle and the pilot is told why
  await game.page.keyboard.down('KeyW');
  await game.advance(1);
  await game.page.keyboard.up('KeyW');
  assert.equal(await throttle(), 0);
  const toast = await game.evaluate(() => document.getElementById('toast').textContent);
  assert.match(toast, /Engine stopped while people board/);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 1, flaps: 0 }));
  await game.advance(0.5);
  assert.equal(await throttle(), 0, 'whoever moves it');
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));

  // the people are aboard: the engine starts again, at idle
  await game.evaluate(() => window.__hold.release());
  await game.advance(1);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true);
  assert.equal(await throttle(), 0, 'restarted at idle, not at the power it had before');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.idleHold), null);
  await game.page.keyboard.down('KeyW');
  await game.advance(0.5);
  await game.page.keyboard.up('KeyW');
  assert.ok(await throttle() > 0.2, 'and the lever moves again');
  game.assertNoErrors();
});
