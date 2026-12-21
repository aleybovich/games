// Leaving a dock (the owner's bug: "I docked, chose a job, but now I can't undock. The plane is stuck on the dock
// and no motor rev can move it or turn it"). A pilot taxies in to the berth face at an angle, at idle; before the
// docks had skirts (js/core/dock-model.js) the bow of the near float went in under the deck between the fender
// posts and the piles, which then held it against the rudder and the engine. Here: at a work cabin with a job
// taken, at a village, at a lighthouse station and at the home pontoon, the aircraft turns away with the rudder and
// taxies off, never into the dock; and held nose on against the face it gets off at idle with the rudder alone. And at the berth the career puts
// the aircraft at, the wings are clear of everything tall on the dock, whichever way it points. The same after the
// engine was stopped at the dock and started again (the engine switch).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const CABIN = '1,-1'; // a cabin 1.9 km north-east of home, across the bay
const VILLAGE = '2,0';
const LIGHTHOUSE = '3,2'; // on a cape, its lantern on the keeper's house
/** The approach: from this far off the face and back along it, the nose turned this much toward the dock. */
const APPROACH = { offM: 7.3, backM: 10, intoDeg: 25 };
/** Nearer in, for a pilot who then holds the nose against the dock. */
const APPROACH_NEAR = { offM: 5.5, backM: 10, intoDeg: 25 };
const DOCKING_S = 30;
/**
 * A probe of the aircraft (a float slice, the cowling) this deep in a dock is in it, not against it. The cowling
 * reaches 0.2 m ahead of the float bows: nose on to the low home pontoon it is over the deck, and in it by that
 * much when the swell brings the two level.
 */
const IN_THE_DOCK_M = 0.3;
/** In front of a berth face the aircraft's middle is never nearer to it than this: the outside of a float is 1.76 m from it. */
const NEAREST_M = 1.3;
const WING_HALF_SPAN_M = 7.25;

let game;
before(async () => {
  game = await launchGame({ size: DESKTOP });
  await game.evaluate(() => {
    window.SeaplaneSim.debug.setTaskSeed(7);
    window.SeaplaneSim.ui.selectMenuTab('career');
    document.getElementById('b-go').click();
  });
  await game.advance(SETTLE_S);
});
after(() => game && game.close());

/* ---------- page-side helpers ---------- */
/* global homeToWorld, START, DOCK_CFG, collectDockSolids, playerShape, dockProbeDepth */

/**
 * The berth face of a dock ('home' or a cabin id): { x, z (its middle), nx, nz (out to the water), ax, az (along
 * it), berth: { x, z } (where the career puts the aircraft) }. Kept on window for the helpers below.
 */
async function findFace(id) {
  const sim = window.SeaplaneSim;
  const reach = DOCK_CFG.fascia.thicknessM + DOCK_CFG.fender.sizeM; // the fender posts stand this far out from the deck
  if (id === 'home') {
    const H = DOCK_CFG.home, c = Math.cos(START.heading), s = Math.sin(START.heading);
    const mid = homeToWorld(START, H.innerXM + reach, (H.z0 + H.z1) / 2);
    window.face = { x: mid.x, z: mid.z, nx: c, nz: s, ax: s, az: -c, berth: { x: START.x, z: START.z } };
    return window.face;
  }
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  const h = record.dockHeadingDeg * Math.PI / 180, nx = Math.sin(h), nz = -Math.cos(h);
  const out = DOCK_CFG.head.depthM / 2 + reach;
  window.face = { x: record.dockX + nx * out, z: record.dockZ + nz * out, nx, nz, ax: -nz, az: nx, berth: { x: record.berthX, z: record.berthZ } };
  return window.face;
}

/** Where the aircraft is from the face (m off it, m along it), how fast, and how far its nose is from pointing straight out (degrees, right positive). */
function fromFace() {
  const p = window.SeaplaneSim.plane, f = window.face;
  const outDeg = Math.atan2(f.nx, -f.nz) * 180 / Math.PI;
  return {
    offM: (p.pos.x - f.x) * f.nx + (p.pos.z - f.z) * f.nz,
    alongM: (p.pos.x - f.x) * f.ax + (p.pos.z - f.z) * f.az,
    speedMs: p.groundSpeed,
    toOutDeg: ((outDeg - p.heading + 540) % 360) - 180,
  };
}

