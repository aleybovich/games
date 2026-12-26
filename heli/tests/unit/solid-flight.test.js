// The helicopter against what stands on the ground, flown in the simulation over the real map: a wall ends the
// flight and names itself, leaves are a rotor strike or a crash by speed, a flat roof is a bump or a crash, every
// base is safe to take off from and to be landed on by the auto-land, and the obstacle call comes in time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { idle, airborne, run, ofType } from './sim-helpers.mjs';
import { createSim, stepSim } from '../../js/model/sim.js';
import { MISSIONS } from '../../js/model/missions.js';
import { HELI, SOLID, STEP_S } from '../../js/model/config.js';
import { worldOf } from '../../js/model/world.js';
import { shapeTouches, solidLine, heliContact, obstacleAhead } from '../../js/model/obstacles.js';
import { CROWN, TRUNK, HARD } from '../../js/model/solids.js';
import { TILE_M } from '../../js/model/pattern.js';
import { KIND } from '../../js/model/town.js';
import { TOWNS, BASES } from '../../js/model/places.js';

const map = await realMap();
const world = worldOf(map);
const found = [];
const quietSim = (options = {}) => {
  const state = createSim(map, 'long-night', { seed: 3, threats: 'real', fuel: 'off', ...options });
  state.mission.flags.nextT = 1e9;
  return state;
};

/** The first building of a kind round a town's middle: { x, y, z, yaw, top: its highest solid, solids }. */
function findBuilding(town, kinds, reachM = 5000, good = () => true) {
  let best = null;
  for (let r = 0; r * TILE_M <= reachM && !best; r++) {
    for (let j = -r; j <= r && !best; j++) for (let i = -r; i <= r && !best; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const x0 = (Math.floor(town.x / TILE_M) + i) * TILE_M, z0 = (Math.floor(town.z / TILE_M) + j) * TILE_M;
      world.town.buildingsIn(x0, z0, x0 + TILE_M, z0 + TILE_M, (rec, k) => {
        if (best || !kinds.includes(rec.kind[k]) || rec.sink[k] !== 0) return;
        const one = { x: rec.x_[k], y: rec.y[k], z: rec.z_[k], yaw: rec.yaw[k], kind: rec.kind[k] };
        candidates.push(one);
      });
      // (the town is not asked again while it is being asked: the candidates are looked at afterwards)
      while (candidates.length && !best) {
        const one = candidates.shift();
        one.solids = world.lotSolids(null, one.x, one.z, []).slice();
        one.top = Math.max(...one.solids.map(s => s.y1));
        if (good(one)) best = one;
      }
      candidates.length = 0;
    }
  }
  return best;
}
const candidates = [];
/** Where to start a straight run at a building from `far` metres out, `up` over its foot, with nothing else in the way: { x, z, y, yaw }. */
function runAt(block, far, up) {
  for (let k = 0; k < 16; k++) {
    const a = block.yaw + k * Math.PI / 8, x = block.x + Math.sin(a) * far, z = block.z + Math.cos(a) * far, y = block.y + up;
    const mine = h => h && h.solid.own && h.solid.own.lot === block.solids[0].own.lot;
    // the way must be clear the whole width of the rotor, at the blades' height and at the belly's
    let clear = true;
    for (const side of [-11, -5, 0, 5, 11]) for (const dy of [3, 1.8, -1.5, -4.5]) {
      const ox = Math.cos(a) * side, oz = -Math.sin(a) * side;
      const hit = world.firstHit(null, x + ox, y + dy, z + oz, block.x + ox, y + dy, block.z + oz);
      clear = clear && (side === 0 ? mine(hit) : !hit || mine(hit));
    }
    // and nothing may stand where the run starts
    world.near(null, x, z, 16, found, true);
    clear = clear && !found.some(s => s.y1 > y - 6);
    world.near(null, (x + block.x) / 2, (z + block.z) / 2, far / 2 + 12, found, true);
    const off = s => Math.abs((s.x - x) * Math.cos(a) - (s.z - z) * Math.sin(a));
    const trees = found.some(s => s.soft !== HARD && s.y1 > y - 3 && off(s) < 12 + s.r) || [0.25, 0.5, 0.75].some(t => world.woodTopAt(x + (block.x - x) * t, z + (block.z - z) * t) > 0);
    if (clear && !trees) return { x, z, y, yaw: Math.atan2(block.x - x, -(block.z - z)) };
  }
  return null;
}
/** A single tree with nothing else within `clearM` of it, round a point. */
function findTree(x, z, clearM = 30) {
  for (let r = 0; r < 30; r++) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const cx = x + i * TILE_M, cz = z + j * TILE_M;
      world.near(null, cx, cz, TILE_M / 2, found, true);
      const crowns = found.filter(s => s.soft === CROWN && s.y1 - s.y0 > 5);
      for (const crown of crowns) {
        world.near(null, crown.x, crown.z, clearM, found, true);
        if (found.every(s => s.own === crown.own) && world.woodTopAt(crown.x, crown.z) === 0) return { crown, stem: found.find(s => s.soft === TRUNK) };
      }
    }
  }
  return null;
}
const odesa = TOWNS.find(t => t.name === 'Odesa'), mykolaiv = TOWNS.find(t => t.name === 'Mykolaiv');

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
    assert.equal(world.woodTopAt(base.x, base.z), 0, `${base.name}: no wood over the pad`);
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

