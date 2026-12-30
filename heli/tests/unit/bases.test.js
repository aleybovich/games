// The forward bases and rearm points as they are laid out (model/farps.js, sites.js): the ways in and out are free, nothing stands
// close to the pad, everything is on fair ground and none of it in another thing, and every base can be landed on and left:
// by the autopilot, by hand, and by Two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realMap } from './real-map.mjs';
import { emptySim, airborne, run, ofType } from './sim-helpers.mjs';
import { BASES, isPoint } from '../../js/model/places.js';
import { CRATERS, FARP, KIT, crewPlaces, farpItems } from '../../js/model/farps.js';
import { HELI, WING } from '../../js/model/config.js';
import { createSim } from '../../js/model/sim.js';
import { packWorld, resumeWorld } from '../../js/model/front-save.js';
import { worldOf } from '../../js/model/world.js';
import { shapeTouches } from '../../js/model/obstacles.js';
import { newWing } from '../../js/model/wingman.js';
import { useThreeInNode } from '../harness/three-cache.mjs';
import * as BASE_KIT from '../../js/model/actors/base-kit.js';

useThreeInNode();
const { facesOf } = await import('../../js/engine/actor.js');
const map = await realMap(), world = worldOf(map);
const farps = BASES.filter(base => base.kind === 'farp');
const siteOf = base => world.sites.bases[BASES.indexOf(base)];
/** Every corner of what stands on a base (the pad apart), in the pad's frame: { type, right, ahead, up }. */
function corners(base) {
  const out = [];
  for (const [type, right, ahead, turn] of farpItems(base.id)) {
    if (type === 'pad') continue;
    const sin = Math.sin(turn), cos = Math.cos(turn);
    // the kit looks along its +z with +x to its left
    for (const face of facesOf(BASE_KIT, { variant: KIT[type] })) for (const [x, y, z] of face.points) out.push({ type, right: right - x * cos + z * sin, ahead: ahead + x * sin + z * cos, up: y });
  }
  return out;
}

test('nothing taller than a crate is near the pad, and over the nose and the tail the way is free', () => {
  assert.equal(farps.length, 12);
  const plans = new Set();
  for (const base of farps) {
    plans.add(JSON.stringify(farpItems(base.id)));
    for (const { type, right, ahead, up } of corners(base)) {
      const far = Math.hypot(right, ahead);
      assert.ok(far < FARP.REACH_M, `${base.name}: ${type} ${far.toFixed(1)} m out`);
      if (up <= FARP.LOW_M) continue;
      assert.ok(far >= FARP.CLEAR_M, `${base.name}: ${type} stands ${far.toFixed(1)} m from the middle of the pad`);
      assert.ok(Math.atan2(Math.abs(right), Math.abs(ahead)) > FARP.FREE_RAD, `${base.name}: ${type} at ${right.toFixed(0)}, ${ahead.toFixed(0)} is in the way in or out`);
    }
  }
  assert.equal(plans.size, 12, 'no two are the same');
});

test('things stand on land that is flat enough, none in another, and there is room for the crew', () => {
  for (const base of farps) {
    const site = siteOf(base), items = site.items.filter(item => item.type !== 'pad');
    // each thing as the box round it on the ground, in the pad's frame
    const boxes = items.map(item => {
      const mine = facesOf(BASE_KIT, { variant: KIT[item.type] }).flatMap(face => face.points).filter(point => point[1] < 3);
      return { item, x0: Math.min(...mine.map(p => -p[0])), x1: Math.max(...mine.map(p => -p[0])), z0: Math.min(...mine.map(p => -p[2])), z1: Math.max(...mine.map(p => -p[2])) };
    });
    const inside = (box, x, z, pad) => {
      const dx = x - box.item.x, dz = z - box.item.z, cos = Math.cos(box.item.heading), sin = Math.sin(box.item.heading), lx = dx * cos + dz * sin, lz = -dx * sin + dz * cos;
      return lx > box.x0 - pad && lx < box.x1 + pad && lz > box.z0 - pad && lz < box.z1 + pad;
    };
    const world2 = (box, lx, lz) => { const cos = Math.cos(box.item.heading), sin = Math.sin(box.item.heading); return [box.item.x + lx * cos - lz * sin, box.item.z + lx * sin + lz * cos]; };
    for (const box of boxes) for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) {
      const [x, z] = world2(box, box.x0 + (box.x1 - box.x0) * i / 4, box.z0 + (box.z1 - box.z0) * k / 4);
      assert.ok(!map.isWater(x, z), base.name);
      assert.ok(Math.abs(map.heightAt(x, z) - box.item.y) < 0.2, `${base.name}: the ground under a ${box.item.type} is ${(map.heightAt(x, z) - box.item.y).toFixed(2)} m off`);
      for (const other of boxes) if (other !== box) assert.ok(!inside(other, x, z, 0), `${base.name}: ${box.item.type} in ${other.item.type}`);
    }
    const { home, exit, cart } = crewPlaces(base.id, site);
    // (a wall of sandbags is a corner: its long side and its short one)
    const walls = boxes.flatMap(box => (box.item.type === 'sandbags' ? [{ ...box, z0: 1.2 }, { ...box, x0: 2.25 }] : [box]));
    for (const place of [...home, exit]) for (const box of walls) assert.ok(!inside(box, place.x, place.z, 0.3), `${base.name}: the crew stands in a ${box.item.type}`);
    for (const box of boxes) assert.ok(!inside(box, cart.x, cart.z, 0.9), `${base.name}: the trolley stands in a ${box.item.type}`);
    for (const [right, ahead, , size] of CRATERS) for (const box of boxes) assert.ok(!inside(box, site.worldX(right, ahead), site.worldZ(right, ahead), 3 * size), `${base.name}: a crater under a ${box.item.type}`);
  }
});

