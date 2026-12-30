// What touching a solid thing does. The world (world.js) says what stands where; here is the helicopter's own shape,
// the verdict when it meets a wall, a stem, leaves or a roof, what is left of the thing that was hit (a burnt-out
// lot, a felled tree, a landmark's damage), and the look along the flight path that calls an obstacle. Pure: every
// answer comes from the state and the map, never from what has been drawn.
import { HELI, SOLID, FLIGHT } from './config.js';
import { clamp } from './rng.js';
import { worldOf, lotKey, TALLEST_M } from './world.js';
import { RUIN_SHARE } from './town-hull.js';
import { ballTouches, discTouches, planDistance, holds, before, HARD, CROWN } from './solids.js';

// ---- the helicopter's shape: balls along the fuselage and the tail, and the rotor's disc. Each ball is
// [metres ahead of the rotor mast, metres above the helicopter's own height (heli.y), radius].
export const BODY = [
  [5.0, -0.9, 1.0], [3.3, -0.8, 1.3], [1.2, -0.6, 1.5], [-1.0, -0.6, 1.5], [-3.0, -0.3, 1.2],
  [-5.0, 0.3, 0.7], [-7.0, 0.4, 0.6], [-9.0, 0.6, 0.6], [-10.4, 1.9, 1.6],
];
export const ROTOR_UP_M = 1.82;       // the disc's middle over heli.y
export const ROTOR_HALF_THICK_M = 0.3;
const BELLY_M = 1.5;                  // the fuselage's underside under heli.y
const HIGH_AGL_M = 95, HIGH_SLACK_M = 20;   // above this over the ground (less the slack, for ground that rises) no roof or tree is in question
const BODY_HALF_M = 1.6;              // half the fuselage's width, at its widest
const REACH_M = 13;                   // nothing of the helicopter is further than this from heli.x, heli.z
const found = [];

export const NONE = 0, CRASH = 1, STRIKE = 2, BUMP = 3;
/** The verdict of heliContact: what (NONE, CRASH, STRIKE: blades in leaves, BUMP: wheels on a roof), the solid, and where. */
export const contact = { what: NONE, solid: null, x: 0, y: 0, z: 0, top: 0, cause: '' };

function verdict(what, solid, x, y, z, cause) {
  contact.what = what; contact.solid = solid; contact.x = x; contact.y = y; contact.z = z; contact.cause = cause;
  return contact;
}

/** True when any part of a helicopter standing at (x, y, z), nose along yaw, is inside the solid. */
export function shapeTouches(s, x, y, z, yaw, pitch, roll) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), tilt = Math.sin(pitch);
  for (let i = 0; i < BODY.length; i++) {
    const b = BODY[i];
    if (ballTouches(s, x + fx * b[0], y + b[1] + b[0] * tilt, z + fz * b[0], b[2])) return true;
  }
  // the disc leans with the helicopter: up toward the nose by the pitch, down toward the low wing by the bank
  const tp = Math.tan(pitch), tr = Math.tan(roll), rx = Math.cos(yaw), rz = Math.sin(yaw);
  return discTouches(s, x, y + ROTOR_UP_M, z, HELI.ROTOR_RADIUS_M, ROTOR_HALF_THICK_M, tp * fx - tr * rx, tp * fz - tr * rz);
}

/**
 * What the helicopter is touching now: contact.what is NONE, CRASH (a wall, a mast, a span, a stem, leaves at
 * speed, the fuselage deep in a crown), BUMP (wheels gently on a flat roof) or STRIKE (blades in leaves, slowly).
 * A hard thing outranks leaves. Nothing is changed here: flight.js acts on the verdict.
 */
export function heliContact(state, map) {
  const heli = state.heli;
  contact.what = NONE; contact.solid = null;
  const ground = map.heightAt(heli.x, heli.z);
  if (heli.y - ground > TALLEST_M + 10) return contact;
  const world = worldOf(map);
  const x = heli.x, y = heli.y, z = heli.z;
  // well over the roofs and the trees only a mast, a chimney or a cooling tower reaches: the world looks those up
  // without working the towns out
  if (y - ground > HIGH_AGL_M && world.topIn(state, x, z, REACH_M, y - ground - HIGH_SLACK_M) < y - 8) return contact;
  world.near(state, x, z, REACH_M, found, true);
  return contactAmong(found, heli);
}
/**
 * heliContact's verdict on a list of solids, whatever order they come in: of everything the helicopter touches,
 * a wall, a stem or leaves at speed outranks a roof under the wheels, and a roof outranks leaves brushed slowly;
 * among equals the one whose middle is nearest the mast is the one that was hit, and of two as near, the one
 * that comes first in the solids' own order (solids.js: before).
 */
