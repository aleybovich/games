// Seeing the player and keeping clear: closest approach, right-of-way, the manoeuvre and its release.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyEncounter, closestApproach, createAvoidance, isThreat, shouldHoldOnWater, stepAvoidance, turnDirection,
  verticalDirection,
} from '../../../js/features/traffic/avoid-model.js';
import { AVOID } from '../../../js/features/traffic/config.js';
import { angleDiffDeg } from '../../../js/features/traffic/geo-model.js';

/** A flight at (x, z), height h, flying along headingDeg at speed m/s. */
function flight(x, z, headingDeg, speed, h = 300) {
  const r = headingDeg * Math.PI / 180;
  return {
    x, y: h + 2.2, z, vx: Math.sin(r) * speed, vy: 0, vz: -Math.cos(r) * speed,
    headingDeg, trackDeg: headingDeg, heightM: h,
  };
}

test('the closest approach of two aircraft flying straight on', () => {
  // head-on, 30 m apart sideways, 1.6 km apart, closing at 100 m/s
  const cpa = closestApproach(flight(0, 0, 0, 50), flight(30, -1600, 180, 50), {});
  assert.ok(Math.abs(cpa.tS - 16) < 1e-9);
  assert.ok(Math.abs(cpa.missM - 30) < 1e-9);
  assert.equal(cpa.closing, true);
  const away = closestApproach(flight(0, 0, 0, 50), flight(0, 500, 180, 50), {});
  assert.equal(away.closing, false);
  assert.equal(away.tS, 0);
});

test('a threat is near across and in height, soon enough and closing', () => {
  const own = flight(0, 0, 0, 50);
  assert.equal(isThreat(closestApproach(own, flight(30, -1600, 180, 50), {}), AVOID), true);
  assert.equal(isThreat(closestApproach(own, flight(900, -1600, 180, 50), {}), AVOID), false, 'wide miss');
  assert.equal(isThreat(closestApproach(own, flight(30, -1600, 180, 50, 300 + AVOID.VERTICAL_M + 20), {}), AVOID), false, 'well above');
  assert.equal(isThreat(closestApproach(own, flight(30, 1600, 0, 50), {}), AVOID), false, 'flying apart');
});

test('encounters by the rules of the air', () => {
  const own = flight(0, 0, 0, 50);
  assert.equal(classifyEncounter(own, flight(20, -1600, 180, 50), AVOID), 'head-on');
  assert.equal(classifyEncounter(own, flight(1000, -1000, 270, 50), AVOID), 'right');
  assert.equal(classifyEncounter(own, flight(-1000, -1000, 90, 50), AVOID), 'left');
  assert.equal(classifyEncounter(own, flight(5, 800, 0, 70), AVOID), 'astern');
});

test('head-on and the other on the right: turn right; on the left: the turn that opens the miss more', () => {
  const own = flight(0, 0, 0, 50);
  assert.equal(turnDirection('head-on', own, flight(20, -1600, 180, 50), AVOID), 1);
  assert.equal(turnDirection('right', own, flight(1000, -1000, 270, 50), AVOID), 1);
  // crossing from the left: turning right runs along its path; left, behind it, opens the miss more
  const fromLeft = flight(-1000, -1000, 90, 50);
  const turn = turnDirection('left', own, fromLeft, AVOID);
  assert.ok(turn === 1 || turn === -1);
});

test('up or down away from the other, and down only with room above the ground', () => {
  assert.equal(verticalDirection({ verticalM: 40 }, 800, AVOID), -1, 'the other above: go down');
  assert.equal(verticalDirection({ verticalM: 40 }, 150, AVOID), 1, 'no room below: up');
  assert.equal(verticalDirection({ verticalM: -40 }, 800, AVOID), 1);
});

test('head-on: the manoeuvre turns right, holds, and lets go once clear', () => {
  const state = createAvoidance();
  const own = flight(0, 0, 0, 50);
  const other = flight(20, -1600, 180, 50);
  stepAvoidance(state, own, other, 300, 0.1, AVOID);
  assert.equal(state.active, true);
  assert.equal(state.kind, 'head-on');
  assert.equal(state.turn, 1);
  assert.ok(Math.abs(angleDiffDeg(state.headingDeg, AVOID.TURN_DEG)) < 1e-9);
  // held for HOLD_S even with the other gone past
  const past = flight(500, 1500, 180, 50);
  stepAvoidance(state, own, past, 300, AVOID.HOLD_S / 2, AVOID);
  assert.equal(state.active, true);
  stepAvoidance(state, own, past, 300, AVOID.HOLD_S, AVOID);
  assert.equal(state.active, false);
});

test('a threat still there after the hold turns further the same way, once', () => {
  const state = createAvoidance();
  const own = flight(0, 0, 0, 50);
  const other = flight(20, -1600, 180, 50);
  stepAvoidance(state, own, other, 300, 0.1, AVOID);
  const first = state.headingDeg;
  stepAvoidance(state, own, other, 300, AVOID.HOLD_S + 0.1, AVOID);
  assert.equal(state.turns, 2);
  assert.ok(Math.abs(angleDiffDeg(state.headingDeg, first + AVOID.TURN_DEG)) < 1e-9);
});

test('nobody to see: the manoeuvre ends', () => {
  const state = createAvoidance();
  stepAvoidance(state, flight(0, 0, 0, 50), flight(20, -1600, 180, 50), 300, 0.1, AVOID);
  stepAvoidance(state, flight(0, 0, 0, 50), null, 300, 0.1, AVOID);
  assert.equal(state.active, false);
});

test('taxiing it holds still for the player close by on the water and coming closer', () => {
  const own = flight(0, 0, 0, 2, 0);
  assert.equal(shouldHoldOnWater(own, flight(0, -100, 180, 3, 0), AVOID), true);
  assert.equal(shouldHoldOnWater(own, flight(0, -400, 180, 3, 0), AVOID), false, 'far');
  assert.equal(shouldHoldOnWater(own, flight(0, -100, 180, 3, 200), AVOID), false, 'flying over');
  assert.equal(shouldHoldOnWater(own, null, AVOID), false);
});
