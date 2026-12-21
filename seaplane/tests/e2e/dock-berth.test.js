// Put at a dock (the owner's bug, flying the Sea Eagle: "I towed this plane to dock and now it's stuck, can't
// move"). A tow put every type 0.8 m ahead of the berth point, which fits the Beaver; the Sea Eagle's floats reach
// 1.6 m further aft, so their sterns were 1.2 m inside the dock's head, and the dock's push threw the aircraft about:
// wedged with its tail in the head at a straight jetty, thrown clear at others, a crash where the lane lies at an
// angle. (The Beaver was thrown too, at a fishing boat: its tail sank into the hull's side as it settled.) Here:
// towed to docks of every kind, the Beaver and the Sea Eagle lie where the core says their type lies at a berth
// (sim.world.berthPose), clear of the dock, with BOARD offered, and stay clear as they settle onto their floats; the
// engine starts and the aircraft taxies away. A journey saved while the aircraft was wedged in a dock comes back with the aircraft moved clear, the job
// still aboard; one saved with a float laid against a dock comes back where it lay.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { layAlongside } from '../harness/alongside.mjs';
import { launchGame } from '../harness/game.mjs';

const DESKTOP = { width: 1280, height: 720 };
/** Longer than the time the aircraft has to sit at a berth (BERTH_DWELL_S). */
const SETTLE_S = 2.5;
const JETTY = '-3,-1'; // a straight jetty, the lane straight off it: where the Sea Eagle was wedged
const L_PIER = '1,-1';
const QUAY = '4,1'; // a stone quay, the lane 40 degrees off the dock's line
const VILLAGE = '2,0'; // a jetty, the lane 20 degrees off: where the Sea Eagle was thrown into the dock ("Struck the dock")
const PONTOON = '2,4'; // a floating head with a ramp
const BOAT = '0,-4'; // a fishing boat at anchor: no dock, the berth off the hull's side (2 m high)
/** The aircraft counts as away once it is this far from where it was put. */
const AWAY_M = 30;
const TAXI_S = 15;
const TOW_USD = 50;
/** As a version before the fix left the Sea Eagle at the jetty: from the berth point, ahead and to the right (m). */
const WEDGED = { aheadM: 1, rightM: 1.2 };

let game;
before(async () => {
  // the engine as the game has it by default (and as the owner's was): off after every placement, started with START
  game = await launchGame({ size: DESKTOP, storage: { 'ff.set.engineStart': '"off"' } });
  await startWork();
});
after(() => game && game.close());

async function startWork() {
  await game.evaluate(() => {
    window.SeaplaneSim.debug.setTaskSeed(7);
    window.SeaplaneSim.ui.selectMenuTab('career');
    document.getElementById('b-go').click();
  });
  await game.evaluate(listen);
  await game.advance(SETTLE_S);
}

/* ---------- page-side helpers ---------- */
/* global collectDockSolids, playerShape, dockProbeDepth */

/** Records every time the core moves the aircraft out of a dock (again after a reload). */
function listen() {
  window.movedClear = [];
  window.SeaplaneSim.on('placement:clear', moved => window.movedClear.push(moved));
}