export function contactAmong(solids, heli) {
  contact.what = NONE; contact.solid = null;
  const x = heli.x, y = heli.y, z = heli.z;
  const fast = Math.hypot(heli.speed, heli.vs) > SOLID.CROWN_CRASH_MS;
  let best = null, bestRank = 0, bestAway = 0;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (s.y0 > y + 6 || s.y1 < y - 4) continue;
    if (!shapeTouches(s, x, y, z, heli.yaw, heli.pitch, heli.roll)) continue;
    const rank = s.soft === CROWN && !fast && !deepIn(s, x, y, z) ? 1 : s.soft === HARD && roofUnder(s, heli) ? 2 : 3;
    const away = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
    if (best && (rank < bestRank || (rank === bestRank && (away > bestAway || (away === bestAway && !before(s, best)))))) continue;
    best = s; bestRank = rank; bestAway = away;
  }
  if (!best) return contact;
  if (bestRank === 1) return verdict(STRIKE, best, x, y, z, best.what);
  if (bestRank === 2) {
    const gentle = -heli.vs <= SOLID.ROOF_SINK_MS && Math.abs(heli.speed) <= SOLID.ROOF_SPEED_MS;
    contact.top = best.y1;
    return verdict(gentle ? BUMP : CRASH, best, x, y, z, best.what);
  }
  return verdict(CRASH, best, x, y, z, best.what);
}
/** True when the fuselage has sunk SOLID.WOOD_DEEP_M into a crown: more leaves over it than a rotor cuts through. */
const deepIn = (s, x, y, z) => y - BELLY_M < s.y1 - SOLID.WOOD_DEEP_M && Math.hypot(s.x - x, s.z - z) < s.r;

/**
 * The top (world metres) of the flat roof the helicopter's wheels are over and not below, or -Infinity when
 * there is none: settling is made as gentle over a roof as over the ground, and after a bump the helicopter is
 * held a metre over it (flight.js).
 */
export function roofBelow(state, map) {
  const heli = state.heli, wheels = heli.y - HELI.GEAR_HEIGHT_M;
  if (wheels - map.heightAt(heli.x, heli.z) > TALLEST_M + 10) return -Infinity;
  worldOf(map).near(state, heli.x, heli.z, 1, found, false);
  let top = -Infinity;
  for (let i = 0; i < found.length; i++) {
    const s = found[i];
    if (s.soft !== HARD || s.open || Math.min(s.hx, s.hz) < SOLID.ROOF_LEAST_M || s.y1 > wheels + SOLID.ROOF_BAND_M) continue;
    if (s.y1 > top && planDistance(s, heli.x, heli.z) < 0.5) top = s.y1;
  }
  return top;
}
/** True when the helicopter's wheels are coming down onto the flat top of a solid, not flying into its side. */
function roofUnder(s, heli) {
  if (s.open || Math.min(s.hx, s.hz) < SOLID.ROOF_LEAST_M) return false;
  if (heli.y - HELI.GEAR_HEIGHT_M < s.y1 - SOLID.ROOF_BAND_M) return false;
  return planDistance(s, heli.x, heli.z) < 0.5;
}

// ---- what the thing that was hit is left as. Ruined lots and felled trees are lists in the state, each with a
// mark that changes whenever the list does (world.js reads the mark to know its solids are stale; the scenery to
// know its tiles are).

/** The state's lists of what has burnt and fallen, made the first time anything does. */
function listOf(state, name) {
  return state[name] || (state[name] = { mark: 0, list: [] });
}
function addTo(state, name, entry, key, most) {
  const kept = listOf(state, name);
  for (let i = 0; i < kept.list.length; i++) if (kept.list[i][key] === entry[key]) return false;
  kept.list.push(entry);
  if (kept.list.length > most) {
    // more than are remembered: the one farthest from the helicopter is forgotten (it stands again, out of sight),
    // never the one that has just burnt
    const heli = state.heli, list = kept.list;
    let far = 0, farthest = -1;
    for (let i = 0; i < list.length - 1; i++) {
      const away = Math.hypot(list[i].x - heli.x, list[i].z - heli.z);
      if (away > farthest) { farthest = away; far = i; }
    }
    list.splice(far, 1);
  }
  // (a mark that is never 0 and never the same for two different lists of one sortie)
  kept.mark = ((Math.imul(kept.mark, 31) + Math.round(entry.x * 7 + entry.z * 13) + kept.list.length) | 0) || 1;
  return true;
}

/**
 * Something came down on, or flew into, a solid: the building burns out, the tree falls, the landmark takes a
 * heavy hit. solid: what world.js gave (its `own` says whose it is). Returns 'lot', 'tree', 'asset' or ''.
 */
