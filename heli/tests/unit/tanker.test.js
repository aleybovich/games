// The fuel truck that comes to a helicopter with dry tanks (model/tanker.js, tanker-way.js, tanker-act.js): the
// timeline, what it gives, when it does not come, that a moment kept as JSON goes on to the same end, and that the
// truck and its driver keep clear of what stands about, of each other and of the helicopter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, quiet } from '../../js/model/sim.js';
import { HELI, TANKER, STEP_S } from '../../js/model/config.js';
import { stagesOf, stageOf, tankerAct, newAct } from '../../js/model/tanker-act.js';
import { planVisit, wayAt, FILLER, REAR_M } from '../../js/model/tanker-way.js';
import { awaitsFuel, tankerStage, liftWords, fuelShare } from '../../js/model/tanker.js';
import { posePerson } from '../../js/model/person-rig.js';
import { newCampaign, nightOf, applyNight } from '../../js/model/campaign.js';
import { createHistory, record, poseAt, restore } from '../../js/model/rewind.js';
import { flyThere } from '../../js/model/autopilot.js';
import { worldOf } from '../../js/model/world.js';
import { planDistance, HARD, TRUNK } from '../../js/model/solids.js';
import { makeRandom } from '../../js/model/rng.js';
import { fakeMap, emptySim, idle, run, ofType, notFinite, addEnemy } from './sim-helpers.mjs';
import { realMap } from './real-map.mjs';

const ours = fakeMap({ occupied: () => false });
/** The helicopter standing dry at a place, rotor still turning down. */
function dry(state, map, x = 5000, z = 3000, yaw = 0.7) {
  Object.assign(state.heli, { x, z, yaw, y: map.heightAt(x, z) + HELI.GEAR_HEIGHT_M, speed: 0, vs: 0, agl: 0, landed: true, baseId: null, rotor: 0.8, fuelL: 0, engineOut: true, dryT: 0 });
  return state;
}
const field = (options = {}) => dry(emptySim(ours, { fuel: 'game', ...options }), ours);
const copy = value => JSON.parse(JSON.stringify(value));
/** Runs until `what` says stop; returns the seconds it took. */
function until(state, map, what, most = 200, control = null, input = idle()) {
  let t = 0;
  while (!what(state) && t < most) { run(state, map, STEP_S, control, input); t += STEP_S; }
  assert.ok(t < most, 'it came to pass');
  return t;
}
const climb = input => { input.lift = 1; };

test('a truck comes to a dry helicopter, fills it up and lets it go, and the mission goes on', () => {
  const state = field();
  const events = run(state, ours, 2);
  assert.equal(ofType(events, 'tanker')[0].what, 'called');
  assert.ok(state.tanker && awaitsFuel(state) && quiet(state), 'waiting: the clock may run fast');
  const truck = until(state, ours, s => tankerStage(s) === 'hose') + 2;
  assert.ok(truck > 20 && truck < 30, `the truck stands there after ${truck} s`);
  assert.ok(until(state, ours, s => fuelShare(s) > 0.5) > 10);
  assert.ok(state.heli.rotor === 0, 'no blades turning over the hose');
  const events2 = [];
  let total = truck;
  while (tankerStage(state) !== 'ready' && total < 200) { events2.push(...run(state, ours, STEP_S)); total += STEP_S; }
  const all = state.t;
  assert.ok(all > 70 && all < 92, `ready after ${all} s`);
  assert.equal(quiet(state), false, 'and the clock runs as it should from here');
  assert.ok(state.heli.fuelL >= HELI.FUEL_L * TANKER.TANK_SHARE - 1 && !state.heli.engineOut && !state.heli.fuelWarned);
  assert.match(liftWords(state), /^Enough to reach .+\. Lift off$/);
  assert.equal(state.heli.hp, HELI.HP);
  run(state, ours, 8, climb);
  assert.ok(!state.heli.landed && state.heli.agl > 5, 'it flies');
  assert.equal(state.mission.result, '');
  assert.ok(state.tanker, 'the driver is still putting things away');
  until(state, ours, s => !s.tanker);
  assert.equal(notFinite(state), '');
});

