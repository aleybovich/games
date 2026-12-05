// Whales: the breathing cycle, the arc of a roll, flukes, blows, and keeping clear of an aircraft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blowholePosition, createPod, secondsToSurfacing, updatePod, updateWhalePose } from '../../../js/features/wildlife/whale-model.js';
import { HUMPBACK, ORCA, WHALE_AVOID_RADIUS_M } from '../../../js/features/wildlife/config.js';

const STEP_S = 0.05;

function humpback(overrides = {}) {
  return createPod({
    id: 'w', species: 'humpback', x: 0, z: 0, radiusM: 100, count: 1, rolls: 3, diveS: 40,
    fluke: true, clockwise: true, phase: 0, seed: 7, ...overrides,
  });
}

/** Clock time at which the given whale starts its next series of rolls, seen from clockS. */
function nextSurfacing(pod, whale, clockS) {
  let clock = clockS;
  while (secondsToSurfacing(pod, whale, clock) === 0) clock += 1;
  return clock + secondsToSurfacing(pod, whale, clock);
}

test('a whale stays on its circle and heads along it', () => {
  const pod = humpback();
  const whale = pod.whales[0];
  for (let t = 0; t < 120; t += 7) {
    updateWhalePose(pod, whale, t);
    const fromAnchor = Math.hypot(whale.pose.x, whale.pose.z);
    assert.ok(Math.abs(fromAnchor - 100) < 1e-6);
    // heading is along the circle: at right angles to the radius
    const radial = (whale.pose.x * Math.sin(whale.pose.heading) - whale.pose.z * Math.cos(whale.pose.heading)) / fromAnchor;
    assert.ok(Math.abs(radial) < 1e-6);
  }
});

test('a roll comes up head first, shows the back at the top and goes down; then a long dive', () => {
  const pod = humpback();
  const whale = pod.whales[0];
  const start = nextSurfacing(pod, whale, 0.001);
  const at = share => updateWhalePose(pod, whale, start + share * HUMPBACK.rollS);
  const early = { ...at(0.05) };
  const top = { ...at(0.5) };
  const late = { ...at(0.95) };
  assert.ok(early.backY < 0 && late.backY < 0, 'under at both ends');
  assert.ok(Math.abs(top.backY - HUMPBACK.emergeM) < 1e-9, 'the back is out at the top');
  assert.equal(top.surface, 1);
  assert.ok(early.pitch > 0.5 && late.pitch < -0.5, 'nose up coming in, nose down going out');
  assert.ok(Math.abs(top.pitch) < 1e-9);
  const diving = updateWhalePose(pod, whale, start + pod.rolls * HUMPBACK.rollS + 1);
  assert.equal(diving.roll, -1);
  assert.equal(diving.surface, 0);
  assert.ok(diving.backY < -5);
  assert.ok(Math.abs(secondsToSurfacing(pod, whale, start + pod.rolls * HUMPBACK.rollS + 1) - (pod.diveS - 1)) < 1e-6);
});

test('the body travels forward along its arc, and the head is never out at the ends of a roll', () => {
  for (const config of [HUMPBACK, ORCA]) {
    const pod = humpback({ species: config === ORCA ? 'orca' : 'humpback' });
    const whale = pod.whales[0];
    const start = nextSurfacing(pod, whale, 0.001);
    for (const share of [0.01, 0.99]) {
      const pose = updateWhalePose(pod, whale, start + share * config.rollS);
      // the tips of the snout and the tail stock, on the body's axis
      const headY = pose.bodyY + Math.sin(pose.pitch) * config.lengthM / 2;
      const tailY = pose.bodyY - Math.sin(pose.pitch) * config.lengthM / 2;
      assert.ok(headY < 0 && tailY < 0, `${pod.species} fully under at ${share}`);
    }
    const before = { ...updateWhalePose(pod, whale, start + 0.3 * config.rollS) };
    const after = updateWhalePose(pod, whale, start + 0.7 * config.rollS);
    const forward = (after.bodyX - before.bodyX) * Math.sin(after.heading) - (after.bodyZ - before.bodyZ) * Math.cos(after.heading);
    assert.ok(forward > 0, 'moves ahead');
  }
});

