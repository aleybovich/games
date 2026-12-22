// The hangar: the fleet of aircraft the pilot owns and the one they fly, which upgrades are fitted, what they make of
// the airframe and of the boards, and what can be bought. Pure.
// Saved inside the work object as `hangar`:
// { v: 2, fleet: [{ id: 'a1', type: 'beaver', registration: 'C-GFLT' }], flown: id of the aircraft flown,
//   upgrades: [ids fitted], paint: id, paints: [ids owned] }.
// A save without `v` (before PLAN 59) lists types: { plane: type flown, planes: [types owned], ... }; it is turned into
// the fleet as it is read (restoreHangar).
import { BOARD_JOBS } from './config.js';
import { REGISTRATION_LAST_LETTERS } from './company-config.js';
import { FLEET, PAINTS, PLANES, RENAMED_PLANES, START_PAINT, START_PLANE, UPGRADES } from './hangar-config.js';

const AIRCRAFT_ID_PREFIX = 'a';
const AIRCRAFT_ID = /^a[1-9][0-9]*$/;

/** A journey's first hangar: the starting aircraft with the first registration, nothing fitted. */
export function createHangar() {
  const first = { id: AIRCRAFT_ID_PREFIX + 1, type: START_PLANE, registration: FLEET.FIRST_REGISTRATION };
  return { v: FLEET.VERSION, fleet: [first], flown: first.id, upgrades: [], paint: START_PAINT, paints: [START_PAINT] };
}

function upgradeById(id) {
  return UPGRADES.find(upgrade => upgrade.id === id) || null;
}

function paintById(id) {
  return PAINTS.find(paint => paint.id === id) || null;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Known ids of a saved list, each once, in the list's order. */
function knownIds(list, isKnown) {
  const out = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (isKnown(id) && out.indexOf(id) < 0) out.push(id);
  }
  return out;
}

/** The id an aircraft of a save has now: an older save's Otter is the Sea Eagle (RENAMED_PLANES); any other id is itself. */
export function planeIdNow(id) {
  return Object.prototype.hasOwnProperty.call(RENAMED_PLANES, id) ? RENAMED_PLANES[id] : id;
}

function isPlaneType(type) {
  return Object.prototype.hasOwnProperty.call(PLANES, type);
}

/* ---- the fleet ---- */

/** The owned aircraft with this id ('a2'), or null. */
export function aircraftById(hangar, id) {
  return hangar.fleet.find(aircraft => aircraft.id === id) || null;
}

/** The aircraft the pilot flies: { id, type, registration }. */
export function flownAircraft(hangar) {
  return aircraftById(hangar, hangar.flown);
}

/** The type of the aircraft the pilot flies ('beaver' | 'seaeagle'). */
export function flownType(hangar) {
  return flownAircraft(hangar).type;
}

/** The airframe of the aircraft the pilot flies (a name of js/api/airframes.js), or null for the standard one. */
export function flownAirframe(hangar) {
  return PLANES[flownType(hangar)].fit.airframe || null;
}

/** Does the fleet hold an aircraft of this type? */
export function ownsType(hangar, type) {
  return hangar.fleet.some(aircraft => aircraft.type === type);
}

/**
 * The aircraft owned, not flown and not given to a Coast Air captain (`busy`: the ids captains fly), in the fleet's
 * order: what a new captain may be given.
 */
export function freeAircraft(hangar, busy) {
  const taken = busy || [];
  return hangar.fleet.filter(aircraft => aircraft.id !== hangar.flown && taken.indexOf(aircraft.id) < 0);
}

/** Every registration the fleet carries. */
export function fleetRegistrations(hangar) {
  return hangar.fleet.map(aircraft => aircraft.registration);
}

/**
 * The owned aircraft `id` names: an aircraft's id ('a2'), or a type ('seaeagle': the aircraft flown when it is of that
 * type, else the first of that type in the fleet). null when none.
 */
export function aircraftFor(hangar, id) {
  const own = aircraftById(hangar, id);
  if (own || !isPlaneType(id)) return own;
  const flown = flownAircraft(hangar);
  return flown.type === id ? flown : hangar.fleet.find(aircraft => aircraft.type === id) || null;
}

function nextAircraftId(fleet) {
  let most = 0;
  for (const aircraft of fleet) most = Math.max(most, Number(aircraft.id.slice(AIRCRAFT_ID_PREFIX.length)));
  return AIRCRAFT_ID_PREFIX + (most + 1);
}

