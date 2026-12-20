// What the Work tab's Company view shows (Coast Air, ARCHITECTURE 4.18.4), as plain data for company-view.js. Pure.
import { COMPANY_NAME, ROUTE_MAX_M, ROUTE_MIN_M } from './company-config.js';
import { hireBlock, hirePriceUsd, pilotNow, routeEarnings, routeKm, runPayUsd, validRoute } from './company-model.js';
import { money } from './format-model.js';

const SECONDS_PER_MINUTE = 60;
const METRES_PER_KM = 1000;
const INTRO = 'Hire a pilot and a company Beaver in your paint. They fly a route between two docks you have found, '
  + 'back and forth, and are paid for every run while you play: never while the game is closed, paused or in a menu. '
  + 'No wages, no upkeep.';
const AWAY_TEXT = 'Taxi up to a dock to hire a pilot or change a route.';
const FULL_TEXT = 'Every pilot is hired: ' + COMPANY_NAME + ' flies three aircraft.';
const NO_ROUTE_TEXT = 'Find another dock first: a route joins two docks you have found, 1 to 25 km apart.';
const NO_FLIGHT_TEXT = 'No dock you have found 1 to 25 km from here can be reached by a full flight: the ridges or the '
  + 'water there leave no way to take off, fly over or land. Find another dock.';
const BLOCK_TEXT = { money: 'Not enough money yet.', route: 'Pick two docks 1 to 25 km apart.' };
const PHASE_TEXT = {
  dock: (now) => 'Loading at ' + now.from.name,
  depart: (now) => 'Taking off from ' + now.from.name,
  cruise: (now) => 'Flying to ' + now.to.name + ' · ' + minutes(now.leftS) + ' to go',
  arrive: (now) => 'Landing at ' + now.to.name,
  due: (now) => 'Coming in to ' + now.to.name,
};

/** "4 min" (at least 1). */
export function minutes(seconds) {
  return Math.max(1, Math.ceil(seconds / SECONDS_PER_MINUTE)) + ' min';
}

