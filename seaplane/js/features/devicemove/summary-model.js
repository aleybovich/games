// A save at a glance, for the export's line and the import's question (ARCHITECTURE 4.27). Pure.
//
// The figures come from the features that own the saved records: each one's service has saveSummary(raw), which reads
// a record with the same restore functions the game starts with. This file puts them together, words them, and says
// when the save of this device is ahead of the one that would replace it.
import { SUMMARY_SERVICES, WORDS } from './config.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NO_VALUE = '–';

function numberOr0(value) {
  return Number.isFinite(value) ? value : 0;
}

/**
 * The summary of the save in `keys` ({ store key: value }). summarize(service, raw) gives that service's
 * saveSummary(raw), or null when the feature is not there (its figures then read as unknown: null).
 * -> { started, money, aircraft, types, upgrades, upgradesOf, captains, docks, jobsDone, hours, flights, lastAt,
 *      newer, lost }
 */
export function saveSummary(keys, summarize) {
  const career = summarize(SUMMARY_SERVICES.career, keys.career);
  const log = summarize(SUMMARY_SERVICES.flightlog, keys.flightlog);
  const finds = summarize(SUMMARY_SERVICES.landmarks, keys.landmarks);
  const parts = [career, log, finds].filter(Boolean);
  const of = (source, field) => (source ? source[field] : null);
  return {
    started: !!of(career, 'started'),
    money: of(career, 'money'),
    aircraft: of(career, 'aircraft'),
    types: of(career, 'types') || [],
    upgrades: of(career, 'upgrades'),
    upgradesOf: of(career, 'upgradesOf'),
    captains: of(career, 'captains'),
    docks: of(career, 'docks'),
    jobsDone: of(career, 'jobsDone'),
    hours: of(log, 'hours'),
    flights: of(log, 'flights'),
    lastAt: parts.reduce((newest, summary) => Math.max(newest, numberOr0(summary.lastAt)), 0),
    newer: parts.some(summary => summary.newer === true),
    lost: of(career, 'lost') || [],
  };
}

/* ---------- words ---------- */

function grouped(whole) {
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** '$12,400'. */
export function moneyText(usd) {
  return usd == null ? NO_VALUE : '$' + grouped(Math.round(usd));
}

function oneDecimal(value) {
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** '12.5 h': hours to one decimal. */
export function hoursText(hours) {
  return hours == null ? NO_VALUE : oneDecimal(hours) + ' h';
}

function countText(count) {
  return count == null ? NO_VALUE : grouped(count);
}

function twoDigits(n) {
  return String(n).padStart(2, '0');
}

/** '21 Dec 2026, 14:05' in the device's own time zone; 'never' for no time. */
export function whenText(ms) {
  if (!(ms > 0)) return WORDS.never;
  const d = new Date(ms);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + twoDigits(d.getHours()) + ':' + twoDigits(d.getMinutes());
}

/** '3 (2 Beaver, 1 Sea Eagle)'; '1 Beaver' for a fleet of one type. */
function aircraftText(summary) {
  if (summary.aircraft == null) return NO_VALUE;
  if (summary.types.length < 2) return summary.aircraft + (summary.types.length ? ' ' + summary.types[0].name : '');
  return summary.aircraft + ' (' + summary.types.map(type => type.count + ' ' + type.name).join(', ') + ')';
}

function upgradesText(summary) {
  return summary.upgrades == null ? NO_VALUE : summary.upgrades + ' of ' + summary.upgradesOf;
}

function plural(count, one, many) {
  return countText(count) + ' ' + (count === 1 ? one : many);
}

/** The export's one line: what is sent. '$12,400 · 3 aircraft · 2 captains · 45 docks found · 12.5 hours flown'. */
export function summaryLine(summary) {
  return [
    moneyText(summary.money),
    plural(summary.aircraft, 'aircraft', 'aircraft'),
    plural(summary.captains, 'captain', 'captains'),
    plural(summary.docks, 'dock found', 'docks found'),
    (summary.hours == null ? NO_VALUE : oneDecimal(summary.hours)) + ' hours flown',
  ].join(' · ');
}

/** The rows of the question's table, a save in each column: [{ label, here, there }] as texts. */
export function summaryRows(here, there) {
  const row = (label, text) => ({ label, here: text(here), there: text(there) });
  return [
    row(WORDS.rowMoney, s => moneyText(s.money)),
    row(WORDS.rowAircraft, aircraftText),
    row(WORDS.rowUpgrades, upgradesText),
    row(WORDS.rowCaptains, s => countText(s.captains)),
    row(WORDS.rowDocks, s => countText(s.docks)),
    row(WORDS.rowJobs, s => countText(s.jobsDone)),
    row(WORDS.rowHours, s => hoursText(s.hours)),
    row(WORDS.rowLast, s => whenText(s.lastAt)),
  ];
}

/* ---------- which save is ahead ---------- */

const PROGRESS_FIELDS = [
  ['money', 'money'], ['aircraft', 'aircraft'], ['upgrades', 'upgrades'], ['captains', 'captains'],
  ['docks', 'docks found'], ['jobsDone', 'jobs done'], ['hours', 'hours flown'],
];
/** Hours flown that differ by less than this are the same (a rounding). */
const HOURS_MARGIN = 0.05;

function isMore(field, here, there) {
  const margin = field === 'hours' ? HOURS_MARGIN : 0;
  return numberOr0(here[field]) > numberOr0(there[field]) + margin;
}

/**
 * Where the save of this device (`here`) is ahead of the one that would replace it (`there`): { more: the figures
 * that are higher here, in words, playedLater: this device was played after the other one, ahead: either }.
 */
export function compareSaves(here, there) {
  const more = PROGRESS_FIELDS.filter(([field]) => isMore(field, here, there)).map(([, words]) => words);
  const playedLater = here.lastAt > 0 && here.lastAt > there.lastAt;
  return { more, playedLater, ahead: more.length > 0 || playedLater };
}

function listText(items) {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** The stronger warning of the question when this device is ahead, or '' when it is not. */
export function aheadWarning(comparison) {
  if (!comparison.ahead) return '';
  const parts = [];
  if (comparison.more.length) parts.push('has more ' + listText(comparison.more));
  if (comparison.playedLater) parts.push('was played more recently');
  return 'Careful: this device ' + parts.join(' and ') + ' than the other device. ' + WORDS.aheadLoss;
}

/** The warning when this game would drop something of the other device's save (summary.lost), or ''. */
export function lostWarning(summary) {
  if (!summary.lost.length) return '';
  return 'The game on this device does not know everything in that save: ' + listText(summary.lost) + ' would be lost. ' + WORDS.updateFirst;
}
