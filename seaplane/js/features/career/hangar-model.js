// The hangar: which aircraft the pilot owns and flies, which upgrades are fitted, what they make of
// the airframe and of the boards, and what can be bought. Pure.
// Saved inside the work object as `hangar`:
// { plane: id, planes: [ids owned], upgrades: [ids fitted], paint: id, paints: [ids owned] }.
import { BOARD_JOBS } from './config.js';
import { PAINTS, PLANES, RENAMED_PLANES, START_PAINT, START_PLANE, UPGRADES } from './hangar-config.js';

/** A journey's first hangar: the starting aircraft, nothing fitted. */
export function createHangar() {
  return { plane: START_PLANE, planes: [START_PLANE], upgrades: [], paint: START_PAINT, paints: [START_PAINT] };
}

function upgradeById(id) {
  return UPGRADES.find(upgrade => upgrade.id === id) || null;
}

function paintById(id) {
  return PAINTS.find(paint => paint.id === id) || null;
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

/**
 * The hangar from what the store gave back: unknown aircraft and upgrades are dropped, the starting aircraft is
 * always owned, and an aircraft that has been replaced since the save is the one that replaced it (owned or flown).
 */
export function restoreHangar(saved) {
  const hangar = createHangar();
  if (!saved || typeof saved !== 'object') return hangar;
  const planes = Array.isArray(saved.planes) ? saved.planes.map(planeIdNow) : [];
  const flown = planeIdNow(saved.plane);
  hangar.planes = knownIds([START_PLANE].concat(planes), id => !!PLANES[id]);
  hangar.upgrades = knownIds(saved.upgrades, id => !!upgradeById(id));
  if (hangar.planes.indexOf(flown) >= 0) hangar.plane = flown;
  hangar.paints = knownIds([START_PAINT].concat(saved.paints), id => !!paintById(id));
  if (hangar.paints.indexOf(saved.paint) >= 0) hangar.paint = saved.paint;
  return hangar;
}

function fitted(hangar) {
  return hangar.upgrades.map(upgradeById);
}

/** What the aircraft carries on a job and how many jobs a board offers it: { cargoKg, seats, boardJobs }. */
export function capacityOf(hangar) {
  const plane = PLANES[hangar.plane];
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
  const fit = Object.assign({}, defaultFit, PLANES[hangar.plane].fit);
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
  const shape = PLANES[hangar.plane].look;
  const colors = paintColorsOf(hangar.paint, hangar.plane);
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

/** The item with this id: { kind: 'plane' | 'upgrade' | 'paint', item, owned }, or null. */
function find(hangar, id) {
  if (PLANES[id]) return { kind: 'plane', item: PLANES[id], owned: hangar.planes.indexOf(id) >= 0 };
  const paint = paintById(id);
  if (paint) return { kind: 'paint', item: paint, owned: hangar.paints.indexOf(id) >= 0 };
  const upgrade = upgradeById(id);
  return upgrade ? { kind: 'upgrade', item: upgrade, owned: hangar.upgrades.indexOf(id) >= 0 } : null;
}

/**
 * What stands in the way of buying `id` (an upgrade, an aircraft or a paint), or null when it can be bought:
 * 'unknown' | 'owned' | 'away' (not at a dock) | 'loaded' (an aircraft cannot be changed with a job
 * aboard) | 'money'. facts: { moneyUsd, atDock, hasJob }.
 */
export function buyBlock(hangar, id, facts) {
  const found = find(hangar, id);
  if (!found) return 'unknown';
  if (found.owned) return 'owned';
  if (!facts.atDock) return 'away';
  if (found.kind === 'plane' && facts.hasJob) return 'loaded';
  return facts.moneyUsd >= found.item.priceUsd ? null : 'money';
}

/** What stands in the way of changing to the owned aircraft `id`, or null: 'unknown' | 'flying' (it is the one flown) | 'away' | 'loaded'. */
export function flyBlock(hangar, id, facts) {
  if (!PLANES[id] || hangar.planes.indexOf(id) < 0) return 'unknown';
  if (hangar.plane === id) return 'flying';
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

/** Buys `id` (the money is the caller's business): an upgrade is fitted, an aircraft is owned and flown, a paint is owned and put on. -> its price. */
export function buy(hangar, id) {
  const found = find(hangar, id);
  if (found.kind === 'plane') {
    hangar.planes.push(id);
    hangar.plane = id;
  } else if (found.kind === 'paint') {
    hangar.paints.push(id);
    hangar.paint = id;
  } else {
    hangar.upgrades.push(id);
  }
  return found.item.priceUsd;
}

/** Changes to an owned aircraft. */
export function fly(hangar, id) {
  hangar.plane = id;
}

/** The price of an upgrade, an aircraft or a paint, or null for an unknown id. */
export function priceOf(id) {
  const found = find(createHangar(), id);
  return found ? found.item.priceUsd : null;
}
