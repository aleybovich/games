// The decks people step onto from a float, and off them onto one. A deck is { x, z, facing (its rotation.y: its own
// +z toward the shore), deckY (m above the sea) } and, for a dock other than the outpost pier of sim.world.addDock,
// its shape (deck-model.js: rects, clutter, stands). This file answers: can somebody step between a float and the
// deck where the aircraft has stopped, where do they land, which way do they walk the deck, where do they stand.
// Pure.
import { RESCUE } from '../config.js';
import { laneCorners, laneNearest, lanePoint, onHead } from './deck-model.js';

/**
 * The deck of the dock, in its own axes (m; +z toward the shore): the pier and the platform with the shed at its
 * shore end (js/core/dock-model.js `mission`; checked against it in the unit tests).
 */
export const DECK = Object.freeze({
  pier: Object.freeze({ x0: -1.2, x1: 1.2, z0: -13, z1: 11.1 }),
  platform: Object.freeze({ x0: -3, x1: 3, z0: 11.1, z1: 16.1 }),
  /** the shed on the platform, and the middle of its door, which faces down the pier */
  shed: Object.freeze({ x0: -2.1, x1: 2.1, z0: 11.8, z1: 15.4 }),
  door: Object.freeze({ x: 0, z: 11.8 }),
});

/** People step onto the deck this far in from its edge, and walk the pier this far in (m). */
const EDGE_IN_M = 0.4;
/** What stands on the pier: [x, z, radius] (m). The crates and the fuel drum near the berth end, a crate by the shed. */
const CLUTTER = Object.freeze([[-0.75, -8, 0.55], [-0.1, -7.95, 0.4], [0.6, -9.4, 0.45], [-0.6, 10.6, 0.55]]);
/** The aisle between the crates and the drum: the walk keeps to this x (m) between these z. */
const AISLE = Object.freeze({ x: -0.05, fromZ: -10.9, toZ: -7.1 });
/** Getting from the deck's edge onto the middle of the pier takes this much of the way along it (m). */
const MERGE_M = 1.3;
/** Where each person ends up, in the dock's own axes (m): in front of the shed's door, the first out nearest it. */
const STANDS = Object.freeze([
  Object.freeze({ x: 0.5, z: 10.4 }),
  Object.freeze({ x: -0.35, z: 9.2 }),
  Object.freeze({ x: 0.5, z: 8.1 }),
  Object.freeze({ x: -0.4, z: 7.0 }),
]);
/** Where each person waits to be picked up: at the berth end, clear of the crates, the first nearest the end. */
const WAITS = Object.freeze([
  Object.freeze({ x: 0.35, z: -12.1 }),
  Object.freeze({ x: -0.4, z: -11.3 }),
  Object.freeze({ x: 0.4, z: -10.5 }),
  Object.freeze({ x: -0.5, z: -9.9 }),
]);
/** The floats are searched for the spot nearest the deck in this many steps from end to end. */
const FLOAT_STEPS = 16;
/** Of two spots about as near (within this, m), the one nearer the cabin door is taken. */
const NEAR_ENOUGH_M = 0.2;

/** A point of the world in the dock's own axes: writes out { x, z } and returns it. */
export function pierLocal(pier, x, z, out) {
  const cos = Math.cos(pier.facing);
  const sin = Math.sin(pier.facing);
  const dx = x - pier.x;
  const dz = z - pier.z;
  out.x = dx * cos - dz * sin;
  out.z = dx * sin + dz * cos;
  return out;
}

