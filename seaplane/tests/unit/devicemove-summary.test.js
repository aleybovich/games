// Moving the progress to another device (ARCHITECTURE 4.27): a save at a glance. The owners' own summaries (the
// career's save-summary-model.js, the logbook's and the landmarks'), and what the export and the question make of
// them (devicemove/summary-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VERSION, WORK_VERSION } from '../../js/features/career/config.js';
import { COMPANY_VERSION } from '../../js/features/career/company-model.js';
import { FLEET, UPGRADES } from '../../js/features/career/hangar-config.js';
import { captainCount, saveSummary as careerSummary } from '../../js/features/career/save-summary-model.js';
import { WORDS } from '../../js/features/devicemove/config.js';
import {
  aheadWarning, compareSaves, hoursText, lostWarning, moneyText, saveSummary, summaryLine, summaryRows, whenText,
} from '../../js/features/devicemove/summary-model.js';
import { STORE_VERSION as LOG_VERSION } from '../../js/features/flightlog/config.js';
import { savedLogSummary, trimSavedLog } from '../../js/features/flightlog/logbook-model.js';
import { SAVE_VERSION as FINDS_VERSION } from '../../js/features/landmarks/config.js';
import { savedFindsSummary } from '../../js/features/landmarks/discovery-model.js';
import { HEAVY_START_MS, heavySave, lightSave } from './helpers/heavy-save.js';

const OWNERS = { career: careerSummary, flightlog: savedLogSummary, landmarks: savedFindsSummary };
const summarize = (service, raw) => OWNERS[service](raw);
const copy = value => JSON.parse(JSON.stringify(value));

/* ---------- the career's own summary ---------- */

test('the career of a save: money, fleet by type, upgrades, docks found, jobs done, the newest find', () => {
  const save = heavySave().career;
  delete save.work.company; // the fleet as saved (a company of the old kind may add to it)
  const summary = careerSummary(save);
  assert.equal(summary.started, true);
  assert.equal(summary.money, 48350);
  assert.equal(summary.aircraft, 4);
  assert.deepEqual(summary.types, [{ name: 'Beaver', count: 2 }, { name: 'Sea Eagle', count: 2 }]);
  assert.deepEqual([summary.upgrades, summary.upgradesOf], [UPGRADES.length, UPGRADES.length]);
  assert.equal(summary.docks, 150);
  assert.equal(summary.jobsDone, 96);
  assert.equal(summary.captains, 0);
  assert.equal(summary.lastAt, Math.max(...Object.values(save.sites).map(site => site.discoveredAt)));
  assert.equal(summary.newer, false);
  assert.deepEqual(summary.lost, []);
});

test('nothing saved, or damaged: a career not begun, and nothing thrown', () => {
  for (const raw of [null, undefined, 'text', 7, [], {}, { sites: 4, work: 'x' }, { v: 1, work: { hangar: { v: 2, fleet: 'no' }, company: [] } }]) {
    const summary = careerSummary(raw);
    assert.equal(summary.started, false, JSON.stringify(raw));
    assert.deepEqual([summary.money, summary.aircraft, summary.captains, summary.docks, summary.jobsDone, summary.lastAt], [0, 1, 0, 0, 0, 0]);
    assert.deepEqual(summary.types, [{ name: 'Beaver', count: 1 }]);
    assert.equal(summary.newer, false);
    assert.deepEqual(summary.lost, []);
  }
});

test('the people who fly for Coast Air are counted whatever the company record calls them', () => {
  assert.equal(captainCount({ v: 2, captains: [{ id: 'c1' }, { id: 'c2' }] }), 2, 'captains');
  assert.equal(captainCount({ v: 1, pilots: [{ id: 'p1' }] }), 1, 'the pilots of the company before them');
  assert.equal(captainCount({ v: 2, captains: [] }), 0);
  for (const none of [null, undefined, {}, { captains: 'x' }, 'text']) assert.equal(captainCount(none), 0);
  // the heavy save has two people flying, in the shape of this game's company (tests/unit/helpers/heavy-save.js)
  assert.equal(careerSummary(heavySave().career).captains, 2);
});

test('a save written by a later game is told: any of its records with a later version', () => {
  const later = [
    save => { save.v = SAVE_VERSION + 1; },
    save => { save.work.v = WORK_VERSION + 1; },
    save => { save.work.hangar.v = FLEET.VERSION + 1; },
    save => { save.work.company = { v: COMPANY_VERSION + 1 }; },
  ];
  for (const change of later) {
    const save = heavySave().career;
    change(save);
    assert.equal(careerSummary(save).newer, true, change.toString());
  }
  const older = heavySave().career;
  older.work.v = 1;
  delete older.work.hangar.v;
  assert.equal(careerSummary(older).newer, false, 'an older save is welcome');
});