export function wreck(state, solid, strikeAsset = null) {
  const own = solid ? solid.own : null;
  if (!own) return '';
  if (own.lot) {
    if (own.burnt) return '';
    // (h: how high what is left of it stands, where its fire is seen)
    const h = Math.max(3, (solid.y1 - own.y) * RUIN_SHARE);
    if (addTo(state, 'ruins', { lot: own.lot, x: own.x, y: own.y, z: own.z, h, t: state.t }, 'lot', SOLID.RUINS_KEPT)) {
      state.events.push({ type: 'ruin', x: own.x, y: own.y, z: own.z, what: solid.what });
    }
    return 'lot';
  }
  if (own.tree) {
    if (addTo(state, 'felled', { tree: own.tree, x: own.x, y: own.y, z: own.z }, 'tree', SOLID.FELLED_KEPT)) {
      state.events.push({ type: 'felled', x: own.x, y: own.y, z: own.z });
    }
    return 'tree';
  }
  if (own.asset) {
    if (strikeAsset) strikeAsset(own.asset);
    return 'asset';
  }
  return '';
}

/**
 * The debrief's line for a helicopter lost to a solid thing, or '' when it was lost to something else. With the
 * state's assets it also says what became of a landmark flown into.
 */
export function solidLine(heli, assets = null) {
  if (heli.cause !== 'solid') return '';
  const line = 'You flew into ' + (heli.causeWhat || 'something solid') + '.';
  const asset = heli.causeAsset && assets ? assets.find(one => one.id === heli.causeAsset) : null;
  return asset ? line + (asset.hp > 0 ? ' It is burning.' : ' It is destroyed.') : line;
}

function assetOf(state, id) {
  for (let i = 0; i < state.assets.length; i++) if (state.assets[i].id === id) return state.assets[i];
  return null;
}
/**
 * A fire that lasts, where a landmark was hit (the scenery shows state.fires as it shows the burnt-out lots). A
 * hit beside one that still burns feeds it; the oldest goes when there are more than SOLID.FIRES_KEPT.
 */
export function lightFire(state, x, y, z, size) {
  const fires = state.fires;
  for (let i = 0; i < fires.length; i++) {
    const fire = fires[i];
    if (Math.hypot(fire.x - x, fire.y - y, fire.z - z) > SOLID.FIRE_JOIN_M) continue;
    fire.size = Math.min(SOLID.FIRE_MOST_M, Math.max(fire.size, size) + 0.5);
    fire.t = state.t;
    return;
  }
  fires.push({ x, y, z, size, t: state.t });
  if (fires.length > SOLID.FIRES_KEPT) fires.shift();
}
/**
 * A landmark takes a heavy hit: it loses `hp`, burns where it was hit (when the place is given), and says so when
 * it is gone. by: 'enemy' (a drone on its mark), 'crash' (the helicopter flew into it) or 'own' (the helicopter's
 * own fire); the debrief tells them apart. Returns the asset, or null when the state has none by that id. The
 * missions end the sortie when one they defend is gone.
 */
export function hitAsset(state, id, hp, by = 'enemy', x = NaN, y = 0, z = 0, fireM = SOLID.HIT_FIRE_M) {
  const asset = assetOf(state, id);
  if (!asset) return null;
  const before = asset.hp;
  asset.hp = Math.max(0, asset.hp - hp);
  if (before > asset.hp) asset.by = by;
  if (x === x) lightFire(state, x, y, z, fireM);
  if (before > 0 && asset.hp <= 0) {
    if (asset.fires) for (const p of asset.fires) lightFire(state, p.x, p.y, p.z, SOLID.HIT_FIRE_M);
    state.events.push({ type: 'assetLost', asset: id, x: asset.x, z: asset.z });
  }
  return asset;
}
/**
 * The helicopter has flown, or fallen, into a solid: a building burns out, a tree falls, and a landmark takes at
 * least half of all it can take (model/config.js: CRASH_HP_SHARE), goes up in a large explosion and burns there.
 * Control says what became of it.
 */
export function heliInto(state, solid) {
  const heli = state.heli;
  wreck(state, solid, id => {
    const asset = assetOf(state, id);
    if (!asset) return;
    heli.causeAsset = id;
    const was = asset.hp;
    hitAsset(state, id, Math.ceil(asset.maxHp * SOLID.CRASH_HP_SHARE), 'crash', heli.x, heli.y - 1.5, heli.z, SOLID.CRASH_FIRE_M);
    state.events.push({ type: 'explode', x: heli.x, y: heli.y, z: heli.z, size: SOLID.CRASH_BLAST_M, kind: 'ground' });
    state.events.push({ type: 'impact', asset: id, x: heli.x, y: heli.y, z: heli.z });
    if (was > 0) {
      state.events.push({ type: 'radio', from: 'control', urgent: true, text: 'Control: a helicopter has gone into ' + asset.name + '. It is ' + (asset.hp > 0 ? 'burning.' : 'destroyed.') });
    }
  });
}
/**
 * The helicopter's own fire on a landmark: `kg` of warhead went off on or beside `solid` at (x, y, z). It burns
 * there, the crew is told at once, and the kilograms add up to heavy hits at the rate of a drone's warhead
 * (SOLID.HEAVY_HIT_KG to the hit). Nothing when the solid is no landmark's. fireM: how wide a fire one such hit lights.
 */
