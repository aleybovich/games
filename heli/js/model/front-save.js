// Keeping the endless world between visits. Two things are saved together: the whole state, to go on from the very
// moment, and what lasts of it (the ledger, the places, the store, the hour), which is enough to go on from a base when
// the state is from a version of the game that had it otherwise. Pure: the storage is passed in.
import { current } from './region.js';
import { FRONTS } from '../regions/list.js';
import { newBorder } from './front-border.js';
import { GROUND_KEY, groundFor, isAtWar, isStale, readGround, saveGround, showWar } from './front-war.js';
import { newFpv } from './fpv.js';
import { newFighter } from './fighter.js';
import { mendGuard } from './guard.js';
import { GUARDS } from './guard-posts.js';
import { HELI, STEP_S, WORLD } from './config.js';
import { CRASH, heliContact } from './obstacles.js';
import { ASSETS, BASES, LAUNCH_SITES } from './places.js';
import { newHeli, newState } from './state.js';
import { createSim, stepSim } from './sim.js';
import { nearestBase } from './flight.js';
import { LEDGER_VERSION, newHelicopter, newLedger } from './front.js';
import { newHull } from './wingman.js';
import { POSTS, holderAt } from './front-units.js';

const { id } = current();
const keyOf = region => 'shahedhunter.world.v1' + (region === 'south' ? '' : '.' + region);
export const WORLD_KEY = keyOf(id);
const belongsHere = saved => saved && ('region' in saved ? saved.region : 'south') === id;
/** Goes up by one whenever something in the state changes its meaning; what is missing from it is noticed anyway. */
export const STATE_VERSION = 3;

/** The world as text. */
export function packWorld(state) {
  const { events, heli } = state, base = nearestBase(state, heli.x, heli.z, true);
  const places = {};
  for (const asset of state.assets) places[asset.id] = asset.hp;
  state.events = [];
  const text = JSON.stringify({
    region: id, v: STATE_VERSION, kept: { front: state.front, places, store: state.store + heli.aam, hour: state.hour, baseId: base ? base.id : WORLD.FIRST_BASE, kills: state.kills, score: state.score }, state,
  });
  state.events = events;
  return text;
}
/** Returns whether it was kept: the world and the war of all fronts, or neither. */
export function saveWorld(storage, state) {
  let was = null, changed = false;
  try {
    if (isStale(storage, state)) return false;
    was = storage.getItem(WORLD_KEY);
    storage.setItem(WORLD_KEY, packWorld(state));
    changed = true;
    saveGround(storage, state.front.ground);
    return true;
  } catch (error) {                    // private mode or full: play on unsaved
    if (changed) try { if (was === null) storage.removeItem(WORLD_KEY); else storage.setItem(WORLD_KEY, was); } catch (worse) { /* the newer one stays */ }
    return false;
  }
}
/** Everything begins anew: the war is one for all fronts, so the world of each goes with it. (A region without a part in it has only its own.) Returns whether it is all gone. */
export function forgetWar(storage) {
  const keys = isAtWar ? [GROUND_KEY, ...FRONTS.map(front => keyOf(front.id))] : [WORLD_KEY];
  try {
    for (const key of keys) storage.removeItem(key);
    return keys.every(key => storage.getItem(key) === null);
  } catch (error) { return false; }
}
/** What is kept: { region, v, kept, state, ground (the war of all fronts, if it was kept) }, or null when there is nothing that can be used. */
export function readWorld(storage) {
  try {
    const saved = JSON.parse(storage.getItem(WORLD_KEY));
    if (!belongsHere(saved)) return null;
    const { kept } = saved, ground = readGround(storage);
    if (ground) saved.ground = ground;
    return kept && kept.front && typeof kept.places === 'object' && kept.places && Number.isFinite(kept.hour) && Number.isFinite(kept.store) ? saved : null;
  } catch (error) { return null; }
}

