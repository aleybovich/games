// The helicopter against what stands on the ground, flown in the simulation over the real map: a wall ends the
// flight and names itself, leaves are a rotor strike or a crash by speed, a flat roof is a bump or a crash, every
// base is safe to take off from and to be landed on by the auto-land, and the obstacle call comes in time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { map, world, quietSim, findBuilding, runAt, findTree, odesa, mykolaiv } from './solid-find.mjs';
import { idle, airborne, run, ofType } from './sim-helpers.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { MISSIONS } from '../../js/model/missions.js';
import { HELI, SOLID, STEP_S } from '../../js/model/config.js';
import { shapeTouches, solidLine, heliContact, contactAmong, obstacleAhead } from '../../js/model/obstacles.js';
import { CROWN, TRUNK, HARD, before } from '../../js/model/solids.js';
import { KIND } from '../../js/model/town.js';
import { TOWNS, BASES } from '../../js/model/places.js';
import { BLOCK_M, gridU, gridV, worldX, worldZ } from '../../js/model/streets.js';
import { clamp } from '../../js/model/rng.js';

const found = [];

test('every base and every mission start: nothing solid is inside the parked helicopter, and a straight climb is free', () => {
  const state = quietSim();
  for (const base of BASES) {
    const y = map.heightAt(base.x, base.z) + HELI.GEAR_HEIGHT_M, yaw = base.headingDeg * Math.PI / 180;
    world.near(null, base.x, base.z, 40, found, true);
    for (const s of found) {
      // parked, and at every height of a climb straight up, turned any way
      for (let up = 0; up <= 60; up += 1.5) for (let turn = 0; turn < 6.2; turn += 0.7) {
        assert.equal(shapeTouches(s, base.x, y + up, base.z, yaw + turn, 0, 0), false, `${base.name}: ${s.what} is in the way ${up} m up`);
      }
    }
    assert.equal(world.leavesTopAt(null, base.x, base.z), 0, `${base.name}: no leaves over the pad`);
  }
  // each mission as it starts: sit two seconds, climb half a minute, come back down onto the pad
  for (const mission of MISSIONS) {
    const sim = createSim(map, mission.id, { seed: 5, threats: 'easy', fuel: 'off' });
    const heli = sim.heli;
    const events = run(sim, map, 2);
    events.push(...run(sim, map, 14, input => { input.lift = 1; }));
    assert.ok(heli.agl > 40, `${mission.id}: it climbed (${heli.agl})`);
    events.push(...run(sim, map, 60, input => { input.lift = heli.landed ? 0 : -1; }));
    const hurt = events.filter(e => (e.type === 'hit' && ['tree', 'roof', 'ground'].includes(e.by)) || e.type === 'crash' || e.type === 'rotorstrike');
    assert.deepEqual(hurt, [], `${mission.id}: taking off from the pad and settling back hurts nothing`);
    assert.equal(heli.landed, true, `${mission.id}: and it is back on the pad`);
  }
  assert.ok(state.bases.length === BASES.length);
});

test('flying into a block of flats is a crash that names the block, and the block burns out', () => {
  const block = findBuilding(odesa, [KIND.slab], 5000, one => runAt(one, 250, 22));
  assert.ok(block, 'found a nine-storey block with a clear run at it');
  const state = quietSim();
  // from 250 m out, level with its eighth floor, by a way that nothing else stands in
  const from = runAt(block, 250, 22);
  assert.ok(from, 'found a clear run at it');
  const heli = airborne(state, map, { x: from.x, z: from.z, agl: 0, yaw: from.yaw, speed: 45 });
  heli.y = from.y;
  const before = world.lotSolids(state, block.x, block.z, []).map(s => s.y1);
  const events = run(state, map, 8, input => { input.sy = 0.2; });
  assert.equal(heli.alive, false);
  assert.equal(heli.cause, 'solid');
  assert.equal(heli.causeWhat, 'a nine-storey block');
  assert.equal(solidLine(heli), 'You flew into a nine-storey block.');
  assert.equal(ofType(events, 'crash').length, 1);
  assert.ok(ofType(events, 'explode').length >= 1);
  assert.ok(Math.hypot(heli.x - block.x, heli.z - block.z) < 50, 'it ended at the wall, not beyond it');
  // the lot is ruined: in the state, and the world answers for that state with what is left standing
  assert.equal(state.ruins.list.length, 1);
  assert.equal(ofType(events, 'ruin').length, 1);
  const after = world.lotSolids(state, block.x, block.z, []).map(s => s.y1);
  assert.ok(Math.max(...after) < Math.max(...before) - 8, 'the burnt-out block stands lower');
  assert.equal(Math.max(...world.lotSolids(null, block.x, block.z, []).map(s => s.y1)), Math.max(...before), 'and a state where it never burnt still has it whole');
  // the warning came first, in time to act on
  const call = events.findIndex(e => e.type === 'radio' && /Obstacle ahead: a nine-storey block/.test(e.text));
  const end = events.findIndex(e => e.type === 'crash');
  assert.ok(call >= 0 && call < end, 'the obstacle was called before the crash');
});

