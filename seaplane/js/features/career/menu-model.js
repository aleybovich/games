// What the Work tab shows, as plain data for board-view.js. Pure.
import { hourOfDay } from './clock-model.js';
import { clockText, money, openText } from './format-model.js';
import { cargoText, jobTitle, loadText } from './job-model.js';
import { bearingText } from './objective-model.js';

/** Within this of a dock's berth a saved pose on the water reads "At <dock>". */
const AT_DOCK_M = 40;
const WORK_TITLE = 'Work';
const INTRO = 'Fly jobs from dock to dock: take one off a dock’s board, fly it there, taxi up to the berth '
  + 'and UNLOAD. Your journey is saved as you go; Continue work picks it up where you left off.';
const AWAY_TEXT = 'No board here. Land at a dock and taxi up to its berth for work.';
const EMPTY_TEXT = 'No work posted here right now.';
const LOADING_TEXT = 'Reading the board…';
const ONE_SLOT_TEXT = 'One job at a time: deliver yours first (Plan buys fuel).';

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

/** A board card: { id, kind, title, detail, pay, open, canAccept }. */
export function cardOf(job, canAccept) {
  return {
    id: job.id,
    kind: job.kind,
    title: job.dest.name,
    detail: job.distanceKm.toFixed(1) + ' km · ' + loadText(job) + ' · ' + job.goods,
    pay: money(job.pay),
    open: openText(job.hoursLeft),
    canAccept,
  };
}

function goneCard(job) {
  return { id: job.id, kind: job.kind, title: job.dest.name, detail: 'Taken by another operator' };
}

function jobCard(job, working) {
  return {
    title: jobTitle(job),
    detail: cargoText(job) + ' · ' + job.distanceKm.toFixed(1) + ' km from ' + job.origin.name,
    pay: money(job.pay),
    canDrop: working,
  };
}

/** "Fuel $3.00/kg · Wind W 10–15 kt": the dock's pump and the forecast, under the heading of a board. */
function dockInfo(facts) {
  if (!facts.working || !facts.dock) return null;
  const parts = [];
  if (!facts.fuelReal) parts.push('Fuel free (Fuel & weight Off)');
  else if (facts.pump && facts.pump.sells) parts.push('Fuel $' + facts.pump.usdPerKg.toFixed(2) + '/kg');
  else parts.push('No fuel sold here');
  if (facts.windText) parts.push(facts.windText);
  return parts.join(' · ');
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

/** The board part: cards, jobs just taken, and a note (loading, empty, one slot). */
function boardPart(facts) {
  const out = { cards: [], gone: [], note: null };
  if (!facts.working || !facts.dock) return out;
  if (!facts.board) {
    out.note = LOADING_TEXT;
    return out;
  }
  const canAccept = !facts.job;
  out.cards = facts.board.open.map(job => cardOf(job, canAccept));
  out.gone = facts.board.gone.map(goneCard);
  if (!out.cards.length) out.note = EMPTY_TEXT;
  else if (!canAccept) out.note = ONE_SLOT_TEXT;
  return out;
}

/**
 * facts: { started, working, x, z (the aircraft), dock (the berth it sits at, or null), job, board
 * ({ open, gone } or null while loading), moneyUsd, clockH, jobsDone, where (saved pose), nearestDock,
 * lastSlip, view ('board' | 'plan'), pump, fuelReal, windText }. -> { title, meta, info, view, canSwitch,
 * status, job, cards, gone, note, lastSlip }. The plan view is only at a dock while working.
 */
export function paneModel(facts) {
  const board = boardPart(facts);
  const slip = facts.lastSlip;
  const canSwitch = !!(facts.working && facts.dock);
  return {
    view: canSwitch && facts.view === 'plan' ? 'plan' : 'board',
    canSwitch,
    info: dockInfo(facts),
    title: facts.working && facts.dock ? facts.dock.name : WORK_TITLE,
    meta: facts.started ? clockText(hourOfDay(facts.clockH)) + ' · ' + money(facts.moneyUsd) : '',
    status: statusOf(facts),
    job: facts.job ? jobCard(facts.job, facts.working) : null,
    cards: board.cards,
    gone: board.gone,
    note: board.note,
    lastSlip: slip ? { title: slip.title, total: money(slip.totalUsd), jobsDone: facts.jobsDone } : null,
  };
}
