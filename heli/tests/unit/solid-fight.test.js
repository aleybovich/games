// Weapons, sight and what is hit, over the real map: rockets and gunfire stop at a wall and the building burns,
// a unit behind a block cannot be seen, locked or shot, an aircraft shot down burns what it falls on, a landmark
// flown into takes a heavy hit, and all of it is in the state: it rewinds, and the same flight gives it twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { map, world, quietSim, findBuilding, runAt, odesa } from './solid-find.mjs';
import { airborne, addEnemy, run, ofType, idle } from './sim-helpers.mjs';
import { stepSim, createSim } from '../../js/model/sim.js';
import { killEntity } from '../../js/model/weapons.js';
import { GROUND, HELI, SOLID, STEP_S, ROCKET } from '../../js/model/config.js';
import { clearSight, blastSolids, ruinReachM, hitAsset } from '../../js/model/obstacles.js';
import { createHistory, record, restore, poseAt } from '../../js/model/rewind.js';
import { lotKey } from '../../js/model/world.js';
import { KIND } from '../../js/model/town.js';

const block = findBuilding(odesa, [KIND.slab], 5000, one => runAt(one, 300, 14));
const from = block && runAt(block, 300, 14);
const lot = block && block.solids[0].own.lot;
/** A hover at the start of the clear run at the block, nose on it, and a point `behind` metres beyond the block. */
function hoverAtBlock() {
  const state = quietSim();
  const heli = airborne(state, map, { x: from.x, z: from.z, agl: 0, yaw: from.yaw, speed: 0 });
  heli.y = from.y;
  const dx = Math.sin(from.yaw), dz = -Math.cos(from.yaw);
  const beyond = behind => ({ x: block.x + dx * behind, z: block.z + dz * behind });
  return { state, heli, beyond, dx, dz };
}

test('a rocket salvo stops at the wall it was fired at, and the block burns out', () => {
  assert.ok(block && from, 'found a nine-storey block with a clear run at it');
  const { state, heli } = hoverAtBlock();
  const events = run(state, map, 5, (input, s, i) => { if (i < 40) input.cmd.push('rockets'); });
  const bursts = ofType(events, 'explode');
  assert.ok(ofType(events, 'launch').length >= ROCKET.SALVO, 'rockets left');
  assert.ok(bursts.length >= 2, 'and went off');
  for (const burst of bursts) {
    const gone = Math.hypot(burst.x - from.x, burst.z - from.z);
    assert.ok(gone < 300 + 5, `no rocket went through the block (one burst ${Math.round(gone)} m out)`);
  }
  assert.ok(bursts.some(burst => burst.y > block.y + 4), 'they went off against the wall, not on the ground');
  // (a salvo spreads: a rocket or two may go by the end of the block into the next one)
  assert.ok(state.ruins.list.some(ruin => ruin.lot === lot), 'the block is burnt out');
  assert.equal(ofType(events, 'ruin').length, state.ruins.list.length, 'each building burns out once, however many rockets hit it');
  assert.ok(state.ruins.list.length <= 3);
  assert.equal(heli.alive, true);
});

test('a unit behind a block cannot be seen, locked or shot through it, and cannot shoot back; from above it can', () => {
  const { state, heli, beyond } = hoverAtBlock();
  const spot = beyond(30);
  const ent = addEnemy(state, map, 'zu23', spot.x, spot.z);
  const top = ent.y + 3;
  assert.equal(clearSight(state, map, heli.x, heli.y, heli.z, ent.x, top, ent.z), false, 'the block hides it');
  assert.equal(clearSight(state, map, ent.x, top, ent.z, heli.x, heli.y, heli.z), false, 'and hides the helicopter from it');
  assert.equal(clearSight(state, map, heli.x, block.top + 600, heli.z, ent.x, top, ent.z), true, 'from high above the roof it is in plain sight');
  // nine seconds nose-on with the gun going and a missile asked for: nothing passes the wall either way
  const hp = ent.hp;
  const events = run(state, map, 9, (input, s, i) => {
    input.fireGun = true;
    if (i === 30) input.cmd.push('target');
    if (i === 200) input.cmd.push('missile');
  });
  assert.equal(ent.hp, hp, 'the unit is untouched');
  assert.equal(heli.hp, HELI.HP, 'and so is the helicopter');
  assert.equal(ofType(events, 'launch').length, 0, 'no missile left without a lock');
  assert.ok(GROUND.zu23.gunRangeM > 400, '(it was well inside its range)');
  // the same gun on the near side of the block, in plain sight, is hit
  const open = hoverAtBlock();
  const near = open.beyond(-70);
  const seen = addEnemy(open.state, map, 'zu23', near.x, near.z);
  // (from high enough to look down on it over the low houses between)
  const up = [0, 20, 40, 60, 90].find(more => clearSight(open.state, map, open.heli.x, open.heli.y + more, open.heli.z, seen.x, seen.y + 3, seen.z));
  assert.ok(up !== undefined, 'found a height to see it from');
  open.heli.y += up;
  run(open.state, map, 9, (input, s, i) => { input.fireGun = true; if (i === 30) input.cmd.push('target'); });
  assert.ok(seen.hp < GROUND.zu23.hp || open.heli.hp < HELI.HP, 'with no wall between, the fight is on');
});