test('with the next open base far off it gives what that takes, and a margin', () => {
  const state = field();
  for (const base of state.bases) if (Math.hypot(base.x - 5000, base.z - 3000) < 90000) base.closedUntil = 1e9;
  const open = state.bases.filter(base => !base.closedUntil).map(base => Math.hypot(base.x - 5000, base.z - 3000));
  until(state, ours, s => tankerStage(s) === 'ready');
  assert.ok(state.heli.fuelL <= HELI.FUEL_L);
  if (open.length) {
    const needs = Math.min(...open) / HELI.CRUISE_SPEED_MS * HELI.BURN_L_PER_S_CRUISE * HELI.FUEL_TIME_SCALE;
    assert.ok(state.heli.fuelL > Math.min(HELI.FUEL_L, needs * 1.3), `${state.heli.fuelL} L for ${needs}`);
  }
  for (const base of state.bases) base.closedUntil = 1e9;
  assert.equal(liftWords(state), 'Refuelled. Lift off');
});

test('climb while the fuel runs means enough: the hose comes out, and only then does it lift', () => {
  const state = field();
  until(state, ours, s => tankerStage(s) === 'flow');
  run(state, ours, 5);
  const at = state.heli.fuelL;
  run(state, ours, 0.5, climb);
  assert.equal(tankerStage(state), 'start', 'he unplugs at once');
  assert.ok(state.heli.fuelL < at + 40 && state.heli.landed);
  const act = newAct();
  let rising = 0;
  while (state.heli.landed && rising < 30) {
    run(state, ours, STEP_S, climb);
    rising += STEP_S;
    if (state.heli.held) assert.ok(state.heli.landed);
  }
  assert.ok(rising > 5 && rising < 14, `up after ${rising} s`);
  tankerAct(state.tanker, ours, act);
  const away = Math.hypot(act.person.x - state.tanker.plan.fillX, act.person.z - state.tanker.plan.fillZ);
  assert.ok(away > 3, 'nobody under it');
  assert.ok(state.heli.fuelL < 300);
  // a climb held all along from before the fuel came is not an answer
  const other = field();
  until(other, ours, s => tankerStage(s) === 'flow', 200, climb);
  run(other, ours, 8, climb);
  assert.equal(tankerStage(other), 'flow');
});

test('nobody comes behind the front, and the sortie says so; a base that is open needs no truck', () => {
  const theirs = fakeMap({ occupied: () => true });
  const state = dry(emptySim(theirs, { fuel: 'game' }), theirs);
  const events = run(state, theirs, 6);
  assert.equal(state.tanker, null);
  assert.deepEqual([state.mission.result, state.mission.reason], ['lost', 'front']);
  assert.ok(ofType(events, 'radio').some(event => /behind their lines/.test(event.text)));
  const home = emptySim(ours, { fuel: 'game' });
  home.heli.fuelL = 0;
  run(home, ours, 8);
  assert.equal(home.tanker, null);
  assert.ok(home.heli.fuelL > 300 && !home.mission.result);
  const closed = emptySim(ours, { fuel: 'game' });
  closed.bases.find(base => base.id === closed.heli.baseId).closedUntil = 1e9;
  closed.heli.fuelL = 0;
  run(closed, ours, 4);
  assert.ok(closed.tanker, 'a base that is shut has no fuel of its own');
});

test('a second dry landing in the sortie gets its truck too, also while the first is still at work', () => {
  const state = field();
  until(state, ours, s => tankerStage(s) === 'ready');
  dry(state, ours, 9000, 9000);
  run(state, ours, 3);
  assert.ok(state.tanker && Math.hypot(state.tanker.hx - 9000, state.tanker.hz - 9000) < 1 && state.tanker.t < 3);
  until(state, ours, s => tankerStage(s) === 'ready');
  assert.ok(state.heli.fuelL > 700);
  until(state, ours, s => !s.tanker);
  dry(state, ours, 9000, 9000);
  run(state, ours, 3);
  assert.ok(state.tanker);
});