test('flukes rise only at the end of the last roll of a whale that shows them; a blow starts each roll', () => {
  const pod = humpback();
  const whale = pod.whales[0];
  const start = nextSurfacing(pod, whale, 0.001);
  assert.equal(updateWhalePose(pod, whale, start + 0.9 * HUMPBACK.rollS).fluke, 0, 'not on the first roll');
  const last = start + (pod.rolls - 1) * HUMPBACK.rollS;
  assert.equal(updateWhalePose(pod, whale, last + 0.2 * HUMPBACK.rollS).fluke, 0);
  assert.ok(updateWhalePose(pod, whale, last + 0.95 * HUMPBACK.rollS).fluke > 0.9);
  const plain = humpback({ fluke: false });
  const plainStart = nextSurfacing(plain, plain.whales[0], 0.001);
  assert.equal(updateWhalePose(plain, plain.whales[0], plainStart + (plain.rolls - 0.05) * HUMPBACK.rollS).fluke, 0);
  assert.ok(updateWhalePose(pod, whale, start + 0.5).blowAgeS < 1, 'a fresh blow');
  const out = blowholePosition(pod, whale, { x: 0, z: 0 });
  const ahead = (out.x - whale.pose.bodyX) * Math.sin(whale.pose.heading) - (out.z - whale.pose.bodyZ) * Math.cos(whale.pose.heading);
  assert.ok(ahead > 0, 'blowholes are ahead of the middle');
});

test('an orca pod surfaces close together, each a little after the other', () => {
  const pod = createPod({
    id: 'o', species: 'orca', x: 0, z: 0, radiusM: 80, count: 4, rolls: 3, diveS: 20, fluke: false, clockwise: false, phase: 0.3, seed: 3,
  });
  assert.equal(pod.whales.length, 4);
  const starts = pod.whales.map(whale => nextSurfacing(pod, whale, 0.001));
  assert.ok(Math.max(...starts) - Math.min(...starts) < 2.5);
  updatePod(pod, starts[0] + 1);
  const positions = pod.whales.map(whale => [whale.pose.x, whale.pose.z]);
  for (let i = 1; i < positions.length; i++) {
    assert.ok(Math.hypot(positions[i][0] - positions[0][0], positions[i][1] - positions[0][1]) < 40, 'together');
  }
});

test('a diving whale stays down while an aircraft sits on the water nearby, and comes up once it has gone', () => {
  const pod = humpback();
  const whale = pod.whales[0];
  const start = nextSurfacing(pod, whale, 0.001);
  let clock = start - 5;
  updateWhalePose(pod, whale, clock);
  const avoid = { x: whale.pose.x, z: whale.pose.z, active: true };
  for (let i = 0; i < 400; i++) {
    clock += STEP_S;
    updateWhalePose(pod, whale, clock, STEP_S, avoid);
    avoid.x = whale.pose.x;
    avoid.z = whale.pose.z;
    assert.equal(whale.pose.surface, 0, 'stays down');
  }
  avoid.x += WHALE_AVOID_RADIUS_M * 3;
  let surfaced = false;
  for (let i = 0; i < 200 && !surfaced; i++) {
    clock += STEP_S;
    surfaced = updateWhalePose(pod, whale, clock, STEP_S, avoid).surface > 0;
  }
  assert.ok(surfaced, 'comes up after the aircraft has moved off');
  const airborne = humpback();
  const flying = { x: 0, z: 0, active: false };
  const up = nextSurfacing(airborne, airborne.whales[0], 0.001);
  assert.ok(updateWhalePose(airborne, airborne.whales[0], up + HUMPBACK.rollS / 2, STEP_S, flying).surface > 0, 'an aircraft in the air does not keep it down');
});