test('the obstacle call comes in time to climb over the thing, names it, and is quiet when the way is clear', () => {
  const block = findBuilding(odesa, [KIND.slab], 5000, one => runAt(one, 400, 22));
  assert.ok(block, 'found a nine-storey block with a long clear run at it');
  const state = quietSim();
  const from = runAt(block, 400, 22);
  assert.ok(from, 'found a clear run at it');
  const heli = airborne(state, map, { x: from.x, z: from.z, agl: 0, yaw: from.yaw, speed: 40 });
  heli.y = from.y;
  let calledAt = -1;
  for (let i = 0; i < 600 && heli.alive && calledAt < 0; i++) {
    // (held level and at speed, whatever the ground does under it)
    const input = idle();
    input.sy = heli.speed < 40 ? 0.4 : 0.15;
    input.lift = Math.max(-1, Math.min(1, (from.y - heli.y) / 4));
    stepSim(state, map, input, STEP_S);
    if (state.events.some(e => e.type === 'radio' && /Obstacle ahead/.test(e.text))) calledAt = world.firstHit(state, heli.x, heli.y, heli.z, block.x, heli.y, block.z).t * Math.hypot(heli.x - block.x, heli.z - block.z);
    state.events.length = 0;
  }
  // (measured along the middle line: the rotor's edge meets a wall taken at a slant some metres before the nose does)
  assert.ok(calledAt > heli.speed * SOLID.WARN_S && calledAt <= heli.speed * SOLID.WARN_MOST_S + 35, `called ${Math.round(calledAt)} m from the wall at ${heli.speed.toFixed(1)} m/s`);
  assert.equal(heli.obstacle, 'a nine-storey block');
  // high over the same block: nothing to call
  heli.y = block.top + 30;
  heli.obstacle = '';
  assert.equal(obstacleAhead(state, map), '');

  // a pilot who pulls a second after the call, and keeps pulling while it shows, gets over: at cruise and flat out
  for (const speed of [45, 75]) {
    const run2 = from;
    const sim = quietSim();
    const pilot = airborne(sim, map, { x: run2.x, z: run2.z, agl: 0, yaw: run2.yaw, speed });
    pilot.y = run2.y;
    let since = -1, passed = false;
    for (let i = 0; i < 60 * 14 && pilot.alive && !passed; i++) {
      const input = idle();
      input.sy = pilot.speed < speed ? 0.5 : 0.1;
      since = pilot.obstacle ? (since < 0 ? i : since) : -1;
      input.lift = since >= 0 && i - since > 60 ? 1 : since >= 0 ? 0 : clamp((run2.y - pilot.y) / 4, -1, 1);
      stepSim(sim, map, input, STEP_S);
      sim.events.length = 0;
      passed = (pilot.x - block.x) * Math.sin(run2.yaw) - (pilot.z - block.z) * Math.cos(run2.yaw) > 40;
    }
    assert.equal(pilot.alive, true, `at ${speed} m/s the call left time to climb over (${pilot.causeWhat})`);
    assert.ok(passed, 'and it flew on past the block');
  }
});

test('in a turn the call follows the arc: a block the turn leads into is called seconds before, though the nose points past it', () => {
  const speed = 35, rate = 0.22, lead = 4.5;
  let tried = 0, proved = 0;
  for (const town of [odesa, mykolaiv]) {
    const block = findBuilding(town, [KIND.slab], 5000, one => runAt(one, 250, 16));
    for (let k = 0; k < 16 && proved < 2; k++) {
      // a turn that, held, brings the helicopter to the block's middle after `lead` seconds, heading `a` there
      const a = k * Math.PI / 8, yaw = a - rate * lead;
      const x = block.x + speed / rate * (Math.cos(a) - Math.cos(yaw)), z = block.z + speed / rate * (Math.sin(a) - Math.sin(yaw));
      const state = quietSim();
      const heli = airborne(state, map, { x, z, agl: 0, yaw: (yaw + Math.PI * 4) % (Math.PI * 2), speed });
      heli.y = block.y + 16;
      heli.yawRate = rate;
      if (heliContact(state, map).what || obstacleAhead(state, map)) continue;
      // straight on, the nose points well clear of it
      const straight = world.firstHit(null, x, heli.y, z, x + Math.sin(yaw) * speed * 6, heli.y, z - Math.cos(yaw) * speed * 6);
      if (straight) continue;
      tried++;
      const sx = rate / Math.min(HELI.MAX_YAW_RATE_HOVER_RAD, HELI.TURN_G_MS2 * Math.tan(HELI.MAX_BANK_RAD) / speed);
      let since = -1, i = 0;
      for (; i < 60 * 8 && heli.alive; i++) {
        const input = idle();
        input.sx = sx; input.sy = heli.speed < speed ? 0.4 : 0.1;
        input.lift = clamp((block.y + 16 - heli.y) / 4, -1, 1);
        stepSim(state, map, input, STEP_S);
        state.events.length = 0;
        if (heli.alive) since = heli.obstacle ? (since < 0 ? i : since) : -1;
      }
      if (heli.alive || !state.ruins.list.some(ruin => ruin.lot === block.solids[0].own.lot)) continue;
      proved++;
      assert.ok(since >= 0 && (i - since) / 60 >= 2.5, `the block was called ${since < 0 ? 0 : ((i - since) / 60).toFixed(1)} s before the turn met it`);
    }
  }
  assert.ok(proved >= 2, `found turns that end in a block to prove it on (${proved} of ${tried} tried)`);
});