test('the auto-land comes down on each of them, and off it goes again over the nose, low', () => {
  for (const base of farps) {
    for (const bearing of [0.9, 4.0]) {
      const state = emptySim(map), x = base.x + Math.sin(bearing) * 1500, z = base.z - Math.cos(bearing) * 1500;
      const heli = airborne(state, map, { x, z, agl: 70, yaw: bearing + Math.PI, speed: 45 });
      const events = run(state, map, 130, (input, s, i) => { if (i === 0) input.cmd.push('land'); });
      assert.ok(heli.alive && heli.landed && heli.baseId === base.id, `${base.name}: ${heli.causeWhat} ${heli.agl}`);
      const off = run(state, map, 25, (input, s, i) => { input.lift = heli.agl < 6 ? 1 : 0; input.sy = heli.agl > 4 && heli.speed < 40 ? 1 : 0; });
      assert.ok(heli.alive && !heli.landed && Math.hypot(heli.x - base.x, heli.z - base.z) > 200, base.name);
      assert.deepEqual([...events, ...off].filter(event => ['hit', 'rotorstrike', 'bump', 'crash'].includes(event.type)), [], base.name);
      assert.deepEqual(ofType(off, 'radio').filter(event => /Obstacle|No room/.test(event.text) && !/tree/.test(event.text)).map(event => event.text), [], `${base.name}: nothing of the base is called on the way out`);
    }
  }
});

test('Two lands on each base and leaves it, and touches nothing', () => {
  for (const base of farps.filter(one => !isPoint(one))) {
    const state = emptySim(map), site = siteOf(base);
    airborne(state, map, { x: base.x + 9000, z: base.z, agl: 400, yaw: 0, speed: 0 });
    state.wing = newWing(state, map);
    for (const other of state.bases) if (other.id !== base.id) other.closedUntil = 1e9;
    Object.assign(state.wing, { x: base.x + 1800, z: base.z + 900, y: base.y || map.heightAt(base.x, base.z) + 150, mode: 'home', gun: 0, baseId: base.id });
    let stood = false, left = false;
    run(state, map, 150, () => {
      const wing = state.wing;
      if (Math.hypot(wing.x - base.x, wing.z - base.z) < 80) for (const solid of site.solids) assert.ok(!shapeTouches(solid, wing.x, wing.y, wing.z, wing.yaw, 0, 0), `${base.name}: Two is in ${solid.what}`);
      if (wing.mode === 'pad') stood = true;
      if (stood && wing.mode !== 'pad' && wing.y > map.heightAt(wing.x, wing.z) + 30) left = true;
    });
    assert.ok(stood && left, `${base.name}: ${stood} ${left}`);
  }
  assert.ok(HELI.ROTOR_RADIUS_M < FARP.CLEAR_M && WING.PAD_M > 0);
});

test('a rearm point gives all weapons and fuel, and mends nothing; an older saved world gets them', () => {
  for (const base of farps.filter(isPoint)) {
    const state = emptySim(map, { fuel: 'real' }), { heli } = state;
    Object.assign(heli, { x: base.x, z: base.z, y: map.heightAt(base.x, base.z) + HELI.GEAR_HEIGHT_M, landed: true, baseId: base.id, hp: 60, fuelL: 400, gun: 10, aam: 0, rockets: 0 });
    const events = run(state, map, 90);
    assert.ok(heli.hp === 60 && heli.fuelL === HELI.FUEL_L && heli.gun > 1000 && heli.aam > 0 && heli.rockets > 0 && !heli.serviceOn, base.name);
    assert.ok(ofType(events, 'service').some(event => event.done), base.name);
    // (short of the front by more than their shoulder-launched missiles reach)
    for (let a = 0; a < 32; a++) assert.ok(!map.isOccupied(base.x + Math.sin(a * Math.PI / 16) * 4600, base.z + Math.cos(a * Math.PI / 16) * 4600), base.name);
  }
  const saved = JSON.parse(packWorld(createSim(map, 'world', { seed: 3, fuel: 'off' })));
  saved.state.bases = saved.state.bases.filter(base => !isPoint(base));
  Object.assign(saved.state.heli, { x: 0, z: -20000, y: map.heightAt(0, -20000) + 300, agl: 300, landed: false, baseId: null });
  saved.state.bases[7].closedUntil = 77;
  const again = resumeWorld(map, saved, {});
  assert.ok(!again.heli.landed && again.bases.length === BASES.length && again.bases[7].closedUntil === 77);
  assert.ok(again.bases.every((base, i) => base.id === BASES[i].id && Number.isFinite(base.y)));
});