test('gone before the truck came, or lost while it was there: the truck goes home', () => {
  const state = field();
  run(state, ours, 10);
  state.heli.fuelL = 500;
  state.heli.rotor = 1;
  run(state, ours, 5, climb);
  assert.ok(!state.heli.landed && state.tanker.brief);
  assert.equal(tankerStage(state), '');
  until(state, ours, s => !s.tanker, 80);
  const lost = field();
  until(lost, ours, s => tankerStage(s) === 'flow');
  lost.heli.alive = false;
  run(lost, ours, 3);
  assert.equal(lost.mission.reason, 'heli');
  assert.ok(lost.tanker.doneAt > 0 && !awaitsFuel(lost));
});

test('a drone near by takes the fast clock away, and gives it back', () => {
  const state = field();
  run(state, ours, 4);
  assert.ok(quiet(state));
  const ent = addEnemy(state, ours, 'geran2', state.heli.x + 4000, state.heli.z, { up: 300 });
  assert.equal(quiet(state), false);
  ent.alive = false;
  assert.ok(quiet(state));
});

test('a night of the campaign with a stop in a field is not a lost helicopter', () => {
  const campaign = newCampaign(11), helis = campaign.helis;
  const state = createSim(ours, 'campaign', { seed: 3, night: nightOf(campaign), fuel: 'game', threats: 'off' });
  dry(state, ours);
  until(state, ours, s => tankerStage(s) === 'ready');
  assert.equal(state.mission.result, '');
  // the sky empty, still in the field: that is not home
  state.mission.spawnIndex = state.mission.night.groups.length;
  state.ents.length = 0;
  run(state, ours, 1);
  assert.equal(state.mission.phase, 'home');
  assert.equal(state.mission.result, '');
  const base = state.bases.find(one => !one.closedUntil);
  Object.assign(state.heli, { x: base.x, z: base.z, baseId: base.id });
  run(state, ours, 1);
  assert.equal(state.mission.result, 'won');
  assert.equal(applyNight(campaign, state).helis, helis);
});

test('any moment kept as JSON flies on to the same end, and the replay lies between its moments', () => {
  const state = field();
  const history = createHistory();
  const act = newAct(), other = newAct();
  run(state, ours, 1.5);
  for (const seconds of [6, 21, 12, 14, 12, 14, 20]) {
    run(state, ours, seconds, (input, s) => record(history, s));
    const again = copy(state);
    const a = copy(run(state, ours, 5)), b = copy(run(again, ours, 5));
    assert.deepEqual(a, b);
    assert.deepEqual(copy({ ...state, events: [] }), copy({ ...again, events: [] }));
    if (!state.tanker) break;
  }
  const back = field();
  const long = createHistory();
  run(back, ours, 40, (input, s) => record(long, s));
  const pose = poseAt(long, back.t - 12.34);
  assert.ok(Math.abs(pose.tanker.t - (back.tanker.t - 12.34)) < 0.05, 'the clock of the visit runs with the replay');
  tankerAct(pose.tanker, ours, act);
  tankerAct({ ...back.tanker, t: pose.tanker.t }, ours, other);
  assert.deepEqual(act, other);
  const taken = restore(long, back.t - 12.34);
  assert.ok(taken.tanker && taken.tanker.t < back.tanker.t - 12);
  until(taken, ours, s => tankerStage(s) === 'ready');
});