/** The deepest any probe of the aircraft (a float slice, the cowling, the tail) is in a dock now (m). */
function deepestInDock() {
  const p = window.SeaplaneSim.plane, solids = [], way = { nx: 0, nz: 0 };
  const n = collectDockSolids(p.pos.x, p.pos.z, 12, solids);
  let deepest = 0;
  for (const probe of playerShape().dockProbes) {
    const v = probe.p.clone().applyQuaternion(p.q).add(p.pos);
    for (let k = 0; k < n; k++) deepest = Math.max(deepest, dockProbeDepth(solids[k], v.x, v.y, v.z, probe.r, probe.hh, way));
  }
  return deepest;
}

/**
 * Flies `pilot` (a function source: (t, at) -> command, `at` as fromFace()) for `seconds`, or until `until` (a
 * function source: (at) -> boolean) says so. Returns { seconds, at, deepest, nearestM, crashed, reason }.
 */
function flyAtDock([pilot, seconds, until]) {
  const sim = window.SeaplaneSim;
  const fly = (0, eval)(`(${pilot})`), done = until ? (0, eval)(`(${until})`) : () => false;
  const STEP_S = 0.25;
  let t = 0, deepest = 0, nearestM = Infinity;
  sim.debug.setPilot(() => fly(t, window.fromFace()));
  for (; t < seconds && !sim.plane.crashed && !done(window.fromFace()); t += STEP_S) {
    sim.debug.advance(STEP_S);
    deepest = Math.max(deepest, window.deepestInDock());
    const at = window.fromFace();
    if (Math.abs(at.alongM) < 3) nearestM = Math.min(nearestM, at.offM); // in front of the face, not round its end
  }
  sim.debug.setPilot(null);
  return { seconds: t, at: window.fromFace(), deepest, nearestM, crashed: sim.plane.crashed, reason: sim.plane.crashReason };
}

