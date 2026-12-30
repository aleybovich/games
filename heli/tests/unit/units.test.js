// The enemy's vehicles as things with joints (model/unit-rig.js): what they fire leaves from where it is drawn, and
// the drones of a launch site stand on its launchers' racks and take off from there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addEnemy, airborne, emptySim, fakeMap, idle } from './sim-helpers.mjs';
import { RACK_UP_RAD, muzzleOf, onRack, railOf, turnOf } from '../../js/model/unit-rig.js';
import { launchAtHeli } from '../../js/model/weapons.js';
import { createSim, stepSim } from '../../js/model/sim.js';
import { poseAt, createHistory, record } from '../../js/model/rewind.js';
import { DUMPS, LAUNCH_SITES } from '../../js/model/places.js';
import { SUPPLY_ROADS } from '../../js/model/supply-roads.js';
import { fieldOf } from '../../js/model/field.js';
import { unitAt } from '../../js/model/front-units.js';
import { blastSolids, wallOnWay } from '../../js/model/obstacles.js';
import { settle } from '../../js/model/spawn.js';
import { worldOf } from '../../js/model/world.js';
import { realMap } from './real-map.mjs';
import { STEP_S, WORLD } from '../../js/model/config.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, a + ' is not ' + b);

test('a model turned along a heading has its front that way', () => {
  for (const yaw of [0, 1, 4]) { near(Math.sin(turnOf(yaw)), Math.sin(yaw)); near(Math.cos(turnOf(yaw)), -Math.cos(yaw)); }
});

test('missiles leave from the launcher, on the side of the target, whichever way the vehicle stands', () => {
  const out = {};
  for (const yaw of [0, 2, 5]) {
    const ent = { kind: 'pantsir', x: 100, y: 40, z: -50, yaw };
    const middle = { x: 100 + Math.sin(yaw) * -2, z: -50 - Math.cos(yaw) * -2 };      // of the turret's ring, behind the middle
    for (const [dx, dz] of [[4000, 0], [0, 4000], [-3000, -3000]]) {
      for (const n of [0, 1]) {
        assert.ok(muzzleOf(ent, { x: ent.x + dx, y: 340, z: ent.z + dz }, 'missiles', n, out));
        const length = Math.hypot(dx, dz), ahead = ((out.x - middle.x) * dx + (out.z - middle.z) * dz) / length;
        assert.ok(ahead > 1.4 && ahead < 2.2, 'ahead ' + ahead);
        near(Math.hypot(out.x - middle.x, out.z - middle.z), Math.hypot(ahead, 1.49), 0.02);
        assert.ok(out.y > ent.y + 2.9 && out.y < ent.y + 3.4);
      }
    }
  }
  assert.equal(muzzleOf({ kind: 'manpads', x: 0, y: 0, z: 0, yaw: 0 }, out, 'missiles', 0, {}), false);
  assert.equal(muzzleOf({ kind: 'tor', x: 0, y: 0, z: 0, yaw: 0 }, out, 'guns', 0, {}), false);
});

test('a shot at the helicopter starts at that point', () => {
  const map = fakeMap(), state = emptySim(map), heli = airborne(state, map, { x: 3000, z: 0, agl: 200 });
  const ent = addEnemy(state, map, 'strela', 0, 0), at = {};
  muzzleOf(ent, heli, 'missiles', ent.missiles, at);
  const shot = launchAtHeli(state, 'samIr', ent, 2);
  near(shot.x, at.x); near(shot.y, at.y); near(shot.z, at.z);
});

test('the rack points up over the cab, one rail over the other', () => {
  const a = {}, b = {}, ent = { x: 0, y: 0, z: 0, yaw: 0 };
  railOf(ent, 0, a); railOf(ent, 4, b);
  assert.ok(a.y > 1.8 && b.y > a.y + 2 && Math.abs(a.x) < 1e-9);
  // a drone that goes straight on along the rail passes over the cab: its roof is 3 m up, 2 to 4 m ahead of the middle
  assert.ok(a.y + Math.tan(RACK_UP_RAD) * (-a.z * -1 + 2) - 0.2 > 2.7);
});

function atSite(seed = 5) {
  const map = fakeMap({ height: (x, z) => 40 + x * 0.001 }), state = createSim(map, 'world', { seed, threats: 'off' });
  const place = LAUNCH_SITES[1];
  Object.assign(state.front, { raidT: 1e9, calmT: 1e9, strikeIn: 1e9 });
  const hold = () => { airborne(state, map, { x: place.x + 900, z: place.z + 900, agl: 300 }); state.heli.fuelL = 1500; state.heli.hp = 1e6; };
  const fly = seconds => { for (let i = 0; i < seconds / STEP_S; i++) { hold(); stepSim(state, map, idle(), STEP_S); } };
  fly(12);
  return { map, state, place, site: state.front.sites[1], fly, racks: () => state.ents.filter(ent => ent.kind === 'launcher' && ent.alive && Math.hypot(ent.x - place.x, ent.z - place.z) < 1500) };
}

test('the drones of a site stand on its launchers', () => {
  const { site, racks } = atSite();
  assert.equal(racks().length, 2);
  assert.equal(racks().reduce((sum, ent) => sum + ent.load, 0), site.drones);
  assert.equal(onRack({}), 5);
  assert.equal(onRack({ load: 7 }), 5);
});

