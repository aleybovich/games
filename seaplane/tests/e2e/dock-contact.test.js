// The docks are solid (js/core/dock-collision.js): a slow bump against one bounces softly and never goes through,
// a dock in the way of a turning aircraft pushes it, a fast hit is a crash, and a gentle approach ends alongside.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

// A supply-run dock (sim.world.addDock) in open water 300 m north of home: its pier runs along z, 2.4 m wide
// (x from -1.2 to 1.2), from z -13 (the berth end) to the platform and its shed at z 11 to 16.
const DOCK = { x: 0, z: -300 };

/**
 * Page-side: a fresh dock, the aircraft placed at `start` (relative to the dock) and flown by `pilot` (a function
 * source: (t, plane) -> command) for `seconds`. Reports the track (relative to the dock, every half second) and the
 * deepest any probe of the aircraft (a float slice, the cowling, the tail) went into the dock.
 */
async function runAtDock([dock, start, pilot, seconds]) {
  const sim = window.SeaplaneSim;
  await sim.startTask('free');
  sim.world.addDock(dock.x, dock.z, 0);
  sim.debug.reset({ ...start, x: dock.x + start.x, z: dock.z + start.z });
  const fly = (0, eval)(`(${pilot})`);
  let t = 0, deepest = 0;
  sim.debug.setPilot(() => fly(t, sim.plane));
  const solids = [], way = { nx: 0, nz: 0 }, track = [];
  for (; t < seconds && !sim.plane.crashed; t += 0.5) {
    sim.debug.advance(0.5);
    const p = sim.plane;
    const n = collectDockSolids(p.pos.x, p.pos.z, 12, solids); // eslint-disable-line no-undef
    for (const probe of playerShape().dockProbes) { // eslint-disable-line no-undef
      const v = probe.p.clone().applyQuaternion(p.q).add(p.pos);
      for (let k = 0; k < n; k++) deepest = Math.max(deepest, dockProbeDepth(solids[k], v.x, v.y, v.z, probe.r, probe.hh, way)); // eslint-disable-line no-undef
    }
    track.push({ x: p.pos.x - dock.x, z: p.pos.z - dock.z, vx: p.vel.x, vz: p.vel.z, heading: p.heading });
  }
  sim.debug.setPilot(null);
  return { track, deepest, crashed: sim.plane.crashed, reason: sim.plane.crashReason, solids: sim.world.docksNear(dock.x, dock.z, 30).length };
}

const pier = { halfWidth: 1.2 };
const FLOAT_OUTER_M = 1.35 + 0.41;

test('taxiing slowly into the side of a dock: a soft bump back, then resting against it, never through it', async () => {
  const run = await game.evaluate(runAtDock, [DOCK, { x: 25, z: -3, headingDeg: 270 },
    '(t, plane) => ({ pitch: 0, roll: 0, yaw: 0, throttle: plane.pos.x > 12 ? 0.08 : 0, flaps: 0 })', 50]);
  assert.ok(run.solids > 10, `${run.solids} solid volumes`);
  assert.equal(run.crashed, false, run.reason);
  const fastest = Math.min(...run.track.map(s => s.vx));
  assert.ok(fastest < -1, `it came in at ${-fastest} m/s`);
  const bounced = run.track.some((s, i) => i > 0 && s.vx > 0.1 && run.track[i - 1].vx <= 0.1);
  assert.ok(bounced, 'it bounces off');
  const closest = Math.min(...run.track.map(s => s.x));
  assert.ok(closest > pier.halfWidth + FLOAT_OUTER_M - 0.3, `its centre came to ${closest} m from the pier's middle`);
  assert.ok(run.deepest < 0.15, `squeezed ${run.deepest} m into the dock`);
  const last = run.track.at(-1);
  assert.ok(last.x < 8, `drifted ${last.x} m off`);
  game.assertNoErrors();
});

test('a dock in the way of a turn pushes the aircraft round it', async () => {
  const run = await game.evaluate(runAtDock, [DOCK, { x: pier.halfWidth + 0.25 + FLOAT_OUTER_M + 0.4, z: 0, headingDeg: 180 },
    '() => ({ pitch: 0, roll: 0, yaw: 1, throttle: 0.05, flaps: 0 })', 20]);
  assert.equal(run.crashed, false, run.reason);
  const turned = Math.abs(((run.track.at(-1).heading - 180 + 540) % 360) - 180);
  assert.ok(turned > 20, `turned ${turned} degrees`);
  const pushedOut = Math.max(...run.track.map(s => s.x)) - run.track[0].x;
  assert.ok(pushedOut > 0.3, `pushed ${pushedOut} m away from the pier`);
  assert.ok(run.deepest < 0.15, `squeezed ${run.deepest} m into the dock`);
  game.assertNoErrors();
});

test('hitting a dock fast is a crash', async () => {
  const run = await game.evaluate(runAtDock, [DOCK, { x: 70, z: -3, headingDeg: 270 },
    '() => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0.35, flaps: 0 })', 40]);
  assert.equal(run.crashed, true);
  assert.equal(run.reason, 'Struck the dock');
  const at = run.track.at(-1);
  assert.ok(at.x > pier.halfWidth && at.x < 6, `at the dock: ${at.x} m off its middle`);
  await game.advance(2);
  const wreckX = await game.evaluate(dock => window.SeaplaneSim.plane.pos.x - dock.x, DOCK);
  assert.ok(wreckX > pier.halfWidth + 1, `the wreck stays at the dock, not in it: ${wreckX} m off its middle`);
  const debrief = await game.evaluate(() => window.SeaplaneSim.service('debrief').last());
  assert.equal(debrief.cause, 'collision');
  assert.equal(debrief.heading, 'Why: too fast near the dock');
  game.assertNoErrors();
});

test('a gentle approach along the pier ends alongside it, resting, at 844x390 too', async () => {
  await game.setSize('phone');
  try {
    const run = await game.evaluate(runAtDock, [DOCK, { x: 7.5, z: -40, headingDeg: 186 },
      '(t) => ({ pitch: 0, roll: 0, yaw: 0, throttle: t < 10 ? 0.06 : 0, flaps: 0 })', 60]);
    assert.equal(run.crashed, false, run.reason);
    const last = run.track.at(-1);
    assert.ok(Math.hypot(last.vx, last.vz) < 0.3, 'at rest');
    assert.ok(last.x > pier.halfWidth + FLOAT_OUTER_M - 0.3 && last.x < 6, `alongside: ${last.x} m off the pier's middle`);
    assert.ok(run.deepest < 0.15, `squeezed ${run.deepest} m into the dock`);
    await game.screenshot(path.join(ARTIFACTS, 'dock-contact-alongside-phone.png'));
  } finally {
    await game.setSize('desktop');
  }
  game.assertNoErrors();
});
