// What the Work tab shows, as plain data: the board for board-view.js, the hangar for hangar-view.js. Pure.
import { COMPANY_NAME } from './company-config.js';
import { captainOfAircraft } from './company-model.js';
import { SKILL_LABELS, TOW_USD } from './config.js';
import { money, paidText } from './format-model.js';
import { goalText, nextGoal } from './goal-model.js';
import { FLEET, PAINTS, PLANES, UPGRADES } from './hangar-config.js';
import { buyBlock, capacityOf, flownAircraft, flownType, flyBlock, paintBlock, paintNameOf, wornColorsOf } from './hangar-model.js';
import { cargoText, jobTitle } from './job-model.js';
import { offeredPay } from './pay-model.js';
import { bearingText } from './objective-model.js';
import { compassPoint } from './query-model.js';
import { runText } from './rescue-model.js';
import { skillNote } from './skill-model.js';

/** Within this of a dock's berth a saved pose on the water reads "At <dock>". */
const AT_DOCK_M = 40;
const WORK_TITLE = 'Work';
const INTRO = 'Pick a job from a dock’s board, fly it there, taxi up to the berth and UNLOAD to get paid. '
  + 'Now and then a distress call comes in, or the aircraft gives trouble. Money buys upgrades and a bigger aircraft. '
  + 'Your journey is saved as you go.';
const AWAY_TEXT = 'No board here. Land at a dock and taxi up to its berth for work.';
const EMPTY_TEXT = 'No work posted here.';
const TAKEN_TEXT = 'Every job here is taken. The next one is posted in ';
const TAKEN_TEXT_END = ' of play (the clock stands still in this menu).';
const LOADING_TEXT = 'Reading the board…';
const ONE_SLOT_TEXT = 'One job at a time: deliver yours first.';
const TAG_SPECIAL = 'Special';
const TAG_NEW = 'New place';

