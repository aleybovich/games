// Where the player left off (js/core/session-model.js): the saved record round-trips, missing, damaged or older
// data is tolerated, a free flight is put back safely, and a reset knows which keys are settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/session-model.js');
const {
  defaultSessionConfig, isSettingsKey, keysToReset, captureFlight, validFlight, readSession,
  sessionRecord, resumeFlightPlan, startOffer,
} = globalThis;

const CFG = defaultSessionConfig();
const SESSION_VERSION = sessionRecord({}).v; // top-level const of a classic script is not on globalThis
const AIR = { x: 1200, y: 420, z: -3400, headingDeg: 372, airspeedMs: 52, onWater: false, throttle: 0.65, flaps: 1, trim: 0.3, fuelKg: 140 };

test('a flight in the air is saved with everything needed to fly on', () => {
  assert.deepEqual(captureFlight(AIR), {
    kind: 'air', y: 420, airspeedMs: 52, throttle: 0.65, flaps: 1, trim: 0.3, engineOn: true, x: 1200, z: -3400, headingDeg: 12, fuelKg: 140,
  });
  assert.equal(captureFlight({ ...AIR, engineOn: false }).engineOn, false, 'the engine switched off by the pilot is kept');
});

test('on the water only the place, the heading and the fuel count', () => {
  assert.deepEqual(captureFlight({ x: 5, z: 6, headingDeg: -90, onWater: true, airspeedMs: 3, fuelKg: null }),
    { kind: 'water', x: 5, z: 6, headingDeg: 270, fuelKg: null });
});

test('values out of range are kept in range; a missing fuel reading is null', () => {
  const f = captureFlight({ ...AIR, throttle: 7, flaps: 9, trim: -4, fuelKg: undefined });
  assert.equal(f.throttle, 1);
  assert.equal(f.flaps, 2);
  assert.equal(f.trim, -1);
  assert.equal(f.fuelKg, null);
});

test('the record round-trips', () => {
  const record = sessionRecord({ task: 'free', camera: 2, mapBig: true, flight: captureFlight(AIR) });
  assert.equal(record.v, SESSION_VERSION);
  const back = readSession(JSON.parse(JSON.stringify(record)), CFG);
  assert.deepEqual(back, { task: 'free', camera: 2, mapBig: true, flight: captureFlight(AIR) });
});

test('missing, damaged or other-version data reads as nothing saved, part by part', () => {
  const empty = { task: null, camera: null, mapBig: false, flight: null };
  for (const raw of [null, undefined, 'text', 42, [], {}, { v: 99, task: 'free' }]) assert.deepEqual(readSession(raw, CFG), empty, JSON.stringify(raw));
  const partly = readSession({ v: SESSION_VERSION, task: 7, camera: 5, mapBig: 'yes', flight: { kind: 'air', x: 1, z: 2, headingDeg: 3 } }, CFG);
  assert.deepEqual(partly, empty, 'each damaged field falls back alone');
  const good = readSession({ v: SESSION_VERSION, task: 'career', camera: 2 }, CFG);
  assert.deepEqual(good, { task: 'career', camera: 2, mapBig: false, flight: null });
});

test('the cabin view is gone: a saved camera 1 comes back as the chase camera, chase and wide as they were', () => {
  assert.deepEqual(CFG.cameraModes, [0, 2]);
  for (const [saved, back] of [[1, 0], [0, 0], [2, 2], [3, null], ['1', null], [null, null]]) {
    assert.equal(readSession({ v: SESSION_VERSION, task: 'free', camera: saved }, CFG).camera, back, `saved ${saved}`);
  }
  const record = sessionRecord({ task: 'free', camera: readSession({ v: SESSION_VERSION, camera: 1 }, CFG).camera });
  assert.deepEqual([record.v, record.camera], [SESSION_VERSION, 0], 'stored again as a valid chase record');
});

test('a saved flight is checked field by field', () => {
  assert.equal(validFlight(null), null);
  assert.equal(validFlight({ kind: 'air', x: 1, y: 2, z: NaN, headingDeg: 0, airspeedMs: 40 }), null);
  assert.equal(validFlight({ kind: 'boat', x: 1, z: 2, headingDeg: 0 }), null);
  assert.equal(validFlight({ kind: 'air', x: 1, y: 2, z: 3, headingDeg: 0 }), null, 'no airspeed');
  const old = validFlight({ kind: 'air', x: 1, y: 300, z: 3, headingDeg: 10, airspeedMs: 45 });
  assert.deepEqual(old, { kind: 'air', y: 300, airspeedMs: 45, throttle: 0, flaps: 0, trim: 0, engineOn: true, x: 1, z: 3, headingDeg: 10, fuelKg: null });
});

test('resuming in the air: level at the saved height and speed, never too low or too slow', () => {
  const plan = resumeFlightPlan(captureFlight(AIR), -30, CFG);
  assert.equal(plan.kind, 'air');
  assert.equal(plan.y, 420);
  assert.equal(plan.airspeedMs, 52);
  assert.ok(Math.abs(plan.headingRad - 12 * Math.PI / 180) < 1e-12);
  assert.equal(plan.flaps, 1);
  assert.equal(plan.fuelKg, 140);
  const low = resumeFlightPlan(captureFlight({ ...AIR, y: 300, airspeedMs: 20 }), 280, CFG);
  assert.equal(low.y, 280 + CFG.minClearanceM, 'above the hill that is there');
  assert.equal(low.airspeedMs, CFG.minAirspeedMs, 'clear of the stall');
  const overSea = resumeFlightPlan(captureFlight({ ...AIR, y: 10 }), -40, CFG);
  assert.equal(overSea.y, CFG.minClearanceM, 'the sea counts as 0');
});

test('resuming on the water: at rest where it was', () => {
  const plan = resumeFlightPlan(captureFlight({ x: 5, z: 6, headingDeg: 90, onWater: true, fuelKg: 80 }), -10, CFG);
  assert.deepEqual(plan, { kind: 'water', x: 5, z: 6, headingRad: Math.PI / 2, fuelKg: 80 });
  assert.equal(resumeFlightPlan(null, 0, CFG), null);
});

test('settings keys: Settings rows, the three original settings and the perf switch', () => {
  for (const key of ['set.wind', 'set.turbo', 'set.textSize', 'ctl', 'q', 'snd', 'res', 'perf']) assert.ok(isSettingsKey(key), key);
  for (const key of ['career', 'flightlog', 'session', 'task', 'map', 'mapr', 'mappos', 'best.rings', 'atmosphere', 'missions', 'settings']) {
    assert.ok(!isSettingsKey(key), key);
  }
});

test('a reset removes every key, or the settings only', () => {
  const keys = ['set.wind', 'q', 'career', 'session', 'flightlog', 'ctl'];
  assert.deepEqual(keysToReset(keys, 'all'), keys);
  assert.deepEqual(keysToReset(keys, 'settings'), ['set.wind', 'q', 'ctl']);
  assert.deepEqual(keysToReset(null, 'all'), []);
});

test('the Start button offers to continue only free flight with a flight saved', () => {
  assert.equal(startOffer('free', captureFlight(AIR)), 'continue');
  assert.equal(startOffer('free', null), 'start');
  assert.equal(startOffer('rings', captureFlight(AIR)), 'start');
});