/** A dock ('home' or a cabin id) as the work game has it: its berth point and the way out to open water. */
async function dockOf(id) {
  const sim = window.SeaplaneSim;
  if (id === 'home') return { id, x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  const [cx, cz] = id.split(',').map(Number);
  const record = await sim.world.cabinInChunk(cx, cz);
  return { id, x: record.berthX, z: record.berthZ, headingDeg: (record.approachHeadingDeg + 180) % 360, kind: record.kind, style: record.dock };
}

/**
 * The aircraft comes to the dock's berth (so it is the last dock), is put 150 m off, and the pilot takes the tow
 * from the Work tab. Returns the tow button's words.
 */
async function towTo(dock) {
  const sim = window.SeaplaneSim;
  const h = dock.headingDeg * Math.PI / 180, outX = Math.sin(h), outZ = -Math.cos(h);
  sim.debug.reset({ x: dock.x + outX * 14, z: dock.z + outZ * 14, headingDeg: dock.headingDeg });
  await sim.debug.renderFrames(2); // the terrain and the dock stream in
  sim.debug.advance(3);
  const arrived = sim.service('career').dock();
  sim.debug.reset({ x: dock.x + outX * 150, z: dock.z + outZ * 150, headingDeg: dock.headingDeg });
  sim.debug.advance(1);
  window.movedClear.length = 0;
  sim.ui.openMenu('career');
  const button = document.querySelector('.wk-tow');
  const label = button ? button.textContent : null;
  if (button) button.click();
  await sim.debug.renderFrames(2);
  return { arrived: arrived && arrived.id, label };
}

/** The deepest any probe of the aircraft (a float slice, the fuselage, the tail) is in a dock now (m). */
function deepestInDock() {
  const p = window.SeaplaneSim.plane, solids = [], way = { nx: 0, nz: 0 };
  const n = collectDockSolids(p.pos.x, p.pos.z, 16, solids);
  let deepest = 0;
  for (const probe of playerShape().dockProbes) {
    const v = probe.p.clone().applyQuaternion(p.q).add(p.pos);
    for (let k = 0; k < n; k++) deepest = Math.max(deepest, dockProbeDepth(solids[k], v.x, v.y, v.z, probe.r, probe.hh, way));
  }
  return { deepest, solids: n };
}

/** Where the aircraft is and what the game shows. dock: dockOf()'s. */
function report(dock) {
  const sim = window.SeaplaneSim, p = sim.plane, career = sim.service('career');
  const h = dock.headingDeg * Math.PI / 180;
  const dx = p.pos.x - dock.x, dz = p.pos.z - dock.z;
  const berth = sim.world.berthPose(dock);
  const inDock = window.deepestInDock();
  return {
    x: p.pos.x, z: p.pos.z,
    aheadM: dx * Math.sin(h) - dz * Math.cos(h),
    rightM: dx * Math.cos(h) + dz * Math.sin(h),
    offBerthM: Math.hypot(p.pos.x - berth.x, p.pos.z - berth.z),
    headingOffDeg: ((p.heading - dock.headingDeg + 540) % 360) - 180,
    deepest: inDock.deepest,
    solids: inDock.solids,
    speedMs: p.groundSpeed,
    crashed: p.crashed, reason: p.crashReason,
    mode: sim.mode(),
    airframe: sim.aircraft.airframe,
    engine: sim.aircraft.engine.running,
    dock: career.dock() ? career.dock().id : null,
    job: career.job() ? career.job().id : null,
    money: career.money(),
    action: document.getElementById('b-act').hidden ? null : document.getElementById('b-act-l').textContent,
    movedClear: window.movedClear.slice(),
  };
}

/**
 * START on the engine switch, then half power for `seconds`, hands off. Returns how far the aircraft got from where
 * it lay and the deepest it was in a dock on the way.
 */
function startAndTaxi(seconds) {
  const sim = window.SeaplaneSim, from = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  document.getElementById('b-eng').click();
  sim.debug.advance(0.2);
  const started = sim.aircraft.engine.running;
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0.5, flaps: 0 });
  let deepest = 0;
  for (let t = 0; t < seconds && !sim.plane.crashed; t += 0.5) {
    sim.debug.advance(0.5);
    deepest = Math.max(deepest, window.deepestInDock().deepest);
  }
  sim.debug.setControls(null);
  return { started, awayM: Math.hypot(sim.plane.pos.x - from.x, sim.plane.pos.z - from.z), deepest, crashed: sim.plane.crashed, reason: sim.plane.crashReason };
}

async function install() {
  await game.evaluate(sources => {
    for (const [name, source] of sources) window[name] = (0, eval)(`(${source})`);
  }, [['deepestInDock', deepestInDock.toString()]]);
}

/* ---------- the checks ---------- */

/** Towed to the dock `id`: at its berth where the type lies, clear of the dock, BOARD offered; then away under power. */
async function towedThenAway(id, airframe) {
  await install();
  const dock = await game.evaluate(dockOf, id);
  const moneyBefore = (await game.evaluate(report, dock)).money;
  const tow = await game.evaluate(towTo, dock);
  assert.equal(tow.arrived, id, 'the dock was reached before the tow');
  assert.match(tow.label, /^Tow to .+ · \$50$/);
  await game.advance(1 / 60);
  const atOnce = await game.evaluate(report, dock);
  await game.advance(SETTLE_S);
  const lying = await game.evaluate(report, dock);
  const what = `${airframe} towed to ${id} (${dock.style || dock.kind || 'home'})`;
  assert.equal(lying.airframe, airframe);
  assert.equal(lying.mode, 'fly', `${what}: ${lying.reason}`);
  assert.equal(lying.money, moneyBefore - TOW_USD);
  assert.ok(atOnce.solids > 0, `${what}: the dock is there`);
  assert.equal(atOnce.deepest, 0, `${what}: put ${atOnce.deepest} m in the dock`);
  assert.ok(atOnce.offBerthM < 0.05, `${what}: put where its type lies at the berth, ${atOnce.offBerthM} m off`);
  assert.deepEqual(lying.movedClear, [], `${what}: nothing had to move it out of the dock`);
  assert.equal(lying.crashed, false, lying.reason);
  assert.equal(lying.deepest, 0, `${what}: ${lying.deepest} m in the dock`);
  assert.ok(lying.offBerthM < 0.5 && lying.speedMs < 0.3, `${what}: it lies there, engine off: ${JSON.stringify(lying)}`);
  assert.ok(Math.abs(lying.headingOffDeg) < 3, `${what}: nose out`);
  assert.equal(lying.engine, false);
  assert.equal(lying.dock, id, `${what}: at the berth`);
  assert.equal(lying.action, 'BOARD', `${what}: the board is offered`);
  const taxi = await game.evaluate(startAndTaxi, TAXI_S);
  assert.equal(taxi.started, true, `${what}: START starts the engine`);
  assert.equal(taxi.crashed, false, `${what}: ${taxi.reason}`);
  assert.ok(taxi.awayM > AWAY_M, `${what}: taxied ${taxi.awayM} m in ${TAXI_S} s`);
  assert.ok(taxi.deepest < 0.05, `${what}: ${taxi.deepest} m in the dock on the way out`);
  game.assertNoErrors();
  return { dock, atOnce };
}

