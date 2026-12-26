// Weapons, sight and what is hit, over the real map: rockets and gunfire stop at a wall and the building burns,
// a unit behind a block cannot be seen, locked or shot, an aircraft shot down burns what it falls on, a landmark
// flown into takes a heavy hit, and all of it is in the state: it rewinds, and the same flight gives it twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { map, world, quietSim, findBuilding, findTree, runAt, odesa, mykolaiv } from './solid-find.mjs';
import { airborne, addEnemy, run, ofType, idle } from './sim-helpers.mjs';
import { stepSim, createSim, MISSIONS } from '../../js/model/sim.js';
import { killEntity } from '../../js/model/weapons.js';
import { GROUND, HELI, SOLID, STEP_S, ROCKET, LOAD, SAM, TARGET, AIR, DRONE_FLIGHT } from '../../js/model/config.js';
import { clamp } from '../../js/model/rng.js';
import { clearSight, blastSolids, ruinReachM, hitAsset, solidLine, treeScreen } from '../../js/model/obstacles.js';
import { createHistory, record, restore, poseAt } from '../../js/model/rewind.js';
import { lotKey } from '../../js/model/world.js';
import { KIND } from '../../js/model/town.js';

const ROCKET_LOAD = LOAD.ROCKETS;
/** A history with this one moment in it. */
function recordOnce(state) {
  const history = createHistory();
  record(history, state);
  return history;
}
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
  // (at the first place short of it that is in sight, from as low over the houses between as will do)
  let seen = null, up = 0;
  for (const more of [0, 20, 40, 60]) for (const short of [-70, -50, -90, -110, -140, -170]) {
    const near = open.beyond(short);
    if (!seen && clearSight(open.state, map, open.heli.x, open.heli.y + more, open.heli.z, near.x, map.heightAt(near.x, near.z) + 1.5, near.z)) { up = more; seen = addEnemy(open.state, map, 'zu23', near.x, near.z); }
  }
  assert.ok(seen, 'found a place to see it at');
  open.heli.y += up;
  run(open.state, map, 9, (input, s, i) => { input.fireGun = true; if (i === 30) input.cmd.push('target'); });
  assert.ok(seen.hp < GROUND.zu23.hp || open.heli.hp < HELI.HP, 'with no wall between, the fight is on');
});

test('a block hides whoever is close behind it from far away as well: 5 km and 12 km off, a low eye and a radar mast, both ways', () => {
  const blocks = [];
  for (const town of [odesa, mykolaiv]) {
    const seen = new Set();
    for (let k = 0; k < 40 && blocks.length < 40; k++) {
      const one = findBuilding(town, [KIND.slab, KIND.tower], 5000, b => !seen.has(b.x + ':' + b.z) && b.top - b.y > 14);
      if (!one) break;
      seen.add(one.x + ':' + one.z);
      blocks.push(one);
    }
  }
  assert.ok(blocks.length >= 20, `found blocks to hide behind (${blocks.length})`);
  const state = quietSim();
  const heli = airborne(state, map, { x: 0, z: 0, agl: 9 });
  for (const far of [5000, 12000]) for (const eye of [5, SAM.RADAR_MAST_M]) {
    let cases = 0, hidden = 0, hiddenBack = 0, farHidden = 0, farCases = 0;
    for (const one of blocks) for (let q = 0; q < 8; q++) {
      // hovering 9 m up, 15 m behind the block's widest solid, the eye straight beyond it
      const wall = one.solids.reduce((a, b) => (b.r > a.r ? b : a));
      const turn = q * Math.PI / 4 + 0.3, ux = Math.sin(turn), uz = -Math.cos(turn);
      heli.x = wall.x - ux * (wall.r + 15); heli.z = wall.z - uz * (wall.r + 15);
      heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M + 9;
      const ex = heli.x + ux * far, ez = heli.z + uz * far, ey = map.heightAt(ex, ez) + eye;
      if (!map.lineOfSight(heli.x, heli.y, heli.z, ex, ey, ez)) continue;
      // (the block really is in the way: the line meets it beside the helicopter)
      const share = (2 * wall.r + 30) / far;
      if (!world.firstHit(state, heli.x, heli.y, heli.z, heli.x + ux * far * share, heli.y + (ey - heli.y) * share, heli.z + uz * far * share)) continue;
      cases++;
      if (!clearSight(state, map, heli.x, heli.y, heli.z, ex, ey, ez)) hidden++;
      if (!clearSight(state, map, ex, ey, ez, heli.x, heli.y, heli.z)) hiddenBack++;
      // and the other way about: the helicopter far off and higher, the eye 15 m behind the block and not against it
      const hx = heli.x, hy = heli.y, hz = heli.z;
      heli.x = ex; heli.z = ez; heli.y = map.heightAt(ex, ez) + 60;
      if (map.lineOfSight(heli.x, heli.y, heli.z, hx, hy, hz)
        && world.firstHit(state, hx, hy, hz, hx + ux * far * share, hy + (heli.y - hy) * share, hz + uz * far * share)) {
        farCases++;
        if (!clearSight(state, map, heli.x, heli.y, heli.z, hx, hy, hz)) farHidden++;
      }
    }
    assert.ok(cases >= 20, `${far} m, eye ${eye} m: there are cases (${cases})`);
    assert.equal(hidden, cases, `${far} m, eye ${eye} m: hidden in ${hidden} of ${cases}`);
    assert.equal(hiddenBack, cases, `${far} m, eye ${eye} m: and the same asked from the other end`);
    assert.equal(farHidden, farCases, `${far} m: what stands behind a block far from the helicopter is hidden too (${farHidden} of ${farCases})`);
  }
});

