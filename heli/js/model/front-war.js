// The ground war (model/ground/, a sealed piece) and the endless world: the world's clock moves the war on, what is lost in the world is
// told to it, its line is written into the map's own layer of held ground, and what it reports is said on the radio. Pure, but for that layer.
//
//   front.ground  the war of all fronts as ground/index.js keeps it, or null in a region it does not know
//   front.losses  what they have lost since the war was last told: { kind, x, z } (front-units.js: rile)
//
// All fronts are one war. It is saved with each world, and once more by itself (GROUND_KEY), which is the one that counts: so the line
// has moved here when the player comes back from another front.
import { current } from './region.js';
import { BASES, DUMPS, LAUNCH_SITES } from './places.js';
import { COVER } from './mapdata.js';
import { radio } from './spawn.js';
import { POSTS, entOf, holderAt } from './front-units.js';
import { killEntity } from './weapons.js';
import { hasFront, hotLanes, mendWar, newWar, newsOf, paintHeld, statusOf, stepWar, versionOf } from './ground/index.js';
import { lanesOf } from './ground/fronts.js';
import { wordsOf } from './front-war-words.js';

const { id } = current();
export const GROUND_KEY = 'shahedhunter.ground.v1';

/** The war to go on with: the first of those kept that can be read, or a new one. */
export const groundFor = (seed, ...kept) => (hasFront(id) ? kept.reduce((war, one) => war || mendWar(one), null) || newWar(seed) : null);

// ---- the line on the map ----------------------------------------------------------------------------------------

const shown = new WeakMap();
/** A map's held ground as it was baked, and where the war's line of the first day, which is rounded off a little, says otherwise. */
function firstDay(map) {
  const layer = map.layers[COVER.occupied], baked = layer.slice(), first = new Uint8Array(layer.length), odd = [];
  paintHeld(newWar(1), id, first, 0);
  for (let i = 0; i < first.length; i++) if (first[i] !== baked[i]) odd.push(i);
  return { baked, first: Uint8Array.from(odd, i => first[i]), odd: Uint32Array.from(odd), front: null, version: 0 };
}
/** For the loading screen: what the war needs once for a map, a tenth of a second and more. */
export function readyWar(map) {
  if (hasFront(id) && !shown.has(map)) shown.set(map, firstDay(map));
}
/**
 * Writes the line of a state's war into the map; without a war (a mission) the map is as it was baked. Where the line has not moved
 * the map stays as it was, spits and islands too. map.heldMark goes up by one whenever anything has changed: whoever draws the line watches it.
 */
export function showWar(map, state) {
  const ground = state.front ? state.front.ground : null;
  let was = shown.get(map);
  if (!was) {
    if (!ground) return;
    shown.set(map, was = firstDay(map));
  }
  const layer = map.layers[COVER.occupied], front = ground ? ground.fronts.find(one => one.id === id) : null;
  if (!front) {
    if (was.front) { layer.set(was.baked); map.heldMark = (map.heldMark || 0) + 1; }
    was.front = null;
    return;
  }
  // (another state, after a rewind or in a copy: its versions are not this one's)
  if (was.front === front && was.version === versionOf(ground, id)) return;
  const done = paintHeld(ground, id, layer, was.front === front ? was.version : 0);
  was.front = front;
  was.version = versionOf(ground, id);
  if (!done) return;
  for (let k = 0; k < was.odd.length; k++) if (layer[was.odd[k]] === was.first[k]) layer[was.odd[k]] = was.baked[was.odd[k]];
  map.heldMark = (map.heldMark || 0) + 1;
}

// ---- what the war is told ---------------------------------------------------------------------------------------

const SOON_H = 1;                              // what is out of work is told again long before this has passed
const HELP_OF = { truck: 'lorries', lorry: 'lorries', radar: 'radars', artillery: 'howitzers' };
/** What stands and what does not, on either side, and what they have lost since the last time. */
function helpFrom(state) {
  const { front } = state, help = {}, add = (key, one, hours) => { (help[key] ||= []).push({ x: one.x, z: one.z, n: 1, hours }); };
  for (const lost of front.losses) if (HELP_OF[lost.kind]) add(HELP_OF[lost.kind], lost);
  front.losses.length = 0;
  front.dumps.forEach((dump, i) => { if (dump.out) add('dumps', DUMPS[i], SOON_H); });
  front.sites.forEach((site, i) => { if (site.out) add('launchers', LAUNCH_SITES[i], SOON_H); });
  for (const base of state.bases) if (base.closedUntil > state.t && !isLost(front.ground, base.id)) add('basesClosed', base, SOON_H);
  for (const asset of state.assets) if (asset.hp <= 0) add(asset.kind === 'power' ? 'powerDown' : 'yardsDown', asset, SOON_H);
  return help;
}

