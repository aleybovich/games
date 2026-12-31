// The places of the endless world that have units: launch sites, radars, ammunition dumps, batteries (places.js). What every one of
// them has in common: a few numbers in the ledger (state.front), and units in the field only while the helicopter is
// near. What happens to those is written back every second, so nothing is lost when they go back to numbers. Pure.
import { GROUND, WORLD } from './config.js';
import { BATTERIES, DUMPS, LAUNCH_SITES, RADARS } from './places.js';
import { addEntity, spawnUnit } from './spawn.js';

/** Every place with units. holderAt(front, n) is what the ledger has of number n. */
export const POSTS = [...LAUNCH_SITES, ...RADARS, ...DUMPS, ...BATTERIES];
export function holderAt(front, n) {
  if (n < LAUNCH_SITES.length) return front.sites[n];
  const k = n - LAUNCH_SITES.length;
  if (k < RADARS.length) return front.radars[k];
  const d = k - RADARS.length;
  return d < DUMPS.length ? front.dumps[d] : front.batteries[d - DUMPS.length];
}
export const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const unitAt = (place, k) => ({ x: place.x + place.units[k][1], z: place.z + place.units[k][2] });

/** What Control knows of from the first day; the small guards have to be found. */
const PLOTTED = new Set(['launcher', 'depot', 'radar', 'strela', 'tor', 'pantsir']);
const PEACEFUL = new Set(['launcher', 'depot', 'radar', 'artillery']);
/**
 * A unit in the ledger: hp, missiles, known (it is on the map), back (the hour a destroyed one may be replaced, 0: it
 * stands), ent (its entity while the place is awake, or 0), sent (at a launch site, of a destroyed one: 0 not on its way
 * yet, 1 on a lorry, 2 the lorry is there).
 */
export const newUnit = kind => ({ hp: GROUND[kind].hp, missiles: GROUND[kind].missiles || 0, known: PLOTTED.has(kind), back: 0, ent: 0, sent: 0 });
/** How many units of a kind stand at a place, and how many there should be. */
export function standing(place, holder, kind) {
  let n = 0;
  for (let k = 0; k < place.units.length; k++) if (place.units[k][0] === kind && !holder.units[k].back) n += 1;
  return n;
}
export const planned = (place, kind) => place.units.reduce((sum, unit) => sum + (unit[0] === kind ? 1 : 0), 0);

// ---- which radar is whose ---------------------------------------------------------------------------------------

const radarOf = new Map(RADARS.flatMap((radar, i) => radar.covers.map(id => [id, i])));
/** Whether the radar of a place's area stands. */
export function hasRadar(front, placeId) {
  const i = radarOf.get(placeId);
  return i !== undefined && !front.radars[i].units[0].back;
}
const LINKED = new Set(['tor', 'pantsir']);
/** How well air defence at a place is told of the helicopter: 1 by its radar, -1 its radar is gone, 0 it needs none. */
export const cueOf = (front, placeId, kind) => (LINKED.has(kind) ? (hasRadar(front, placeId) ? 1 : -1) : 0);

// ---- in the field -----------------------------------------------------------------------------------------------

export const entOf = (state, id) => { for (let i = 0; i < state.ents.length; i++) if (state.ents[i].id === id) return state.ents[i]; return null; };
function putUnit(state, map, place, unit, k) {
  const kind = place.units[k][0], spot = unitAt(place, k);
  if (unit.back) {
    // what is left of it still stands there, burnt out
    const wreck = addEntity(state, kind, 'ground', spot.x, map.heightAt(spot.x, spot.z), spot.z, 0);
    Object.assign(wreck, { alive: false, hp: 0, burning: true, deadT: 99, look: k % 2 });
    wreck.ai.mode = 'wreck';
    unit.ent = wreck.id;
    return;
  }
  const ent = spawnUnit(state, map, { kind, x: spot.x, z: spot.z, headingDeg: 340 + k * 13, known: unit.known });
  if (!ent) return;                                    // (air defence with the threats off)
  ent.hp = unit.hp;
  ent.look = k % 2;                                    // (two stacks side by side differ)
  ent.missiles = unit.missiles;
  ent.ai.cue = cueOf(state.front, place.id, kind);
  unit.ent = ent.id;
}
export function takeAway(state, unit) {
  const at = state.ents.findIndex(ent => ent.id === unit.ent);
  if (at >= 0) state.ents.splice(at, 1);
  if (state.heli.targetId === unit.ent) state.heli.targetId = 0;
  unit.ent = 0;
}
/** What has become of the units in the field, written into the ledger. lost(k, kind): called for each that was destroyed since. */
export function note(state, place, holder, lost) {
  for (let k = 0; k < holder.units.length; k++) {
    const unit = holder.units[k], ent = unit.ent ? entOf(state, unit.ent) : null;
    if (!ent) { unit.ent = 0; continue; }
    unit.known = unit.known || ent.known;
    if (ent.alive) {
      unit.hp = ent.hp;
      unit.missiles = ent.missiles;
      ent.ai.cue = cueOf(state.front, place.id, ent.kind);
    } else if (!unit.back) lost(k, ent.kind);
  }
}
/** Somebody is shooting at it, or it at us: it is not taken off the field. */
export function isFought(state, unit) {
  for (const shot of state.shots) if (shot.owner === unit.ent || shot.target === unit.ent) return true;
  return false;
}
/** They have lost something, at a place: what they do about it is front-strikes.js's. */
export function rile(front, kind, at) {
  front.day.theirs[kind] = (front.day.theirs[kind] || 0) + 1;
  front.anger += WORLD.ANGER[kind] || 0;
  front.losses.push({ kind, x: Math.round(at.x), z: Math.round(at.z) });
  front.sore = { x: Math.round(at.x), z: Math.round(at.z) };
}
/** Puts a new one in the place of a destroyed one. */
export function replace(state, place, holder, k) {
  const unit = holder.units[k];
  takeAway(state, unit);
  Object.assign(unit, newUnit(place.units[k][0]), { known: unit.known });
}
/** Puts the units in the field when the helicopter is near, and takes them away when it is far. */
export function wakeOrSleep(state, map, place, holder) {
  const { front, heli } = state, range = away(heli, place), awake = holder.units.some(unit => unit.ent);
  if (range < WORLD.WAKE_M) {
    if (!awake && front.hours - holder.leftAt > WORLD.RELOAD_H) holder.units.forEach((unit, k) => { unit.missiles = GROUND[place.units[k][0]].missiles || 0; });
    // one unit at a time: the ground it stands on may have to be worked out first
    const k = holder.units.findIndex((unit, at) => !unit.ent && !(state.options.threats === 'off' && !PEACEFUL.has(place.units[at][0])));
    if (k >= 0) putUnit(state, map, place, holder.units[k], k);
  } else if (awake && range > WORLD.SLEEP_M && !holder.units.some(unit => unit.ent && isFought(state, unit))) {
    for (const unit of holder.units) if (unit.ent) takeAway(state, unit);
    holder.leftAt = front.hours;
  }
}