test('nothing jumps: the truck, the driver and the hose move on from where the last moment left them', () => {
  for (const yaw of [0, 2.2]) {
    const state = dry(emptySim(ours, { fuel: 'game' }), ours, 5000, 3000, yaw);
    run(state, ours, 1.6);
    const visit = { ...state.tanker, doneAt: state.tanker.stages.flowAt + 6 }, act = newAct(), out = {};
    let last = null;
    const end = visit.doneAt + visit.stages.goneAfter;
    for (visit.t = 0; visit.t < end; visit.t += 1 / 60) {
      tankerAct(visit, ours, act);
      const { truck, person } = act, name = stageOf(visit).name;
      posePerson(person, out);
      // where the hips are, in the world
      const base = person.aboard ? truck.turn : 0, sin = Math.sin(base), cos = Math.cos(base);
      const own = person.turn, rx = out.root[0] * Math.cos(own) + out.root[2] * Math.sin(own), rz = -out.root[0] * Math.sin(own) + out.root[2] * Math.cos(own);
      const lx = person.x + rx, lz = person.z + rz;
      const at = person.aboard ? [truck.x + lx * cos + lz * sin, person.y + out.root[1], truck.z - lx * sin + lz * cos] : [lx, person.y - 40 + out.root[1], lz];
      const turn = base + own + out.yaw;
      const now = { at, turn, truck: [truck.x, truck.z], door: truck.door, cabinet: truck.cabinet, paid: truck.paid, joints: copy(out.joints), wheel: truck.wheel };
      if (last) {
        const moved = Math.hypot(at[0] - last.at[0], at[1] - last.at[1], at[2] - last.at[2]), drove = Math.hypot(now.truck[0] - last.truck[0], now.truck[1] - last.truck[1]);
        assert.ok(drove < 0.21, `${name}: the truck jumps ${drove}`);
        assert.ok(moved < drove + 0.06, `${name} at ${visit.t}: the driver jumps ${moved}`);
        assert.ok(Math.abs(Math.atan2(Math.sin(turn - last.turn), Math.cos(turn - last.turn))) < 0.09, `${name}: and turns by ${turn - last.turn}`);
        assert.ok(Math.abs(now.door - last.door) < 0.06 && Math.abs(now.cabinet - last.cabinet) < 0.06 && Math.abs(now.paid - last.paid) < 0.05, name);
        for (const joint of Object.keys(now.joints)) for (let k = 0; k < 3; k++) {
          const by = Math.abs(now.joints[joint][k] - last.joints[joint][k]);
          assert.ok(by < 0.3, `${name} at ${visit.t.toFixed(2)}: ${joint} jumps ${by}`);
        }
      }
      last = now;
    }
  }
});

/** The two feet of a posed person in its own frame: [x, height, z] of each ankle less its height over the sole. */
function feet(out) {
  return ['L', 'R'].map(side => {
    const hip = out.joints['hip' + side][0], shin = hip + out.joints['knee' + side][0];
    return { up: out.root[1] + 0.88 - 0.44 * (Math.cos(hip) + Math.cos(shin)), z: -0.44 * (Math.sin(hip) + Math.sin(shin)) };
  });
}
test('feet do not slide on the walks, and never go under the ground', () => {
  const state = field();
  run(state, ours, 1.6);
  const visit = { ...state.tanker, doneAt: state.tanker.stages.flowAt + 6 }, act = newAct(), out = {};
  const slid = {};
  let last = null, lastName = '';
  for (visit.t = visit.stages.before[3][1]; visit.t < visit.doneAt + visit.stages.after[11][1]; visit.t += 1 / 120) {
    const name = stageOf(visit).name;
    tankerAct(visit, ours, act);
    posePerson(act.person, out);
    const both = feet(out);
    assert.ok(Math.min(both[0].up, both[1].up) > -0.004, `${name}: a foot ${Math.min(both[0].up, both[1].up)} under the ground`);
    assert.ok(Math.min(both[0].up, both[1].up) < 0.02, `${name}: in the air at ${Math.min(both[0].up, both[1].up)}`);
    if (/walk|hose|leave/.test(name)) {
      const along = act.person.x * Math.sin(act.person.turn) + act.person.z * Math.cos(act.person.turn);
      const world = both.map(foot => ({ up: foot.up, at: along + foot.z }));
      if (last && lastName === name) world.forEach((foot, i) => { if (foot.up < 0.001 && last[i].up < 0.001) slid[name] = (slid[name] || 0) + Math.abs(foot.at - last[i].at); });
      last = world;
    }
    lastName = name;
  }
  for (const [name, metres] of Object.entries(slid)) assert.ok(metres < 0.1, `${name}: the feet slide ${metres.toFixed(2)} m in all`);
});