test('the Beaver towed to a jetty, a quay with its lane at an angle, a fishing boat and home: clear of the dock, BOARD, START, away', async () => {
  for (const id of [JETTY, QUAY, BOAT, 'home']) await towedThenAway(id, 'beaver');
});

test('the Sea Eagle towed to docks of every kind: further out than the Beaver, clear of the dock, BOARD, START, away', async () => {
  const beaverJetty = await game.evaluate(async id => {
    const sim = window.SeaplaneSim;
    const [cx, cz] = id.split(',').map(Number);
    const r = await sim.world.cabinInChunk(cx, cz);
    const berth = { x: r.berthX, z: r.berthZ, headingDeg: (r.approachHeadingDeg + 180) % 360 };
    const at = (airframe) => { const p = sim.world.berthPose(berth, airframe); return Math.hypot(p.x - berth.x, p.z - berth.z); };
    return { beaver: at('beaver'), seaeagle: at('seaeagle'), flown: at() };
  }, JETTY);
  assert.ok(beaverJetty.beaver > 2.5 && beaverJetty.beaver < 3.2, `the Beaver ${beaverJetty.beaver} m ahead of the berth point`);
  assert.equal(beaverJetty.flown, beaverJetty.beaver, 'the type flown when none is named');
  assert.ok(beaverJetty.seaeagle > beaverJetty.beaver + 1, `the Sea Eagle ${beaverJetty.seaeagle} m ahead`);
  // bought at the home berth (an aircraft is bought at a dock)
  await game.evaluate(() => {
    const home = window.SeaplaneSim.world.home;
    window.SeaplaneSim.debug.reset({ x: home.x, z: home.z, headingDeg: home.heading * 180 / Math.PI });
  });
  await game.advance(SETTLE_S);
  const refused = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    career.earn(20000, 'test');
    return career.buy('seaeagle');
  });
  assert.equal(refused, null, 'the Sea Eagle is bought');
  await game.advance(0.5);
  for (const id of [JETTY, VILLAGE, L_PIER, PONTOON, BOAT, 'home']) {
    const { dock, atOnce } = await towedThenAway(id, 'seaeagle');
    if (id === 'home') assert.ok(atOnce.rightM > 0.7 && Math.abs(atOnce.aheadM) < 0.05, 'beside the pontoon, to the right of the Beaver\'s place');
    else assert.ok(atOnce.aheadM > 4.2 && Math.abs(atOnce.rightM) < 0.05, `${dock.id}: ${atOnce.aheadM} m ahead of the berth point`);
  }
});

