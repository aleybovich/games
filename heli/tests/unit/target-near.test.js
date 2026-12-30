// Fast time ends three miles from a target (model/target-near.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TARGET_NEAR_M, targetComesNear } from '../../js/model/target-near.js';

const drone = (id, x, more = {}) => ({ id, x, z: 0, kind: 'geran2', cls: 'air', side: 'ru', alive: true, seen: true, ...more });
const world = (...ents) => ({ heli: { x: 0, z: 0 }, ents, front: null });

test('three miles from a target it says so, once, and again when it went away and came back', () => {
  const ent = drone(1, 6000), state = world(ent), near = [];
  assert.ok(Math.abs(TARGET_NEAR_M - 3 * 1609.3) < 5);
  assert.equal(targetComesNear(state, near), false);
  ent.x = 4800;
  assert.equal(targetComesNear(state, near), true);
  ent.x = 2000;
  assert.equal(targetComesNear(state, near), false);
  ent.x = 5000;
  assert.equal(targetComesNear(state, near), false, 'not over and over at the edge');
  ent.x = 4800;
  assert.equal(targetComesNear(state, near), false);
  ent.x = 5700;
  targetComesNear(state, near);
  ent.x = 4800;
  assert.equal(targetComesNear(state, near), true);
});
test('a raid that flies together says so once, one from elsewhere again', () => {
  const near = [], state = world(drone(1, 4700), drone(2, 5600), drone(3, -5000));
  assert.equal(targetComesNear(state, near), true);
  state.ents[1].x = 4800;
  assert.equal(targetComesNear(state, near), false);
  state.ents[2].x = -4800;
  assert.equal(targetComesNear(state, near), true);
  state.ents[0].alive = false;
  assert.equal(targetComesNear(state, near), false);
  assert.deepEqual(near.sort(), [2, 3]);
});
test('only what the player knows of: nothing hidden, nothing of ours, but a launch site that is on the map', () => {
  const hidden = drone(1, 3000, { seen: false }), ours = drone(2, 3000, { side: 'ua' });
  assert.equal(targetComesNear(world(hidden, ours), []), false);
  const launcher = drone(3, 3000, { seen: false, kind: 'launcher', cls: 'ground' });
  assert.equal(targetComesNear(world(launcher), []), false);
  assert.equal(targetComesNear({ ...world(launcher), front: {} }, []), true);
  assert.equal(targetComesNear(world({ ...launcher, kind: 'tor', known: true }), []), true);
});
