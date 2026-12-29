// The helicopter's flight law: easy control is a rule of the model, so it is tested as one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HELI, LOAD, BASE, STEP_S } from '../../js/model/config.js';
import { HALF_W_M, HALF_H_M } from '../../js/model/geo.js';
import { baseById, nearestBase, rangeLeftM } from '../../js/model/sim.js';
import { comesIn } from '../../js/model/flight.js';
import { fakeMap, emptySim, airborne, run, ofType, notFinite } from './sim-helpers.mjs';

const flat = fakeMap();

test('hands off, the helicopter holds its speed, its height and its heading', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 200, yaw: 1, speed: 60 });
  const y = heli.y;
  run(state, flat, 60);
  assert.ok(Math.abs(heli.speed - 60) < 0.01);
  assert.ok(Math.abs(heli.y - y) < 0.5);
  assert.ok(Math.abs(heli.yaw - 1) < 0.001);
});

test('forward speeds up to the top speed, back brakes and then backs up', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 200 });
  run(state, flat, 60, input => { input.sy = 1; });
  assert.ok(heli.speed > HELI.MAX_SPEED_MS * 0.97 && heli.speed <= HELI.MAX_SPEED_MS, 'speed ' + heli.speed);
  run(state, flat, 40, input => { input.sy = -1; });
  assert.ok(Math.abs(heli.speed + HELI.BACK_SPEED_MS) < 0.1, 'speed ' + heli.speed);
});

test('the turn is quick in the hover and limited by the bank at speed', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300 });
  run(state, flat, 5, input => { input.sx = 1; });
  assert.ok(Math.abs(heli.yawRate - HELI.MAX_YAW_RATE_HOVER_RAD) < 0.01);
  airborne(state, flat, { agl: 300, speed: 80 });
  run(state, flat, 5, input => { input.sx = 1; });
  const limit = HELI.TURN_G_MS2 * Math.tan(HELI.MAX_BANK_RAD) / 80;
  assert.ok(heli.yawRate <= limit + 1e-6 && heli.yawRate > limit * 0.99, 'rate ' + heli.yawRate);
  assert.ok(heli.roll > HELI.MAX_BANK_RAD - 0.01 && heli.roll <= HELI.MAX_BANK_RAD + 1e-6, 'right turn, right wing down, the full bank: ' + heli.roll);
});

/** Full stick (or `sx`) from straight flight at `kmh`: seconds to have turned `deg`, and the radius and bank it settles at. */
function turnAt(kmh, deg, sx = 1) {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300, speed: kmh / 3.6 });
  let turned = 0, seconds = 0;
  while (turned < deg * Math.PI / 180 && seconds < 60) {
    run(state, flat, STEP_S, input => { input.sx = sx; });
    turned += heli.yawRate * STEP_S;
    seconds += STEP_S;
  }
  return { seconds, radius: Math.abs(heli.speed) / heli.yawRate, roll: heli.roll, heli, state };
}

test('a half-turn takes five seconds at 160 km/h and under ten at top speed, and slowing down tightens it', () => {
  const slow = turnAt(80, 180), cruise = turnAt(160, 180), fast = turnAt(250, 180), top = turnAt(HELI.MAX_SPEED_MS * 3.6, 180);
  assert.ok(cruise.seconds > 4.5 && cruise.seconds < 5.5, '160 km/h: ' + cruise.seconds);
  assert.ok(fast.seconds > 7 && fast.seconds < 8, '250 km/h: ' + fast.seconds);
  assert.ok(top.seconds > 9 && top.seconds < 10, 'top speed: ' + top.seconds);
  assert.ok(slow.seconds < cruise.seconds - 0.5, 'slower is quicker round: ' + slow.seconds);
  assert.ok(slow.radius < 30 && cruise.radius < 70 && fast.radius < 165 && top.radius < 270, 'and tighter');
  assert.ok(slow.radius < cruise.radius && cruise.radius < fast.radius && fast.radius < top.radius);
  // the quarter-turn a drone passing abeam asks for
  assert.ok(turnAt(160, 90).seconds < 2.7);
});