test('along a street the call is honest: on wherever the next two seconds touch something, quiet on a pass that touches nothing', () => {
  const state = quietSim();
  const heli = state.heli;
  heli.landed = false;
  const turn = world.streets.turnAt(odesa.x, odesa.z);
  const u0 = Math.round(gridU(turn, odesa.x, odesa.z) / BLOCK_M), v0 = gridV(turn, odesa.x, odesa.z);
  const speed = 17, look = Math.round(speed * SOLID.WARN_SLOW_S / 6);
  for (const agl of [10, 20]) {
    let points = 0, touching = 0, called = 0, nag = 0, due = 0, missed = 0;
    for (let line = -4; line <= 4; line++) {
      const row = [];
      for (let d = -2000; d < 2000; d += 6) {
        const u = (u0 + line) * BLOCK_M;
        heli.x = worldX(turn, u, v0 + d); heli.z = worldZ(turn, u, v0 + d);
        if (world.streets.turnAt(heli.x, heli.z) !== turn || map.isWater(heli.x, heli.z)) { row.push(null); continue; }
        heli.yaw = (Math.atan2(worldX(turn, u, v0 + d + 1) - heli.x, -(worldZ(turn, u, v0 + d + 1) - heli.z)) + Math.PI * 2) % (Math.PI * 2);
        heli.speed = speed; heli.yawRate = 0; heli.vs = 0; heli.pitch = -0.05; heli.roll = 0; heli.obstacle = '';
        heli.agl = agl; heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M + agl;
        // (a street's trees are the ground assist's business: flown, not sampled, it is lifted over them)
        const met = heliContact(state, map);
        row.push([met.what !== 0 && !(met.solid && met.solid.own && met.solid.own.tree), obstacleAhead(state, map)]);
      }
      for (let i = 0; i + 9 < row.length; i++) {
        if (!row[i] || row[i][0]) continue;
        const next = row.slice(i + 1, i + 10);
        if (next.some(p => !p)) continue;
        points++;
        const wall = !['', 'a tree', 'the trees'].includes(row[i][1]);
        if (wall) called++;
        // a wall touched within the look: the call is due. No wall touched for 54 m: a call of one is a nag
        if (next.slice(0, look - 1).some(p => p[0])) { due++; if (!row[i][1]) missed++; }
        if (wall && !next.some(p => p[0])) nag++;
        if (next[0][0]) touching++;
      }
    }
    assert.ok(points > 1500 && due > 30, `${agl} m: there are streets to fly along (${points} points, the call due at ${due})`);
    // (the points are sampled at a height over the ground, which rises and falls a little under a level look:
    // a chimney a hand's breadth into the blades at one point is a hand's breadth under them from the point before)
    assert.ok(missed <= due * 0.08, `${agl} m: the call was missing at ${missed} of the ${due} points with something to touch in the next ${SOLID.WARN_SLOW_S} s`);
    assert.ok(nag <= points * 0.06, `${agl} m: the call showed at ${nag} of ${points} points with nothing to touch for 54 m (${called} calls in all)`);
  }
});

test('coming down into a street: the crew says there is no room before the blades are among the roofs; coming down onto a pad it says nothing', () => {
  // over the middle lines of Odesa's streets, hovering well over the roofs, then down at a walk
  const turn = world.streets.turnAt(odesa.x, odesa.z);
  const u0 = Math.round(gridU(turn, odesa.x, odesa.z) / BLOCK_M), v0 = gridV(turn, odesa.x, odesa.z);
  let streets = 0, warned = 0, late = 0, crashed = 0;
  for (let line = -3; line <= 3; line++) for (let d = -900; d <= 900; d += 180) {
    const x = worldX(turn, (u0 + line) * BLOCK_M, v0 + d + 37), z = worldZ(turn, (u0 + line) * BLOCK_M, v0 + d + 37);
    if (world.streets.turnAt(x, z) !== turn || map.isWater(x, z)) continue;
    // (a street with houses inside the rotor's reach: that is, most of them)
    world.near(null, x, z, HELI.ROTOR_RADIUS_M, found, false);
    const roofs = found.filter(one => one.soft === HARD && one.y1 - map.heightAt(x, z) > 6);
    if (!roofs.length) continue;
    streets++;
    const top = Math.max(...roofs.map(one => one.y1));
    const state = quietSim();
    const heli = airborne(state, map, { x, z, agl: 0, speed: 0 });
    heli.y = top + 14;
    let calledAt = -1;
    for (let i = 0; i < 60 * 40 && heli.alive && !heli.landed; i++) {
      const input = idle();
      input.lift = -0.25;
      stepSim(state, map, input, STEP_S);
      if (calledAt < 0 && state.events.some(e => e.type === 'radio' && /^No room to go down here: .* (under|beside) the blades\.$/.test(e.text))) calledAt = heli.y;
      state.events.length = 0;
    }
    if (calledAt >= 0) warned++;
    if (!heli.alive) {
      crashed++;
      // the call came while the blades were still over the top of what they then met
      if (calledAt < 0 || calledAt + 1.2 < Math.min(...roofs.map(one => one.y1))) late++;
    }
  }
  assert.ok(streets >= 20, `there are streets to come down into (${streets})`);
  assert.ok(crashed > streets * 0.5, `a street is narrower than the rotor: ${crashed} of ${streets} descents ended on a house`);
  assert.equal(late, 0, 'and none of them without the call first');
  assert.ok(warned >= crashed);
  // down onto every base's pad by hand: room enough, and not a word
  for (const base of BASES) {
    const state = quietSim();
    const heli = airborne(state, map, { x: base.x, z: base.z, agl: 30, yaw: base.headingDeg * Math.PI / 180, speed: 0 });
    const events = run(state, map, 40, input => { input.lift = -1; });
    assert.equal(heli.landed, true, `${base.name}: landed`);
    assert.deepEqual(events.filter(e => e.type === 'radio' && /No room|Obstacle/.test(e.text)).map(e => e.text), [], base.name);
  }
});