export function ownFireOn(state, solid, kg, x, y, z, fireM) {
  const asset = solid && solid.own && solid.own.asset ? assetOf(state, solid.own.asset) : null;
  if (!asset || asset.hp <= 0) return;
  if (state.t - asset.ownT > SOLID.CHECK_FIRE_AGAIN_S) {
    state.events.push({ type: 'radio', from: 'control', urgent: true, text: 'Check fire! You are hitting ' + (solid.what || asset.name) + '!' });
  }
  asset.ownT = state.t;
  lightFire(state, x, y, z, fireM);
  asset.wear += kg / SOLID.HEAVY_HIT_KG;
  while (asset.wear >= 1 && asset.hp > 0) {
    asset.wear -= 1;
    hitAsset(state, asset.id, SOLID.HEAVY_HIT_HP, 'own');
    state.events.push({ type: 'impact', asset: asset.id, x, y, z });
    if (asset.hp > 0) state.events.push({ type: 'radio', from: 'control', urgent: true, text: 'Control: cease fire! Your fire is wrecking ' + asset.name + '.' });
  }
}

/**
 * A warhead went off at (x, y, z): every building with a wall within `reachM` of it burns out, and a tree that
 * close falls. A landmark is not hurt by an enemy's warhead here (what costs it is a drone on its mark,
 * model/air-ai.js); the helicopter's own is another matter: with `ownKg` and `fireM` given, a landmark that close
 * takes it (ownFireOn), once however many of its parts are in reach.
 */
export function blastSolids(state, map, x, y, z, reachM, ownKg = 0, fireM = 0) {
  if (y - map.heightAt(x, z) > TALLEST_M + reachM) return;
  const world = worldOf(map);
  world.near(state, x, z, reachM, found, true);
  // (wreck changes the lists the world answers from, so what it found is gone over first)
  let n = 0, landmark = null;
  for (let i = 0; i < found.length; i++) {
    const s = found[i];
    if (!s.own || y > s.y1 + reachM || y < s.y0 - reachM) continue;
    if (planDistance(s, x, z) > (s.own.tree ? reachM * 0.5 : reachM)) continue;
    if (s.own.asset) landmark = landmark && before(landmark, s) ? landmark : s;
    else {
      // (kept in the solids' own order: the lists in the state must not depend on how the world found them)
      let k = n++;
      for (; k > 0 && before(s, struck[k - 1]); k--) struck[k] = struck[k - 1];
      struck[k] = s;
    }
  }
  for (let i = 0; i < n; i++) { wreck(state, struck[i]); struck[i] = null; }
  if (landmark && ownKg > 0) ownFireOn(state, landmark, ownKg, x, y, z, fireM);
}
const struck = [];
/** How far a warhead of `kg` burns buildings out round where it went off. */
export const ruinReachM = kg => Math.min(SOLID.RUIN_MOST_M, SOLID.RUIN_LEAST_M + Math.sqrt(Math.max(0, kg)));

// ---- walls in the way

/**
 * The first wall on the straight way from a to b: { t: the share of the way, solid } (the world's own object: use
 * it before asking again), or null. Leaves do not count.
 */
export function wallOnWay(state, map, ax, ay, az, bx, by, bz) {
  return worldOf(map).firstHit(state, ax, ay, az, bx, by, bz);
}
/**
 * True when neither the ground nor a wall stands between the helicopter's end of a line and the other. Walls
 * count within SOLID.SIGHT_M of either end: a wall hides what is behind it from close by, and whoever is close
 * behind it from what is far off (in the kilometres between it is a speck that hides nothing worth the looking).
 * A wall that the far end itself stands in or against does not hide it.
 */