// ---- the attacks, for the map and for Control's advice -----------------------------------------------------------

const FEW = 2;
/** The attacks on this front, theirs and ours: { id, side, phase, name, x, z, hours left, vehicles, broken (hardly a vehicle is left), crossing }. */
export const attacksOf = front => (front.ground ? hotLanes(front.ground, id).map(({ laneId, side, phase, x, z, hoursLeft, vehicles, crossing, place }) => ({
  id: laneId, side, phase, x, z, hours: hoursLeft, vehicles, crossing, broken: vehicles < FEW, name: `${side === 'them' ? 'Attack' : 'Our attack'} ${place.km < 1.5 ? 'at' : 'near'} ${place.name}`,
})) : []);

// ---- what the war does here -------------------------------------------------------------------------------------

const LOST = 2, PLACES = [...BASES, ...POSTS];
/** Whether the line stands over one of the war's places: a base of ours, or a site of theirs. */
export function isLost(ground, placeId) {
  const front = ground && ground.fronts.find(one => one.id === id);
  if (!front) return false;
  const i = lanesOf(id).sites.findIndex(site => site.id === placeId);
  return i >= 0 && front.sites[i][1] === LOST;
}
const LOST_FOR_S = 90;
/** A base the line has gone over is closed for as long as it stays there. (The last one that is open never is: there has to be one to fly from.) */
export function closeLost(state) {
  for (const base of state.bases) if (isShutOff(state, base)) base.closedUntil = Math.max(base.closedUntil, state.t + LOST_FOR_S);
}
const isShutOff = (state, base) => isLost(state.front.ground, base.id) && state.bases.some(one => one !== base && one.closedUntil <= state.t);

/** What of theirs the line has gone over is gone, and nothing new comes there while it stays so. */
function closeTaken(state) {
  const { front } = state;
  POSTS.forEach((place, n) => {
    if (!isLost(front.ground, place.id)) return;
    for (const unit of holderAt(front, n).units) {
      const ent = unit.ent && !unit.back ? entOf(state, unit.ent) : null;
      if (ent && ent.alive) killEntity(state, ent, 'guns');
      unit.back = Math.max(unit.back, front.hours + SOON_H);
      unit.sent = 0;
    }
  });
}
/** The war goes on by so many hours of the world. quiet: nobody hears of it (the hours between two helicopters). */
export function tickWar(state, map, hours, quiet = false) {
  const { front } = state;
  if (!front.ground) { front.losses.length = 0; return; }
  stepWar(front.ground, hours, id, helpFrom(state));
  showWar(map, state);
  closeLost(state);
  closeTaken(state);
  for (const news of newsOf(front.ground)) {
    const text = quiet ? '' : wordsOf(news, id, PLACES);
    if (text) radio(state, text);
  }
}

// ---- keeping it -------------------------------------------------------------------------------------------------

/** The war kept for all fronts, or null. */
export function readGround(storage) {
  try { return JSON.parse(storage.getItem(GROUND_KEY)) || null; } catch (error) { return null; }
}
export const saveGround = (storage, ground) => { if (ground) storage.setItem(GROUND_KEY, JSON.stringify(ground)); };
/** Whether this region has a part in the war at all. */
export const isAtWar = hasFront(id);
/** Whether the war that is kept has gone past this one in another window: begun anew, or with a front over that is not over here. (One that cannot be read does not count.) */
export function isStale(storage, state) {
  const { ground } = state.front, kept = ground ? mendWar(readGround(storage)) : null;
  return Boolean(kept && (kept.seed !== ground.seed || kept.fronts.some((front, i) => front.over && !(ground.fronts[i].over && ground.fronts[i].over[0] === front.over[0]))));
}
/** How many fronts are over in a flight. */
export const frontsOver = front => (front && front.ground ? front.ground.fronts.filter(one => one.over).length : 0);
/** How the war stands that is kept, for the title (ground/end.js: statusOf), or null when there is none. */
export function keptStatus(storage) {
  const war = hasFront(id) ? mendWar(readGround(storage)) : null;
  return war ? statusOf(war) : null;
}
/** How this front and the war stand in a flight: { here, over (this front's end or the war's), war }, or null. */
export function endHere(front) {
  if (!front || !front.ground) return null;
  const war = statusOf(front.ground), here = war.fronts.find(one => one.id === id);
  return { here, war, over: war.over || here.over };
}
/** Whether there is nothing left to fight for here. */
export const isOver = front => Boolean(front && front.ground && (front.ground.over || front.ground.fronts.find(one => one.id === id).over));