test('an aircraft shot down over a block burns the block it falls on', () => {
  const state = quietSim();
  airborne(state, map, { x: block.x + 3000, z: block.z, agl: 300 });
  const drone = addEnemy(state, map, 'gerbera', block.x, block.z, { up: block.top - block.y + 80, speed: 0 });
  drone.vx = 0; drone.vz = 0;
  killEntity(state, drone, 'gun');
  const events = run(state, map, 12);
  assert.deepEqual(state.ruins.list.map(ruin => ruin.lot), [lot], 'the block under it burnt out');
  assert.equal(drone.ai.mode, 'down');
  assert.ok(Math.abs(drone.y - map.heightAt(drone.x, drone.z)) < 0.01, 'and the wreck lies on the ground');
  assert.ok(ofType(events, 'explode').length >= 2);
});

test('a warhead burns out the buildings within its reach, more of them the bigger it is, and none far from it', () => {
  const small = quietSim(), big = quietSim(), off = quietSim();
  blastSolids(small, map, block.x, block.y, block.z, ruinReachM(4));
  blastSolids(big, map, block.x, block.y, block.z, ruinReachM(400));
  assert.ok(small.ruins.list.some(ruin => ruin.lot === lot));
  assert.ok(big.ruins.list.length >= small.ruins.list.length);
  assert.equal(ruinReachM(400), SOLID.RUIN_MOST_M);
  blastSolids(off, map, block.x, block.top + 60, block.z, ruinReachM(400));
  assert.equal(off.ruins.list.length, 0, 'an air burst high over the roofs burns nothing');
});

test('flying into a landmark costs it a heavy hit, and a lost landmark stands as its wreck in the world', () => {
  const state = quietSim();
  const asset = state.assets.find(one => world.sites.assets[state.assets.indexOf(one)]);
  const layout = world.sites.assets[state.assets.indexOf(asset)];
  // its tallest solid: flown at from 200 m out, a little under its top
  const tall = layout.solids.reduce((a, b) => (b.y1 > a.y1 ? b : a));
  const heli = airborne(state, map, { x: tall.x, z: tall.z + 200, agl: 0, yaw: 0, speed: 40 });
  heli.y = Math.max(tall.y1 - 6, tall.y0 + 8);
  const hp = asset.hp;
  const events = run(state, map, 8, input => { input.sy = 0.2; });
  assert.equal(heli.alive, false, 'the helicopter is lost');
  assert.equal(heli.cause, 'solid');
  assert.equal(asset.hp, hp - SOLID.HEAVY_HIT_HP, `${asset.name} took the hit`);
  assert.ok(events.some(e => e.type === 'radio' && e.text.includes('Control')));
  // lost: the world answers for this state with the wreck's solids, and for a fresh one with the whole landmark
  const whole = world.near(quietSim(), asset.x, asset.z, 400, []).filter(s => s.own && s.own.asset === asset.id);
  const topOf = list => Math.max(...list.map(s => s.y1));
  hitAsset(state, asset.id, 99);
  assert.equal(asset.hp, 0);
  const wrecked = world.near(state, asset.x, asset.z, 400, []).filter(s => s.own && s.own.asset === asset.id);
  assert.ok(wrecked.length > 0 && whole.length > 0);
  assert.ok(topOf(wrecked) < topOf(whole) || wrecked.length < whole.length, 'what is left of it is less than what stood');
});

test('what has burnt and fallen is in the state: a rewind takes it back, a replay shows it, the same sortie gives it twice', () => {
  const fly = () => {
    const { state } = hoverAtBlock();
    const history = createHistory();
    record(history, state);
    for (let i = 0; i < 6 / STEP_S; i++) {
      const input = idle();
      if (i > 60 && i < 100) input.cmd.push('rockets');
      stepSim(state, map, input, STEP_S);
      state.events.length = 0;
      record(history, state);
    }
    return { state, history };
  };
  const a = fly(), b = fly();
  assert.equal(JSON.stringify(a.state), JSON.stringify(b.state), 'the same sortie twice is the same state');
  const burnt = a.state.ruins.list.length;
  assert.ok(burnt >= 1 && a.state.ruins.list.some(ruin => ruin.lot === lot));
  // the replay's picture of a moment before the rockets has no ruin, and of the end has it
  assert.equal(poseAt(a.history, 0.5).ruins.list.length, 0);
  assert.equal(poseAt(a.history, 5.9).ruins.list.length, burnt);
  // going back to before the salvo: the block stands again, for the simulation as for the picture
  const back = restore(a.history, 0.5);
  assert.equal(back.ruins.list.length, 0);
  assert.equal(back.ruins.mark, 0);
  const tops = state => Math.max(...world.lotSolids(state, block.x, block.z, []).map(s => s.y1));
  assert.ok(tops(a.state) < tops(back) - 8, 'burnt out it stands lower; rewound it is whole');
  // and flown on from there without firing, it stays whole
  for (let i = 0; i < 120; i++) stepSim(back, map, idle(), STEP_S);
  assert.equal(back.ruins.list.length, 0);
  assert.equal(lotKey(block.x, block.z), lot);
});