function clampTo(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** How far a point of the dock's axes is from a rectangle of deck (0: over it), and the nearest spot on it. */
function gapToDeck(x, z, rect, out) {
  out.x = clampTo(x, rect.x0, rect.x1);
  out.z = clampTo(z, rect.z0, rect.z1);
  return Math.hypot(x - out.x, z - out.z);
}

/** Moves a spot on a deck clear of what stands there, along the deck's z. */
function clearOfClutter(spot, clutter = CLUTTER) {
  for (const [x, z, radius] of clutter) {
    if (Math.hypot(spot.x - x, spot.z - z) >= radius + 0.3) continue;
    spot.z = spot.z < z ? z - radius - 0.3 : z + radius + 0.3;
  }
  return spot;
}

/** Moves a spot on the platform out of the shed, to the nearest of its sides (its back stands against the land). */
function clearOfShed(spot) {
  const S = DECK.shed, clear = 0.3;
  if (spot.x <= S.x0 - clear || spot.x >= S.x1 + clear || spot.z <= S.z0 - clear || spot.z >= S.z1 + clear) return spot;
  const toLeft = spot.x - (S.x0 - clear), toRight = S.x1 + clear - spot.x, toFront = spot.z - (S.z0 - clear);
  if (toFront <= Math.min(toLeft, toRight)) spot.z = S.z0 - clear;
  else spot.x = toLeft < toRight ? S.x0 - clear : S.x1 + clear;
  return spot;
}

/** Where somebody stands once they have stepped onto a rectangle of deck at its nearest spot: in from the edge. */
function landingOn(pier, rect, near, out) {
  out.x = clampTo(near.x, rect.x0 + EDGE_IN_M, rect.x1 - EDGE_IN_M);
  out.z = clampTo(near.z, rect.z0 + EDGE_IN_M, rect.z1 - EDGE_IN_M);
  if (pier.rects) return clearOfClutter(out, pier.clutter);
  return rect === DECK.pier ? clearOfClutter(out) : clearOfShed(out);
}

/** The rectangles of a deck: its own shape, or the outpost pier's. */
function rectsOf(pier) {
  return pier.rects || RECTS;
}

const NEAR = { x: 0, z: 0 };
const AT = { x: 0, z: 0 };
const RECTS = Object.freeze([DECK.pier, DECK.platform]);

/** Calls visit(side, floatZ, rect, gapM) for every searched spot of both floats and both parts of the deck (NEAR: the deck's nearest spot). */
function eachFloatSpot(pier, craft, cfg, visit) {
  const cos = Math.cos(craft.yaw);
  const sin = Math.sin(craft.yaw);
  for (const side of [1, -1]) {
    for (let step = 0; step <= FLOAT_STEPS; step++) {
      const floatZ = cfg.FLOAT_FORE_Z_M + (cfg.FLOAT_AFT_Z_M - cfg.FLOAT_FORE_Z_M) * step / FLOAT_STEPS;
      const floatX = side * cfg.FLOAT_X_M;
      pierLocal(pier, craft.x + floatX * cos + floatZ * sin, craft.z - floatX * sin + floatZ * cos, AT);
      for (const rect of rectsOf(pier)) visit(side, floatZ, rect, gapToDeck(AT.x, AT.z, rect, NEAR));
    }
  }
}

/**
 * Where the party can step ashore from an aircraft stopped at the pier. craft: { x, z, yaw } (the aircraft's place
 * and its rotation.y: the nose along its own -z). Both floats are searched from end to end for the spot nearest the
 * deck; of the spots about as near (or no further from it than easyGapM, when given), the one nearest the cabin door
 * is taken. Writes out { ok (the gap is a step: at most STEP_REACH_M from the float's middle to the deck's edge),
 * gapM, side (+1: the float at the aircraft's +x), floatZ (the spot, along the float), x, z (where they land on the
 * deck, in the dock's own axes) } and returns it.
 */
export function landingPlan(pier, craft, out, cfg = RESCUE, easyGapM = 0) {
  let nearest = Infinity;
  eachFloatSpot(pier, craft, cfg, (side, floatZ, rect, gapM) => {
    nearest = Math.min(nearest, gapM);
  });
  let fromDoor = Infinity;
  eachFloatSpot(pier, craft, cfg, (side, floatZ, rect, gapM) => {
    const off = Math.abs(floatZ - cfg.DOOR_Z_M);
    if (gapM > Math.max(nearest + NEAR_ENOUGH_M, easyGapM) || off >= fromDoor) return;
    fromDoor = off;
    out.gapM = gapM;
    out.side = side;
    out.floatZ = floatZ;
    landingOn(pier, rect, NEAR, out);
  });
  out.ok = out.gapM <= cfg.STEP_REACH_M;
  return out;
}

/** A point of the dock's own axes in the world (pierLocal backward): writes out { x, z } and returns it. */
export function pierWorld(pier, x, z, out) {
  const cos = Math.cos(pier.facing);
  const sin = Math.sin(pier.facing);
  const wx = pier.x + x * cos + z * sin;
  out.z = pier.z - x * sin + z * cos;
  out.x = wx;
  return out;
}

/**
 * Where a float comes nearest the deck: of every spot searched along both floats (as landingPlan), the nearest to any
 * part of the deck. Writes out { gapM (from the float's middle line to the deck's edge), side, floatZ, deckX, deckZ
 * (that nearest point of the deck, in the dock's own axes) } and returns it.
 */
export function nearestGap(pier, craft, out, cfg = RESCUE) {
  out.gapM = Infinity;
  eachFloatSpot(pier, craft, cfg, (side, floatZ, rect, gapM) => {
    if (gapM >= out.gapM) return;
    out.gapM = gapM;
    out.side = side;
    out.floatZ = floatZ;
    out.deckX = NEAR.x;
    out.deckZ = NEAR.z;
  });
  return out;
}

/**
 * Stepping onto the deck from a point of the world (somebody standing on a float): writes out { ok (within a step:
 * STEP_REACH_M), gapM, x, z (where they land, in the dock's own axes) } and returns it.
 */
export function stepOntoDeck(pier, x, z, out, cfg = RESCUE) {
  pierLocal(pier, x, z, AT);
  out.gapM = Infinity;
  for (const rect of rectsOf(pier)) {
    const gapM = gapToDeck(AT.x, AT.z, rect, NEAR);
    if (gapM >= out.gapM) continue;
    out.gapM = gapM;
    landingOn(pier, rect, NEAR, out);
  }
  out.ok = out.gapM <= cfg.STEP_REACH_M;
  return out;
}

/** Where person `index` ends up on a deck, in its own axes: on the outpost pier the first out walks furthest, to the shed's door. */
export function standOnPier(index, pier) {
  const stands = (pier && pier.stands) || STANDS;
  return stands[Math.min(stands.length - 1, Math.max(0, index))];
}

/** Where person `index` waits on a deck to be picked up, in its own axes: by the water, where a float comes alongside. */
export function waitOnPier(index, pier) {
  const waits = (pier && pier.waits) || WAITS;
  return waits[Math.min(waits.length - 1, Math.max(0, index))];
}

/** Does somebody who stepped onto the deck at `from` come off the outpost pier's platform (they then stand in the other order)? */
export function isOffPlatform(pier, from) {
  return !pier.rects && from.z > DECK.pier.z1;
}

/** The side of the shed a spot on the platform is on: -1 or +1 (the dock's x). */
function shedSide(x) {
  return x < 0 ? -1 : 1;
}

/**
 * The way along the deck from where somebody stepped onto it to a place on the pier: the corners after `from`, in
 * the dock's own axes, pushed onto `corners` (x, z, x, z, ...). Onto the middle of the pier, through the aisle
 * between the crates and the drum where the way leads past them, round the shed from the platform, to `stand`.
 */
export function deckWalk(from, stand, corners, pier) {
  if (pier && pier.rects) {
    // a shaped deck (deck-model.js) is open between any two of its places on the head; its walk up to the shore is
    // walked along its lane (round the L's corners), from and to where the lane meets the head
    if (pier.lane && !pier.floats && (!onHead(pier, from) || !onHead(pier, stand))) return laneWalk(pier, from, stand, corners);
    const entry = pier.entry;
    if (entry && (from.z > entry.z + 0.05) !== (stand.z > entry.z + 0.05)) corners.push(entry.x, entry.z);
    corners.push(stand.x, stand.z);
    return corners;
  }
  let z = from.z;
  if (z > DECK.pier.z1) z = offPlatform(from, corners);
  const toward = stand.z >= z ? 1 : -1;
  const merge = z + toward * Math.min(MERGE_M, Math.abs(stand.z - z) / 2);
  corners.push(middleAt(merge), merge);
  // into the aisle at the end it comes to first, out of it at the other (a place in the aisle: only in, or only out)
  const enter = toward > 0 ? AISLE.fromZ : AISLE.toZ;
  const leave = toward > 0 ? AISLE.toZ : AISLE.fromZ;
  if (passes(z, stand.z, enter)) corners.push(AISLE.x, enter);
  if (passes(z, stand.z, leave)) corners.push(AISLE.x, leave);
  corners.push(stand.x, stand.z);
  return corners;
}

/**
 * Along a cabin dock's lane between two places of which at least one is up the walk (deck-model.js lane): onto the
 * lane where it meets the head (or where the place up the walk is beside it), along it, off it to the place.
 */
function laneWalk(pier, from, stand, corners) {
  const lane = pier.lane;
  const fromAlong = onHead(pier, from) ? 0 : laneNearest(lane, from).along;
  const toAlong = onHead(pier, stand) ? 0 : laneNearest(lane, stand).along;
  const start = lanePoint(lane, fromAlong);
  // off the head round what stands on it (the clutter: a deck's own, and whatever stands there for the while)
  if (onHead(pier, from)) clearWalk(from, start, pier.clutter, corners);
  else corners.push(start.x, start.z);
  laneCorners(lane, fromAlong, toAlong, corners);
  if (onHead(pier, stand)) return clearWalk(lanePoint(lane, toAlong), stand, pier.clutter, corners);
  corners.push(stand.x, stand.z);
  return corners;
}

/** The middle of the pier at z: the aisle's line beside the crates and the drum. */
function middleAt(z) {
  return z > AISLE.fromZ - 1 && z < AISLE.toZ + 1 ? AISLE.x : 0;
}

/** Does a walk from z to goalZ go past a line across the pier at lineZ? */
function passes(z, goalZ, lineZ) {
  return (z < lineZ && goalZ > lineZ) || (z > lineZ && goalZ < lineZ);
}

/** From the platform beside or behind the shed round to the head of the pier: pushes the corners, returns the pier's z there. */
function offPlatform(from, corners) {
  const besideX = shedSide(from.x) * (DECK.platform.x1 - EDGE_IN_M);
  const frontZ = DECK.pier.z1 + EDGE_IN_M - 0.05;
  if (from.z > DECK.shed.z0) {
    corners.push(besideX, Math.min(from.z, DECK.platform.z1 - EDGE_IN_M));
    corners.push(besideX, frontZ);
  }
  // across the head of the pier on the side away from the crate that stands there
  corners.push(DECK.pier.x1 - EDGE_IN_M, frontZ);
  return frontZ;
}

/** Is a point of a deck's axes on its boards, at least inM in from the edges of one of its rectangles? */
export function onBoards(pier, x, z, inM) {
  for (const r of rectsOf(pier)) {
    if (x >= r.x0 + inM && x <= r.x1 - inM && z >= r.z0 + inM && z <= r.z1 - inM) return true;
  }
  return false;
}

/**
 * Clear of what stands on a deck (clutter: [x, z, radius]): the corners of a straight walk from `from` to `to` (both
 * { x, z }) pushed onto `corners`, with a corner round anything in the way (radius + 0.45 m off its middle, on the
 * side the walk passes it). Returns corners.
 */
export function clearWalk(from, to, clutter, corners) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const round = [];
  for (const [x, z, radius] of clutter || []) {
    if (length < 1e-6) break;
    const along = ((x - from.x) * dx + (z - from.z) * dz) / (length * length);
    if (along <= 0 || along >= 1) continue;
    const side = ((x - from.x) * dz - (z - from.z) * dx) / length;
    if (Math.abs(side) >= radius + 0.3) continue;
    // leave the thing on the side it is on: the corner goes the other way, out past its edge
    const away = side >= 0 ? -1 : 1;
    round.push({ along, x: x + away * (dz / length) * (radius + 0.45), z: z - away * (dx / length) * (radius + 0.45) });
  }
  // in the order they come along the way
  round.sort((a, b) => a.along - b.along);
  for (const corner of round) corners.push(corner.x, corner.z);
  corners.push(to.x, to.z);
  return corners;
}