/** The menu's Start button: null (hidden) while the game is the flight behind the menu, else "Start flying" or "Continue". */
export function startLabel(started, working) {
  if (working) return null;
  return started ? 'Continue' : 'Start flying';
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

/**
 * A board card says where, what and the pay: { id, kind, title, detail, pay, tags, special, canAccept }, and for a
 * special job (skill-model.js) skill: { kind, label } and what it asks for in the detail ("3 sights", "outpost pier").
 * A card with a weather and wind bonus (outlook-model.js) has its one reason as bonus ("fog: +20 %"), and the pay
 * shown includes it.
 */
export function cardOf(job, canAccept) {
  const way = compassPoint(job.origin.x, job.origin.z, job.dest.x, job.dest.z);
  const where = job.distanceKm.toFixed(1) + ' km ' + way;
  const card = {
    id: job.id,
    kind: job.kind,
    title: job.dest.name,
    detail: where + ' · ' + detailOf(job),
    pay: money(offeredPay(job)),
    tags: tagsOf(job),
    special: job.special === true,
    canAccept,
  };
  if (job.bonus) card.bonus = job.bonus.text;
  if (job.skill) card.skill = { kind: job.skill.kind, label: SKILL_LABELS[job.skill.kind] };
  return card;
}

/** What a card says after the distance: the load, and before it what a special job asks for. */
function detailOf(job) {
  const kind = job.skill ? job.skill.kind : null;
  if (kind === 'rescue') return runText(job.skill.run);
  if (kind === 'bomber') return skillNote(job);
  return (kind ? skillNote(job) + ' · ' : '') + cargoText(job);
}

/** The toast when a job is taken: what came aboard and where it goes, or what the special job asks for first. */
export function acceptedText(job) {
  const kind = job.skill ? job.skill.kind : null;
  if (kind === 'rescue') return 'Rescue: ' + runText(job.skill.run) + '. Bring them to ' + job.dest.name;
  if (kind === 'scenic') return 'Aboard: ' + job.goods + '. Show them the sights, low and gently';
  if (kind === 'bomber') return 'Fire! Scoop water on the step, then drop it on the smoke';
  if (kind === 'supplyrun') return 'Loaded: ' + job.goods + ' for the ' + job.dest.name.toLowerCase() + ' (a pier, no board)';
  return 'Loaded: ' + job.goods + ' for ' + job.dest.name;
}

/** A rescue with its survivors in the cabin is not handed back. */
function canHandBack(job) {
  return !(job.skill && job.skill.kind === 'rescue' && job.skill.run.aboard);
}

function jobCard(job, working) {
  const card = {
    title: jobTitle(job),
    detail: detailOf(job) + ' · ' + job.distanceKm.toFixed(1) + ' km from ' + job.origin.name,
    pay: money(offeredPay(job)),
    canDrop: working && canHandBack(job),
  };
  if (job.bonus) card.bonus = job.bonus.text;
  return card;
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

/** "about 3 min", "under a minute": the played time until a board posts its next card. */
function postInText(seconds) {
  const minutes = Math.round(seconds / 60);
  return minutes < 1 ? 'under a minute' : 'about ' + minutes + ' min';
}

/**
 * What an empty board says: its cards are all taken (by the player or Coast Air's captains) and a slot posts again in
 * facts.nextPostInS, or it posts nothing.
 */
function emptyText(facts) {
  return Number.isFinite(facts.nextPostInS) ? TAKEN_TEXT + postInText(facts.nextPostInS) + TAKEN_TEXT_END : EMPTY_TEXT;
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
  if (!out.cards.length) out.note = emptyText(facts);
  else if (!canAccept) out.note = ONE_SLOT_TEXT;
  return out;
}

/** What a tow charges: TOW_USD, or all the money in hand when there is less (a tow is never refused). */
export function towPrice(moneyUsd) {
  return Math.min(Math.max(0, Number.isFinite(moneyUsd) ? moneyUsd : 0), TOW_USD);
}

/** Away from every berth while working: a tow back to the last dock, for a pilot who is stuck, at what it will charge. */
function towOf(facts) {
  if (!facts.working || facts.dock || !facts.lastDock) return null;
  return { label: 'Tow to ' + facts.lastDock.name + ' · ' + money(towPrice(facts.moneyUsd)) };
}

/** "Last job: Supplies · Heron Arm, paid $338 · 12 done · 3 in a row". */
function lastSlipText(facts) {
  const slip = facts.lastSlip;
  if (!slip) return null;
  const streak = facts.streak > 1 ? ' · ' + facts.streak + ' in a row' : '';
  return 'Last job: ' + slip.title + ', ' + paidText(slip.totalUsd) + ' · ' + facts.jobsDone + ' done' + streak;
}

/**
 * facts: { started, working, x, z (the aircraft), dock (the berth it sits at, or null), job, board
 * (jobs, or null while loading), nextPostInS (played time until the board posts its next card, or null: it posts
 * none), moneyUsd, jobsDone, streak, where (saved pose), nearestDock, lastDock, lastSlip, hangar }. -> { title, meta, goal, status, job, cards, note, tow, lastSlip }.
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
const FLEET_TITLE = 'Your aircraft';
const BUY_TITLE = 'Buy an aircraft';
/** The note after anything but an aircraft is bought. */
const BOUGHT_TEXT = 'Fitted';
const BUTTON_FLY = 'Fly';
/** In place of the price of a paint owned but not worn. */
const OWNED_TEXT = 'Owned';
/** In place of the price of the paint the aircraft wears. */
const PAINT_ON_TEXT = 'On';

/** One row: { id, name, effect, price, state: 'fitted' | 'flying' | 'buy' | 'fly' | 'wait', button (its label, or null) }. */
function hangarRow(item, state, button) {
  return { id: item.id, name: item.name, effect: item.effect, price: money(item.priceUsd), state, button };
}

function upgradeRow(hangar, upgrade, facts) {
  const block = buyBlock(hangar, upgrade.id, facts);
  if (block === 'owned') return hangarRow(upgrade, 'fitted', null);
  return hangarRow(upgrade, block ? 'wait' : 'buy', block ? null : BUTTON_BUY);
}

/** An aircraft type to buy: its price and a Buy button where it can be bought (one more of a type owned can be). */
function buyPlaneRow(hangar, plane, facts) {
  const block = buyBlock(hangar, plane.id, facts);
  return hangarRow(plane, block ? 'wait' : 'buy', block ? null : BUTTON_BUY);
}

/**
 * One aircraft of the fleet: { id (the aircraft's), type, name (the type's), registration, effect, state: 'flying' |
 * 'fly' | 'wait', button }. Any aircraft owned can be flown from any dock.
 */
function fleetRow(hangar, aircraft, facts) {
  const plane = PLANES[aircraft.type];
  const captain = facts.company ? captainOfAircraft(facts.company, aircraft.id) : null;
  // an aircraft a Coast Air captain flies says so: Fly takes it back from them
  const effect = captain ? 'Captain ' + captain.name + ' flies it for ' + COMPANY_NAME + '. Fly takes it back.' : plane.effect;
  const row = { id: aircraft.id, type: aircraft.type, name: plane.name, registration: aircraft.registration, effect };
  if (aircraft.id === hangar.flown) return Object.assign(row, { state: 'flying', button: null });
  const block = flyBlock(hangar, aircraft.id, facts);
  return Object.assign(row, { state: block ? 'wait' : 'fly', button: block ? null : BUTTON_FLY });
}

/** "#1d5a8c" for the swatch of a paint chip. */
function cssColor(hex) {
  return '#' + hex.toString(16).padStart(6, '0');
}

/**
 * The two colours a paint is known by on the aircraft flown, the upper one first as they lie on it (PLANES swatch:
 * the Beaver's body over its accent, the Sea Eagle's accent over its body; the type's factory ones where the scheme
 * keeps them); a scheme of one colour all over shows its line (trim) as the second.
 */
function swatchOf(paint, planeId) {
  const colors = wornColorsOf(paint.id, planeId);
  const [upper, lower] = PLANES[planeId].swatch.map(part => colors[part]);
  return [cssColor(upper), cssColor(lower === upper ? colors.trim : lower)];
}

/**
 * One paint chip: { id, name, price (or "On" / "Owned"), state: 'on' | 'use' | 'buy' | 'wait', swatch: [upper, lower] },
 * named and coloured as it looks on the aircraft flown (the factory paint is the type's own colours).
 * 'use' and 'buy' can be pressed.
 */
function paintRow(hangar, paint, facts) {
  const row = {
    id: paint.id, name: paintNameOf(paint.id, flownType(hangar)), price: money(paint.priceUsd), state: 'wait', swatch: swatchOf(paint, flownType(hangar)),
  };
  if (hangar.paints.indexOf(paint.id) >= 0) {
    const block = paintBlock(hangar, paint.id, facts);
    row.price = block === 'on' ? PAINT_ON_TEXT : OWNED_TEXT;
    row.state = block === 'on' ? 'on' : block ? 'wait' : 'use';
  } else if (!buyBlock(hangar, paint.id, facts)) {
    row.state = 'buy';
  }
  return row;
}

/** Why nothing, or no aircraft, can be changed here; null when all is possible (but for the money). */
function hangarNote(facts) {
  if (!facts.atDock) return HANGAR_AWAY_TEXT;
  return facts.hasJob ? HANGAR_LOADED_TEXT : null;
}

/** "Your aircraft · 2 of 5". */
function fleetTitle(hangar) {
  return FLEET_TITLE + ' · ' + hangar.fleet.length + ' of ' + FLEET.MAX_AIRCRAFT;
}

/**
 * The hangar: the aircraft flown in a line, then the fleet (a row per aircraft owned), the aircraft types to buy (or a
 * line saying the hangar is full), the upgrades as rows and the paints as chips. hangar: work.hangar; facts:
 * { moneyUsd, atDock, hasJob, company (Coast Air: an aircraft a captain flies says so; optional) }. -> { aircraft, note, fleetTitle, fleet: rows, buyTitle, planes: rows to buy, full
 * (text, or null), upgrades: rows, paints: chips }.
 */
export function hangarModel(hangar, facts) {
  const carries = capacityOf(hangar);
  const flown = flownAircraft(hangar);
  const full = hangar.fleet.length >= FLEET.MAX_AIRCRAFT;
  return {
    aircraft: PLANES[flown.type].name + ' ' + flown.registration + ' · ' + carries.cargoKg + ' kg or ' + carries.seats + ' seats · '
      + carries.boardJobs + ' jobs a board',
    note: hangarNote(facts),
    fleetTitle: fleetTitle(hangar),
    fleet: hangar.fleet.map(aircraft => fleetRow(hangar, aircraft, facts)),
    buyTitle: BUY_TITLE,
    planes: full ? [] : Object.keys(PLANES).map(id => buyPlaneRow(hangar, PLANES[id], facts)),
    full: full ? 'The hangar is full: ' + FLEET.MAX_AIRCRAFT + ' aircraft.' : null,
    upgrades: UPGRADES.map(upgrade => upgradeRow(hangar, upgrade, facts)),
    paints: PAINTS.map(paint => paintRow(hangar, paint, facts)),
  };
}

/** The note after Buy in the hangar: an aircraft by its type and registration ("Bought: Sea Eagle C-GFLA"), else "Fitted". */
export function boughtText(hangar, id) {
  if (!Object.prototype.hasOwnProperty.call(PLANES, id)) return BOUGHT_TEXT;
  const flown = flownAircraft(hangar);
  return 'Bought: ' + PLANES[flown.type].name + ' ' + flown.registration;
}
