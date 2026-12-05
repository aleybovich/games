// What the Work tab shows, as plain data: the board for board-view.js, the hangar for hangar-view.js. Pure.
import { TOW_USD } from './config.js';
import { money } from './format-model.js';
import { goalText, nextGoal } from './goal-model.js';
import { PLANES, UPGRADES } from './hangar-config.js';
import { buyBlock, capacityOf, flyBlock } from './hangar-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { bearingText } from './objective-model.js';
import { compassPoint } from './query-model.js';

/** Within this of a dock's berth a saved pose on the water reads "At <dock>". */
const AT_DOCK_M = 40;
const WORK_TITLE = 'Work';
const INTRO = 'Pick a job from a dock’s board, fly it there, taxi up to the berth and UNLOAD to get paid. '
  + 'Money buys upgrades and a bigger aircraft. Your journey is saved as you go.';
const AWAY_TEXT = 'No board here. Land at a dock and taxi up to its berth for work.';
const EMPTY_TEXT = 'No work posted here.';
const LOADING_TEXT = 'Reading the board…';
const ONE_SLOT_TEXT = 'One job at a time: deliver yours first.';
const TAG_SPECIAL = 'Special';
const TAG_NEW = 'New place';

/** The Start button of the Work tab: null (hidden) while working, else "Start work" or "Continue work". */
export function startLabel(started, working) {
  if (working) return null;
  return started ? 'Continue work' : 'Start work';
}

/** "At Heron Arm", "Flying, 3.2 km NW of Home dock": where a saved journey stands. where: a pose or null (home). */
export function whereText(where, dock) {
  if (!dock) return '';
  if (!where) return 'At ' + dock.name;
  const away = Math.hypot(where.x - dock.x, where.z - dock.z);
  if (where.kind === 'water' && away < AT_DOCK_M) return 'At ' + dock.name;
  const how = where.kind === 'air' ? 'Flying' : 'On the water';
  return how + ', ' + bearingText(dock.x, dock.z, where) + ' of ' + dock.name;
}

function tagsOf(job) {
  const tags = [];
  if (job.special) tags.push(TAG_SPECIAL);
  if (job.newPlace) tags.push(TAG_NEW);
  return tags;
}

/** A board card says where, what and the pay: { id, kind, title, detail, pay, tags, special, canAccept }. */
export function cardOf(job, canAccept) {
  const way = compassPoint(job.origin.x, job.origin.z, job.dest.x, job.dest.z);
  return {
    id: job.id,
    kind: job.kind,
    title: job.dest.name,
    detail: job.distanceKm.toFixed(1) + ' km ' + way + ' · ' + cargoText(job),
    pay: money(job.pay),
    tags: tagsOf(job),
    special: job.special === true,
    canAccept,
  };
}

function jobCard(job, working) {
  return {
    title: jobTitle(job),
    detail: cargoText(job) + ' · ' + job.distanceKm.toFixed(1) + ' km from ' + job.origin.name,
    pay: money(job.pay),
    canDrop: working,
  };
}

/** The status line under the heading, or null. */
function statusOf(facts) {
  if (!facts.started) return INTRO;
  if (!facts.working) return whereText(facts.where, facts.nearestDock);
  if (!facts.dock) {
    const near = facts.nearestDock;
    return near ? AWAY_TEXT + ' Nearest: ' + near.name + ', ' + bearingText(facts.x, facts.z, near) + '.' : AWAY_TEXT;
  }
  return null;
}

/** The board part: cards and a note (loading, empty, one slot). */
function boardPart(facts) {
  const out = { cards: [], note: null };
  if (!facts.working || !facts.dock) return out;
  if (!facts.board) {
    out.note = LOADING_TEXT;
    return out;
  }
  const canAccept = !facts.job;
  out.cards = facts.board.map(job => cardOf(job, canAccept));
  if (!out.cards.length) out.note = EMPTY_TEXT;
  else if (!canAccept) out.note = ONE_SLOT_TEXT;
  return out;
}

/** Away from every berth while working: a tow back to the last dock, for a pilot who is stuck. */
function towOf(facts) {
  if (!facts.working || facts.dock || !facts.lastDock) return null;
  return { label: 'Tow to ' + facts.lastDock.name + ' · ' + money(TOW_USD) };
}

