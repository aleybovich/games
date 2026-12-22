// What the game remembers of the screen between visits (js/core/session-model.js): the camera view and the map
// panel's size round-trip, missing, damaged or older data is tolerated, and a reset knows which keys are settings.
// The flight itself is the work game's journey (tests/unit/career-work.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/session-model.js');
const { defaultSessionConfig, isSettingsKey, keysToReset, readSession, sessionRecord } = globalThis;

const CFG = defaultSessionConfig();
const SESSION_VERSION = sessionRecord({}).v; // top-level const of a classic script is not on globalThis

test('the record round-trips', () => {
  const record = sessionRecord({ camera: 2, mapBig: true });
  assert.deepEqual(record, { v: SESSION_VERSION, camera: 2, mapBig: true });
  assert.deepEqual(readSession(JSON.parse(JSON.stringify(record)), CFG), { camera: 2, mapBig: true });
  assert.deepEqual(sessionRecord({}), { v: SESSION_VERSION, camera: null, mapBig: false });
});

test('missing, damaged or other-version data reads as nothing saved, part by part', () => {
  const empty = { camera: null, mapBig: false };
  for (const raw of [null, undefined, 'text', 42, [], {}, { v: 99, camera: 2 }]) assert.deepEqual(readSession(raw, CFG), empty, JSON.stringify(raw));
  assert.deepEqual(readSession({ v: SESSION_VERSION, camera: 5, mapBig: 'yes' }, CFG), empty, 'each damaged field falls back alone');
  assert.deepEqual(readSession({ v: SESSION_VERSION, camera: 2 }, CFG), { camera: 2, mapBig: false });
});

test('a record of an older version: its task and its free flight are ignored', () => {
  const old = { v: SESSION_VERSION, task: 'free', camera: 2, mapBig: true, flight: { kind: 'air', x: 1, y: 300, z: 3, headingDeg: 10, airspeedMs: 45 } };
  assert.deepEqual(readSession(old, CFG), { camera: 2, mapBig: true });
});

test('the cabin view is gone: a saved camera 1 comes back as the chase camera, chase and wide as they were', () => {
  assert.deepEqual(CFG.cameraModes, [0, 2]);
  for (const [saved, back] of [[1, 0], [0, 0], [2, 2], [3, null], ['1', null], [null, null]]) {
    assert.equal(readSession({ v: SESSION_VERSION, camera: saved }, CFG).camera, back, `saved ${saved}`);
  }
  const record = sessionRecord({ camera: readSession({ v: SESSION_VERSION, camera: 1 }, CFG).camera });
  assert.deepEqual([record.v, record.camera], [SESSION_VERSION, 0], 'stored again as a valid chase record');
});

test('settings keys: Settings rows, the three original settings and the perf switch', () => {
  for (const key of ['set.wind', 'set.turbo', 'set.textSize', 'ctl', 'q', 'snd', 'res', 'perf']) assert.ok(isSettingsKey(key), key);
  for (const key of ['career', 'flightlog', 'session', 'task', 'map', 'mapr', 'mappos', 'mapsize', 'best.rings', 'atmosphere', 'missions', 'settings']) {
    assert.ok(!isSettingsKey(key), key);
  }
});

test('a reset removes every key, or the settings only', () => {
  const keys = ['set.wind', 'q', 'career', 'session', 'flightlog', 'ctl'];
  assert.deepEqual(keysToReset(keys, 'all'), keys);
  assert.deepEqual(keysToReset(keys, 'settings'), ['set.wind', 'q', 'ctl']);
  assert.deepEqual(keysToReset(null, 'all'), []);
});