test('the turn comes on at once, and the bank the eye sees fits the turn being made', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 300, speed: 60 });
  const limit = HELI.TURN_G_MS2 * Math.tan(HELI.MAX_BANK_RAD) / 60;
  run(state, flat, 0.2, input => { input.sx = 1; });
  assert.ok(heli.yawRate > limit * 0.6, 'most of the turn in a fifth of a second: ' + heli.yawRate / limit);
  run(state, flat, 0.5, input => { input.sx = 1; });
  assert.ok(heli.roll > HELI.MAX_BANK_RAD * 0.85, 'and the bank with it: ' + heli.roll);
  run(state, flat, 0.4);
  assert.ok(Math.abs(heli.yawRate) < limit * 0.15, 'let go, and the nose stops: ' + heli.yawRate / limit);
  // half the turn is banked as half the turn, not as all of it
  const half = turnAt(216, 90, 0.5);
  assert.ok(Math.abs(Math.tan(half.roll) - 0.5 * Math.tan(HELI.MAX_BANK_RAD)) < 0.02, 'bank ' + half.roll);
  const left = turnAt(216, 90, -1);
  assert.ok(left.roll < -HELI.MAX_BANK_RAD + 0.01, 'left turn, left wing down');
});

test('it never sinks through the floor, over flat ground or hills, however hard the pilot pushes down', () => {
  const hills = fakeMap({ height: (x, z) => 60 + 40 * Math.sin(x / 700) * Math.cos(z / 900) });
  for (const map of [flat, hills]) {
    const state = emptySim(map);
    const heli = airborne(state, map, { agl: 150, yaw: 1.2, speed: 80 });
    let lowest = Infinity;
    const events = run(state, map, 90, input => {
      input.lift = -1;
      lowest = Math.min(lowest, heli.y - HELI.GEAR_HEIGHT_M - map.heightAt(heli.x, heli.z));
    });
    assert.ok(heli.alive);
    assert.equal(ofType(events, 'crash').length, 0);
    assert.ok(lowest > 1, 'lowest ' + lowest);
  }
});

test('it stops climbing at the ceiling', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 4200 });
  run(state, flat, 120, input => { input.lift = 1; });
  assert.ok(heli.y <= HELI.CEILING_M);
  assert.ok(heli.y > HELI.CEILING_M - 120);
});

test('slow and asking to go down is a landing, and lift takes off again', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 60 });
  const events = run(state, flat, 40, input => { input.lift = -1; });
  assert.equal(heli.landed, true);
  assert.equal(ofType(events, 'landed').length, 1);
  assert.equal(ofType(events, 'landed')[0].base, null);
  assert.equal(ofType(events, 'hit').length, 0, 'holding down is a gentle landing');
  const up = run(state, flat, 3, input => { input.lift = 1; });
  assert.equal(heli.landed, false);
  assert.equal(ofType(up, 'takeoff').length, 1);
});

test('touching water is the end, even for a careful pilot with dry tanks', () => {
  const sea = fakeMap({ ground: 0, water: () => true });
  const hover = emptySim(sea);
  airborne(hover, sea, { agl: 40 });
  run(hover, sea, 30, input => { input.lift = -1; });
  assert.equal(hover.heli.alive, true, 'the assist will not land on water');
  const state = emptySim(sea, { fuel: 'game' });
  const heli = airborne(state, sea, { agl: 60, speed: 20 });
  heli.fuelL = 0.1;
  const events = run(state, sea, 30);
  assert.equal(heli.alive, false);
  assert.equal(ofType(events, 'crash')[0].cause, 'ditched');
  assert.equal(ofType(events, 'end')[0].result, 'lost');
});

test('with dry tanks over flat land the helicopter glides down and can be set down alive', () => {
  const state = emptySim(flat, { fuel: 'real' });
  const heli = airborne(state, flat, { agl: 250, speed: 60 });
  heli.fuelL = 0.05;
  run(state, flat, 60, input => { input.sy = heli.agl < 100 && heli.speed > 9 ? -1 : 0; });
  assert.equal(heli.landed, true);
  assert.equal(heli.alive, true);
});

test('fuel burns three times as fast in the game setting, and not at all when off', () => {
  const burnt = {};
  for (const fuel of ['off', 'real', 'game']) {
    const state = emptySim(flat, { fuel });
    airborne(state, flat, { agl: 300, speed: 75 });
    run(state, flat, 60);
    burnt[fuel] = HELI.FUEL_L - state.heli.fuelL;
  }
  assert.equal(burnt.off, 0);
  assert.ok(burnt.real > 12 && burnt.real < 14);
  assert.ok(Math.abs(burnt.game / burnt.real - 3) < 0.01);
  const off = emptySim(flat, { fuel: 'off' });
  assert.equal(rangeLeftM(off), Infinity);
  const game = emptySim(flat, { fuel: 'game' });
  assert.ok(rangeLeftM(game) > 150000 && rangeLeftM(game) < 260000);
});

