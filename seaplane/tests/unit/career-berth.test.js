// Work mode W1: arriving at a cabin's berth (js/features/career/berth-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BERTH_DWELL_S, BERTH_MAX_SPEED_MPS, BERTH_RADIUS_M } from '../../js/features/career/config.js';
import {
  berthedCabinId, createBerthWatch, distanceToBerth, isAtBerth, resetBerthWatch, updateBerthWatch,
} from '../../js/features/career/berth-model.js';

const CABIN = { id: '1,-1', berthX: 1500, berthZ: -500 };
const OTHER = { id: '2,0', berthX: 2600, berthZ: 400 };
const FRAME_S = 1 / 60;

function afloat(overrides) {
  return Object.assign({ x: CABIN.berthX, z: CABIN.berthZ, onWater: true, crashed: false, speedMps: 0 }, overrides);
}

/** Runs the watch for `seconds` in frames; returns what each frame gave back that was not null. */
function run(watch, seconds, aircraft, cabin) {
  const arrivals = [];
  for (let t = 0; t < seconds - 1e-9; t += FRAME_S) {
    const arrived = updateBerthWatch(watch, FRAME_S, aircraft, cabin);
    if (arrived) arrivals.push(arrived);
  }
  return arrivals;
}

test('at the berth: afloat, in one piece, close and slow', () => {
  assert.equal(isAtBerth(afloat(), CABIN), true);
  assert.equal(isAtBerth(afloat({ x: CABIN.berthX + BERTH_RADIUS_M - 0.1 }), CABIN), true, 'just inside');
  assert.equal(isAtBerth(afloat({ x: CABIN.berthX + BERTH_RADIUS_M + 0.1 }), CABIN), false, 'just outside');
  assert.equal(isAtBerth(afloat({ speedMps: BERTH_MAX_SPEED_MPS - 0.1 }), CABIN), true, 'a slow taxi');
  assert.equal(isAtBerth(afloat({ speedMps: BERTH_MAX_SPEED_MPS + 0.1 }), CABIN), false, 'too fast');
  assert.equal(isAtBerth(afloat({ onWater: false }), CABIN), false, 'flying over it');
  assert.equal(isAtBerth(afloat({ crashed: true }), CABIN), false, 'a wreck');
  assert.equal(isAtBerth(afloat(), null), false, 'no cabin here');
  assert.equal(distanceToBerth({ x: CABIN.berthX + 3, z: CABIN.berthZ + 4 }, CABIN), 5);
});

test('arriving takes a moment at the berth and happens once per visit', () => {
  const watch = createBerthWatch();
  assert.deepEqual(run(watch, BERTH_DWELL_S - 0.1, afloat(), CABIN), [], 'not yet');
  assert.equal(berthedCabinId(watch), null);
  assert.deepEqual(run(watch, 0.2, afloat(), CABIN), [CABIN], 'now');
  assert.equal(berthedCabinId(watch), CABIN.id);
  assert.deepEqual(run(watch, 5, afloat(), CABIN), [], 'staying is not arriving again');
  assert.deepEqual(run(watch, 0.1, afloat({ speedMps: 5 }), CABIN), [], 'taxiing away ends the visit');
  assert.equal(berthedCabinId(watch), null);
  assert.deepEqual(run(watch, BERTH_DWELL_S + 0.1, afloat(), CABIN), [CABIN], 'coming back is a new visit');
});

test('passing the berth at a taxi does not count; a stop does', () => {
  const watch = createBerthWatch();
  assert.deepEqual(run(watch, 10, afloat({ speedMps: 4 }), CABIN), []);
  assert.deepEqual(run(watch, BERTH_DWELL_S + 0.05, afloat({ speedMps: 1 }), CABIN), [CABIN]);
});

test('moving to another cabin or a reset starts the count again', () => {
  const watch = createBerthWatch();
  run(watch, BERTH_DWELL_S - 0.2, afloat(), CABIN);
  const atOther = afloat({ x: OTHER.berthX, z: OTHER.berthZ });
  assert.deepEqual(run(watch, BERTH_DWELL_S - 0.2, atOther, OTHER), [], 'the other cabin counts from zero');
  resetBerthWatch(watch);
  assert.equal(watch.heldS, 0);
  assert.deepEqual(run(watch, BERTH_DWELL_S + 0.05, atOther, OTHER), [OTHER]);
});