test('what this game would drop of a save is named: an unknown aircraft type, upgrade or paint', () => {
  const save = heavySave().career;
  delete save.work.company;
  save.work.hangar.fleet.push({ id: 'a5', type: 'flyingboat', registration: 'C-GFLX' });
  save.work.hangar.upgrades.push('autopilot', 'skis');
  save.work.hangar.paints.push('chrome');
  const summary = careerSummary(save);
  assert.deepEqual(summary.lost, ['1 aircraft', '2 upgrades', '1 paint']);
  assert.equal(summary.aircraft, 4, 'the figures are what this game would keep');
  assert.equal(summary.newer, false, 'no version says so: it is named, not refused');
  // a save from before the fleet lists types: it is converted, nothing of it is "lost"
  const old = { v: 1, work: { started: true, money: 5, hangar: { plane: 'otter', planes: ['beaver', 'otter'], upgrades: ['pod', 'pod'], paints: ['classic', 'sun'] } } };
  assert.deepEqual(careerSummary(old).lost, []);
  assert.equal(careerSummary(old).aircraft, 2);
});

/* ---------- the logbook's and the landmarks' ---------- */

test('the logbook of a save: flights, hours, the newest entry; its newest entries alone, the totals exact', () => {
  const saved = heavySave().flightlog;
  const summary = savedLogSummary(saved);
  assert.equal(summary.entries, 200);
  assert.equal(summary.flights, saved.totals.flights);
  assert.ok(Math.abs(summary.hours - saved.totals.flightSeconds / 3600) < 1e-9 && summary.hours > 55);
  assert.equal(summary.lastAt, saved.entries[199].time);
  assert.equal(summary.newer, false);
  assert.equal(savedLogSummary(Object.assign({}, saved, { v: LOG_VERSION + 1 })).newer, true);
  for (const raw of [null, 'x', [], {}, { totals: 3, entries: 'no' }]) {
    assert.deepEqual(savedLogSummary(raw), { flights: 0, hours: 0, entries: 0, lastAt: 0, newer: false });
  }
  const trimmed = trimSavedLog(saved, 50);
  assert.deepEqual(trimmed.entries, saved.entries.slice(150));
  assert.deepEqual(trimmed.totals, saved.totals);
  assert.equal(trimmed.v, saved.v);
  assert.equal(saved.entries.length, 200, 'the save itself is not changed');
  assert.equal(savedLogSummary(trimmed).hours, summary.hours, 'the hours do not depend on the entries');
  assert.deepEqual(trimSavedLog(saved, 0).entries, []);
  assert.equal(trimSavedLog(saved, 500).entries.length, 200);
  for (const raw of [null, 'x', { entries: 'no' }]) assert.equal(trimSavedLog(raw, 5), raw, 'what is no logbook is left alone');
});

test('the landmarks of a save: found, settlements sighted, the newest find', () => {
  const saved = heavySave().landmarks;
  const summary = savedFindsSummary(saved);
  assert.deepEqual([summary.found, summary.sighted], [80, 40]);
  assert.equal(summary.lastAt, Math.max(...Object.values(saved.found).map(find => find.at)));
  assert.equal(savedFindsSummary(Object.assign({}, saved, { v: FINDS_VERSION + 1 })).newer, true);
  for (const raw of [null, 'x', {}, { found: [] }]) assert.deepEqual(savedFindsSummary(raw), { found: 0, sighted: 0, lastAt: 0, newer: false });
});

/* ---------- together ---------- */

test('a save at a glance takes each figure from the feature that owns it', () => {
  const keys = heavySave();
  const summary = saveSummary(keys, summarize);
  assert.equal(summary.money, 48350);
  assert.equal(summary.docks, 150);
  assert.equal(summary.jobsDone, 96);
  assert.equal(summary.captains, 2);
  assert.equal(summary.flights, keys.flightlog.totals.flights);
  assert.ok(summary.hours > 55);
  assert.equal(summary.lastAt, keys.flightlog.entries[199].time, 'the newest of the docks, the logbook and the landmarks');
  assert.equal(summary.newer, false);
  const laterLog = Object.assign({}, keys, { flightlog: Object.assign({}, keys.flightlog, { v: 9 }) });
  assert.equal(saveSummary(laterLog, summarize).newer, true, 'a later record of any owner');
  const nothing = saveSummary({}, summarize);
  assert.deepEqual([nothing.started, nothing.money, nothing.aircraft, nothing.hours, nothing.lastAt], [false, 0, 1, 0, 0]);
});