/** Puts the aircraft on its way in: off the face and back along it, the nose turned toward the dock. */
async function startApproach([id, approach]) {
  const sim = window.SeaplaneSim;
  const f = await window.findFace(id);
  const turn = approach.intoDeg * Math.PI / 180;
  const dx = f.ax * Math.cos(turn) - f.nx * Math.sin(turn), dz = f.az * Math.cos(turn) - f.nz * Math.sin(turn);
  const pose = { x: f.x + f.nx * approach.offM - f.ax * approach.backM, z: f.z + f.nz * approach.offM - f.az * approach.backM,
    headingDeg: (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360 };
  sim.debug.reset(pose);
  await sim.debug.renderFrames(2); // the terrain and the dock stream in first
  sim.debug.reset(pose);
  return sim.world.docksNear(f.x, f.z, 30).length;
}

/**
 * Puts the aircraft where the career puts one it brings to this dock (a tow, a repair: sim.world.berthPose, where
 * the type flown lies at the berth) and lets it lie for `seconds`. Returns how deep it is in the dock at once and
 * how far it has moved since.
 */
async function parkedAt([id, seconds]) {
  const sim = window.SeaplaneSim;
  let dock = { x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  if (id !== 'home') {
    const [cx, cz] = id.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    dock = { x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360 }; // as dock-wiring.js
  }
  const pose = sim.world.berthPose(dock);
  sim.debug.reset(pose);
  await sim.debug.renderFrames(2);
  sim.debug.reset(pose);
  sim.debug.advance(1 / 60);
  const deepest = window.deepestInDock();
  const offM = () => Math.hypot(sim.plane.pos.x - pose.x, sim.plane.pos.z - pose.z);
  const atOnceM = offM(); // an aircraft put in a dock would have been moved clear of it at once (js/core/berth-place.js)
  sim.debug.advance(seconds);
  return { deepest, atOnceM, movedM: offM(), crashed: sim.plane.crashed };
}

/** Is anything on a dock in the way of the wings of an aircraft at the berth, whichever way it points? */
async function wingsClearAtBerth([id, halfSpanM]) {
  const sim = window.SeaplaneSim;
  const f = await window.findFace(id);
  sim.debug.reset({ x: f.berth.x, z: f.berth.z });
  await sim.debug.renderFrames(2);
  const WING_LOW_M = 2.4, WING_HIGH_M = 4.4; // above the water: the wing of an aircraft riding the swell, with a margin
  const solids = [], way = { nx: 0, nz: 0 }, inTheWay = [];
  const n = collectDockSolids(f.berth.x, f.berth.z, 30, solids);
  for (let k = 0; k < n; k++) {
    const depth = dockProbeDepth(solids[k], f.berth.x, (WING_LOW_M + WING_HIGH_M) / 2, f.berth.z, halfSpanM, (WING_HIGH_M - WING_LOW_M) / 2, way);
    if (depth > 0) inTheWay.push({ kind: solids[k].kind, top: solids[k].cy + solids[k].hy, reachesM: depth });
  }
  return { solids: n, inTheWay };
}

/* ---------- the pilots ---------- */
// In: idle, hands off: the aircraft runs in to the face at the angle it came at.
const DRIFT_IN = '() => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 })';
// In: idle, straight until the dock is near, then the rudder toward the dock to stay nose on against it.
const HOLD_AGAINST = '(t, at) => ({ pitch: 0, roll: 0, yaw: t > 12 ? (at.toOutDeg > 0 ? -1 : 1) : 0, throttle: 0, flaps: 0 })';
// Out: full rudder away from the dock; power once the nose points away from it.
const LEAVE = power => `(t, at) => ({ pitch: 0, roll: 0, yaw: Math.max(-1, Math.min(1, at.toOutDeg / 20)), throttle: Math.abs(at.toOutDeg) < 60 ? ${power} : 0, flaps: 0 })`;
const WELL_OFF = '(at) => at.offM > 40';

async function install() {
  await game.evaluate(([a, b, c]) => {
    window.findFace = (0, eval)(`(${a})`);
    window.fromFace = (0, eval)(`(${b})`);
    window.deepestInDock = (0, eval)(`(${c})`);
  }, [findFace.toString(), fromFace.toString(), deepestInDock.toString()]);
}

function assertOutOfDock(id, what, run) {
  assert.ok(run.deepest < IN_THE_DOCK_M, `${id}: ${what}, ${run.deepest} m into the dock`);
  assert.ok(run.nearestM > NEAREST_M, `${id}: ${what}, its middle came to ${run.nearestM} m from the berth face`);
}

/** Taxies in to the dock as `pilot` does, from `approach`. Returns the run. */
async function dockAt(id, pilot = DRIFT_IN, approach = APPROACH) {
  await install();
  const solids = await game.evaluate(startApproach, [id, approach]);
  assert.ok(solids > 0, `${id}: the dock is solid (${solids} volumes)`);
  const held = await game.evaluate(flyAtDock, [pilot, DOCKING_S]);
  assert.equal(held.crashed, false, `${id}: docking: ${held.reason}`);
  assert.ok(held.at.offM < 9 && Math.abs(held.at.alongM) < 14, `${id}: at the dock: ${JSON.stringify(held.at)}`);
  assertOutOfDock(id, 'docking', held);
  return held;
}

/** Leaves the dock with the rudder and `power` on the lever. */
async function leave(id, power, seconds) {
  const left = await game.evaluate(flyAtDock, [LEAVE(power), seconds, WELL_OFF]);
  const where = `${id}: after ${left.seconds} s ${JSON.stringify(left.at)}`;
  assert.equal(left.crashed, false, `${id}: leaving: ${left.reason}`);
  assert.ok(left.at.offM > 40, `taxied clear of the dock. ${where}`);
  assert.ok(Math.abs(left.at.toOutDeg) < 60, `turned away from the dock. ${where}`);
  assertOutOfDock(id, 'leaving', left);
  return left;
}

/* ---------- the tests ---------- */

test('docked at a work cabin with a job taken: the rudder turns the aircraft away and power takes it off the dock', async () => {
  await dockAt(CABIN);
  await game.advance(SETTLE_S);
  const docked = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    return { dock: sim.service('career').dock() && sim.service('career').dock().id, at: window.fromFace() };
  });
  assert.equal(docked.dock, CABIN, `at the cabin's berth: ${JSON.stringify(docked.at)}`);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.pressAction()), true, 'BOARD');
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await game.evaluate(() => document.querySelector('.wk-accept').click());
  const loaded = await game.evaluate(() => {
    const sim = window.SeaplaneSim, engine = sim.aircraft.engine;
    return { mode: sim.mode(), job: !!sim.service('career').job(), running: engine.running, idleHold: engine.idleHold };
  });
  assert.deepEqual(loaded, { mode: 'fly', job: true, running: true, idleHold: null }, 'the job is aboard, the engine runs, the lever is free');
  // freight or passengers: the engine stops while they come aboard; the pilot waits for them, then leaves
  let held = true;
  for (let s = 0; s < 240 && held; s += 2) {
    await game.advance(2);
    held = await game.evaluate(() => {
      const engine = window.SeaplaneSim.aircraft.engine;
      return !engine.running || !!engine.idleHold;
    });
  }
  assert.equal(held, false, 'whoever came aboard is aboard, and the engine runs again');
  await leave(CABIN, 0.4, 60);
  game.assertNoErrors();
});