test('slow, with "down" held, drifting at a tree: the crew says there is no room before the blades are in the leaves; beside a tree with room it says nothing', () => {
  const places = [[mykolaiv.x, mykolaiv.z - 12000], [mykolaiv.x + 9000, mykolaiv.z - 15000], [mykolaiv.x - 8000, mykolaiv.z - 9000]];
  const noRoom = e => e.type === 'radio' && /^No room to go down here: (a tree|the trees) (under|beside) the blades\.$/.test(e.text);
  /** At 8 m/s (too slow for the tree floor once "down" is held) toward a tree from `away` metres short of its leaves. */
  const drift = (crown, away, over, heed) => {
    const state = quietSim();
    const heli = airborne(state, map, { x: crown.x, z: crown.z + crown.r + HELI.ROTOR_RADIUS_M + away, agl: 0, yaw: 0, speed: 8 });
    heli.y = crown.y1 + over;
    let called = -1, met = -1, pill = false;
    for (let i = 0; i < 60 * 12 && heli.alive && !heli.landed; i++) {
      const input = idle();
      input.lift = called >= 0 && heed && state.t - called > 0.6 ? 0 : -1;
      stepSim(state, map, input, STEP_S);
      if (called < 0 && state.events.some(noRoom)) { called = state.t; pill = heli.obstacle !== ''; }
      if (met < 0 && state.events.some(e => e.type === 'rotorstrike' || e.type === 'crash')) met = state.t;
      state.events.length = 0;
    }
    return { heli, called, met, pill };
  };
  let trees = 0, metTree = 0;
  for (const [x, z] of places) {
    const tree = findTree(x, z);
    if (!tree) continue;
    trees++;
    const { crown } = tree;
    for (const over of [5, -2]) {
      // from above its top and from beside it, under its top: held down all the way, it ends in the tree, and was told
      for (const away of [7, 20]) {
        const held = drift(crown, away, over, false);
        // (under the top of a low tree and far enough short of it, it is on the ground before it gets there)
        if (held.met < 0) { assert.equal(held.heli.landed, true); continue; }
        metTree++;
        assert.ok(held.called >= 0 && held.called < held.met, `${over} m over the top, ${away} m short: called (${held.called.toFixed(2)} s) before the leaves (${held.met.toFixed(2)} s)`);
        assert.equal(held.pill, true, 'and PULL UP shows');
      }
      // told with 20 m to go, a pilot over its top who lets go of "down" is lifted over it and touches nothing;
      // one already under its top and still drifting at it has at the worst a brush
      const heeded = drift(crown, 20, over, true);
      assert.ok(heeded.called >= 0 && heeded.heli.alive && heeded.heli.hp >= HELI.HP - (over > 0 ? 0 : SOLID.STRIKE_DAMAGE), `${over} m over the top: letting go at the call (hp ${heeded.heli.hp})`);
    }
    // straight down beside the tree, the blades two metres clear of its leaves: room enough, and not a word
    const state = quietSim();
    const heli = airborne(state, map, { x: crown.x, z: crown.z + crown.r + HELI.ROTOR_RADIUS_M + 2, agl: 0, yaw: Math.PI / 2, speed: 0 });
    heli.y = crown.y1 + 6;
    const events = run(state, map, 40, input => { input.lift = -1; });
    assert.equal(heli.landed, true, 'landed beside the tree');
    assert.deepEqual(events.filter(e => e.type === 'radio' && /No room|Obstacle|Rotor/.test(e.text)).map(e => e.text), []);
  }
  assert.ok(trees >= 2, `found trees standing alone (${trees})`);
  assert.ok(metTree >= trees * 3, `held down all the way, most runs end in the tree (${metTree} of ${trees * 4})`);
});