test('the automatic choice passes over what is behind a wall for what can be seen, and the state says when the marked target is hidden', () => {
  const { state, heli, beyond } = hoverAtBlock();
  state.options.threats = 'real';
  const spot = beyond(30);
  const hiddenGun = addEnemy(state, map, 'zu23', spot.x, spot.z);
  hiddenGun.missiles = 0; hiddenGun.ammo = 0;
  // alone, the hidden gun is marked all the same (an empty sight helps nobody), and it is known to be hidden
  run(state, map, 1);
  assert.equal(heli.targetId, hiddenGun.id);
  assert.equal(heli.targetHidden, true, 'the state says the marked target is out of sight');
  assert.equal(heli.lock, 0, 'and no lock grows on it');
  // a harmless truck in plain sight, further off and off the nose: the choice goes to it, armed or not
  const side = { x: heli.x + Math.cos(heli.yaw) * 60 + Math.sin(heli.yaw) * 20, z: heli.z + Math.sin(heli.yaw) * 60 - Math.cos(heli.yaw) * 20 };
  const up = [0, 20, 40, 60, 90].find(more => clearSight(state, map, heli.x, heli.y + more, heli.z, side.x, map.heightAt(side.x, side.z) + 3, side.z)
    && !clearSight(state, map, heli.x, heli.y + more, heli.z, hiddenGun.x, hiddenGun.y + 3, hiddenGun.z));
  assert.ok(up !== undefined, 'found a height from which the truck is seen and the gun is not');
  heli.y += up;
  const truck = addEnemy(state, map, 'truck', side.x, side.z);
  const hold = heli.y;
  run(state, map, TARGET.HIDDEN_KEEP_S + 1.5, input => { input.lift = clamp((hold - heli.y) / 4, -1, 1); });
  assert.equal(heli.targetId, truck.id, 'the truck in plain sight is chosen over the gun behind the block');
  assert.equal(heli.targetHidden, false);
  // from high over the roofs the gun is in sight too, and being armed it comes first again
  heli.y = block.top + 400;
  const high = heli.y;
  run(state, map, 2, input => { input.lift = clamp((high - heli.y) / 4, -1, 1); });
  assert.equal(heli.targetId, hiddenGun.id, 'seen, the armed one comes first');
  assert.equal(heli.targetHidden, false);
});