/** A state from an earlier version gets what there is now and was not then, whole and as new, and flies on. */
function upgrade(saved, map) {
  const front = saved.state && saved.state.front;
  if (!front || !Array.isArray(front.sites)) return;
  if (saved.v === 1) fromFirst(saved, front, newLedger());
  if (saved.v === 2) fromSecond(saved, front, newLedger());
  if (!front.fpv) front.fpv = newFpv();
  if (saved.v === 3 && !front.border) front.border = newBorder();
  if (saved.v === 3 && !(front.guard && front.guard.units.length === GUARDS.length && front.guard.units.every((unit, n) => unit.id === GUARDS[n].id))) front.guard = mendGuard(front.guard, front.hours);
  if (front.guard && !front.guard.f16) front.guard.f16 = newFighter();
  front.ground = groundFor(saved.state.seed, saved.ground, front.ground);
  front.losses ??= [];
  withNewBases(saved.state, map);
  if (saved.state.crew === undefined) saved.state.crew = null;       // (the crews of the bases came later, and need nothing of the past)
}
/** The bases there are now, each as it was where the state has it. */
function withNewBases(state, map) {
  if (!Array.isArray(state.bases) || state.bases.length >= BASES.length) return;
  const was = new Map(state.bases.map(base => [base.id, base]));
  state.bases = BASES.map(base => was.get(base.id) || { id: base.id, name: base.name, kind: base.kind, x: base.x, y: map.heightAt(base.x, base.z), z: base.z, headingDeg: base.headingDeg, closedUntil: 0 });
}
/** Version 1 had no radars, dumps and convoys. */
function fromFirst(saved, front, fresh) {
  for (const key of ['radars', 'dumps', 'convoys', 'convoysMade', 'calmT']) front[key] = fresh[key];
  front.sites.forEach((site, i) => {
    site.nextAt = 0;
    delete site.refill;
    site.units.forEach(unit => { unit.sent = 0; });
    if (fresh.sites[i]) site.units.push(...fresh.sites[i].units.slice(site.units.length));
  });
  saved.v = 2;
}
/** Version 2: nobody hit back. */
function fromSecond(saved, front, fresh) {
  for (const key of Object.keys(fresh)) if (front[key] === undefined) front[key] = fresh[key];
  if (saved.state.wing) saved.state.wing = { ...newHull(), ...saved.state.wing };
  front.v = LEDGER_VERSION;
  saved.v = 3;
}
const sameKeys = (thing, fresh) => Boolean(thing) && typeof thing === 'object' && Object.keys(fresh).every(key => thing[key] !== undefined);
const sameSpots = (list, places) => Array.isArray(list) && list.length === places.length && places.every((place, i) => list[i].id === place.id && Math.hypot(list[i].x - place.x, list[i].z - place.z) < 1);
const sound = (thing, fresh) => Object.keys(fresh).every(key => typeof fresh[key] !== 'number' || Number.isFinite(thing[key]));
/** Whether a saved state is one this version can fly on from. */
function flies(saved) {
  const { state } = saved;
  if (saved.v !== STATE_VERSION || !sameKeys(state, newState()) || !sameKeys(state.heli, newHeli()) || !sound(state, newState()) || !sound(state.heli, newHeli())) return false;
  if (!sameSpots(state.bases, BASES) || !sameSpots(state.assets, ASSETS) || !state.mission || state.mission.id !== 'world' || !state.front) return false;
  const { front } = state;
  return sameKeys(front, newLedger()) && front.sites.length + front.radars.length + front.dumps.length + front.batteries.length === POSTS.length
    && POSTS.every((place, i) => { const holder = holderAt(front, i); return holder.id === place.id && holder.units.length === place.units.length; })
    && Array.isArray(state.ents) && state.ents.every(ent => Number.isFinite(ent.x + ent.y + ent.z));
}
/** Flies a copy on for a little over a second: what is missing deeper down throws here, not in the pilot's hands. */
function tried(map, state) {
  const copy = JSON.parse(JSON.stringify(state)), input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
  for (let i = 0; i < 70; i++) stepSim(copy, map, input, STEP_S);
  return Number.isFinite(copy.heli.x + copy.heli.y + copy.heli.z);
}
/** A helicopter that was left standing where a later version of the game has put something goes to the middle of the nearest pad. */
function offWhatIsNew(state, map) {
  const { heli } = state;
  if (!heli.landed || heliContact(state, map).what !== CRASH) return;
  const base = nearestBase(state, heli.x, heli.z, true) || state.bases[0];
  Object.assign(heli, { x: base.x, z: base.z, y: base.y + HELI.GEAR_HEIGHT_M, yaw: base.headingDeg * Math.PI / 180, baseId: base.id });
  state.tanker = null;
  state.crew = null;
}
/** The state to go on with, from what readWorld gave. options: as createSim's. A helicopter that was lost is replaced. */
export function resumeWorld(map, saved, options = {}) {
  if (!belongsHere(saved)) return null;
  let state = null;
  try { upgrade(saved, map); state = flies(saved) && tried(map, saved.state) ? saved.state : null; } catch (error) { state = null; }
  if (!state) {
    const kept = BASES.some(base => base.id === saved.kept.baseId) ? saved.kept : { ...saved.kept, baseId: WORLD.FIRST_BASE };
    state = createSim(map, 'world', { ...options, kept, ground: saved.ground });
    Object.assign(state.kills, saved.kept.kills);
    state.score = Number(saved.kept.score) || 0;
    return state;
  }
  for (const key of ['threats', 'fuel', 'aim', 'raids']) if (options[key]) state.options[key] = options[key];
  state.events = [];
  showWar(map, state);
  state.heli.auto = null;
  if (state.heli.alive && !(state.heli.crashT > 0) && !state.front.down) { offWhatIsNew(state, map); return state; }
  if (!state.front.down) state.front.lost += 1;
  newHelicopter(state, map);
  return state;
}