function distanceM(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function kmText(metres) {
  return (metres / METRES_PER_KM).toFixed(1) + ' km';
}

/** "Heron Arm ⇄ Fossli Landing · 6.2 km". */
export function routeText(route) {
  return route.a.name + ' ⇄ ' + route.b.name + ' · ' + routeKm(route).toFixed(1) + ' km';
}

/** "About $430 a run, one every 8 min · $3,100 an hour" (the runs timed by the way flown, when the route has it). */
export function estimateText(route, payFactor) {
  const earn = routeEarnings(route, payFactor);
  return 'About ' + money(earn.payUsd) + ' a run, one every ' + minutes(earn.totalS) + ' · '
    + money(Math.round(earn.perHourUsd / 10) * 10) + ' an hour';
}

/** "Checking 3 more docks for a way there…", or null. */
export function checkingText(n) {
  if (!n) return null;
  return 'Checking ' + n + (n === 1 ? ' more dock' : ' more docks') + ' for a way there…';
}

/** The docks a route may join to `a`: the known ones 1 to 25 km from it, nearest first. */
export function routeEnds(a, docks) {
  return docks
    .filter(dock => dock.id !== a.id && distanceM(dock, a) >= ROUTE_MIN_M && distanceM(dock, a) <= ROUTE_MAX_M)
    .sort((p, q) => distanceM(p, a) - distanceM(q, a));
}

/** Every route is flown when the facts do not say (facts.flight missing): { wayKm: null }. */
function flightOf(facts, aId, bId) {
  return facts.flight ? facts.flight(aId, bId) : { wayKm: null };
}

/**
 * The route the picker starts with: from `here` (the dock the aircraft is at; else the first known), to the nearest
 * dock that makes a route with it. -> { a, b } of dock ids, b null when none fits.
 */
export function defaultDraft(here, docks) {
  const a = here || docks[0] || null;
  if (!a) return { a: null, b: null };
  const ends = routeEnds(a, docks);
  return { a: a.id, b: ends.length ? ends[0].id : null };
}

/** The route of a draft ({ a, b } ids) among the known docks (with the way flown each way, wayKm, when given), or null. */
export function draftRoute(draft, docks, wayKm) {
  const a = docks.find(dock => dock.id === draft.a);
  const b = docks.find(dock => dock.id === draft.b);
  return a && b ? validRoute(wayKm ? { a, b, wayKm } : { a, b }) : null;
}

/**
 * The picker: the From choices (every known dock, the one chosen first) and the To choices (those that make a route
 * with it and that a company aircraft can fly in full both ways, facts.flight: nearest first, with how far), what
 * that route would earn, and how many docks are still being checked. -> { fromId, toId, from: [{ id, label }], to,
 * estimate, checking, route }.
 */
function picker(draft, facts) {
  const docks = facts.docks;
  const a = docks.find(dock => dock.id === draft.a) || docks[0];
  const ends = a ? routeEnds(a, docks) : [];
  const flights = new Map(ends.map(dock => [dock.id, flightOf(facts, a.id, dock.id)]));
  const offered = ends.filter(dock => flights.get(dock.id));
  const checking = ends.filter(dock => flights.get(dock.id) === undefined).length;
  const toId = offered.some(dock => dock.id === draft.b) ? draft.b : offered.length ? offered[0].id : null;
  const route = a && toId ? draftRoute({ a: a.id, b: toId }, docks, flights.get(toId).wayKm) : null;
  const none = !ends.length ? NO_ROUTE_TEXT : checking ? checkingText(checking) : NO_FLIGHT_TEXT;
  return {
    fromId: a ? a.id : null,
    toId,
    from: docks.map(dock => ({ id: dock.id, label: dock.name })),
    to: offered.map(dock => ({ id: dock.id, label: dock.name + ' · ' + kmText(distanceM(dock, a)) })),
    estimate: route ? estimateText(route, facts.payFactor) : none,
    checking: route ? checkingText(checking) : null,
    route,
  };
}

/** One pilot's row: { id, title, route, status, earned, editing, picker (while editing) }. */
function pilotRow(pilot, facts) {
  const now = pilotNow(pilot, facts.clockS);
  const shown = facts.shown && facts.shown.has(pilot.id);
  const row = {
    id: pilot.id,
    title: pilot.name + ' · ' + pilot.registration,
    route: routeText(pilot.route),
    status: PHASE_TEXT[now.phase](now) + (shown ? ' · in sight' : ''),
    earned: money(pilot.earnedUsd) + ' · ' + pilot.runs + (pilot.runs === 1 ? ' run' : ' runs') + ' · '
      + money(runPayUsd(routeKm(pilot.route), facts.payFactor)) + ' a run',
    canEdit: facts.atDock,
    editing: facts.editing === pilot.id,
  };
  if (row.editing) row.picker = picker(facts.drafts[pilot.id] || { a: pilot.route.a.id, b: pilot.route.b.id }, facts);
  return row;
}

/** The hire card: { price, picker, canHire, note }, or null when every pilot is hired. */
function hireCard(company, facts) {
  const price = hirePriceUsd(company);
  if (price == null) return null;
  const pick = picker(facts.drafts.hire || defaultDraft(facts.here, facts.docks), facts);
  const block = hireBlock(company, pick.route, { moneyUsd: facts.moneyUsd, atDock: facts.atDock });
  return {
    title: 'Hire pilot ' + (company.pilots.length + 1) + ' of 3',
    price: money(price),
    picker: pick,
    canHire: !block,
    // with no route the picker's own line says why (not twice)
    note: block && block !== 'away' && pick.route ? BLOCK_TEXT[block] : null,
  };
}

/**
 * The Company view. company: work.company; facts: { moneyUsd, atDock, here (the dock the aircraft is at, or null),
 * docks (the known ones: home and the cabins found, [{ id, name, x, z }]), payFactor, clockS (the company's), shown (a Set
 * of the pilot ids whose aircraft is in the world), editing (a pilot id, or null), drafts ({ hire, <pilot id>: { a, b } }),
 * flight(aId, bId) (can a company aircraft fly the route in full both ways: { wayKm: [a to b, b to a] } yes, null no,
 * undefined not known yet; omitted: every route can) }.
 * -> { heading, intro, note, pilots, hire, full }.
 */
export function companyModel(company, facts) {
  const n = company.pilots.length;
  return {
    heading: COMPANY_NAME + (n ? ' · ' + n + (n === 1 ? ' pilot' : ' pilots') + ' · ' + money(company.earnedUsd) + ' earned' : ''),
    intro: n ? null : INTRO,
    note: facts.atDock ? null : AWAY_TEXT,
    pilots: company.pilots.map(pilot => pilotRow(pilot, facts)),
    hire: hireCard(company, facts),
    full: hirePriceUsd(company) == null ? FULL_TEXT : null,
  };
}