test('no mission stands its air defence among houses: walls hide each unit from less than half of where the ground lets it be seen', () => {
  let units = 0;
  for (const mission of MISSIONS) {
    const state = createSim(map, mission.id, { seed: 2, threats: 'real' });
    const heli = state.heli;
    for (const ent of state.ents) {
      if (ent.cls === 'air' || !GROUND[ent.kind] || !(GROUND[ent.kind].sam || GROUND[ent.kind].gunRangeM)) continue;
      units++;
      let ground = 0, seen = 0;
      for (let k = 0; k < 36; k++) for (const far of [2000, 3000, 4000]) {
        const turn = k / 36 * Math.PI * 2;
        heli.x = ent.x + Math.sin(turn) * far; heli.z = ent.z - Math.cos(turn) * far;
        heli.y = map.heightAt(heli.x, heli.z) + 22;
        if (!map.lineOfSight(heli.x, heli.y, heli.z, ent.x, ent.y + 5, ent.z)) continue;
        ground++;
        if (clearSight(state, map, heli.x, heli.y, heli.z, ent.x, ent.y + 5, ent.z)) seen++;
      }
      assert.ok(ground > 30 && seen > ground * 0.5, `${mission.id}: the ${ent.kind} at ${Math.round(ent.x)}, ${Math.round(ent.z)} is seen from ${seen} of ${ground} places round it`);
    }
  }
  assert.ok(units >= 8, `there are units to look at (${units})`);
});

test('a radar counts its floor from the trees that stand between, not from a tree beside or behind; a heat seeker does not count trees at all', () => {
  const { crown } = findTree(mykolaiv.x, mykolaiv.z - 12000);
  const top = crown.y1 - map.heightAt(crown.x, crown.z);
  // a Tor 3 km off in a direction the ground lets it look along, the helicopter 25 m from the tree's middle
  const tor = GROUND.tor, strela = GROUND.strela;
  const agl = Math.max(tor.minAglM + 1, top + 2);
  assert.ok(agl < top + tor.minAglM, '(the tree is tall enough to matter)');
  const place = (heli, turn, side) => {
    heli.x = crown.x - Math.sin(turn) * 25 * side; heli.z = crown.z + Math.cos(turn) * 25 * side;
    heli.agl = agl; heli.y = map.heightAt(heli.x, heli.z) + HELI.GEAR_HEIGHT_M + agl;
  };
  let turn = -1, state = null, unit = null;
  for (let k = 0; k < 16 && turn < 0; k++) {
    const a = k * Math.PI / 8, ex = crown.x + Math.sin(a) * 3000, ez = crown.z - Math.cos(a) * 3000;
    state = createSim(map, 'long-night', { seed: 3, threats: 'real', fuel: 'off' });
    state.mission.flags.nextT = 1e9;
    airborne(state, map, { x: crown.x, z: crown.z, agl });
    unit = addEnemy(state, map, 'tor', ex, ez);
    let open = true;
    for (const side of [1, -1]) {
      place(state.heli, a, side);
      open = open && clearSight(state, map, unit.x, unit.y + SAM.RADAR_MAST_M, unit.z, state.heli.x, state.heli.y, state.heli.z);
      // (and no other tree stands on that line)
      open = open && treeScreen(state, map, unit.x, unit.y + SAM.RADAR_MAST_M, unit.z, tor.minAglM) === (side === 1);
    }
    if (open) turn = a;
  }
  assert.ok(turn >= 0, 'found a side to put the radar on');
  const hover = (sim, side, seconds) => {
    const heli = sim.heli;
    place(heli, turn, side);
    heli.speed = 0; heli.vs = 0;
    const y = heli.y, x = heli.x, z = heli.z;
    return run(sim, map, seconds, input => { heli.x = x; heli.z = z; heli.y = y; heli.vs = 0; heli.speed = 0; input.lift = 0; });
  };
  // behind the tree, as the radar looks: over its floor above the ground, under it above the leaves. Not seen
  hover(state, 1, 3);
  assert.equal(unit.track, 0, 'the radar does not track through the treetops');
  assert.ok(state.heli.warn.radar < 2);
  assert.equal(state.shots.length, 0);
  // in front of the same tree, at the same height: it is behind the helicopter and hides nothing
  hover(state, -1, 1.5);
  assert.ok(unit.track > 1, 'in front of the tree the radar tracks');
  assert.equal(state.heli.warn.radar, 2);
  // the tree between again, but high over it: seen
  unit.track = 0;
  place(state.heli, turn, 1);
  assert.equal(treeScreen(state, map, unit.x, unit.y + SAM.RADAR_MAST_M, unit.z, tor.minAglM), true);
  state.heli.y += tor.minAglM; state.heli.agl += tor.minAglM;
  assert.equal(treeScreen(state, map, unit.x, unit.y + SAM.RADAR_MAST_M, unit.z, tor.minAglM), false, 'a floor over the leaves, the trees screen nothing');
  // a heat seeker in the radar's place: over its own floor, the tree between does not save the helicopter
  const other = createSim(map, 'long-night', { seed: 3, threats: 'real', fuel: 'off' });
  other.mission.flags.nextT = 1e9;
  airborne(other, map, { x: crown.x, z: crown.z, agl });
  const seeker = addEnemy(other, map, 'strela', unit.x, unit.z);
  assert.ok(agl >= strela.minAglM);
  hover(other, 1, 1.5);
  assert.ok(seeker.track > 1, 'the heat seeker tracks over the tree');
});