/** A registration of the player's family: theirs with the last letter changed (C-GFLT: C-GFLA, C-GFLB, ...), none taken. */
export function companyRegistration(playerRegistration, taken) {
  const own = typeof playerRegistration === 'string' && playerRegistration.length > 1 ? playerRegistration : FLEET.FIRST_REGISTRATION;
  const prefix = own.slice(0, -1);
  const used = new Set(taken || []);
  for (const letter of REGISTRATION_LAST_LETTERS) {
    const text = prefix + letter;
    if (text !== own && !used.has(text)) return text;
  }
  return prefix + REGISTRATION_LAST_LETTERS[0];
}

/** The next registration of the family after the first: none the fleet has, none in `taken` (old saves' pilots' aircraft). */
function nextRegistration(fleet, taken) {
  return companyRegistration(FLEET.FIRST_REGISTRATION, fleet.map(aircraft => aircraft.registration).concat(taken || []));
}

/** A new aircraft of `type` for the fleet (not added to it): the next id and registration. */
function newAircraft(fleet, type, taken) {
  return { id: nextAircraftId(fleet), type, registration: nextRegistration(fleet, taken) };
}

/**
 * Adds an aircraft of `type` to the fleet with `registration` (an old save's pilot's Beaver, PLAN row 60; a new one of
 * the family when the fleet carries that one already). -> the aircraft, or null when the fleet is full.
 */
export function addAircraft(hangar, type, registration) {
  if (hangar.fleet.length >= FLEET.MAX_AIRCRAFT || !isPlaneType(type)) return null;
  const used = hangar.fleet.some(aircraft => aircraft.registration === registration);
  const aircraft = newAircraft(hangar.fleet, type);
  if (registration && !used && registration !== FLEET.FIRST_REGISTRATION) aircraft.registration = registration;
  hangar.fleet.push(aircraft);
  return aircraft;
}

/**
 * Takes aircraft `id` out of the fleet for good (a Coast Air captain's aircraft wrecked, PLAN row 66): never the one
 * flown, so the fleet is never empty and `flown` stays as it is; the ids and registrations of the others do not
 * change, and the upgrades and the paint (the hangar's, on whichever is flown) stay. -> the aircraft, or null.
 */
export function removeAircraft(hangar, id) {
  const at = hangar.fleet.findIndex(aircraft => aircraft.id === id);
  if (at < 0 || id === hangar.flown) return null;
  return hangar.fleet.splice(at, 1)[0];
}

/* ---- restoring a save ---- */

/** A saved fleet item as it can be kept, or null: a well-formed id, a known type (an Otter is a Sea Eagle), a registration, none repeated. */
function restoreAircraft(saved, fleet) {
  if (!isPlainObject(saved) || typeof saved.id !== 'string' || !AIRCRAFT_ID.test(saved.id)) return null;
  const type = planeIdNow(saved.type);
  if (!isPlaneType(type) || typeof saved.registration !== 'string' || !saved.registration) return null;
  if (fleet.some(aircraft => aircraft.id === saved.id || aircraft.registration === saved.registration)) return null;
  return { id: saved.id, type, registration: saved.registration };
}

/** The fleet of a save of this version: its aircraft that can be kept, at most MAX_AIRCRAFT. -> { fleet, flown }, or null when none. */
function restoreFleet(saved) {
  const fleet = [];
  for (const item of Array.isArray(saved.fleet) ? saved.fleet : []) {
    const aircraft = fleet.length < FLEET.MAX_AIRCRAFT ? restoreAircraft(item, fleet) : null;
    if (aircraft) fleet.push(aircraft);
  }
  if (!fleet.length) return null;
  return { fleet, flown: fleet.some(aircraft => aircraft.id === saved.flown) ? saved.flown : fleet[0].id };
}

/**
 * The fleet of a save before PLAN 59, which listed the types owned and the one flown: one aircraft of each type owned
 * (the starting one always, an Otter as the Sea Eagle), in the save's order. The one flown keeps the first registration
 * (C-GFLT, what its model wears); the others take the next ones of the family, past any in `taken` (Coast Air's pilots'
 * aircraft). -> { fleet, flown }.
 */
function fleetOfTypes(saved, taken) {
  const types = knownIds([START_PLANE].concat(Array.isArray(saved.planes) ? saved.planes.map(planeIdNow) : []), isPlaneType);
  const flownIndex = Math.max(0, types.indexOf(planeIdNow(saved.plane)));
  const fleet = types.map((type, i) => ({ id: AIRCRAFT_ID_PREFIX + (i + 1), type, registration: '' }));
  fleet[flownIndex].registration = FLEET.FIRST_REGISTRATION;
  for (const aircraft of fleet) {
    if (!aircraft.registration) aircraft.registration = nextRegistration(fleet.filter(other => other.registration), taken);
  }
  return { fleet, flown: fleet[flownIndex].id };
}

