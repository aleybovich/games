// The traffic as a whole: what is due, and when an aircraft is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aircraftNear, createFleet, goneReason, removeAircraft, retrySoon, scheduleNext, spawnDue, startFleet, stopFleet,
} from '../../../js/features/traffic/fleet-model.js';
import * as CFG from '../../../js/features/traffic/config.js';
import { createTrafficPilot } from '../../../js/features/traffic/pilot-model.js';

const rare = CFG.DENSITY.rare;
const passPlan = { kind: 'pass', place: { x: 0, y: 302, z: 0, headingDeg: 0, onWater: false }, route: [{ x: 0, z: -9000 }], cruiseHeightM: 300 };

test('nothing is due before a flight starts or after it stops', () => {
  const fleet = createFleet();
  assert.equal(spawnDue(fleet, 1000, rare), false);
  startFleet(fleet, rare, () => 0.5);
  assert.ok(fleet.dueInS >= rare.firstAfterS[0] && fleet.dueInS <= rare.firstAfterS[1]);
  stopFleet(fleet);
  assert.equal(spawnDue(fleet, 1000, rare), false);
  startFleet(fleet, null, () => 0.5);
  assert.equal(spawnDue(fleet, 1000, rare), false, 'the setting Off');
});

test('the countdown, the limit on aircraft alive, the next wait and a retry', () => {
  const fleet = createFleet();
  startFleet(fleet, rare, () => 0);
  assert.equal(spawnDue(fleet, rare.firstAfterS[0] - 1, rare), false);
  assert.equal(spawnDue(fleet, 2, rare), true);
  fleet.list.push({ id: 1 });
  assert.equal(spawnDue(fleet, 1, rare), false, 'one alive is the most when rare');
  scheduleNext(fleet, rare, () => 0.5);
  assert.ok(fleet.dueInS >= rare.minGapS);
  retrySoon(fleet, 20);
  assert.equal(fleet.dueInS, 20);
  removeAircraft(fleet, fleet.list[0]);
  assert.equal(fleet.list.length, 0);
});

test('gone: far away, at the end of its route out of sight, a wreck after a while, moored with the player away', () => {
  const a = { tp: createTrafficPilot(passPlan), crashed: false, crashedS: 0, distanceM: 3000 };
  assert.equal(goneReason(a, CFG), null);
  a.distanceM = CFG.RANGE.despawnM + 1;
  assert.equal(goneReason(a, CFG), 'far');
  a.distanceM = 3000;
  a.tp.pilot.done = true;
  assert.equal(goneReason(a, CFG), 'route');
  a.distanceM = 1000;
  assert.equal(goneReason(a, CFG), null, 'done but in sight');
  a.tp.pilot.done = false;
  a.crashed = true;
  a.crashedS = CFG.WRECK.NEAR_S + 1;
  assert.equal(goneReason(a, CFG), 'wreck');
  const arrival = Object.assign({}, passPlan, { kind: 'arrive', runway: { x: 0, z: 0, headingDeg: 0 }, taxi: [{ x: 0, z: 0 }] });
  const moored = { tp: createTrafficPilot(arrival), crashed: false, crashedS: 0, distanceM: CFG.PLACES.LEAVE_M + 1 };
  moored.tp.pilot.phase = 'moored';
  moored.tp.pilot.mooredS = CFG.PLACES.MOORED_MIN_S + 1;
  assert.equal(goneReason(moored, CFG), 'moored');
});

test('the aircraft near a point', () => {
  const fleet = createFleet();
  fleet.list.push({ id: 1, x: 0, z: 0 }, { id: 2, x: 1000, z: 0 });
  assert.deepEqual(aircraftNear(fleet, 100, 0, 600).map(a => a.id), [1]);
});

test('an aircraft kept by the company: not counted against the density, gone only far away or as a wreck', () => {
  const fleet = createFleet();
  startFleet(fleet, rare, () => 0);
  fleet.list.push({ id: 1, keep: true });
  assert.equal(spawnDue(fleet, rare.firstAfterS[0] + 1, rare), true, 'the company aircraft leaves room for the traffic');
  const arrival = Object.assign({}, passPlan, { kind: 'arrive', runway: { x: 0, z: 0, headingDeg: 0 }, taxi: [{ x: 0, z: 0 }] });
  const kept = { tp: createTrafficPilot(arrival), crashed: false, crashedS: 0, distanceM: CFG.PLACES.LEAVE_M + 1, keep: true };
  kept.tp.pilot.phase = 'moored';
  kept.tp.pilot.mooredS = CFG.PLACES.MOORED_MIN_S + 1;
  assert.equal(goneReason(kept, CFG), null, 'moored off a dock it stays');
  kept.tp.pilot.done = true;
  kept.distanceM = 3000;
  assert.equal(goneReason(kept, CFG), null, 'at the end of a route it stays');
  kept.distanceM = CFG.RANGE.despawnM + 1;
  assert.equal(goneReason(kept, CFG), 'far');
  kept.distanceM = 1000;
  kept.crashed = true;
  kept.crashedS = CFG.WRECK.NEAR_S + 1;
  assert.equal(goneReason(kept, CFG), 'wreck');
});