export function clearSight(state, map, ax, ay, az, bx, by, bz) {
  if (!map.lineOfSight(ax, ay, az, bx, by, bz)) return false;
  const heli = state.heli;
  // from the helicopter's end outward
  const flip = Math.abs(bx - heli.x) + Math.abs(bz - heli.z) < Math.abs(ax - heli.x) + Math.abs(az - heli.z);
  const x0 = flip ? bx : ax, y0 = flip ? by : ay, z0 = flip ? bz : az;
  const x1 = flip ? ax : bx, y1 = flip ? ay : by, z1 = flip ? az : bz;
  // nothing stands higher than TALLEST_M over the ground: a line that climbs is only looked along while it is low
  // (from `from` to `to`, as shares of the way)
  const ceiling = TALLEST_M + SOLID.GROUND_SWELL_M;
  const low = Math.min(y0, y1) - Math.min(map.heightAt(x0, z0), map.heightAt(x1, z1));
  if (low > ceiling) return true;
  const rise = Math.abs(y1 - y0);
  const lowShare = rise > 1 ? Math.min(1, (ceiling - low) / rise) : 1;
  const from = y1 < y0 ? 1 - lowShare : 0, to = y1 < y0 ? 1 : lowShare;
  // the stretch by the helicopter, and the stretch by the far end: one look where they meet, else two
  const range = Math.hypot(x1 - x0, z1 - z0);
  const reach = range > SOLID.SIGHT_M ? SOLID.SIGHT_M / range : 1;
  if (reach >= 0.5) return !wallBetween(state, map, x0, y0, z0, x1, y1, z1, from, to);
  return !wallBetween(state, map, x0, y0, z0, x1, y1, z1, from, Math.min(to, reach))
    && !wallBetween(state, map, x0, y0, z0, x1, y1, z1, Math.max(from, 1 - reach), to);
}
/** A wall on the line from 0 to 1 between the shares `from` and `to` of it that does not hold the far end. */
function wallBetween(state, map, x0, y0, z0, x1, y1, z1, from, to) {
  if (to <= from) return false;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const hit = worldOf(map).firstHit(state, x0 + dx * from, y0 + dy * from, z0 + dz * from, x0 + dx * to, y0 + dy * to, z0 + dz * to);
  return Boolean(hit) && !holds(hit.solid, x1, y1, z1, SOLID.AGAINST_M);
}

/**
 * True when trees screen the helicopter from a radar at (ex, ey, ez) whose floor is `floorM`: leaves are clutter
 * as the ground is, so a tree that stands between the two, within SOLID.TREE_SCREEN_M of the helicopter, with its
 * top less than the floor under the line from the radar hides it, as ground that close under it would. A tree
 * beside the helicopter or behind it, as the radar looks, hides nothing. (Heat seekers are not asked: they see
 * the engines over the leaves.)
 */
export function treeScreen(state, map, ex, ey, ez, floorM) {
  const heli = state.heli;
  if (heli.agl > floorM + TALLEST_TREE_M) return false;
  const dx = ex - heli.x, dz = ez - heli.z, range = Math.hypot(dx, dz);
  if (range < 1) return false;
  const ux = dx / range, uz = dz / range, slope = (ey - heli.y) / range;
  const world = worldOf(map), reach = Math.min(range, SOLID.TREE_SCREEN_M);
  for (let along = 0; along < reach; along += SCREEN_STEP_M) {
    const mid = Math.min(reach, along + SCREEN_STEP_M * 0.5);
    world.near(state, heli.x + ux * mid, heli.z + uz * mid, SCREEN_STEP_M * 0.5 + WIDEST_CROWN_M, found, true);
    for (let i = 0; i < found.length; i++) {
      const s = found[i];
      if (s.soft !== CROWN) continue;
      // where along the line it stands, and how far off it
      const px = s.x - heli.x, pz = s.z - heli.z;
      const on = px * ux + pz * uz;
      if (on < -s.r || on > reach || Math.abs(px * uz - pz * ux) > s.r) continue;
      if (s.y1 >= heli.y + slope * Math.max(0, on) - floorM) return true;
    }
  }
  return false;
}
const TALLEST_TREE_M = 26;            // no tree's top stands higher over the ground than this
const WIDEST_CROWN_M = 12;            // nor is a crown wider across than twice this
const SCREEN_STEP_M = 50;             // the line is looked along in pieces of this

/**
 * The top (world metres) of the tallest thing an aircraft at (x, y, z) flying along `yaw` would pass within
 * SOLID.DRONE_LOOK_M of: roofs and walls for nearM ahead (asked only when it flies low enough to meet one),
 * masts and tall chimneys for farM. -Infinity when its way is clear. Trees do not count.
 */
export function topOnWay(state, map, x, y, z, yaw, nearM, farM) {
  const world = worldOf(map);
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), wide = SOLID.DRONE_LOOK_M;
  let top = -Infinity;
  const tall = world.tall();
  for (let i = 0; i < tall.length; i++) {
    // (an aircraft weaves as it flies: far ahead its way is a fan, not a line)
    const s = tall[i], rx = s.x - x, rz = s.z - z, along = rx * fx + rz * fz;
    if (s.y1 <= top || along < -wide - s.r || along > farM + s.r) continue;
    if (Math.abs(rx * fz - rz * fx) - s.r <= wide + SOLID.DRONE_SWING * Math.max(0, along)) top = s.y1;
  }
  if (y - map.heightAt(x, z) > HIGH_AGL_M) return top;
  // circles down the way that between them cover its whole width
  for (let d = 0; d <= nearM; d += wide * 1.5) {
    world.near(state, x + fx * d, z + fz * d, wide * 1.25, found, false);
    for (let i = 0; i < found.length; i++) if (found[i].y1 > top) top = found[i].y1;
  }
  return top;
}
/** True when an aircraft this high over its ground can meet nothing but a mast or a tall chimney. */
export const overTheRoofs = (map, x, y, z) => y - map.heightAt(x, z) > HIGH_AGL_M;

