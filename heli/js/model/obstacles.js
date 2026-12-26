// What touching a solid thing does. The world (world.js) says what stands where; here is the helicopter's own shape,
// the verdict when it meets a wall, a stem, leaves or a roof, what is left of the thing that was hit (a burnt-out
// lot, a felled tree, a landmark's damage), and the look along the flight path that calls an obstacle. Pure: every
// answer comes from the state and the map, never from what has been drawn.
import { HELI, SOLID } from './config.js';
import { worldOf, lotKey, TALLEST_M } from './world.js';
import { ballTouches, discTouches, lineEnters, planDistance, HARD, CROWN, TRUNK } from './solids.js';

// ---- the helicopter's shape: balls along the fuselage and the tail, and the rotor's disc. Each ball is
// [metres ahead of the rotor mast, metres above the helicopter's own height (heli.y), radius].
export const BODY = [
  [5.0, -0.9, 1.0], [3.3, -0.8, 1.3], [1.2, -0.6, 1.5], [-1.0, -0.6, 1.5], [-3.0, -0.3, 1.2],
  [-5.0, 0.3, 0.7], [-7.0, 0.4, 0.6], [-9.0, 0.6, 0.6], [-10.4, 1.9, 1.6],
];
export const ROTOR_UP_M = 1.82;       // the disc's middle over heli.y
export const ROTOR_HALF_THICK_M = 0.3;
const BELLY_M = 1.5;                  // the fuselage's underside under heli.y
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
 * speed, deep in a wood), BUMP (wheels gently on a flat roof) or STRIKE (blades in leaves, slowly). A hard thing
 * outranks leaves. Nothing is changed here: flight.js acts on the verdict.
 */
export function heliContact(state, map) {
  const heli = state.heli;
  contact.what = NONE; contact.solid = null;
  const ground = map.heightAt(heli.x, heli.z);
  if (heli.y - ground > TALLEST_M + 10) return contact;
  const world = worldOf(map);
  const x = heli.x, y = heli.y, z = heli.z;
  world.near(state, x, z, REACH_M, found, true);
  const fast = Math.hypot(heli.speed, heli.vs) > SOLID.CROWN_CRASH_MS;
  let leaves = null;
  for (let i = 0; i < found.length; i++) {
    const s = found[i];
    if (s.y0 > y + 6 || s.y1 < y - 4) continue;
    if (!shapeTouches(s, x, y, z, heli.yaw, heli.pitch, heli.roll)) continue;
    if (s.soft === CROWN && !fast) { leaves = leaves || s; continue; }
    if (s.soft === HARD && roofUnder(s, heli)) {
      const gentle = -heli.vs <= SOLID.ROOF_SINK_MS && Math.abs(heli.speed) <= SOLID.ROOF_SPEED_MS;
      contact.top = s.y1;
      return verdict(gentle ? BUMP : CRASH, s, x, y, z, s.what);
    }
    return verdict(CRASH, s, x, y, z, s.what);
  }
  // a wood's canopy: the blades or the belly in the leaves
  const wood = woodOver(world, map, heli, ground);
  if (wood > 0) {
    if (fast || wood >= SOLID.WOOD_DEEP_M) return verdict(CRASH, null, x, y, z, 'the trees');
    return verdict(STRIKE, null, x, y, z, 'the trees');
  }
  if (leaves) return verdict(STRIKE, leaves, x, y, z, 'a tree');
  return contact;
}

/** True when the helicopter's wheels are coming down onto the flat top of a solid, not flying into its side. */
function roofUnder(s, heli) {
  if (s.open || Math.min(s.hx, s.hz) < SOLID.ROOF_LEAST_M) return false;
  if (heli.y - HELI.GEAR_HEIGHT_M < s.y1 - SOLID.ROOF_BAND_M) return false;
  return planDistance(s, heli.x, heli.z) < 0.5;
}

const RIM = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
/**
 * How far the helicopter's belly is under the canopy of a wood: 0 when it is clear of the wood, a hair when only
 * the blades are in the leaves.
 */