/** True when (x, z) is within `pad` of the parked truck's outline. */
function inTruck(plan, x, z, pad) {
  const dx = x - plan.x, dz = z - plan.z, sin = Math.sin(plan.turn), cos = Math.cos(plan.turn);
  const across = dx * cos - dz * sin, along = dx * sin + dz * cos;
  return Math.abs(across) < 1.25 + pad && along > -4.36 - pad && along < 4.35 + pad;
}
/** True when (x, z) is within `pad` of the helicopter's hull, wheels or stub wings. */
function inHeli(heli, x, z, pad) {
  const dx = x - heli.x, dz = z - heli.z, sin = Math.sin(heli.yaw), cos = Math.cos(heli.yaw);
  const across = Math.abs(dx * cos + dz * sin), back = -dx * sin + dz * cos;
  return (across < 0.91 + pad && back > -6.2 - pad && back < 11.3 + pad) || (across < 3.5 + pad && back > -1.4 - pad && back < 1.64 + pad);
}
test('the driver walks round the truck and the helicopter, never through them, and the nozzle meets the filler', () => {
  for (const yaw of [0, 1, 2.5, 4.4]) {
    const state = dry(emptySim(ours, { fuel: 'game' }), ours, 5000, 3000, yaw);
    run(state, ours, 1.6);
    for (const swing of [0, 0.3, 0.6]) for (const strides of [6, 7]) {
      const plan = { ...state.tanker.plan };
      // (the truck turned about the driver's place at the cabinet, as the planner would)
      const turn = plan.kturn - Math.PI / 2 - swing, sin = Math.sin(turn), cos = Math.cos(turn);
      const walk = 1.34 * (strides + 0.5);
      Object.assign(plan, { swing, strides, turn, sx: plan.kx - Math.sin(plan.kturn) * walk, sz: plan.kz - Math.cos(plan.kturn) * walk });
      plan.x = plan.sx - (0.57 * cos - 4.77 * sin);
      plan.z = plan.sz - (-0.57 * sin - 4.77 * cos);
      const visit = { ...state.tanker, plan, stages: stagesOf(plan) }, act = newAct();
      visit.doneAt = visit.stages.flowAt + 5;
      for (visit.t = visit.stages.before[3][1]; visit.t < visit.doneAt + visit.stages.after[11][1]; visit.t += 1 / 20) {
        const { person, truck } = tankerAct(visit, ours, act), name = stageOf(visit).name;
        assert.ok(!person.aboard);
        assert.ok(!inTruck(plan, person.x, person.z, 0.25), `${name}: in the truck`);
        assert.ok(!inHeli(state.heli, person.x, person.z, 0.25), `${name}: in the helicopter`);
        assert.ok(Math.hypot(truck.x - plan.x, truck.z - plan.z) < 1e-9);
        if (name !== 'flow') continue;
        // the spout: 0.23 to the right of the person and 0.55 ahead
        const s = Math.sin(person.turn), c = Math.cos(person.turn);
        assert.ok(Math.hypot(person.x + 0.55 * s - 0.23 * c - plan.fillX, person.z + 0.55 * c + 0.23 * s - plan.fillZ) < 0.01);
      }
      // (a point of the truck never under the blades)
      for (const across of [-1.44, 1.44]) for (let along = -4.3; along <= 4.3; along += 0.5) {
        assert.ok(Math.hypot(plan.x + across * cos + along * sin - state.heli.x, plan.z - across * sin + along * cos - state.heli.z) > HELI.ROTOR_RADIUS_M, 'clear of the rotor');
      }
    }
  }
  assert.ok(FILLER.up === 1.5 && REAR_M > 2);
});