test('low over the fields the ground assist takes the trees for ground: hands off at the safe floor, a belt is hopped and nothing is called', () => {
  const tree = findTree(mykolaiv.x, mykolaiv.z - 12000);
  const { crown } = tree;
  for (const speed of [15, 45, 75]) {
    const state = quietSim();
    // straight at the tree from a kilometre out, wheels at the safe floor
    const heli = airborne(state, map, { x: crown.x, z: crown.z + 1000, agl: HELI.SAFE_FLOOR_M, yaw: 0, speed });
    let least = Infinity, calls = 0;
    const events = run(state, map, 1400 / speed, input => {
      input.sy = heli.speed < speed ? 0.5 : 0.1;
      if (Math.hypot(heli.x - crown.x, heli.z - crown.z) < crown.r + HELI.ROTOR_RADIUS_M) least = Math.min(least, heli.y - HELI.GEAR_HEIGHT_M - crown.y1);
    });
    calls = events.filter(e => e.type === 'radio' && /Obstacle/.test(e.text)).length;
    assert.equal(heli.alive, true, `${speed} m/s: it is over the trees (${heli.causeWhat})`);
    assert.equal(heli.hp, HELI.HP, `${speed} m/s: and untouched`);
    assert.ok(least > 1 && least < 16, `${speed} m/s: its wheels passed ${least.toFixed(1)} m over the tree`);
    assert.equal(calls, 0, `${speed} m/s: nothing was called`);
  }
});

test('weaving low over the fields: banked hard, the low blade tip clears the tree as the wheels do', () => {
  const tree = findTree(mykolaiv.x, mykolaiv.z - 12000);
  const { crown } = tree;
  // a hard weave, started at different distances so the tree is met at every part of it
  for (const speed of [45, 70]) for (let from = 300; from < 420; from += 15) {
    const state = quietSim();
    const heli = airborne(state, map, { x: crown.x, z: crown.z + from, agl: 12, yaw: 0, speed });
    let most = 0;
    run(state, map, (from + 150) / speed, (input, _state, i) => {
      const t = i * STEP_S;
      input.sx = Math.floor((t + 0.6) / 1.2) % 2 ? -0.9 : 0.9;
      input.sy = heli.speed < speed ? 0.5 : 0.1;
      input.lift = clamp((12 - heli.agl) / 6, -1, 1);
      most = Math.max(most, Math.abs(heli.roll));
    });
    assert.ok(most > 0.6, `${speed} m/s from ${from} m: it was banked hard (${most.toFixed(2)} rad)`);
    assert.equal(heli.alive, true, `${speed} m/s from ${from} m: no blade in the tree (${heli.causeWhat})`);
    assert.equal(heli.hp, HELI.HP, `${speed} m/s from ${from} m: and untouched`);
  }
});

