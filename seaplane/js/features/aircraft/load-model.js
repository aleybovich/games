// Cargo manifest and weight limits. Pure: no DOM, no BABYLON, no sim.
// A manifest is { items: [{ label, kg, fixed }] } in loading order. "fixed" cargo (passengers,
// a patient) can be unloaded through the service but is never offered to the pilot to leave behind.
import { DEFAULT_CARGO_LABEL, MASS_EPSILON_KG, MAX_CARGO_KG, MAX_TAKEOFF_MASS_KG } from './config.js';

const LABEL_SEPARATOR = ' + ';

export function createManifest() {
  return { items: [] };
}

function sumKg(items) {
  let total = 0;
  for (let i = 0; i < items.length; i++) total += items[i].kg;
  return total;
}

function copyItem(item) {
  return { label: item.label, kg: item.kg, fixed: item.fixed };
}

function labelOf(items) {
  const labels = [];
  for (const item of items) {
    if (labels.indexOf(item.label) < 0) labels.push(item.label);
  }
  return labels.join(LABEL_SEPARATOR);
}

/** Everything aboard besides the crew, in kg. */
export function cargoKg(manifest) {
  return sumKg(manifest.items);
}

/** The part of the cargo the pilot may leave behind, in kg. */
export function leavableKg(manifest) {
  let total = 0;
  for (let i = 0; i < manifest.items.length; i++) {
    if (!manifest.items[i].fixed) total += manifest.items[i].kg;
  }
  return total;
}

/** How much more cargo fits, in kg (maxCargoKg: what this airframe takes; default the standard aircraft's). */
export function cargoRoomKg(manifest, maxCargoKg = MAX_CARGO_KG) {
  return Math.max(0, maxCargoKg - cargoKg(manifest));
}

/** A plain copy of what is aboard: { kg, label, items }. label is '' for an empty hold. */
export function describeCargo(manifest) {
  return describeItems(manifest.items);
}

function describeItems(items) {
  return { kg: sumKg(items), label: labelOf(items), items: items.map(copyItem) };
}

function cleanLabel(label) {
  const text = label == null ? '' : String(label).trim();
  return text || DEFAULT_CARGO_LABEL;
}

function findItem(manifest, label, fixed) {
  return manifest.items.find(item => item.label === label && item.fixed === fixed) || null;
}

/**
 * Puts cargo aboard, up to the room that is left. spec: { kg, label, fixed }.
 * Returns { loadedKg, refusedKg }. Cargo with the same label is merged into one item.
 */
export function addCargo(manifest, spec, maxCargoKg = MAX_CARGO_KG) {
  const wanted = spec && spec.kg > 0 ? spec.kg : 0; // also catches NaN
  const loadedKg = Math.min(wanted, cargoRoomKg(manifest, maxCargoKg));
  if (loadedKg > 0) {
    const label = cleanLabel(spec.label);
    const fixed = !!spec.fixed;
    const existing = findItem(manifest, label, fixed);
    if (existing) existing.kg += loadedKg;
    else manifest.items.push({ label, kg: loadedKg, fixed });
  }
  return { loadedKg, refusedKg: wanted - loadedKg };
}

function matches(item, filter) {
  if (filter.leavableOnly && item.fixed) return false;
  if (filter.label != null && item.label !== filter.label) return false;
  return true;
}

/** The amount asked for: everything when no amount is given, nothing for a bad one. */
function wantedKg(kg) {
  if (kg == null) return Infinity;
  return kg > 0 ? kg : 0; // also catches NaN
}

/**
 * Takes cargo off, last loaded first. filter: { kg, label, leavableOnly }:
 * kg limits the amount (missing = everything that matches), label picks one kind of cargo,
 * leavableOnly skips fixed cargo. Returns what came off as { kg, label, items }.
 */
export function removeCargo(manifest, filter) {
  const rule = filter || {};
  let wanted = wantedKg(rule.kg);
  const removed = [];
  for (let i = manifest.items.length - 1; i >= 0 && wanted > MASS_EPSILON_KG; i--) {
    const item = manifest.items[i];
    if (!matches(item, rule)) continue;
    const taken = Math.min(item.kg, wanted);
    removed.unshift({ label: item.label, kg: taken, fixed: item.fixed });
    item.kg -= taken;
    wanted -= taken;
    if (item.kg <= MASS_EPSILON_KG) manifest.items.splice(i, 1);
  }
  return describeItems(removed);
}

/**
 * Brings the manifest in line with the cargo weight actually aboard, for the case that
 * something wrote the payload directly instead of going through load / unload.
 * Returns true when the manifest had to be changed.
 */
export function syncCargo(manifest, actualCargoKg) {
  const actual = actualCargoKg > 0 ? actualCargoKg : 0;
  if (Math.abs(cargoKg(manifest) - actual) <= MASS_EPSILON_KG) return false;
  manifest.items.length = 0;
  if (actual > MASS_EPSILON_KG) manifest.items.push({ label: DEFAULT_CARGO_LABEL, kg: actual, fixed: false });
  return true;
}

/**
 * Brings the crew weight and the manifest in line with the payload actually aboard (crew plus
 * cargo), for the case that something wrote the payload directly. A payload below the crew
 * weight means the crew's share was changed: the hold is then empty.
 * Returns the crew weight to use from now on.
 */
export function reconcileLoad(manifest, crewKg, payloadKg) {
  const cargo = payloadKg - crewKg;
  if (cargo < -MASS_EPSILON_KG) {
    syncCargo(manifest, 0);
    return payloadKg > 0 ? payloadKg : 0;
  }
  syncCargo(manifest, cargo);
  return crewKg;
}

/** true when the all-up mass is above the certified maximum (maxKg: this airframe's; default the standard aircraft's). */
export function isOverweight(massKg, maxKg = MAX_TAKEOFF_MASS_KG) {
  return massKg > maxKg + MASS_EPSILON_KG;
}

/** Kilograms above the certified maximum take-off mass (0 when within limits). */
export function overweightKg(massKg, maxKg = MAX_TAKEOFF_MASS_KG) {
  return isOverweight(massKg, maxKg) ? massKg - maxKg : 0;
}
