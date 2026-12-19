// The line made fast to a dock while people or freight go between a float and the deck: the core's hold on the
// aircraft (js/api/aircraft.js aircraftMooringSpeed / aircraftMooringTurn, read by js/core/physics.js) and the
// missions' wiring that makes it fast and lets it go (missions/shared/mooring.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOOR_TAKE_UP_S, createMooring } from '../../js/features/missions/shared/mooring.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/aircraft.js');
const DT = 1 / 60;

test('a new aircraft has no line out, and only a whole line counts', () => {
  assert.equal(api.createAircraft().moor, null);
  assert.equal(api.aircraftMooring({ moor: null }), null);
  assert.equal(api.aircraftMooring({ moor: { x: 1, z: NaN, headingDeg: 0 } }), null);
  const line = { x: 1, z: 2, headingDeg: 90 };
  assert.equal(api.aircraftMooring({ moor: line }), line);
});

test('held by the line, a breeze and a swell push the aircraft about but it stays alongside', () => {
  const line = { x: 10, z: -4, headingDeg: 135 };
  const at = { x: 10, z: -4 };
  const vel = { x: 0, z: 0 };
  let farthest = 0;
  for (let t = 0; t < 120; t += DT) {
    // what the water and the air would do to it: a steady breeze, and the swell surging it back and forth
    vel.x += (0.35 + 0.6 * Math.sin(t * 1.3)) * DT;
    vel.z += (-0.2 + 0.5 * Math.cos(t * 0.9)) * DT;
    api.aircraftMooringSpeed(line, at.x, at.z, vel.x, vel.z, DT, vel);
    at.x += vel.x * DT;
    at.z += vel.z * DT;
    farthest = Math.max(farthest, Math.hypot(at.x - line.x, at.z - line.z));
  }
  assert.ok(farthest < 0.25, `within a fender's give of where it was made fast: ${farthest.toFixed(2)} m`);
});

test('held by the line, the aircraft keeps its heading against the wind weathercocking it', () => {
  const line = { x: 0, z: 0, headingDeg: 350 };
  let heading = 350;
  let rate = 0;
  let worst = 0;
  for (let t = 0; t < 60; t += DT) {
    rate += 0.4 * DT; // the wind turning it (rad/s each second)
    rate = api.aircraftMooringTurn(line, heading, rate, DT); // the heading's rate of turn (rad/s, to the right)
    heading = (heading + rate * DT * 180 / Math.PI + 360) % 360;
    const off = Math.abs(((heading - line.headingDeg + 540) % 360) - 180);
    worst = Math.max(worst, off);
  }
  assert.ok(worst < 6, `within a few degrees of its heading: ${worst.toFixed(1)}°`);
});

/** A sim with an aircraft lying at (x, z), as the core keeps it (sim.plane, sim.aircraft). */
function fakeSim(x, z) {
  return { plane: { pos: { x, z }, heading: 200, throttle: 0 }, aircraft: { moor: null } };
}

test('the missions make the line fast where the aircraft lies, take it up a moment, and let it go when done', () => {
  const sim = fakeSim(5, 7);
  const line = createMooring(sim);
  line.set(false, 0);
  assert.equal(sim.aircraft.moor, null, 'not wanted: no line');
  line.set(true, 10);
  assert.ok(line.moored());
  assert.deepEqual({ ...sim.aircraft.moor }, { x: 5, z: 7, headingDeg: 200 });
  // taken up: it comes to rest where it is a moment later
  sim.plane.pos.x = 5.3;
  line.set(true, 10 + MOOR_TAKE_UP_S / 2);
  assert.equal(sim.aircraft.moor.x, 5.3);
  sim.plane.pos.x = 5.6;
  line.set(true, 10 + MOOR_TAKE_UP_S + 0.1);
  assert.equal(sim.aircraft.moor.x, 5.3, 'made fast: it holds there');
  line.set(false, 12);
  assert.equal(sim.aircraft.moor, null, 'done: let go');
  assert.equal(line.moored(), false);
});

test('the pilot opening the throttle lets the line go; back at idle alongside, it is made fast again where it lies', () => {
  const sim = fakeSim(0, 0);
  const line = createMooring(sim);
  line.set(true, 0);
  // the core lets it go when the throttle opens (js/core/physics.js playerMooring)
  sim.plane.throttle = 0.4;
  sim.aircraft.moor = null;
  line.set(true, 3);
  assert.equal(sim.aircraft.moor, null, 'not made fast again while the pilot has the power on');
  sim.plane.throttle = 0;
  sim.plane.pos.x = 1.5;
  line.set(true, 5);
  assert.ok(line.moored(), 'idle again and still wanted: made fast again');
  assert.equal(sim.aircraft.moor.x, 1.5);
});

test('a line made fast by somebody else is not taken over, and release lets go only its own', () => {
  const sim = fakeSim(0, 0);
  const theirs = { x: 9, z: 9, headingDeg: 0 };
  sim.aircraft.moor = theirs;
  const line = createMooring(sim);
  line.set(true, 0);
  assert.equal(sim.aircraft.moor, theirs);
  assert.equal(line.moored(), false);
  line.release();
  assert.equal(sim.aircraft.moor, theirs);
});