test('on the real map, in fields all over it, the truck finds a clean way in, a clean place and a clean way out', async () => {
  const map = await realMap(), world = worldOf(map);
  const state = emptySim(map, { fuel: 'game' }), random = makeRandom(77), near = [];
  let tried = 0, clean = 0, slowest = 0, sum = 0;
  while (tried < 60) {
    const x = (random() - 0.5) * 200000, z = (random() - 0.5) * 100000;
    if (map.isWater(x, z) || map.isOccupied(x, z)) continue;
    world.near(state, x, z, 14, near, true);
    if (near.length) continue;                     // (a helicopter does not come down whole on a house or a tree)
    if (Math.hypot(map.heightAt(x + 9, z) - map.heightAt(x, z), map.heightAt(x, z + 9) - map.heightAt(x, z)) > 1) continue;
    dry(state, map, x, z, random() * 6.28);
    world.near(state, x, z, 262, near, true);      // (worked out beforehand in the game: readyGround)
    const began = performance.now();
    const plan = planVisit(state, map);
    const took = performance.now() - began;
    slowest = Math.max(slowest, took);
    sum += took;
    tried++;
    let hits = 0;
    const touches = (px, pz, r) => {
      world.near(state, px, pz, r + 1, near, true);
      const ground = map.heightAt(px, pz);
      return map.isWater(px, pz) || near.some(s => (s.soft === HARD || s.soft === TRUNK) && s.y0 < ground + 3.1 && s.y1 > ground + 0.3 && planDistance(s, px, pz) < r);
    };
    for (const way of [plan.come, plan.go]) for (let m = 0; m <= way.run; m += 3) { const at = wayAt(way, m); if (touches(at.x, at.z, 1.25)) hits++; }
    for (const share of [0, 0.5, 1]) if (touches(plan.sx + (plan.kx - plan.sx) * share, plan.sz + (plan.kz - plan.sz) * share, 0.3)) hits++;
    if (!hits) clean++;
    assert.ok(plan.come.run >= 119 && plan.come.run <= 250);
  }
  console.log(`clean ${clean} of ${tried}, plan ${(sum / tried).toFixed(1)} ms, slowest ${slowest.toFixed(1)} ms`);
  assert.ok(clean >= tried * 0.93, `${clean} of ${tried} are clean`);
});

test('with climb held it is told that it may go in the moment it goes', () => {
  const state = field();
  until(state, ours, s => s.tanker && s.tanker.doneAt >= 0 && s.tanker.t > s.tanker.doneAt + 1);
  const events = [];
  for (let t = 0; t < 40 && state.heli.landed; t += STEP_S) events.push(...run(state, ours, STEP_S, climb));
  events.push(...run(state, ours, STEP_S, climb));
  assert.ok(!state.heli.landed);
  assert.equal(ofType(events, 'tanker').filter(event => event.what === 'ready').length, 1);
});

test('fuel switched off with dry tanks: the engines run again and it stays up', () => {
  const state = field();
  run(state, ours, 5);
  state.options.fuel = 'off';
  run(state, ours, 30, climb);
  assert.ok(!state.heli.landed && !state.heli.engineOut && state.heli.agl > 30);
});

test('told where to fly while it waits for fuel, it flies there afterwards', () => {
  const state = field();
  run(state, ours, 5);
  flyThere(state, { x: state.heli.x, z: state.heli.z - 30000, name: 'north' });
  until(state, ours, s => tankerStage(s) === 'ready');
  run(state, ours, 40, input => { input.lift = state.heli.agl < 20 ? 1 : 0; });
  assert.ok(state.heli.auto && !state.heli.landed && state.heli.speed > 20);
});

test('dry over a wood it comes down, one way or the other', async () => {
  const map = await realMap(), random = makeRandom(4);
  for (let n = 0; n < 12;) {
    const x = (random() - 0.5) * 200000, z = (random() - 0.5) * 100000;
    if (map.isWater(x, z) || map.isOccupied(x, z) || map.coverAt(1, x, z) < 0.5) continue;
    n++;
    const state = emptySim(map, { fuel: 'game' }), { heli } = state;
    Object.assign(heli, { x, z, y: map.heightAt(x, z) + 60, agl: 58, speed: 15, vs: -3, landed: false, baseId: null, rotor: 0.8, fuelL: 0.01 });
    until(state, map, () => heli.landed || !heli.alive || heli.crashT > 0, 60);
  }
});
