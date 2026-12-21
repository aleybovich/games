// A look at a saved career without loading it (ARCHITECTURE 4.18, *A save at a glance*): what the Settings tab's
// export and import show of a save, of this device's or of another's (the devicemove feature, 4.27). Pure. The save
// is read with the same restore functions the game starts with, so the figures are what the game would show.
import { SAVE_VERSION, WORK_VERSION } from './config.js';
import { COMPANY_VERSION } from './company-model.js';
import { FLEET, PLANES, START_PAINT, UPGRADES } from './hangar-config.js';
import { discoveredIds, restoreSites } from './sites-model.js';
import { restoreWork } from './work-model.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function part(value, name) {
  return isPlainObject(value) && isPlainObject(value[name]) ? value[name] : null;
}

function listOf(value, name) {
  return isPlainObject(value) && Array.isArray(value[name]) ? value[name] : [];
}

function distinct(list) {
  return list.filter((item, i) => list.indexOf(item) === i).length;
}

/**
 * The people who fly for Coast Air in a company record: its captains (PLAN 60), or the pilots of the company before
 * them (PLAN 55). The one place that knows both shapes.
 */
export function captainCount(company) {
  return listOf(company, 'captains').concat(listOf(company, 'pilots')).length;
}

/** The fleet by type, in the order of PLANES: [{ name, count }], types not owned left out. */
function fleetTypes(hangar) {
  return Object.keys(PLANES)
    .map(type => ({ name: PLANES[type].name, count: hangar.fleet.filter(aircraft => aircraft.type === type).length }))
    .filter(entry => entry.count > 0);
}

function isLater(saved, version) {
  return isPlainObject(saved) && Number.isFinite(saved.v) && saved.v > version;
}

/** Was any record of the save written by a game with a later save format than this one's? */
function fromLaterGame(raw) {
  const work = part(raw, 'work');
  return isLater(raw, SAVE_VERSION) || isLater(work, WORK_VERSION) || isLater(part(work, 'hangar'), FLEET.VERSION)
    || isLater(part(work, 'company'), COMPANY_VERSION);
}

function counted(count, one, many) {
  return count + ' ' + (count === 1 ? one : many);
}

/**
 * What of the save this game does not know and would drop as it reads it (an aircraft type, an upgrade, a paint, a
 * captain it cannot keep), in words: ['1 aircraft', '2 upgrades']. Only records of this game's own format are
 * compared: an older one is converted, not cut.
 */
function lostItems(raw, work) {
  const lost = [];
  const hangar = part(part(raw, 'work'), 'hangar');
  const company = part(part(raw, 'work'), 'company');
  const add = (count, one, many) => (count > 0 ? lost.push(counted(count, one, many)) : 0);
  if (hangar && hangar.v === FLEET.VERSION) add(listOf(hangar, 'fleet').length - work.hangar.fleet.length, 'aircraft', 'aircraft');
  if (hangar) add(distinct(listOf(hangar, 'upgrades')) - work.hangar.upgrades.length, 'upgrade', 'upgrades');
  if (hangar) add(distinct([START_PAINT].concat(listOf(hangar, 'paints'))) - work.hangar.paints.length, 'paint', 'paints');
  if (company && company.v === COMPANY_VERSION) add(captainCount(company) - captainCount(work.company), 'captain', 'captains');
  return lost;
}

function newestFind(sites) {
  let newest = 0;
  for (const id of discoveredIds(sites)) newest = Math.max(newest, sites.sites[id].discoveredAt);
  return newest;
}

/**
 * The career in a saved record `raw` (the value of store key `career`, or anything: missing and damaged read as a
 * career not begun): { started, money, aircraft, types: [{ name, count }], upgrades, upgradesOf, captains, docks,
 * jobsDone, lastAt (ms since 1970 of the newest dock found, 0 for none), newer (a later game's save: this game
 * would not read it right), lost (what this game would drop, in words) }.
 */
export function saveSummary(raw) {
  const sites = restoreSites(raw);
  const work = restoreWork(sites.work);
  return {
    started: work.started,
    money: work.money,
    aircraft: work.hangar.fleet.length,
    types: fleetTypes(work.hangar),
    upgrades: work.hangar.upgrades.length,
    upgradesOf: UPGRADES.length,
    captains: captainCount(work.company),
    docks: discoveredIds(sites).length,
    jobsDone: work.jobsDone,
    lastAt: newestFind(sites),
    newer: fromLaterGame(raw),
    lost: lostItems(raw, work),
  };
}