test('a drone takes off from its place on the rack, without a jump, and one is gone there', () => {
  const { map, state, site, racks } = atSite(), before = racks().map(ent => ent.load), drones = site.drones;
  const raid = { site: 1, goal: state.assets[0].id, kinds: ['gerbera', 'geran2'], nextT: state.t, alt: 200, aside: 0, group: 0, up: 0, open: false };
  state.front.raids.push(raid);
  const ids = new Set(state.ents.map(ent => ent.id));
  let drone = null, last = null;
  const history = createHistory();
  for (let i = 0; i < 12 / STEP_S; i++) {
    state.heli.hp = 1e6;
    stepSim(state, map, idle(), STEP_S);
    record(history, state);
    if (!drone) {
      drone = state.ents.find(ent => !ids.has(ent.id));
      if (!drone) continue;
      assert.equal(drone.kind, 'geran2');                   // (a Geran is what is seen on the rack)
      const from = racks().find((ent, k) => ent.load < before[k]), at = {};
      railOf(from, from.load, at);
      assert.ok(Math.hypot(drone.x - at.x, drone.y - at.y, drone.z - at.z) < 0.5);
      assert.equal(site.drones, drones - 1);
      assert.equal(racks().reduce((sum, ent) => sum + ent.load, 0), drones - 1);
    } else {
      assert.ok(Math.hypot(drone.x - last.x, drone.y - last.y, drone.z - last.z) < 60 * STEP_S, 'jumped');
      assert.ok(drone.y > map.heightAt(drone.x, drone.z) + 1.5);
    }
    last = { x: drone.x, y: drone.y, z: drone.z };
    if (raid.up > 1) break;
  }
  assert.equal(poseAt(history, state.t).ents.find(ent => ent.id === racks()[0].id).load, racks()[0].load);
  assert.ok(drone && !drone.ai.rack && drone.y - map.heightAt(drone.x, drone.z) > WORLD.RACK_CLEAR_M);
});

// ---- the sheds, command posts and bunkers (model/field.js), on the real map

test('they stand on level open ground, clear of the units, of the way drones take off, of the lorries and the roads', async () => {
  const map = await realMap(), world = worldOf(map), found = [];
  const field = fieldOf(map);
  assert.equal(field.length, LAUNCH_SITES.length * 2 + DUMPS.length * 2);
  for (const at of field) {
    const place = [...LAUNCH_SITES, ...DUMPS].find(one => one.id === at.place), [{ r }] = at.keepOut, name = at.id;
    let low = Infinity, high = -Infinity;
    for (let a = 0; a < 12; a++) {
      const x = at.x + Math.cos(a) * (r - 2), z = at.z + Math.sin(a) * (r - 2);
      low = Math.min(low, map.heightAt(x, z));
      high = Math.max(high, map.heightAt(x, z));
      assert.ok(!map.isWater(x, z) && map.isOccupied(x, z), name + ' stands dry, on their side');
    }
    assert.ok(high - low < 1.2, name + ' stands on level ground');
    assert.ok(map.roads.clear(at.x, at.z, r, r), name + ' is off the roads');
    place.units.forEach(([kind], k) => {
      const spot = settle(map, unitAt(place, k).x, unitAt(place, k).z, false, true), dx = at.x - spot.x, dz = at.z - spot.z;
      assert.ok(Math.hypot(dx, dz) > r + 20, name + ' is clear of the ' + kind);
      assert.ok(Math.hypot(spot.x - unitAt(place, k).x, spot.z - unitAt(place, k).z) < 1, 'the ' + kind + ' stands where it is meant to');
      if (kind !== 'launcher') return;
      const yaw = (340 + k * 13) * Math.PI / 180, ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw), aside = dx * Math.cos(yaw) + dz * Math.sin(yaw);
      assert.ok(ahead < 0 || ahead > 300 || Math.abs(aside) > r + 15, name + ' stands in the way of what takes off');
    });
    for (const way of Object.values(SUPPLY_ROADS)) for (let i = 1; i < way.length; i++) {
      const [ax, az] = way[i - 1], [bx, bz] = way[i], length = Math.hypot(bx - ax, bz - az) || 1;
      const t = Math.min(1, Math.max(0, ((at.x - ax) * (bx - ax) + (at.z - az) * (bz - az)) / length ** 2));
      assert.ok(Math.hypot(ax + (bx - ax) * t - at.x, az + (bz - az) * t - at.z) > r, name + ' is off the lorries\' way');
    }
    world.near(null, at.x, at.z, r, found);
    assert.ok(found.every(solid => at.solids.includes(solid)), name + ' stands in nothing else');
  }
});

test('a shed that is hit burns out as a house does, and stands again when that is forgotten; a bunker does not burn', async () => {
  const map = await realMap(), state = createSim(map, 'world', { seed: 3, threats: 'off' }), world = worldOf(map), found = [];
  const [shed] = fieldOf(map), bunker = fieldOf(map).find(at => at.kind === 'bunker');
  const topOf = at => { world.near(state, at.x, at.z, 2, found); return Math.max(...found.map(solid => solid.y1)) - at.y; };
  const whole = topOf(shed), earth = topOf(bunker);
  assert.ok(whole > 4 && whole < 5);
  const hit = wallOnWay(state, map, shed.x + 60, shed.y + 2, shed.z, shed.x, shed.y + 2, shed.z);
  assert.equal(hit.solid.what, 'a drone shed');
  blastSolids(state, map, shed.x, shed.y + 1, shed.z, 6);
  blastSolids(state, map, bunker.x, bunker.y + 1, bunker.z, 6);
  assert.deepEqual(state.ruins.list.map(ruin => ruin.lot), [shed.lot]);
  assert.ok(topOf(shed) < 1.5 && topOf(bunker) === earth);
  state.ruins.list.length = 0;
  state.ruins.mark += 1;
  assert.equal(topOf(shed), whole);
});