function woodOver(world, map, heli, ground) {
  if (heli.y - ground > 40) return 0;
  const fx = Math.sin(heli.yaw), fz = -Math.cos(heli.yaw), R = HELI.ROTOR_RADIUS_M;
  let deep = 0;
  for (let i = 0; i < RIM.length; i++) {
    const px = heli.x + (fx * RIM[i][0] - fz * RIM[i][1]) * R, pz = heli.z + (fz * RIM[i][0] + fx * RIM[i][1]) * R;
    const top = world.woodTopAt(px, pz);
    if (top === 0) continue;
    const topY = map.heightAt(px, pz) + top;
    if (i === 0 && topY - (heli.y - BELLY_M) > deep) deep = topY - (heli.y - BELLY_M);
    if (deep === 0 && heli.y + ROTOR_UP_M - ROTOR_HALF_THICK_M < topY) deep = 0.01;
  }
  return deep;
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
  if (kept.list.length > most) kept.list.shift();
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
    if (addTo(state, 'ruins', { lot: own.lot, x: own.x, y: own.y, z: own.z, t: state.t }, 'lot', SOLID.RUINS_KEPT)) {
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

/** The debrief's line for a helicopter lost to a solid thing, or '' when it was lost to something else. */
export function solidLine(heli) {
  if (heli.cause !== 'solid') return '';
  return heli.causeWhat === 'the trees' ? 'You flew into the trees.' : 'You flew into ' + (heli.causeWhat || 'something solid') + '.';
}

/**
 * A landmark takes a heavy hit (a drone on its mark, a helicopter flying into it): it loses `hp`, and says so.
 * Returns the asset, or null when the state has none by that id. The missions end the sortie when one is gone.
 */
export function hitAsset(state, id, hp) {
  for (let i = 0; i < state.assets.length; i++) {
    const asset = state.assets[i];
    if (asset.id !== id) continue;
    const before = asset.hp;
    asset.hp = Math.max(0, asset.hp - hp);
    if (before > 0 && asset.hp <= 0) state.events.push({ type: 'assetLost', asset: id, x: asset.x, z: asset.z });
    return asset;
  }
  return null;
}

// ---- looking ahead

/**
 * What the helicopter's path meets within SOLID.WARN_S at the speed and climb it has now: the name of the thing
 * ('a nine-storey block', 'a tree', 'the trees'), or '' when the way is clear.
 */
export function obstacleAhead(state, map) {
  const heli = state.heli;
  const speed = heli.speed;
  if (speed < SOLID.WARN_MIN_MS) return '';
  const ground = map.heightAt(heli.x, heli.z);
  if (heli.y - ground > TALLEST_M + 10) return '';
  const world = worldOf(map);
  const fx = Math.sin(heli.yaw), fz = -Math.cos(heli.yaw), reach = speed * SOLID.WARN_S;
  const bx = heli.x + fx * reach, bz = heli.z + fz * reach;
  let what = '', first = 2;
  // two lines: the rotor's height and the belly's (a wall is met by either; a roof passed close under by neither)
  for (const up of [ROTOR_UP_M, -BELLY_M]) {
    const hit = world.firstHit(state, heli.x, heli.y + up, heli.z, bx, heli.y + up + heli.vs * SOLID.WARN_S, bz);
    if (hit && hit.t < first) { first = hit.t; what = hit.solid.what; }
  }
  // single trees along the way, and the canopy of a wood
  world.near(state, (heli.x + bx) / 2, (heli.z + bz) / 2, reach / 2 + HELI.ROTOR_RADIUS_M, found, true);
  for (let i = 0; i < found.length; i++) {
    const s = found[i];
    if (s.soft === HARD) continue;
    const at = lineEnters(s, heli.x, heli.y, heli.z, bx, heli.y + heli.vs * SOLID.WARN_S, bz);
    if (at >= 0 && at < first) { first = at; what = 'a tree'; }
  }
  for (let k = 1; k <= 3 && what === ''; k++) {
    const t = k / 3, px = heli.x + fx * reach * t, pz = heli.z + fz * reach * t;
    const top = world.woodTopAt(px, pz);
    if (top > 0 && heli.y - BELLY_M + heli.vs * SOLID.WARN_S * t < map.heightAt(px, pz) + top) what = 'the trees';
  }
  return what;
}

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
  for (const t of [0, 0.5, 1]) {
    const px = heli.x + dx / range * look * t, pz = heli.z + dz / range * look * t;
    const wood = world.woodTopAt(px, pz);
    if (wood > 0) top = Math.max(top, map.heightAt(px, pz) + wood);
  }
  return top === -Infinity ? 0 : Math.max(0, top - ground + SOLID.AUTOLAND_OVER_M);
}
export { lotKey };