test('the obstacle call comes about three seconds out, names the thing, and is quiet when the way is clear', () => {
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
  assert.ok(calledAt > heli.speed * (SOLID.WARN_S - 0.5) && calledAt <= heli.speed * SOLID.WARN_S + 2, `called ${Math.round(calledAt)} m from the wall at ${heli.speed.toFixed(1)} m/s`);
  assert.equal(heli.obstacle, 'a nine-storey block');
  // high over the same block: nothing to call
  heli.y = block.top + 30;
  assert.equal(obstacleAhead(state, map), '');
});

test('a tree: brushing its crown slowly is a rotor strike that costs hull; at speed, or into its stem, it is a crash and the tree falls', () => {
  const tree = findTree(mykolaiv.x, mykolaiv.z - 12000);
  assert.ok(tree, 'found a tree standing alone');
  const { crown } = tree;
  const fly = (speed, y, offset = 0) => {
    const state = quietSim();
    const heli = airborne(state, map, { x: crown.x + offset, z: crown.z + 60, agl: 0, yaw: 0, speed });
    heli.y = y;
    const events = run(state, map, 60 / Math.max(speed, 1) + 4, input => { input.sy = heli.speed < speed ? 0.3 : 0; });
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
  // fast: a crash, and the tree is felled
  const fast = fly(40, crown.y1 - 1.2);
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

test("a wood's canopy counts as crown: slow into the leaves is a strike, deep or fast is a crash", () => {
  const kherson = TOWNS.find(t => t.name === 'Kherson');
  let spot = null;
  for (let x = kherson.x; x < kherson.x + 16000 && !spot; x += 97) for (let z = kherson.z + 6000; z < kherson.z + 14000 && !spot; z += 97) {
    if ([0, 20, -20].every(d => world.woodTopAt(x + d, z) > 0 && world.woodTopAt(x, z + d) > 0)) spot = { x, z };
  }
  assert.ok(spot, 'found closed wood');
  const top = map.heightAt(spot.x, spot.z) + world.woodTopAt(spot.x, spot.z);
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
});

test('a flat roof: settling gently is a rough bump and up again, coming down hard or flying in at roof height is a crash', () => {
  const block = findBuilding(odesa, [KIND.khrush]);
  assert.ok(block, 'found a five-storey block');
  const roof = block.solids.filter(s => Math.min(s.hx, s.hz) >= SOLID.ROOF_LEAST_M).reduce((a, b) => (a.y1 > b.y1 ? a : b));
  const over = (lift, seconds) => {
    const state = quietSim();
    const heli = airborne(state, map, { x: roof.x, z: roof.z, agl: 0, speed: 0 });
    heli.y = roof.y1 + HELI.GEAR_HEIGHT_M + 6;
    const events = run(state, map, seconds, input => { input.lift = lift; });
    return { state, heli, events };
  };
  const gentle = over(-0.12, 12);
  assert.equal(gentle.heli.alive, true);
  assert.ok(ofType(gentle.events, 'bump').length >= 1, 'the roof was met');
  assert.ok(gentle.events.some(e => e.type === 'hit' && e.by === 'roof'), 'and it cost hull');
  assert.ok(gentle.heli.y - HELI.GEAR_HEIGHT_M >= roof.y1 - 0.01, 'the helicopter is not inside the building');
  assert.equal(gentle.heli.landed, false, 'and has not landed on it');
  const hard = over(-1, 6);
  assert.equal(hard.heli.alive, false, 'a hard arrival is a crash');
  assert.match(solidLine(hard.heli), /five-storey block/);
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
