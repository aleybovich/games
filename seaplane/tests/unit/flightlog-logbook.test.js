import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ENTRIES, STORE_VERSION } from '../../js/features/flightlog/config.js';
import {
  createLog, formatDuration, listEntries, recordCustom, recordFlight, recordMission, recordTouchAndGo,
  recordWaterCrash, restoreLog, serializeLog, summarizeTotals,
} from '../../js/features/flightlog/logbook-model.js';

const flight = (overrides) => ({ durationS: 600, distanceM: 12000, maxAltFt: 1500, outcome: 'landed', ...overrides });
const landing = (overrides) => ({
  score: 88, grade: 'B', title: 'Good landing', feedback: 'Firm: 320 ft/min. Hold the nose up and let it settle.',
  sinkFpm: 320, pitchDeg: 4.2, bankDeg: 1, speedKt: 58, bounces: 0, crosswindKt: -3, crashed: false, ...overrides,
});

test('durations read as minutes:seconds, then hours', () => {
  assert.equal(formatDuration(42), '0:42');
  assert.equal(formatDuration(605), '10:05');
  assert.equal(formatDuration(3900), '1 h 05 min');
  assert.equal(formatDuration(-3), '0:00');
});

test('a landed flight adds to every total and carries its landing', () => {
  const log = createLog();
  const entry = recordFlight(log, flight(), landing(), null, 1000);
  assert.equal(entry.type, 'flight');
  assert.equal(entry.title, 'Flight 10:00 · landing B (88)');
  assert.match(entry.detail, /^12\.0 km · max 1500 ft · Firm/);
  assert.equal(entry.time, 1000);
  assert.equal(entry.data.landing.grade, 'B');
  const totals = summarizeTotals(log.totals);
  assert.equal(totals.flights, 1);
  assert.equal(totals.landings, 1);
  assert.equal(totals.averageScore, 88);
  assert.equal(totals.bestGrade, 'B');
  assert.ok(Math.abs(totals.hours - 600 / 3600) < 1e-12);
  assert.equal(totals.distanceKm, 12);
});

test('a crash counts as a crash, not as a landing', () => {
  const log = createLog();
  recordFlight(log, flight({ outcome: 'crashed' }), landing({ crashed: true, score: 0, grade: 'F' }), null, 1);
  recordFlight(log, flight({ outcome: 'crashed' }), null, 'Flew into the terrain.', 2);
  recordWaterCrash(log, 'Ran aground.', 3);
  const totals = summarizeTotals(log.totals);
  assert.equal(totals.crashes, 3);
  assert.equal(totals.landings, 0);
  assert.equal(totals.averageGrade, null);
  assert.equal(totals.bestScore, null);
  assert.equal(listEntries(log)[1].title, 'Flight 10:00 · crashed');
});

test('touch-and-goes, missions and other features\' entries', () => {
  const log = createLog();
  recordTouchAndGo(log, landing({ score: 95, grade: 'A' }), 1);
  recordFlight(log, flight(), landing({ score: 70, grade: 'C' }), null, 2);
  recordMission(log, { id: 'rings', title: 'Ridge run', ok: true, text: 'All rings.' }, 3);
  recordMission(log, { id: 'fire', title: 'Water bomber', ok: false, text: 'Crashed.' }, 4);
  assert.equal(recordCustom(log, { title: 'no type' }, 5), null);
  const cabin = recordCustom(log, { type: 'cabin', title: 'Found Raven Cabin', detail: 'Raven Sound', data: { id: 7 } }, 6);
  assert.deepEqual(cabin, { type: 'cabin', title: 'Found Raven Cabin', detail: 'Raven Sound', time: 6, data: { id: 7 } });
  const totals = summarizeTotals(log.totals);
  assert.equal(totals.landings, 2);
  assert.equal(totals.averageScore, 83);
  assert.equal(totals.bestScore, 95);
  assert.equal(totals.bestGrade, 'A');
  assert.equal(totals.missionsCompleted, 1);
  assert.equal(totals.missionsFailed, 1);
  assert.deepEqual(listEntries(log, 2).map(entry => entry.type), ['cabin', 'mission']);
});

test('the history is capped but the totals stay exact', () => {
  const log = createLog();
  for (let i = 0; i < MAX_ENTRIES + 25; i++) recordFlight(log, flight({ durationS: 60 }), landing(), null, i);
  assert.equal(log.entries.length, MAX_ENTRIES);
  assert.equal(log.totals.flights, MAX_ENTRIES + 25);
  assert.equal(log.totals.landings, MAX_ENTRIES + 25);
  assert.equal(listEntries(log)[0].time, MAX_ENTRIES + 24, 'newest first');
});

test('saved and restored; missing, older or damaged data is tolerated', () => {
  const log = createLog();
  recordFlight(log, flight(), landing(), null, 7);
  const saved = JSON.parse(JSON.stringify(serializeLog(log)));
  assert.equal(saved.v, STORE_VERSION);
  assert.deepEqual(restoreLog(saved), log);
  assert.deepEqual(restoreLog(null), createLog());
  assert.deepEqual(restoreLog('garbage'), createLog());
  const old = restoreLog({ totals: { flights: 3, crashes: 'x' }, entries: [{ type: 'flight', title: 'Old' }, null, 5] });
  assert.equal(old.totals.flights, 3);
  assert.equal(old.totals.crashes, 0);
  assert.equal(old.totals.landings, 0);
  assert.deepEqual(old.entries, [{ type: 'flight', title: 'Old', detail: '', time: 0 }]);
});