/**
 * The hangar from what the store gave back: unknown aircraft, upgrades and paints are dropped; an aircraft that has
 * been replaced since the save is the one that replaced it. A save before the fleet (no `v`) is turned into one
 * (fleetOfTypes); `taken` is the registrations Coast Air's pilots' aircraft carry, which the fleet then keeps clear of.
 */
export function restoreHangar(saved, taken) {
  const hangar = createHangar();
  if (!isPlainObject(saved)) return hangar;
  Object.assign(hangar, (saved.v === FLEET.VERSION && restoreFleet(saved)) || fleetOfTypes(saved, taken));
  hangar.upgrades = knownIds(saved.upgrades, id => !!upgradeById(id));
  hangar.paints = knownIds([START_PAINT].concat(saved.paints), id => !!paintById(id));
  if (hangar.paints.indexOf(saved.paint) >= 0) hangar.paint = saved.paint;
  return hangar;
}

function fitted(hangar) {
  return hangar.upgrades.map(upgradeById);
}

/** What the aircraft carries on a job and how many jobs a board offers it: { cargoKg, seats, boardJobs }. */
export function capacityOf(hangar) {
  const plane = PLANES[flownType(hangar)];
  const out = { cargoKg: plane.cargoKg, seats: plane.seats, boardJobs: BOARD_JOBS };
  for (const upgrade of fitted(hangar)) {
    out.cargoKg += upgrade.cargoKg || 0;
    out.boardJobs += upgrade.boardJobs || 0;
  }
  return out;
}

/**
 * The airframe for aircraft.fit: the standard one (defaultFit: aircraft.defaultFit()) with the type's
 * differences, then the upgrades (a cargo pod raises the weight limits by its load; power, lift and
 * drag multiply). With the starting aircraft and no upgrades this is exactly the standard airframe.
 */
export function fitOf(hangar, defaultFit) {
  const fit = Object.assign({}, defaultFit, PLANES[flownType(hangar)].fit);
  for (const upgrade of fitted(hangar)) {
    fit.maxTakeoffMassKg += upgrade.cargoKg || 0;
    fit.maxCargoKg += upgrade.cargoKg || 0;
    fit.powerScale *= upgrade.power || 1;
    fit.liftScale *= upgrade.lift || 1;
    fit.dragScale *= upgrade.drag || 1;
  }
  return fit;
}

/**
 * The colours the paint `paintId` puts on the type `planeId`: { body, accent, trim, nose } (any of them left out
 * keeps the type's factory colour), or null for the type's factory paint (or an unknown paint).
 */
export function paintColorsOf(paintId, planeId) {
  const paint = paintById(paintId);
  if (!paint) return null;
  const own = paint.byPlane && Object.prototype.hasOwnProperty.call(paint.byPlane, planeId) ? paint.byPlane[planeId] : null;
  return own || paint.colors;
}

/** What the type `planeId` looks like in the paint `paintId`: its four colours, the factory ones where the paint keeps them. */
export function wornColorsOf(paintId, planeId) {
  return Object.assign({}, PLANES[planeId].factory.colors, paintColorsOf(paintId, planeId));
}

/** The model a type is drawn with (its look's `model`: PLANES; the Beaver's is the standard one, 'beaver'). */
export function modelOf(planeId) {
  const plane = PLANES[planeId];
  return (plane && plane.look && plane.look.model) || 'beaver';
}

/** The name of the paint `paintId` on the type `planeId`: the factory paint is called by the type's own colours. */
export function paintNameOf(paintId, planeId) {
  const paint = paintById(paintId);
  if (!paint) return '';
  return paint.colors ? paint.name : PLANES[planeId].factory.name;
}

/**
 * How the aircraft is drawn, for the `look` of aircraft.fit (ARCHITECTURE 4.13): the type's proportions and
 * the paint chosen, as it is laid out on that type. null for the starting aircraft in its factory paint: the
 * standard look. The factory paint of any type is paint null: the model as it is built.
 */
export function lookOf(hangar) {
  const type = flownType(hangar);
  const shape = PLANES[type].look;
  const colors = paintColorsOf(hangar.paint, type);
  if (!shape && !colors) return null;
  return Object.assign({}, shape, { paint: colors });
}