/** "Last job: Supplies · Heron Arm, paid $338 · 12 done · 3 in a row". */
function lastSlipText(facts) {
  const slip = facts.lastSlip;
  if (!slip) return null;
  const streak = facts.streak > 1 ? ' · ' + facts.streak + ' in a row' : '';
  return 'Last job: ' + slip.title + ', paid ' + money(slip.totalUsd) + ' · ' + facts.jobsDone + ' done' + streak;
}

/**
 * facts: { started, working, x, z (the aircraft), dock (the berth it sits at, or null), job, board
 * (jobs, or null while loading), moneyUsd, jobsDone, streak, where (saved pose), nearestDock, lastDock,
 * lastSlip, hangar }. -> { title, meta, goal, status, job, cards, note, tow, lastSlip }.
 * goal: the one line that says what to save for next, once the journey has begun.
 */
export function paneModel(facts) {
  const board = boardPart(facts);
  return {
    title: facts.working && facts.dock ? facts.dock.name : WORK_TITLE,
    meta: facts.started ? money(facts.moneyUsd) : '',
    goal: facts.started && facts.hangar ? goalText(nextGoal(facts.hangar, facts.moneyUsd)) : null,
    status: statusOf(facts),
    job: facts.job ? jobCard(facts.job, facts.working) : null,
    cards: board.cards,
    note: board.note,
    tow: towOf(facts),
    lastSlip: lastSlipText(facts),
  };
}

/* ---- the hangar ---- */

const HANGAR_AWAY_TEXT = 'Taxi up to a dock to buy or change aircraft.';
const HANGAR_LOADED_TEXT = 'Deliver your job before changing aircraft.';
const BUTTON_BUY = 'Buy';
const BUTTON_FLY = 'Fly';
/** In place of the price of an aircraft owned but not flown. */
const OWNED_TEXT = 'Owned';

/** One row: { id, name, effect, price, state: 'fitted' | 'flying' | 'buy' | 'fly' | 'wait', button (its label, or null) }. */
function hangarRow(item, state, button) {
  return { id: item.id, name: item.name, effect: item.effect, price: money(item.priceUsd), state, button };
}

function upgradeRow(hangar, upgrade, facts) {
  const block = buyBlock(hangar, upgrade.id, facts);
  if (block === 'owned') return hangarRow(upgrade, 'fitted', null);
  return hangarRow(upgrade, block ? 'wait' : 'buy', block ? null : BUTTON_BUY);
}

function planeRow(hangar, plane, facts) {
  if (hangar.plane === plane.id) return hangarRow(plane, 'flying', null);
  if (hangar.planes.indexOf(plane.id) >= 0) {
    const block = flyBlock(hangar, plane.id, facts);
    return Object.assign(hangarRow(plane, block ? 'wait' : 'fly', block ? null : BUTTON_FLY), { price: OWNED_TEXT });
  }
  const block = buyBlock(hangar, plane.id, facts);
  return hangarRow(plane, block ? 'wait' : 'buy', block ? null : BUTTON_BUY);
}

/** Why nothing, or no aircraft, can be changed here; null when all is possible (but for the money). */
function hangarNote(facts) {
  if (!facts.atDock) return HANGAR_AWAY_TEXT;
  return facts.hasJob ? HANGAR_LOADED_TEXT : null;
}

/**
 * The hangar: the aircraft flown in a line, then the upgrades and the aircraft types as rows. hangar:
 * work.hangar; facts: { moneyUsd, atDock, hasJob }. -> { aircraft, note, upgrades: rows, planes: rows }.
 */
export function hangarModel(hangar, facts) {
  const carries = capacityOf(hangar);
  return {
    aircraft: PLANES[hangar.plane].name + ' · ' + carries.cargoKg + ' kg or ' + carries.seats + ' seats · ' + carries.boardJobs + ' jobs a board',
    note: hangarNote(facts),
    upgrades: UPGRADES.map(upgrade => upgradeRow(hangar, upgrade, facts)),
    planes: Object.keys(PLANES).map(id => planeRow(hangar, PLANES[id], facts)),
  };
}