// ---- looking ahead

/**
 * Where along the straight way from (ax, az) to (bx, bz) something `wide` metres to either side first comes within
 * reach of a solid, as a share of the way: sweep.in (and sweep.out, where it is clear of it again). False when it
 * passes clear. In plan only: the caller holds the heights against each other.
 */
function sweeps(s, ax, az, bx, bz, wide) {
  const dx = bx - ax, dz = bz - az;
  if (s.round) {
    // the nearest the middle line comes to the solid's axis
    const length2 = dx * dx + dz * dz || 1e-9, reach = s.r + wide;
    const along = ((s.x - ax) * dx + (s.z - az) * dz) / length2;
    const px = ax + dx * along - s.x, pz = az + dz * along - s.z;
    const off2 = px * px + pz * pz;
    if (off2 > reach * reach) return false;
    const half = Math.sqrt((reach * reach - off2) / length2);
    sweep.in = along - half; sweep.out = along + half;
  } else {
    // in the box's own axes, against the box grown by the width
    const rx = ax - s.x, rz = az - s.z;
    const lx = rx * s.cos - rz * s.sin, lz = rx * s.sin + rz * s.cos;
    const mx = dx * s.cos - dz * s.sin, mz = dx * s.sin + dz * s.cos;
    let t0 = -Infinity, t1 = Infinity;
    for (let axis = 0; axis < 2; axis++) {
      const from = axis ? lz : lx, move = axis ? mz : mx, half = (axis ? s.hz : s.hx) + wide;
      if (Math.abs(move) < 1e-9) {
        if (Math.abs(from) > half) return false;
        continue;
      }
      const a = (-half - from) / move, b = (half - from) / move;
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 > t1) return false;
    sweep.in = t0; sweep.out = t1;
  }
  return sweep.out >= 0 && sweep.in <= 1;
}
const sweep = { in: 0, out: 0 };

const NO_FLOOR = -1e6;
/**
 * What lookAhead found: `what` is the thing to call ('a nine-storey block', '' when the way is clear), `floor` the
 * height (world metres) the tops of the trees ahead ask of the ground assist now, NO_FLOOR when there are none.
 */
export const ahead = { what: '', floor: NO_FLOOR, below: false, beside: false };
const CLIMB_LAG_S = 1 / HELI.CLIMB_RESPONSE_PER_S;
const way = { x: new Float64Array(8), z: new Float64Array(8) };

/**
 * The look along the way the helicopter is flying: its speed, its climb and its turn held as they are. The whole
 * helicopter is swept along that way, an arc when it is turning (as chords short enough to stay inside the arc's
 * own width): the width of its rotor, from its belly to its blades.
 *
 * A wall, a mast or a span is called (ahead.what names it) when it is nearer in time than the pilot needs to get
 * over it: a moment to react, and the climb to its top at the helicopter's best rate; never later than
 * SOLID.WARN_S, never earlier than SOLID.WARN_MOST_S. Below SOLID.WARN_SLOW_MS the pilot is among things on
 * purpose: the look is SOLID.WARN_SLOW_S long and has nothing to spare round the helicopter, so that a pass that
 * touches nothing is a quiet one.
 *
 * Trees are the ground assist's business (flight.js): ahead.floor is the height their tops ask of it, counted on
 * a climb of SOLID.TREE_CLIMB_MS. A tree is called only when the assist cannot have the helicopter over
 * it in time, or has no engine to do it with.
 */