/** What aircraft.fit takes for the hangar: the airframe with its upgrades (fitOf) and its look (lookOf). */
export function fitSpecOf(hangar, defaultFit) {
  return Object.assign(fitOf(hangar, defaultFit), { look: lookOf(hangar) });
}

/**
 * Does the menu show the hangar's aircraft behind it? Only with no flight there: the menu up (mode 'menu') and no
 * task running (the game just loaded, or a task ended from its result screen), the aircraft in one piece. A
 * flight paused behind the menu shows itself, and a wreck stays one. facts: { mode, taskId, crashed }.
 */
export function showsHangarOnMenu(facts) {
  return facts.mode === 'menu' && facts.taskId == null && !facts.crashed;
}

/** The item with this id: { kind: 'plane' | 'upgrade' | 'paint', item, owned } (an aircraft type is never owned: one more can be bought), or null. */
function find(hangar, id) {
  if (isPlaneType(id)) return { kind: 'plane', item: PLANES[id], owned: false };
  const paint = paintById(id);
  if (paint) return { kind: 'paint', item: paint, owned: hangar.paints.indexOf(id) >= 0 };
  const upgrade = upgradeById(id);
  return upgrade ? { kind: 'upgrade', item: upgrade, owned: hangar.upgrades.indexOf(id) >= 0 } : null;
}

/** Is the fleet at its limit (FLEET.MAX_AIRCRAFT)? */
export function fleetFull(hangar) {
  return hangar.fleet.length >= FLEET.MAX_AIRCRAFT;
}

/**
 * What stands in the way of buying `id` (an upgrade, an aircraft type or a paint), or null when it can be bought:
 * 'unknown' | 'owned' (an upgrade or a paint) | 'full' (the fleet holds FLEET.MAX_AIRCRAFT) | 'away' (not at a dock) |
 * 'loaded' (an aircraft cannot be changed with a job aboard) | 'money'. facts: { moneyUsd, atDock, hasJob }.
 */
export function buyBlock(hangar, id, facts) {
  const found = find(hangar, id);
  if (!found) return 'unknown';
  if (found.owned) return 'owned';
  if (found.kind === 'plane' && fleetFull(hangar)) return 'full';
  if (!facts.atDock) return 'away';
  if (found.kind === 'plane' && facts.hasJob) return 'loaded';
  return facts.moneyUsd >= found.item.priceUsd ? null : 'money';
}

/**
 * What stands in the way of changing to the owned aircraft `id` (its id, or a type: aircraftFor), or null:
 * 'unknown' | 'flying' (it is the one flown) | 'away' | 'loaded'. Any aircraft owned can be flown from any dock.
 */
export function flyBlock(hangar, id, facts) {
  const aircraft = aircraftFor(hangar, id);
  if (!aircraft) return 'unknown';
  if (aircraft.id === hangar.flown) return 'flying';
  if (!facts.atDock) return 'away';
  return facts.hasJob ? 'loaded' : null;
}

/** What stands in the way of putting on the owned paint `id`, or null: 'unknown' (not owned) | 'on' (it is worn) | 'away'. */
export function paintBlock(hangar, id, facts) {
  if (hangar.paints.indexOf(id) < 0) return 'unknown';
  if (hangar.paint === id) return 'on';
  return facts.atDock ? null : 'away';
}

/** Puts on an owned paint. */
export function usePaint(hangar, id) {
  hangar.paint = id;
}

/**
 * Buys `id` (the money is the caller's business): an upgrade is fitted; an aircraft type adds a new aircraft to the
 * fleet, with the next registration clear of `taken` (Coast Air's pilots' aircraft), and it is flown; a paint is owned
 * and put on. -> its price.
 */
export function buy(hangar, id, taken) {
  const found = find(hangar, id);
  if (found.kind === 'plane') {
    const aircraft = newAircraft(hangar.fleet, id, taken);
    hangar.fleet.push(aircraft);
    hangar.flown = aircraft.id;
  } else if (found.kind === 'paint') {
    hangar.paints.push(id);
    hangar.paint = id;
  } else {
    hangar.upgrades.push(id);
  }
  return found.item.priceUsd;
}

/** Changes to an owned aircraft (its id, or a type: aircraftFor). */
export function fly(hangar, id) {
  hangar.flown = aircraftFor(hangar, id).id;
}

/** The price of an upgrade, an aircraft type or a paint, or null for an unknown id. */
export function priceOf(id) {
  const found = find(createHangar(), id);
  return found ? found.item.priceUsd : null;
}