test('a feature that is not there leaves its figures unknown, not wrong', () => {
  const summary = saveSummary(heavySave(), (service, raw) => (service === 'career' ? null : OWNERS[service](raw)));
  assert.deepEqual([summary.money, summary.aircraft, summary.captains, summary.docks], [null, null, null, null]);
  assert.ok(summary.hours > 55);
  const rows = summaryRows(summary, summary);
  assert.equal(rows[0].here, '–');
  assert.match(summaryLine(summary), /^– · – aircraft/);
});

test('the words: money, hours, a time, the export\'s line', () => {
  assert.equal(moneyText(48350), '$48,350');
  assert.equal(moneyText(1234567.4), '$1,234,567');
  assert.equal(moneyText(0), '$0');
  assert.equal(hoursText(12.449), '12.4 h');
  assert.equal(hoursText(0), '0.0 h');
  assert.equal(whenText(0), WORDS.never);
  const local = new Date(2026, 11, 3, 9, 5).getTime();
  assert.equal(whenText(local), '3 Dec 2026, 09:05');
  const line = summaryLine(saveSummary(heavySave(), summarize));
  assert.match(line, /^\$48,350 · \d aircraft · 2 captains · 150 docks found · \d+\.\d hours flown$/);
  const one = summaryLine({ money: 300, aircraft: 1, captains: 1, docks: 1, hours: 0.04 });
  assert.equal(one, '$300 · 1 aircraft · 1 captain · 1 dock found · 0.0 hours flown');
});

test('the question\'s table: a row per figure, this device and the other side by side', () => {
  const here = saveSummary(lightSave(), summarize);
  const there = saveSummary(heavySave(), summarize);
  const rows = summaryRows(here, there);
  assert.deepEqual(rows.map(row => row.label), ['Money', 'Aircraft', 'Upgrades', 'Captains', 'Docks found', 'Jobs done', 'Hours flown', 'Last played']);
  assert.deepEqual(rows[0], { label: 'Money', here: '$470', there: '$48,350' });
  assert.equal(rows[1].here, '1 Beaver');
  assert.match(rows[1].there, /^\d \(\d Beaver, 2 Sea Eagle\)$/);
  assert.deepEqual([rows[2].here, rows[2].there], ['0 of ' + UPGRADES.length, UPGRADES.length + ' of ' + UPGRADES.length]);
  assert.deepEqual([rows[4].here, rows[4].there], ['1', '150']);
  assert.deepEqual([rows[5].here, rows[5].there], ['1', '96']);
  assert.equal(rows[7].there, whenText(there.lastAt));
  assert.equal(summaryRows(saveSummary({}, summarize), there)[7].here, WORDS.never);
});

test('this device ahead of the save that would replace it: more of something, or played later', () => {
  const light = saveSummary(lightSave(), summarize);
  const heavy = saveSummary(heavySave(), summarize);
  assert.deepEqual(compareSaves(light, heavy), { more: [], playedLater: false, ahead: false });
  assert.equal(aheadWarning(compareSaves(light, heavy)), '');
  const ahead = compareSaves(heavy, light);
  assert.deepEqual(ahead.more, ['money', 'aircraft', 'upgrades', 'captains', 'docks found', 'jobs done', 'hours flown']);
  assert.equal(ahead.playedLater, true);
  assert.equal(aheadWarning(ahead), 'Careful: this device has more money, aircraft, upgrades, captains, docks found, jobs done and hours flown '
    + 'and was played more recently than the other device. ' + WORDS.aheadLoss);
  // the same save on both: nothing is ahead
  assert.equal(compareSaves(heavy, copy(heavy)).ahead, false);
  // only played later
  const later = Object.assign({}, light, { lastAt: HEAVY_START_MS + 40 * 86400000 });
  assert.deepEqual(compareSaves(later, Object.assign({}, later, { lastAt: HEAVY_START_MS })), { more: [], playedLater: true, ahead: true });
  assert.equal(aheadWarning({ more: [], playedLater: true, ahead: true }), 'Careful: this device was played more recently than the other device. ' + WORDS.aheadLoss);
  assert.equal(aheadWarning({ more: ['money'], playedLater: false, ahead: true }), 'Careful: this device has more money than the other device. ' + WORDS.aheadLoss);
  // a device never played is ahead of nothing, whatever the times
  assert.equal(compareSaves(saveSummary({}, summarize), light).ahead, false);
  // hours that differ by a rounding are the same
  assert.equal(compareSaves(Object.assign({}, light, { hours: light.hours + 0.01 }), light).ahead, false);
});

test('what this game would drop is said in the question', () => {
  assert.equal(lostWarning({ lost: [] }), '');
  assert.equal(lostWarning({ lost: ['1 aircraft', '2 upgrades'] }),
    'The game on this device does not know everything in that save: 1 aircraft and 2 upgrades would be lost. ' + WORDS.updateFirst);
});