test('a tree: brushing its crown slowly is a rotor strike that costs hull; at speed, or into its stem, it is a crash and the tree falls', () => {
  const tree = findTree(mykolaiv.x, mykolaiv.z - 12000);
  assert.ok(tree, 'found a tree standing alone');
  const { crown } = tree;
  // (flown slowly and held down at its height: let alone, the ground assist would lift it over the tree)
  const fly = (speed, y, offset = 0) => {
    const state = quietSim();
    const heli = airborne(state, map, { x: crown.x + offset, z: crown.z + 60, agl: 0, yaw: 0, speed });
    heli.y = y;
    const events = run(state, map, 60 / Math.max(speed, 1) + 4, input => { input.sy = heli.speed < speed ? 0.3 : 0; input.lift = heli.y > y ? -0.4 : 0; });
    return { state, heli, events };
  };
  // slowly, the blade tips through the side of the crown
  const slow = fly(8, crown.y1 - 3, crown.r + HELI.ROTOR_RADIUS_M - 2);
  assert.equal(slow.heli.alive, true, 'a slow brush is survived');
  assert.ok(slow.heli.hp < HELI.HP - SOLID.STRIKE_DAMAGE + 0.01 && slow.heli.hp > 60, `it cost some hull (${slow.heli.hp})`);
  assert.ok(ofType(slow.events, 'rotorstrike').length >= 1);
  assert.ok(slow.events.some(e => e.type === 'radio' && /Rotor strike/.test(e.text) && e.urgent));
  assert.ok(slow.events.filter(e => e.type === 'hit').every(e => e.by === 'tree'));
  assert.equal(slow.state.felled.list.length, 0);
  // a brush is one blow, however slow the pass: no more than the first touch and one more for a long one
  for (const speed of [6, 12, 17]) for (const depth of [2, 5]) {
    const pass = fly(speed, crown.y1 - 3, crown.r + HELI.ROTOR_RADIUS_M - depth);
    assert.equal(pass.heli.alive, true);
    assert.ok(pass.heli.hp >= HELI.HP - SOLID.STRIKE_DAMAGE * 2 - 3, `a pass at ${speed} m/s, the blades ${depth} m in, cost ${(HELI.HP - pass.heli.hp).toFixed(0)}`);
  }
  // sitting in it with the hands off: the leaves throw the helicopter up and out, at the cost of about a second in them
  const sit = quietSim();
  const sitter = airborne(sit, map, { x: crown.x + crown.r + HELI.ROTOR_RADIUS_M - 3, z: crown.z, agl: 0, yaw: 0, speed: 0 });
  sitter.y = crown.y1 - 3;
  const sat = run(sit, map, 6);
  assert.equal(heliContact(sit, map).what, 0, 'hands off, it is clear of the leaves again');
  assert.ok(sitter.y > crown.y1 - 3 + 1.5, `it was thrown up (${(sitter.y - crown.y1 + 3).toFixed(1)} m)`);
  assert.ok(sitter.hp >= HELI.HP - SOLID.STRIKE_DAMAGE - SOLID.STRIKE_DAMAGE_PER_S * 1.5 && sitter.hp < HELI.HP, `at the cost of ${(HELI.HP - sitter.hp).toFixed(0)}`);
  assert.equal(sat.filter(e => e.type === 'radio' && /Rotor strike/.test(e.text)).length, 1);
  // held in the leaves: it costs by the second, and the call comes again every few seconds for as long as it lasts
  const held = quietSim();
  const holder = airborne(held, map, { x: crown.x + crown.r + HELI.ROTOR_RADIUS_M - 3, z: crown.z, agl: 0, yaw: 0, speed: 0 });
  holder.y = crown.y1 - 3;
  const y0 = holder.y;
  const heldFor = SOLID.STRIKE_REPEAT_S * 2 + 0.5;
  const kept = run(held, map, heldFor, input => { input.lift = holder.y > y0 ? -0.6 : 0.3; });
  assert.equal(kept.filter(e => e.type === 'radio' && /Rotor strike/.test(e.text)).length, 3, 'the call came at once and twice more');
  assert.ok(holder.hp < HELI.HP - SOLID.STRIKE_DAMAGE_PER_S * heldFor * 0.7, `staying there cost ${(HELI.HP - holder.hp).toFixed(0)}`);
  // fast: a crash, and the tree is felled (put there: flown at it, the ground assist would have it over the top)
  const fast = { state: quietSim() };
  fast.heli = airborne(fast.state, map, { x: crown.x, z: crown.z + crown.r + 6, agl: 0, yaw: 0, speed: 40 });
  fast.heli.y = crown.y1 - 1.2;
  run(fast.state, map, 0.2);
  assert.equal(fast.heli.alive, false);
  assert.equal(solidLine(fast.heli), 'You flew into a tree.');
  assert.equal(fast.state.felled.list.length, 1);
  world.near(fast.state, crown.x, crown.z, 1, found, true);
  assert.equal(found.filter(s => s.soft !== HARD).length, 0, 'the felled tree is no longer in the way');
  world.near(null, crown.x, crown.z, 1, found, true);
  assert.equal(found.filter(s => s.soft !== HARD).length, 2, 'in a state where it still stands, it is');
  // the nose against the stem, standing still under the crown: a stem is a crash at any speed
  const still = quietSim();
  const heli = airborne(still, map, { x: crown.x, z: crown.z + 5.6, agl: 0.4, yaw: 0, speed: 0 });
  assert.equal(heliContact(still, map).what, 1);
  assert.equal(heliContact(still, map).cause, 'a tree');
  heli.z += 30;
  assert.equal(heliContact(still, map).what, 0);
  // and passing clear above it costs nothing
  const over = fly(30, crown.y1 + 6);
  assert.equal(over.heli.hp, HELI.HP);
});

test('a wood is its trees: slow into the leaves is a strike that says so, going on down or fast is a crash; over the tops is free', () => {
  const kherson = TOWNS.find(t => t.name === 'Kherson');
  let spot = null;
  for (let x = kherson.x; x < kherson.x + 16000 && !spot; x += 97) for (let z = kherson.z + 6000; z < kherson.z + 14000 && !spot; z += 97) {
    if ([0, 20, -20].every(d => world.leavesTopAt(null, x + d, z) > 0 && world.leavesTopAt(null, x, z + d) > 0)) spot = { x, z };
  }
  assert.ok(spot, 'found closed wood');
  // the tallest crown the helicopter could touch from over the spot
  world.near(null, spot.x, spot.z, 30, found, true);
  const top = Math.max(...found.map(s => s.y1));
  assert.ok(found.some(s => s.what === 'the trees'), 'its trees are "the trees"');
  const descend = lift => {
    const state = quietSim();
    const heli = airborne(state, map, { x: spot.x, z: spot.z, agl: 0, speed: 0 });
    heli.y = top + 12;
    const events = run(state, map, 14, input => { input.lift = heli.strikeT < 0.5 && lift > -1 ? 1 : lift; });
    return { heli, events };
  };
  const gentle = descend(-0.3);
  assert.equal(gentle.heli.alive, true, 'a touch of the canopy and away is survived');
  assert.ok(gentle.heli.hp < HELI.HP, 'and costs hull');
  assert.ok(gentle.events.some(e => e.type === 'radio' && /Rotor strike! We are in the trees/.test(e.text)));
  const down = descend(-1);
  assert.equal(down.heli.alive, false, 'going on down into the wood is not');
  assert.equal(solidLine(down.heli), 'You flew into the trees.');
  // across the wood just over its tallest tree, fast: nothing
  const over = quietSim();
  const heli = airborne(over, map, { x: spot.x - 200, z: spot.z, agl: 0, speed: 40, yaw: Math.PI / 2 });
  world.near(null, spot.x, spot.z, 230, found, true);
  heli.y = Math.max(...found.filter(s => Math.abs(s.z - spot.z) < 30).map(s => s.y1)) + 2.5;
  const y = heli.y;
  run(over, map, 9, input => { input.lift = clamp((y - heli.y) / 3, -1, 1); });
  assert.equal(heli.hp, HELI.HP, 'a pass two and a half metres over the tallest crown costs nothing');
});