test('held nose on against the dock, at idle: the rudder alone gets it off', async () => {
  await dockAt(CABIN, HOLD_AGAINST, APPROACH_NEAR);
  const left = await game.evaluate(flyAtDock, [LEAVE(0), 90, '(at) => at.offM > 20']);
  assert.equal(left.crashed, false, left.reason);
  assert.ok(left.at.offM > 20, `taxied off at idle: ${JSON.stringify(left.at)} after ${left.seconds} s`);
  assertOutOfDock(CABIN, 'leaving at idle', left);
  game.assertNoErrors();
});

test('the engine stopped at the dock (a cold start): START, then the rudder and power take it off the dock', async () => {
  const engine = () => game.evaluate(() => window.SeaplaneSim.aircraft.engine.running);
  const pressSwitch = () => game.evaluate(() => document.getElementById('b-eng').click());
  await dockAt(CABIN);
  await pressSwitch(); // STOP
  const lying = await game.evaluate(flyAtDock, [DRIFT_IN, 8]);
  assert.equal(await engine(), false, 'the engine is off');
  assert.equal(lying.crashed, false, lying.reason);
  assertOutOfDock(CABIN, 'lying at the dock, engine off', lying);
  assert.ok(lying.at.offM < 12, `still at the dock: ${JSON.stringify(lying.at)}`);
  await pressSwitch(); // START
  await game.advance(0.2);
  assert.equal(await engine(), true, 'START starts it');
  await leave(CABIN, 0.4, 60);
  game.assertNoErrors();
});

for (const id of [VILLAGE, LIGHTHOUSE, 'home']) {
  test(`docked at ${id} with the job aboard: off the dock again`, async () => {
    await dockAt(id);
    await leave(id, 0.4, 60);
    game.assertNoErrors();
  });
}

test('put at a dock the aircraft is clear of it, and at the berth the wings are clear of the lamp and everything else on the dock, whichever way the aircraft points', async () => {
  await install();
  for (const id of [CABIN, VILLAGE, LIGHTHOUSE, 'home']) {
    // where a tow or a repair puts it, nose out: no float stern in the dock, so nothing pushes it off
    const parked = await game.evaluate(parkedAt, [id, 4]);
    assert.equal(parked.crashed, false);
    assert.equal(parked.deepest, 0, `${id}: put at the dock, ${parked.deepest} m in it`);
    assert.ok(parked.atOnceM < 0.05, `${id}: it lies where it was put: ${parked.atOnceM} m off`);
    assert.ok(parked.movedM < 3, `${id}: it lies there: ${parked.movedM} m in 4 s at idle`);
    const clear = await game.evaluate(wingsClearAtBerth, [id, WING_HALF_SPAN_M + 0.3]);
    assert.ok(clear.solids > 0, `${id}: the dock is there`);
    assert.deepEqual(clear.inTheWay, [], `${id}: in the way of a wing`);
  }
  game.assertNoErrors();
});
