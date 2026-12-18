// The traffic pilot as a whole: the plan, the player in the way and the ground, in that order of say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrafficPilot, stepTrafficPilot } from '../../../js/features/traffic/pilot-model.js';
import { createFlight } from '../../../js/features/traffic/flight-model.js';
import * as CFG from '../../../js/features/traffic/config.js';
import { angleDiffDeg } from '../../../js/features/traffic/geo-model.js';

const sea = () => -30;
const plan = { kind: 'pass', place: {}, route: [{ x: 0, z: 9000 }, { x: 0, z: 15000 }], cruiseHeightM: 300 };

/** Flying south at 300 m, 48 m/s. */
function southbound() {
  return Object.assign(createFlight(), {
    x: 0, y: 302.2, z: 0, vx: 0, vy: 0, vz: 48, heightM: 300, headingDeg: 180, trackDeg: 180,
    kt: 95, iasMs: 48.9, gsMs: 48, onWater: false, throttle: 0.6,
  });
}

/** The player head-on: 1.5 km south, flying north at the same height. */
const player = { x: 20, y: 302.2, z: 1500, vx: 0, vy: 0, vz: -47, headingDeg: 0, trackDeg: 0, heightM: 300 };

test('nobody about: it flies the plan', () => {
  const tp = createTrafficPilot(plan);
  stepTrafficPilot(tp, southbound(), null, sea, 0.1, CFG);
  assert.equal(tp.avoid.active, false);
  assert.ok(Math.abs(angleDiffDeg(tp.targets.headingDeg, 180)) < 1e-6);
  assert.equal(tp.targets.vertical, 'path');
});

test('the player head-on: the turn away to the right overrides the plan', () => {
  const tp = createTrafficPilot(plan);
  stepTrafficPilot(tp, southbound(), player, sea, 0.1, CFG);
  assert.equal(tp.avoid.active, true);
  assert.equal(tp.avoid.kind, 'head-on');
  assert.ok(Math.abs(angleDiffDeg(tp.targets.headingDeg, 180 + CFG.AVOID.TURN_DEG)) < 1e-6);
  assert.equal(tp.targets.bankMaxDeg, CFG.AVOID.BANK_DEG);
});

test('the ground ahead above the cruise height: it climbs over it at full power', () => {
  const ridge = (x, z) => (z > 600 && z < 900 ? 420 : -30);
  const tp = createTrafficPilot(plan);
  stepTrafficPilot(tp, southbound(), null, ridge, 0.1, CFG);
  assert.ok(tp.floorM >= 420 + CFG.TERRAIN.CLEARANCE_M);
  assert.equal(tp.targets.vertical, 'climb');
  assert.equal(tp.controls.throttle > 0.6, true);
});