export function lookAhead(state, map) {
  const heli = state.heli;
  ahead.what = ''; ahead.floor = NO_FLOOR; ahead.below = false; ahead.beside = false;
  const speed = heli.speed;
  if (speed < SOLID.WARN_MIN_MS && heli.vs < -SOLID.WARN_SINK_MS) lookBelow(state, map);
  if (speed < 1) return ahead;
  const ground = map.heightAt(heli.x, heli.z);
  const calls = speed >= SOLID.WARN_MIN_MS, slow = speed < SOLID.WARN_SLOW_MS;
  const floorS = heli.engineOut ? 0 : SOLID.FLOOR_LOOK_S;
  let horizon = Math.max(floorS, calls ? (slow ? SOLID.WARN_SLOW_S : SOLID.WARN_MOST_S) : 0);
  if (horizon === 0) return ahead;
  if (heli.y - ground > TALLEST_M + 10 + Math.max(0, -heli.vs) * horizon) return ahead;
  // a turn is looked along for a quarter of a circle at most: beyond that it is anyone's guess
  const turn = heli.yawRate;
  if (Math.abs(turn) * horizon > Math.PI / 2) horizon = Math.max(Math.min(horizon, SOLID.WARN_S), Math.PI / 2 / Math.abs(turn));
  const world = worldOf(map);
  const reach = speed * horizon;
  const spare = slow ? 0 : SOLID.WARN_SPARE_M, wide = HELI.ROTOR_RADIUS_M + spare;
  // the way as chords: straight, or along the arc of the turn
  const chords = Math.min(way.x.length - 1, Math.max(1, Math.ceil(Math.abs(turn) * horizon / SOLID.WARN_CHORD_RAD)));
  for (let k = 0; k <= chords; k++) {
    const t = horizon * k / chords, a = heli.yaw + turn * t;
    if (Math.abs(turn) < 1e-3) {
      way.x[k] = heli.x + Math.sin(heli.yaw) * speed * t; way.z[k] = heli.z - Math.cos(heli.yaw) * speed * t;
    } else {
      way.x[k] = heli.x - speed / turn * (Math.cos(a) - Math.cos(heli.yaw)); way.z[k] = heli.z - speed / turn * (Math.sin(a) - Math.sin(heli.yaw));
    }
  }
  // (a thing that has been called stays called until the helicopter would clear it flying level: easing off the
  // climb half way up must not find it again too late)
  const vs = heli.obstacle ? Math.min(heli.vs, 0) : heli.vs;
  const lowest = heli.y + Math.min(0, heli.vs * horizon);
  if (lowest - ground > HIGH_AGL_M && world.topIn(state, (heli.x + way.x[chords]) / 2, (heli.z + way.z[chords]) / 2, reach / 2 + wide, lowest - ground - HIGH_SLACK_M) < lowest - 8) return ahead;
  // how far under and over its own height the helicopter reaches as it is tilted now (nose down, the nose is low
  // and the blades' front edge too; their back edge is high)
  const tilt = Math.sin(heli.pitch), lean = HELI.ROTOR_RADIUS_M * Math.max(Math.abs(tilt), Math.abs(Math.sin(heli.roll)));
  let under = ROTOR_HALF_THICK_M - ROTOR_UP_M + lean;
  for (let i = 0; i < BODY.length; i++) under = Math.max(under, BODY[i][2] - BODY[i][1] - BODY[i][0] * tilt);
  under += spare;
  const over = ROTOR_UP_M + lean + spare;
  // (over trees the assist leaves room for the hardest bank: the low blade tip hangs under the wheels then, and a
  // turn can be thrown in faster than a climb)
  const hardest = Math.min(HELI.MAX_BANK_RAD, Math.atan(speed * HELI.MAX_YAW_RATE_HOVER_RAD / HELI.TURN_G_MS2));
  const dip = HELI.ROTOR_RADIUS_M * Math.sin(hardest) - ROTOR_UP_M + ROTOR_HALF_THICK_M;
  // (the blades are wide and high, the fuselage narrow and low: a roof beside the way that the blades pass over is
  // in the way only of a fuselage that is over it)
  const bladesLow = ROTOR_UP_M - ROTOR_HALF_THICK_M - lean - spare, narrow = BODY_HALF_M + spare;
  const climb = HELI.MAX_CLIMB_MS * (heli.hp >= FLIGHT.DAMAGED_HP ? 1 : FLIGHT.DAMAGED_SHARE + (1 - FLIGHT.DAMAGED_SHARE) * Math.max(0, heli.hp) / FLIGHT.DAMAGED_HP);
  const give = SOLID.TREE_CLIMB_MS;
  let first = Infinity, named = null;
  for (let k = 0; k < chords; k++) {
    const ax = way.x[k], az = way.z[k], bx = way.x[k + 1], bz = way.z[k + 1];
    world.near(state, (ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + wide, found, true);
    for (let i = 0; i < found.length; i++) {
      const s = found[i];
      if (!sweeps(s, ax, az, bx, bz, wide)) continue;
      const abreast = k === 0 && sweep.in <= 0;
      const tIn = horizon * (k + Math.max(0, sweep.in)) / chords, tOut = horizon * (k + Math.min(1, sweep.out)) / chords;
      // the helicopter's heights while it is abreast of the thing, against the thing's
      const yIn = heli.y + vs * tIn, yOut = heli.y + vs * tOut;
      const low = Math.min(yIn, yOut) - under;
      if (s.soft !== HARD) {
        // (a stem stands under its crown: the crown speaks for the tree)
        if (s.soft !== CROWN) continue;
        // a tree's top is ground to the assist, unless the helicopter is already beside it and under its top
        const wheels = s.y1 + SOLID.OVER_TREES_M + Math.max(HELI.GEAR_HEIGHT_M, dip);
        if (tIn <= floorS && !(abreast && heli.y - BELLY_M < s.y1 - 1)) {
          const asks = wheels - give * Math.max(0, tIn - SOLID.WARN_EVERY_S);
          if (asks > ahead.floor) ahead.floor = asks;
          // and it is called only when the assist is behind: more to climb than it counts on having time for
          if (wheels - give * tIn - heli.y < SOLID.TREE_BEHIND_M) continue;
        }
        if (low > s.y1) continue;
      } else if (low > s.y1 || Math.max(yIn, yOut) + over < s.y0) continue;
      if (!calls || tIn > first || (tIn === first && named && !before(s, named))) continue;
      if (s.y1 < Math.min(yIn, yOut) + bladesLow && !sweeps(s, ax, az, bx, bz, narrow)) continue;
      const need = s.y1 - (yIn - under);
      const time = slow ? SOLID.WARN_SLOW_S : clamp(SOLID.WARN_REACT_S + CLIMB_LAG_S + need / climb, SOLID.WARN_S, SOLID.WARN_MOST_S);
      if (tIn > time) continue;
      first = tIn;
      named = s;
      ahead.what = s.what;
    }
  }
  return ahead;
}
/**
 * Coming down slowly among things (below the speed at which the way ahead is called): the rotor is 17 m across,
 * and a street is not, nor the gap beside a tree. The helicopter is taken SOLID.WARN_SLOW_S on, as it drifts and
 * sinks. When its blades would then be in something (a wall, a mast, a tree's crown: one they are over now, or
 * one beside them that they drift into), or its wheels on something, ahead.what names it; ahead.below says that
 * this is the call for going down, and ahead.beside that the thing already stands as high as the blades. The crew
 * says there is no room, before the pilot has gone down.
 */
function lookBelow(state, map) {
  const heli = state.heli;
  const ground = map.heightAt(heli.x, heli.z);
  if (heli.y - ground > TALLEST_M + 10) return;
  const drift = heli.speed * SOLID.WARN_SLOW_S;
  const bx = heli.x + Math.sin(heli.yaw) * drift, bz = heli.z - Math.cos(heli.yaw) * drift;
  const lean = HELI.ROTOR_RADIUS_M * Math.max(Math.abs(Math.sin(heli.pitch)), Math.abs(Math.sin(heli.roll)));
  const blades = heli.y + ROTOR_UP_M - ROTOR_HALF_THICK_M - lean, bladesTop = heli.y + ROTOR_UP_M + ROTOR_HALF_THICK_M + lean;
  const wheels = heli.y - HELI.GEAR_HEIGHT_M;
  const depth = Math.max(SOLID.WARN_SINK_M, -heli.vs * SOLID.WARN_SLOW_S);
  // (what the blades stand over when the wheels are on the ground here is no matter: a fence, a parked lorry, a bush)
  const least = ground + HELI.GEAR_HEIGHT_M + ROTOR_UP_M;
  worldOf(map).near(state, (heli.x + bx) / 2, (heli.z + bz) / 2, Math.abs(drift) / 2 + HELI.ROTOR_RADIUS_M, found, true);
  let named = null, first = Infinity;
  for (let i = 0; i < found.length; i++) {
    const s = found[i];
    // (a stem stands under its crown: the crown speaks for the tree)
    if (s.soft !== HARD && s.soft !== CROWN) continue;
    const forBlades = s.y1 > blades - depth && s.y0 < bladesTop && s.y1 > least;
    // (leaves under the belly are met by the blades first, and those are a strike, not the end)
    const forWheels = s.soft === HARD && s.y1 > wheels - depth && s.y0 < blades && s.y1 > ground + 1;
    if (!forBlades && !forWheels) continue;
    if (!sweeps(s, heli.x, heli.z, bx, bz, forBlades ? HELI.ROTOR_RADIUS_M : BODY_HALF_M) || sweep.in > 1 || sweep.out < 0) continue;
    const met = Math.max(0, sweep.in);
    if (met > first || (met === first && named && !before(s, named))) continue;
    first = met;
    named = s;
  }
  if (!named) return;
  ahead.what = named.what;
  ahead.below = true;
  ahead.beside = named.y1 > blades;
}
/** What the helicopter is about to meet, as lookAhead finds it: the name of the thing, or ''. */
export const obstacleAhead = (state, map) => lookAhead(state, map).what;

/**
 * How high over the ground under it the helicopter must be to pass SOLID.AUTOLAND_OVER_M over everything that
 * stands round it and on the way to (tx, tz): the auto-land's floor. 0 when nothing stands there.
 */
export function clearAgl(state, map, tx, tz) {
  const heli = state.heli;
  const world = worldOf(map);
  const dx = tx - heli.x, dz = tz - heli.z, range = Math.hypot(dx, dz) || 1;
  const look = Math.min(range, SOLID.AUTOLAND_LOOK_M);
  const cx = heli.x + dx / range * look / 2, cz = heli.z + dz / range * look / 2;
  world.near(state, cx, cz, look / 2 + REACH_M + 6, found, true);
  let top = -Infinity;
  for (let i = 0; i < found.length; i++) if (found[i].y1 > top) top = found[i].y1;
  const ground = map.heightAt(heli.x, heli.z);
  return top === -Infinity ? 0 : Math.max(0, top - ground + SOLID.AUTOLAND_OVER_M);
}
export { lotKey };