// ---- enemy aircraft

/** Flies an enemy aircraft for `seconds`, the helicopter far away: { events, least: its least height over (x, z) while within `nearM` of it }. */
function flyEnemy(state, ent, seconds, x, z, nearM) {
  let least = Infinity;
  const events = [];
  for (let i = 0; i < seconds / STEP_S && ent.alive; i++) {
    stepSim(state, map, idle(), STEP_S);
    events.push(...state.events);
    state.events.length = 0;
    if (Math.hypot(ent.x - x, ent.z - z) < nearM) least = Math.min(least, ent.y);
  }
  return { events, least };
}
const farAway = state => airborne(state, map, { x: block.x + 9000, z: block.z + 9000, agl: 400 });

test('a cruise missile and a low drone on a way that crosses a block climb over it and come back down', () => {
  for (const kind of ['kh101', 'geran2']) {
    const state = quietSim();
    farAway(state);
    // from 1.6 km out along the clear run, holding 18 m over the ground
    const dx = Math.sin(from.yaw), dz = -Math.cos(from.yaw);
    const ent = addEnemy(state, map, kind, block.x - dx * 1600, block.z - dz * 1600, { up: 18, yaw: from.yaw });
    assert.ok(map.heightAt(block.x, block.z) + 18 < block.top - 8, 'the height it holds over the ground is well under the roof');
    const { events, least } = flyEnemy(state, ent, 1900 / ent.speed, block.x, block.z, 30);
    assert.equal(ent.alive, true, `${kind} got past (${ofType(events, 'airdown').map(e => e.what)})`);
    assert.ok(least > block.top + 3, `${kind} passed ${(least - block.top).toFixed(1)} m over the roof`);
    assert.ok(least < block.top + 3 * SOLID.DRONE_OVER_M, 'and no higher than it had to');
  }
});

test('nothing flies through a television tower: the way over it is planned from far off', () => {
  const mast = world.tall().reduce((a, b) => (b.y1 - map.heightAt(b.x, b.z) > a.y1 - map.heightAt(a.x, a.z) ? b : a));
  assert.ok(mast.y1 - map.heightAt(mast.x, mast.z) > 150, 'found a tower');
  for (const kind of ['kh101', 'geran2']) {
    const state = quietSim();
    airborne(state, map, { x: mast.x + 9000, z: mast.z + 9000, agl: 400 });
    const ent = addEnemy(state, map, kind, mast.x, mast.z + 6000, { up: 70, yaw: 0 });
    const { events, least } = flyEnemy(state, ent, 6500 / ent.speed, mast.x, mast.z, 40);
    assert.equal(ent.alive, true, `${kind} got past (${ofType(events, 'airdown').map(e => e.what)})`);
    assert.ok(least > mast.y1, `${kind} passed over the top`);
  }
});

test('an aircraft that does touch a wall is destroyed there, and a warhead burns the building', () => {
  const state = quietSim();
  farAway(state);
  // too close to climb over: 60 m from the wall, at the height of the fifth floor
  const dx = Math.sin(from.yaw), dz = -Math.cos(from.yaw);
  const ent = addEnemy(state, map, 'geran2', block.x - dx * 60, block.z - dz * 60, { up: 14, yaw: from.yaw });
  const leaks = state.leaks;
  const { events } = flyEnemy(state, ent, 4, block.x, block.z, 100);
  assert.equal(ent.alive, false);
  const down = ofType(events, 'airdown');
  assert.equal(down.length, 1);
  assert.equal(down[0].what, 'a nine-storey block');
  assert.ok(Math.hypot(ent.x - block.x, ent.z - block.z) < 45, 'it ended at the wall');
  assert.ok(state.ruins.list.some(ruin => ruin.lot === lot), 'and the block burnt out');
  assert.equal(state.leaks, leaks, 'a drone that dies on a house on its way has not got through');
  assert.equal(Object.keys(state.kills).length, 0, 'nor is it a kill for the helicopter');
});

test('a drone that dives into the landmark it was sent for has got through, whichever of its walls it meets', () => {
  const state = quietSim();
  const index = state.assets.findIndex((one, i) => world.sites.assets[i] && world.sites.assets[i].solids.length > 3);
  const asset = state.assets[index];
  airborne(state, map, { x: asset.x + 9000, z: asset.z + 9000, agl: 400 });
  const ent = addEnemy(state, map, 'geran2', asset.x, asset.z + 2500, { up: 300, yaw: 0 });
  ent.goalAsset = asset.id;
  ent.ai.gx = asset.x; ent.ai.gz = asset.z;
  const hp = asset.hp;
  const { events } = flyEnemy(state, ent, 70, asset.x, asset.z, 300);
  assert.equal(ent.alive, false);
  assert.equal(asset.hp, hp - 1, `${asset.name} was hit`);
  assert.equal(state.leaks, 1);
  assert.equal(ofType(events, 'impact')[0].asset, asset.id);
});