test('a journey saved with the Sea Eagle wedged in a dock: on Continue it is moved clear of the dock, the job still aboard, and taxies away', async () => {
  await install();
  const dock = await game.evaluate(dockOf, JETTY);
  await game.evaluate(towTo, dock);
  await game.advance(SETTLE_S);
  // a job taken at the dock (as the owner had one aboard)
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.pressAction()), true);
  await game.page.waitForSelector('.wk-accept', { timeout: 30000 });
  await game.evaluate(() => document.querySelector('.wk-accept').click());
  await game.advance(0.5);
  const taken = await game.evaluate(report, dock);
  assert.ok(taken.job, 'a job aboard');
  // the save as a version before the fix wrote it: the aircraft's place is where the dock's push had left it
  const wedged = await game.evaluate(([d, off]) => {
    const sim = window.SeaplaneSim;
    sim.ui.openMenu('career'); // paused: the journey is saved
    const h = d.headingDeg * Math.PI / 180;
    const saved = JSON.parse(localStorage.getItem('ff.career'));
    saved.work.where = {
      kind: 'water', headingDeg: d.headingDeg, engineOff: true,
      x: d.x + Math.sin(h) * off.aheadM + Math.cos(h) * off.rightM,
      z: d.z - Math.cos(h) * off.aheadM + Math.sin(h) * off.rightM,
    };
    sim.store.lock(); // nothing the page saves on its way out overwrites it
    localStorage.setItem('ff.career', JSON.stringify(saved));
    return saved.work.where;
  }, [dock, WEDGED]);
  await game.reload();
  await install();
  await game.evaluate(listen);
  const menu = await game.evaluate(() => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    return document.getElementById('b-go').textContent;
  });
  assert.equal(menu, 'Continue');
  await game.evaluate(async () => {
    document.getElementById('b-go').click();
    await window.SeaplaneSim.debug.renderFrames(2); // the dock streams in
  });
  await game.advance(1 / 60);
  const back = await game.evaluate(report, dock);
  assert.equal(back.airframe, 'seaeagle');
  assert.equal(back.movedClear.length, 1, `moved out of the dock once: ${JSON.stringify(back.movedClear)}`);
  const moved = back.movedClear[0];
  assert.ok(Math.hypot(moved.fromX - wedged.x, moved.fromZ - wedged.z) < 0.5, 'from where it was saved');
  assert.ok(moved.movedM > 1 && moved.movedM < 3.5, `by ${moved.movedM} m`);
  assert.ok(back.aheadM > WEDGED.aheadM + 1 && Math.abs(back.rightM - WEDGED.rightM) < 0.3, `straight ahead: ${JSON.stringify(back)}`);
  assert.equal(back.deepest, 0, `${back.deepest} m in the dock`);
  await game.advance(SETTLE_S);
  const lying = await game.evaluate(report, dock);
  assert.equal(lying.mode, 'fly', lying.reason);
  assert.equal(lying.crashed, false);
  assert.equal(lying.deepest, 0);
  assert.equal(lying.movedClear.length, 1, 'and not again');
  assert.ok(Math.hypot(lying.x - back.x, lying.z - back.z) < 0.5, 'it lies there');
  assert.equal(lying.job, taken.job, 'the job is still aboard');
  assert.equal(lying.dock, JETTY, 'at the berth');
  const saved = await game.evaluate(() => JSON.parse(localStorage.getItem('ff.career')).work.where);
  assert.ok(Math.hypot(saved.x - lying.x, saved.z - lying.z) < 0.5, 'the journey is saved where it lies now');
  const taxi = await game.evaluate(startAndTaxi, TAXI_S);
  assert.equal(taxi.started, true, 'START starts the engine');
  assert.equal(taxi.crashed, false, taxi.reason);
  assert.ok(taxi.awayM > AWAY_M, `taxied ${taxi.awayM} m`);
  assert.ok(taxi.deepest < 0.05);
  game.assertNoErrors();
});

test('a journey saved with a float laid against a dock comes back where it lay: nothing moves an aircraft that is only against the fenders', async () => {
  await install();
  const dock = await game.evaluate(dockOf, JETTY);
  const laid = await game.evaluate(layAlongside, [JETTY]);
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(2));
  await game.advance(SETTLE_S);
  const before = await game.evaluate(report, dock);
  assert.equal(before.dock, JETTY);
  assert.ok(Math.hypot(before.x - laid.x, before.z - laid.z) < 1.5 && before.deepest < 0.3, `against the dock: ${JSON.stringify(before)}`);
  await game.evaluate(() => window.SeaplaneSim.ui.openMenu('career')); // paused: saved
  await game.reload();
  await install();
  await game.evaluate(listen);
  await game.evaluate(async () => {
    window.SeaplaneSim.ui.selectMenuTab('career');
    document.getElementById('b-go').click();
    await window.SeaplaneSim.debug.renderFrames(2);
  });
  await game.advance(SETTLE_S);
  const back = await game.evaluate(report, dock);
  assert.deepEqual(back.movedClear, [], 'not moved');
  assert.ok(Math.hypot(back.x - before.x, back.z - before.z) < 0.5, `where it lay: ${Math.hypot(back.x - before.x, back.z - before.z)} m off`);
  assert.ok(back.deepest < 0.3);
  assert.equal(back.crashed, false);
  assert.equal(back.dock, JETTY);
  game.assertNoErrors();
});
