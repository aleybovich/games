// "Fly there" and "Fly to intercept" on the map (model/autopilot.js): it gets there, meets drones on the way they
// really fly, says when it cannot, and lets go the moment the stick moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flyThere, meetOnRoute } from '../../js/model/autopilot.js';
import { interceptPoint, quiet } from '../../js/model/sim.js';
import { AUTOPILOT, HELI } from '../../js/model/config.js';
import { fakeMap, emptySim, airborne, addEnemy, run, ofType } from './sim-helpers.mjs';

const flat = fakeMap();
/** A drone `north` metres north of a landmark that flies to it, and the player at (dx, dz) from that landmark. */
function raid(north, dx, dz) {
  const state = emptySim(flat), goal = state.assets.find(asset => asset.id === 'mykolaiv-power');
  const heli = airborne(state, flat, { agl: 200 });
  heli.x = goal.x + dx;
  heli.z = goal.z + dz;
  const ent = addEnemy(state, flat, 'geran2', goal.x, goal.z - north, { up: 300, yaw: Math.PI });
  ent.goalAsset = goal.id;
  ent.route = [{ x: goal.x, z: goal.z, alt: 300 }];
  return { state, heli, ent, goal };
}
const whats = events => ofType(events, 'auto').map(event => event.what);

test('it flies to a point behind it and gives the controls back there', () => {
  const state = emptySim(flat), heli = airborne(state, flat, { agl: 60, yaw: 0 });
  heli.speed = 0;
  const x = heli.x + 5000, z = heli.z + 12000;
  flyThere(state, { x, z, name: 'there' });
  const events = run(state, flat, 260);
  assert.deepEqual(whats(events), ['there']);
  assert.equal(heli.auto, null);
  const flown = run(state, flat, 1);
  assert.equal(whats(flown).length, 0);
  assert.ok(heli.alive && heli.speed > 40, 'and flies on until told otherwise');
});

test('a push of the stick takes it back at once; the climb buttons do not', () => {
  const state = emptySim(flat), heli = airborne(state, flat, { agl: 200 });
  flyThere(state, { x: heli.x, z: heli.z - 40000, name: 'far' });
  run(state, flat, 5, input => { input.lift = 1; });
  assert.ok(heli.auto, 'climbing is not steering');
  assert.equal(whats(run(state, flat, 0.1, input => { input.sx = 0.5; })).length, 0, 'a brush of the glass is no push');
  run(state, flat, 0.1);
  const events = run(state, flat, 0.3, input => { input.sx = 0.5; });
  assert.deepEqual(whats(events), ['taken']);
  assert.equal(heli.auto, null);
});

test('it meets a drone on its way, at its height, and marks it', () => {
  const { state, heli, ent } = raid(30000, 9000, 2000);
  ent.route.unshift({ x: ent.x - 9000, z: ent.z + 12000, alt: 300 });         // it goes round a corner first
  flyThere(state, { x: ent.x, z: ent.z, ent: ent.id, name: 'Geran-2' });
  const events = run(state, flat, 420);
  assert.deepEqual(whats(events), ['contact']);
  assert.ok(ent.alive);
});

test('one that is home before the helicopter could be there is said to be, and the point stays on the map', () => {
  const { state, ent, goal } = raid(6000, 90000, 0);
  const meet = interceptPoint(state.heli, ent, state);
  assert.deepEqual([meet.ok, meet.late, meet.x, meet.z], [false, true, goal.x, goal.z]);
  const near = raid(30000, 3000, 0), soon = meetOnRoute(near.state, near.ent, HELI.MAX_SPEED_MS);
  assert.equal(soon.ok, true);
  assert.ok(soon.z < near.goal.z && soon.z > near.ent.z, 'between the drone and its goal');
  assert.ok(Math.hypot(soon.x - near.heli.x, soon.z - near.heli.z) <= HELI.MAX_SPEED_MS * soon.t + 1);
});

test('shot down by somebody else, or off the radar for long, it says so and lets go', () => {
  const { state, heli, ent } = raid(60000, 0, 20000);
  flyThere(state, { x: ent.x, z: ent.z, ent: ent.id, name: 'Geran-2' });
  run(state, flat, 5);
  assert.ok(heli.auto);
  ent.alive = false;
  assert.deepEqual(whats(run(state, flat, 1)), ['gone']);
});

test('told on the pad, it waits for the lift-off', () => {
  const state = emptySim(flat), { heli } = state;
  assert.ok(heli.landed);
  flyThere(state, { x: heli.x, z: heli.z - 20000, name: 'north' });
  run(state, flat, 5);
  assert.ok(heli.landed && heli.auto);
  run(state, flat, 25, input => { input.lift = heli.agl < 20 ? 1 : 0; });
  assert.ok(!heli.landed && heli.speed > 20 && heli.agl > AUTOPILOT.LOWEST_M / 2, `${heli.speed} ${heli.agl}`);
});

test('to a drone far above it climbs from the start, and hands over near its height', () => {
  const { state, heli, ent } = raid(60000, 0, 6000);
  ent.y = 2600;
  ent.route[0].alt = 2600;
  heli.y = 1500;
  flyThere(state, { x: ent.x, z: ent.z, ent: ent.id, name: 'high' });
  let lowest = Infinity;
  const events = run(state, flat, 520, () => { if (heli.auto) lowest = Math.min(lowest, heli.y); });
  assert.deepEqual(whats(events), ['contact']);
  assert.ok(lowest > 1450 && Math.abs(heli.y - ent.y) < 700, `${lowest} ${heli.y} ${ent.y}`);
});

test('a spotter that circles is never out of reach, and a lost helicopter has no autopilot', () => {
  const { state, heli, ent } = raid(6000, 40000, 0);
  ent.kind = 'orlan';
  assert.equal(interceptPoint(heli, ent, state).ok, true);
  flyThere(state, { x: ent.x, z: ent.z, ent: ent.id, name: 'Orlan' });
  heli.crashT = 1;
  run(state, flat, 0.2);
  assert.equal(heli.auto, null);
});

test('time never runs fast with the engines out', () => {
  const state = emptySim(flat), heli = airborne(state, flat, { agl: 200 });
  assert.equal(quiet(state), true);
  heli.engineOut = true;
  assert.equal(quiet(state), false);
});