test('a flat roof: "down" held all the way is one rough bump and then a hover a metre over it; coming down on it at speed is a crash', () => {
  const block = findBuilding(odesa, [KIND.khrush]);
  assert.ok(block, 'found a five-storey block');
  const roof = block.solids.filter(s => Math.min(s.hx, s.hz) >= SOLID.ROOF_LEAST_M).reduce((a, b) => (a.y1 > b.y1 ? a : b));
  const over = (lift, seconds, up = 6, speed = 0) => {
    const state = quietSim();
    const heli = airborne(state, map, { x: roof.x, z: roof.z, agl: 0, speed: 0 });
    heli.y = roof.y1 + HELI.GEAR_HEIGHT_M + up;
    const events = run(state, map, seconds, input => { input.lift = lift; });
    return { state, heli, events };
  };
  // the touch screen's "down" is all or nothing: held from 6 m and from 40 m over the roof, and a gentle lever too
  for (const [lift, up] of [[-1, 6], [-1, 40], [-0.12, 6]]) {
    const held = over(lift, 30, up);
    const says = `lift ${lift} from ${up} m`;
    assert.equal(held.heli.alive, true, says);
    assert.equal(ofType(held.events, 'bump').length, 1, `${says}: the roof was met once`);
    assert.deepEqual(held.events.filter(e => e.type === 'hit').map(e => [e.by, e.dmg]), [['roof', SOLID.ROOF_DAMAGE]], `${says}: and cost hull once`);
    assert.ok(held.events.some(e => e.type === 'radio' && /That was a roof/.test(e.text)));
    const wheels = held.heli.y - HELI.GEAR_HEIGHT_M - roof.y1;
    assert.ok(Math.abs(wheels - SOLID.ROOF_HOVER_M) < 0.3 && Math.abs(held.heli.vs) < 0.2, `${says}: it hovers ${wheels.toFixed(2)} m over the roof`);
    assert.equal(held.heli.landed, false, 'and has not landed on it');
    // flown off the roof, "down" is a landing again
    held.heli.roofHold = true;
    const free = findFree(held.heli.x, held.heli.z);
    held.heli.x = free.x; held.heli.z = free.z;
    run(held.state, map, 30, input => { input.lift = -1; });
    assert.equal(held.heli.landed, true, `${says}: off the roof it lands`);
    assert.equal(held.heli.roofHold, false);
  }
  // across the roof at speed and sinking: no bump saves that
  const state = quietSim();
  const heli = airborne(state, map, { x: roof.x, z: roof.z + 60, agl: 0, speed: 15, yaw: 0 });
  heli.y = roof.y1 + HELI.GEAR_HEIGHT_M + 12;
  run(state, map, 8, input => { input.lift = -1; });
  assert.equal(heli.alive, false, 'coming down onto it at speed is a crash');
  assert.match(solidLine(heli), /You flew into /);
});
/** Open ground near (x, z): nothing solid within 40 m, and dry. */
function findFree(x, z) {
  for (let r = 60; r < 3000; r += 40) for (let k = 0; k < 12; k++) {
    const px = x + Math.sin(k * Math.PI / 6) * r, pz = z - Math.cos(k * Math.PI / 6) * r;
    world.near(null, px, pz, 40, found, true);
    if (!found.length && !map.isWater(px, pz)) return { x: px, z: pz };
  }
  return null;
}