test("'land' flies to the nearest pad, sets down on it and faces its heading", () => {
  const state = emptySim(flat);
  const base = baseById(state, 'kulbakino');
  const heli = airborne(state, flat, { x: base.x - 1800, z: base.z + 900, agl: 150, yaw: 3, speed: 60 });
  const events = run(state, flat, 110, (input, s, i) => { if (i === 0) input.cmd.push('land'); });
  assert.equal(heli.landed, true);
  assert.equal(heli.baseId, 'kulbakino');
  assert.ok(Math.hypot(heli.x - base.x, heli.z - base.z) < 10);
  assert.ok(Math.abs(heli.yaw - base.headingDeg * Math.PI / 180) < 0.3);
  assert.equal(ofType(events, 'hit').length, 0);
});

test('any stick input takes the helicopter back from the auto-land, and a closed base is not used', () => {
  const state = emptySim(flat);
  const base = baseById(state, 'kulbakino');
  const heli = airborne(state, flat, { x: base.x - 1500, z: base.z, agl: 100, speed: 30 });
  run(state, flat, 1, (input, s, i) => { if (i === 0) input.cmd.push('land'); });
  assert.equal(heli.landing, true);
  run(state, flat, 0.1, input => { input.sx = 1; });
  assert.equal(heli.landing, false);
  base.closedUntil = 1e9;
  run(state, flat, 0.1, (input, s, i) => { if (i === 0) input.cmd.push('land'); });
  assert.equal(heli.landing, false);
  assert.notEqual(nearestBase(state, base.x, base.z, true).id, 'kulbakino');
});

test('a pad rearms, refuels and repairs; a closed one does not', () => {
  const state = emptySim(flat, { fuel: 'game' });
  const heli = state.heli;
  Object.assign(heli, { gun: 0, aam: 0, atgm: 1, rockets: 0, flares: 10, fuelL: 200, hp: 50 });
  const base = baseById(state, heli.baseId);
  base.closedUntil = 20;
  run(state, flat, 15);
  assert.equal(heli.gun, 0);
  const events = run(state, flat, BASE.REARM_S + 12);
  assert.deepEqual([heli.gun, heli.aam, heli.atgm, heli.rockets, heli.flares], [LOAD.GUN_ROUNDS, LOAD.AAM, LOAD.ATGM, LOAD.ROCKETS, LOAD.FLARES]);
  assert.equal(heli.hp, HELI.HP);
  assert.equal(heli.fuelL, HELI.FUEL_L);
  assert.equal(heli.service, 1);
  assert.deepEqual(ofType(events, 'service').map(event => event.done), [false, true]);
});

test('a helicopter shot down falls for a few seconds, ends at the ground, and the sortie is lost', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { agl: 120, speed: 60 });
  heli.hp = 0;
  heli.crashT = 0.001;
  const events = run(state, flat, 12);
  assert.equal(heli.alive, false);
  assert.ok(Math.abs(heli.y - (40 + HELI.GEAR_HEIGHT_M)) < 0.01);
  assert.equal(ofType(events, 'crash').length, 1);
  assert.equal(ofType(events, 'explode').length, 1);
  assert.deepEqual(ofType(events, 'end').map(event => event.result), ['lost']);
  assert.equal(notFinite(state), '');
});

test('at the edge of the map the pilot is warned and turned back, never stopped by a wall', () => {
  const state = emptySim(flat);
  const heli = airborne(state, flat, { x: HALF_W_M - 5000, z: 0, agl: 200, yaw: Math.PI / 2, speed: 85 });
  const events = run(state, flat, 120);
  const turnBack = ofType(events, 'radio').find(event => event.text.includes('operating area'));
  assert.ok(turnBack);
  assert.equal(turnBack.urgent, undefined, 'a hint is not an urgent call');
  assert.ok(Math.abs(heli.x) < HALF_W_M && Math.abs(heli.z) < HALF_H_M);
  assert.ok(Math.sin(heli.yaw) < 0.3, 'heading back west');
  assert.ok(heli.speed > 60);
  assert.equal(notFinite(state), '');
  assert.ok(STEP_S > 0);
});

test('landing is offered on the way in to a base, not on the way out or going past it', () => {
  const base = { x: 0, z: 0 }, at = (z, yaw, speed = 60, x = 0) => ({ x, z, yaw, speed, landed: false });
  assert.ok(comesIn(at(2000, 0), base) && !comesIn(at(2600, 0), base), 'from the south, flying north');
  assert.ok(!comesIn(at(400, Math.PI), base) && !comesIn(at(100, Math.PI), base, true), 'leaving');
  assert.ok(!comesIn(at(0, 0, 60, 1500), base) && comesIn(at(0, 0, 60, 1500), base, true), 'abeam: not offered, but it does not go away in a wide turn');
  assert.ok(comesIn(at(50, Math.PI, 5), base), 'hovering over it');
  assert.ok(!comesIn({ ...at(10, 0, 0), landed: true }, base) && !comesIn(at(100, 0), null));
});