test('more ruins than are remembered: the one farthest from the helicopter is forgotten, never one near it or the newest', () => {
  const state = quietSim();
  const heli = airborne(state, map, { x: block.x, z: block.z + 300, agl: 200 });
  // the block beside the helicopter burns first, then far more buildings than are remembered, further and further off
  blastSolids(state, map, block.x, block.y + 5, block.z, 6);
  assert.ok(state.ruins.list.some(ruin => ruin.lot === lot), 'the block beside the helicopter is burnt out');
  let burnt = state.ruins.list.length, last = null;
  for (let ring = 1; ring < 60 && burnt < SOLID.RUINS_KEPT + 40; ring++) {
    for (let k = 0; k < 24 && burnt < SOLID.RUINS_KEPT + 40; k++) {
      const x = block.x + Math.sin(k * Math.PI / 12) * ring * 120, z = block.z - Math.cos(k * Math.PI / 12) * ring * 120;
      const was = state.ruins.mark;
      blastSolids(state, map, x, map.heightAt(x, z) + 4, z, 8);
      if (state.ruins.mark !== was) { burnt++; last = state.ruins.list[state.ruins.list.length - 1]; }
    }
  }
  assert.ok(burnt > SOLID.RUINS_KEPT + 20, `burnt more than are remembered (${burnt})`);
  assert.equal(state.ruins.list.length, SOLID.RUINS_KEPT);
  assert.ok(state.ruins.list.some(ruin => ruin.lot === lot), 'the first one, beside the helicopter, is still a ruin');
  assert.ok(state.ruins.list.includes(last), 'and so is the newest');
  const kept = Math.max(...state.ruins.list.map(ruin => Math.hypot(ruin.x - heli.x, ruin.z - heli.z)));
  assert.ok(Math.hypot(last.x - heli.x, last.z - heli.z) <= kept + 1e-6);
  const ruined = world.lotSolids(state, block.x, block.z, []).map(s => s.y1);
  assert.ok(Math.max(...ruined) < block.top - 8, 'the world still answers with its ruin');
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

/** The power plant at Mykolaiv in a sortie that defends it, its tallest solid, and a clear level run at that from the south. */
function atThePlant(mission = 'jets') {
  const state = createSim(map, mission, { seed: 3, threats: 'off', fuel: 'off' });
  state.mission.spawnIndex = 99;
  const asset = state.assets.find(one => one.id === 'mykolaiv-power');
  const layout = world.sites.assets[state.assets.indexOf(asset)];
  const tall = layout.solids.reduce((a, b) => (b.y1 - b.y0 > a.y1 - a.y0 && !b.round ? b : a), layout.solids.find(one => !one.round));
  return { state, asset, layout, tall };
}

test('flying into a power plant: half of all it can take, a large explosion, a fire that lasts, and the debrief says both', () => {
  const { state, asset, tall } = atThePlant();
  assert.ok(state.mission.defended.includes(asset.id), 'the sortie defends it');
  const y = Math.max(tall.y1 - 6, tall.y0 + 8);
  const heli = airborne(state, map, { x: tall.x, z: tall.z + 260, agl: 0, yaw: 0, speed: 40 });
  heli.y = y;
  const full = asset.maxHp;
  const events = run(state, map, 9, input => { input.sy = 0.2; input.lift = clamp((y - heli.y) / 4, -1, 1); });
  assert.equal(heli.alive, false, 'the helicopter is lost');
  assert.equal(heli.cause, 'solid');
  assert.equal(heli.causeAsset, asset.id);
  assert.equal(asset.hp, full - Math.ceil(full / 2), `${asset.name} lost half of its ${full}`);
  assert.ok(asset.hp < full - SOLID.HEAVY_HIT_HP, 'which is more than a drone costs it');
  assert.equal(asset.by, 'crash');
  // seen: an explosion larger than the helicopter's own, the map's mark, and a fire where it went in
  const largest = Math.max(...ofType(events, 'explode').map(e => e.size));
  assert.equal(largest, SOLID.CRASH_BLAST_M);
  assert.equal(ofType(events, 'impact')[0].asset, asset.id);
  assert.equal(state.fires.length, 1);
  assert.ok(Math.hypot(state.fires[0].x - heli.x, state.fires[0].z - heli.z) < 1 && state.fires[0].size === SOLID.CRASH_FIRE_M, 'the fire is where it went in');
  assert.ok(poseAt(recordOnce(state), state.t).fires.length === 1, 'and a replay shows it');
  // said: Control on the radio, and the debrief's line
  assert.ok(events.some(e => e.type === 'radio' && e.text === `Control: a helicopter has gone into ${asset.name}. It is burning.`));
  assert.equal(solidLine(heli, state.assets), `You flew into ${heli.causeWhat}. It is burning.`);
  assert.equal(state.mission.result, 'lost');
  assert.equal(state.mission.reason, 'heli');

  // into one that has already been hit: it is destroyed, stands as its wreck, and the debrief says that
  const second = atThePlant();
  hitAsset(second.state, asset.id, full - Math.ceil(full / 2));
  const again = airborne(second.state, map, { x: tall.x, z: tall.z + 260, agl: 0, yaw: 0, speed: 40 });
  again.y = y;
  const more = run(second.state, map, 9, input => { input.sy = 0.2; input.lift = clamp((y - again.y) / 4, -1, 1); });
  assert.equal(second.asset.hp, 0);
  assert.equal(ofType(more, 'assetLost').length, 1);
  assert.equal(solidLine(again, second.state.assets), `You flew into ${again.causeWhat}. It is destroyed.`);
  assert.ok(more.some(e => e.type === 'radio' && e.text.endsWith('It is destroyed.')));
  // lost: the world answers for this state with the wreck's solids, and for a fresh one with the whole landmark
  const whole = world.near(quietSim(), asset.x, asset.z, 400, []).filter(s => s.own && s.own.asset === asset.id);
  const wrecked = world.near(second.state, asset.x, asset.z, 400, []).filter(s => s.own && s.own.asset === asset.id);
  const topOf = list => Math.max(...list.map(s => s.y1));
  assert.ok(wrecked.length > 0 && whole.length > 0);
  assert.ok(topOf(wrecked) < topOf(whole) || wrecked.length < whole.length, 'what is left of it is less than what stood');
});

test('the helicopter\'s own fire on a power plant: every hit is seen and burns, "Check fire!" at the first, and it wears the plant down to nothing', () => {
  const { state, asset, tall } = atThePlant();
  const y = tall.y0 + (tall.y1 - tall.y0) * 0.5 + HELI.GEAR_HEIGHT_M;
  const hover = () => {
    const heli = airborne(state, map, { x: tall.x, z: tall.z + 420, agl: 0, yaw: 0, speed: 0 });
    heli.y = Math.max(y, map.heightAt(heli.x, heli.z) + 12);
    return heli;
  };
  const heli = hover();
  const full = asset.hp;
  // one salvo: explosions at the wall, a fire there, the call, and not yet a whole hit
  const first = run(state, map, 3, (input, sim, i) => { if (i < 2) input.cmd.push('rockets'); input.lift = clamp((heli.y - state.heli.y) / 4, -1, 1); });
  const fired = ROCKET_LOAD - heli.rockets;
  assert.ok(fired >= 2, `rockets went (${fired})`);
  const calls = first.filter(e => e.type === 'radio' && /^Check fire! You are hitting /.test(e.text));
  assert.equal(calls.length, 1, 'the call came once');
  assert.ok(calls[0].urgent);
  assert.ok(ofType(first, 'explode').length >= fired, 'each rocket was seen to go off');
  assert.ok(state.fires.length >= 1 && state.fires.every(fire => Math.hypot(fire.x - tall.x, fire.z - tall.z) < 200), 'and the plant burns where they hit');
  assert.ok(Math.abs(asset.wear + (full - asset.hp) - fired * SOLID.OWN_KG.s8 / SOLID.HEAVY_HIT_KG) < 1e-9, 'the damage is the warheads\' weight at a drone\'s rate');
  // the whole load, and the load again: hits by the weight, and in the end the plant is gone and the sortie with it
  let events = [];
  for (let k = 0; k < 6 && asset.hp > 0; k++) {
    heli.rockets = ROCKET_LOAD;
    events = events.concat(run(state, map, 14, input => { if (state.mission.result === '') input.cmd.push('rockets'); input.lift = clamp((heli.y - state.heli.y) / 4, -1, 1); }));
    if (k === 0) assert.equal(full - asset.hp, Math.floor((fired + ROCKET_LOAD) * SOLID.OWN_KG.s8 / SOLID.HEAVY_HIT_KG), 'a whole load of rockets is some heavy hits, not none');
  }
  assert.equal(asset.hp, 0, 'enough of them destroy it');
  assert.equal(asset.by, 'own');
  assert.ok(events.some(e => e.type === 'radio' && /Your fire is wrecking/.test(e.text)), 'Control said so on the way');
  assert.ok(ofType(events, 'impact').some(e => e.asset === asset.id), 'the map marked the hits');
  assert.equal(ofType(events, 'assetLost').length, 1);
  assert.equal(state.mission.result, 'lost', 'a sortie that defends it is lost');
  assert.equal(state.mission.reason, 'asset');
  assert.ok(state.fires.length <= SOLID.FIRES_KEPT);

  // the gun: seen on the wall, the call, and a little wear for every round
  const gun = atThePlant();
  const gunner = airborne(gun.state, map, { x: tall.x, z: tall.z + 420, agl: 0, yaw: 0, speed: 0 });
  gunner.y = Math.max(y, map.heightAt(gunner.x, gunner.z) + 12);
  const burst = run(gun.state, map, 1.2, input => { input.fireGun = true; input.lift = clamp((gunner.y - gun.state.heli.y) / 4, -1, 1); });
  assert.ok(ofType(burst, 'gun').some(e => e.hit && Math.hypot(e.tx - tall.x, e.tz - tall.z) < 200), 'the rounds were seen to strike it');
  assert.equal(burst.filter(e => e.type === 'radio' && /^Check fire!/.test(e.text)).length, 1);
  assert.ok(gun.asset.wear > 0 && gun.asset.wear < 0.2 && gun.asset.hp === full, `a burst wears it a little (${gun.asset.wear.toFixed(3)} of a hit)`);
  assert.ok(gun.state.fires.length >= 1);

  // a sortie that does not defend it goes on when it is gone; an enemy's warhead beside it still costs it nothing
  const other = atThePlant('spotter');
  assert.ok(!other.state.mission.defended.includes(asset.id));
  blastSolids(other.state, map, tall.x, tall.y0 + 5, tall.z + tall.hz + 2, 5);
  assert.equal(other.asset.wear, 0);
  blastSolids(other.state, map, tall.x, tall.y0 + 5, tall.z + tall.hz + 2, 5, SOLID.HEAVY_HIT_KG * other.asset.hp, 6);
  assert.equal(other.asset.hp, 0);
  airborne(other.state, map, { x: tall.x + 3000, z: tall.z, agl: 300 });
  run(other.state, map, 1);
  assert.equal(other.state.mission.result, '');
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
const WAY_IN_M = 1600, HOLD_M = 18;
/**
 * True when an aircraft started WAY_IN_M out on the run at a block, HOLD_M over the ground, can fly that way in:
 * nothing but the block stands on it higher than the fastest of them could have climbed by then (it sees what is
 * ahead a little further each look, so of the time to a thing a third is gone before it is seen). A run is known
 * clear only over its last 300 m; a tower in the first seconds of a flight begun under its roof is nothing an
 * aircraft can climb over, and nothing a sortie starts one at.
 */
function flyableWayIn(one, run) {
  const dx = Math.sin(run.yaw), dz = -Math.cos(run.yaw), speed = AIR.kh101.speedMs, wide = SOLID.DRONE_LOOK_M;
  const startY = map.heightAt(one.x - dx * WAY_IN_M, one.z - dz * WAY_IN_M) + HOLD_M;
  for (let d = 0; d < WAY_IN_M - 150; d += wide) {
    const x = one.x - dx * (WAY_IN_M - d), z = one.z - dz * (WAY_IN_M - d);
    const top = world.topIn(null, x, z, wide * 1.5);
    if (top + SOLID.DRONE_OVER_M - startY > DRONE_FLIGHT.CLIMB_MS * d / speed * 2 / 3) return false;
  }
  return true;
}

test('a cruise missile and a low drone on a way that crosses a block climb over it and come back down', () => {
  // a nine-storey block with a clear run at it, and a way in to that run that can be flown
  let from = null;
  const block = findBuilding(odesa, [KIND.slab], 5000, one => {
    from = runAt(one, 300, 14);
    return from && flyableWayIn(one, from);
  });
  assert.ok(block && from, 'found a nine-storey block with a way in to it');
  for (const kind of ['kh101', 'geran2']) {
    const state = quietSim();
    farAway(state);
    // from 1.6 km out along the clear run, holding 18 m over the ground
    const dx = Math.sin(from.yaw), dz = -Math.cos(from.yaw);
    const ent = addEnemy(state, map, kind, block.x - dx * WAY_IN_M, block.z - dz * WAY_IN_M, { up: HOLD_M, yaw: from.yaw });
    assert.ok(map.heightAt(block.x, block.z) + HOLD_M < block.top - 8, 'the height it holds over the ground is well under the roof');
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

test('an enemy aircraft that flies into a wall by itself is nobody\'s kill: no mark on the nose, no score', () => {
  const state = quietSim();
  farAway(state);
  const dx = Math.sin(from.yaw), dz = -Math.cos(from.yaw);
  const ent = addEnemy(state, map, 'orlan', block.x - dx * 45, block.z - dz * 45, { up: 14, yaw: from.yaw, speed: 30 });
  const { events } = flyEnemy(state, ent, 4, block.x, block.z, 100);
  assert.equal(ent.alive, false, 'the spotter drone ended on the wall');
  assert.equal(ofType(events, 'airdown')[0].what, 'a nine-storey block');
  assert.deepEqual(state.kills, {}, 'no kill');
  assert.equal(state.score, 0, 'no score');
  assert.equal(ofType(events, 'kill').length, 0);
  assert.ok(ofType(events, 'explode').length >= 1, 'it is seen to blow up all the same');
  // (a gunship steers round a block; should one ever meet a wall, the same holds, and shot down it is a kill as ever)
  const gunship = addEnemy(state, map, 'ka52', block.x + 2000, block.z, { up: 80 });
  killEntity(state, gunship, 'wall');
  assert.deepEqual(state.kills, {});
  const other = addEnemy(state, map, 'ka52', block.x + 2500, block.z, { up: 80 });
  killEntity(state, other, 'gun');
  assert.deepEqual(state.kills, { ka52: 1 });
  assert.ok(state.score > 0);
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