test('what the helicopter hit does not depend on the order the world found things in', () => {
  // along Odesa's street lines, low: wherever the helicopter touches more than one thing, every order of the same
  // things gives the same verdict and the same thing hit
  const state = quietSim();
  const heli = state.heli;
  heli.landed = false;
  const turn = world.streets.turnAt(odesa.x, odesa.z);
  const u0 = Math.round(gridU(turn, odesa.x, odesa.z) / BLOCK_M), v0 = gridV(turn, odesa.x, odesa.z);
  let seed = 5, several = 0, kinds = new Set();
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let line = -3; line <= 3; line++) for (let d = -1500; d < 1500; d += 7) {
    const u = (u0 + line) * BLOCK_M + (line % 2 ? 9 : -6);
    heli.x = worldX(turn, u, v0 + d); heli.z = worldZ(turn, u, v0 + d);
    heli.yaw = (d * 0.37) % (Math.PI * 2); heli.speed = 12; heli.vs = -1; heli.pitch = 0; heli.roll = 0;
    heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M + 4 + ((d / 7) % 5) * 3;
    world.near(state, heli.x, heli.z, 13, found, true);
    const list = found.slice();
    const touching = list.filter(one => one.y0 <= heli.y + 6 && one.y1 >= heli.y - 4 && shapeTouches(one, heli.x, heli.y, heli.z, heli.yaw, 0, 0));
    if (touching.length < 2) continue;
    several++;
    const first = contactAmong(list, heli), what = first.what, solid = first.solid;
    kinds.add(what);
    for (let k = 0; k < 6; k++) {
      const mixed = k === 0 ? list.slice().reverse() : list.slice().sort(() => random() - 0.5);
      const again = contactAmong(mixed, heli);
      assert.equal(again.what, what);
      assert.equal(again.solid, solid, `the same thing was hit at ${Math.round(heli.x)}, ${Math.round(heli.z)}`);
    }
    // a wall or a stem outranks leaves brushed slowly
    if (touching.some(one => one.soft !== CROWN)) assert.notEqual(what, 2, 'with a wall or a stem touched it is no rotor strike');
  }
  assert.ok(several > 40, `there were places with several things touched at once (${several})`);
  assert.ok(kinds.has(1) && kinds.has(2), 'crashes and rotor strikes among them');
  // the order the solids keep among themselves is a whole one
  world.near(state, odesa.x, odesa.z, 120, found, true);
  const sorted = found.slice().sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
  for (let i = 1; i < sorted.length; i++) assert.ok(before(sorted[i - 1], sorted[i]) && !before(sorted[i], sorted[i - 1]), 'no two solids are equal in it');
});

test('the auto-land comes down on every pad from every side without touching a hangar, a mast or a tree', () => {
  for (const base of BASES) {
    for (const bearing of [0.3, 1.9, 3.5, 5.1]) {
      const state = quietSim();
      const x = base.x + Math.sin(bearing) * 1700, z = base.z - Math.cos(bearing) * 1700;
      const heli = airborne(state, map, { x, z, agl: 120, yaw: bearing + Math.PI, speed: 50 });
      const events = run(state, map, 150, (input, s, i) => { if (i === 0) input.cmd.push('land'); });
      const where = `${base.name} from ${bearing}`;
      assert.equal(heli.alive, true, `${where}: ${heli.causeWhat}`);
      assert.deepEqual(events.filter(e => e.type === 'hit' || e.type === 'rotorstrike' || e.type === 'bump').map(e => e.by || e.type), [], where);
      assert.equal(heli.landed, true, `${where}: landed (${Math.round(Math.hypot(heli.x - base.x, heli.z - base.z))} m off, ${Math.round(heli.agl)} m up)`);
      assert.equal(heli.baseId, base.id, where);
    }
  }
});

test('the same flight twice gives the same state, ruins and all; and the solids query costs little', () => {
  const block = findBuilding(odesa, [KIND.slab]);
  const flyIt = () => {
    const state = quietSim();
    const heli = airborne(state, map, { x: block.x + 900, z: block.z + 40, agl: 30, yaw: -Math.PI / 2, speed: 50 });
    run(state, map, 25, (input, s, i) => { input.sx = Math.sin(i / 90) * 0.4; input.lift = Math.cos(i / 200) * 0.3; });
    return { state, heli };
  };
  const a = flyIt(), b = flyIt();
  assert.equal(JSON.stringify(a.state), JSON.stringify(b.state));
  // what one step's look at the solids costs, low over the city, over a village's trees and over open fields
  const cost = (x, z, agl, speed) => {
    const state = quietSim();
    const heli = airborne(state, map, { x, z, agl, yaw: 1, speed });
    heliContact(state, map); obstacleAhead(state, map);
    const N = 4000, t0 = performance.now();
    for (let i = 0; i < N; i++) { heli.x += 0.3; heliContact(state, map); }
    const contactUs = (performance.now() - t0) / N * 1000, t1 = performance.now();
    for (let i = 0; i < N; i++) { heli.x += 0.3; obstacleAhead(state, map); }
    return { contactUs, aheadUs: (performance.now() - t1) / N * 1000 };
  };
  const city = cost(block.x - 600, block.z, 40, 50), fields = cost(mykolaiv.x, mykolaiv.z - 14000, 25, 50), high = cost(block.x, block.z, 400, 50);
  const line = (name, c) => `${name}: contact ${c.contactUs.toFixed(1)} us a step, look ahead ${c.aheadUs.toFixed(1)} us a look (${(c.contactUs + c.aheadUs * STEP_S / SOLID.WARN_EVERY_S).toFixed(1)} us a step in all)`;
  console.log('solids cost in Node - ' + [line('low over Odesa', city), line('low over fields and belts', fields), line('at 400 m', high)].join('; '));
  // a step is 16,667 us: the look at the solids must stay a small part of it even on a machine many times slower
  assert.ok(city.contactUs + city.aheadUs * STEP_S / SOLID.WARN_EVERY_S < 400, 'cheap enough for a phone');
});
