// Search and rescue: the pier the party is brought to. A wooden dock of sim.world.addDock (ARCHITECTURE 4.7) off a
// shore near home: where it stands, where the aircraft berths (alongside it), whether somebody can step from a float
// onto its deck where the aircraft has stopped, the way along the deck from there to the shed at its shore end, and
// where each of the party ends up standing. Pure.
import { RESCUE } from '../config.js';
import { isStoppedNear } from '../shared/stop-model.js';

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
/** The floats are searched for the spot nearest the deck in this many steps from end to end. */
const FLOAT_STEPS = 16;
/** Of two spots about as near (within this, m), the one nearer the cabin door is taken. */
const NEAR_ENOUGH_M = 0.2;

/**
 * The pier off a shore. water: { x, z, shoreAng, shoreDist } as sim.world.findShoreWater gives it (open water at
 * x, z; high ground shoreDist metres away along shoreAng, radians, atan2(dz, dx)).
 * -> { x, z, facing (the dock's rotation.y: its +z toward the shore), berth: { x, z, headingDeg (berthHeadingDeg) } }
 */
export function pierOffShore(water, cfg = RESCUE) {
  const toShore = { x: Math.cos(water.shoreAng), z: Math.sin(water.shoreAng) };
  const outM = Math.max(0, water.shoreDist - cfg.PIER_FROM_SHORE_M);
  const facing = Math.atan2(toShore.x, toShore.z);
  const pier = { x: water.x + toShore.x * outM, z: water.z + toShore.z * outM, facing, berth: { x: 0, z: 0, headingDeg: berthHeadingDeg(facing) } };
  pierPoint(pier, cfg.PIER_BERTH_X_M, cfg.PIER_BERTH_Z_M, pier.berth);
  return pier;
}

/**
 * The heading to lie at in the berth (degrees, 0 north, 90 east): along the pier, the nose toward the shore, so with
 * the berth at the dock's -x the left float (the aircraft's -x) lies against the pier's side. The dock's +z, toward
 * the shore, is the world's (sin facing, cos facing).
 */
export function berthHeadingDeg(facing) {
  return ((Math.atan2(Math.sin(facing), -Math.cos(facing)) * 180 / Math.PI) + 360) % 360;
}

/** A pier for a coast that offers no shore: standing in the open water north of home, its berth end toward home. */
export function fallbackPier(home, cfg = RESCUE) {
  const water = { x: home.x, z: home.z - cfg.PIER_FALLBACK_M, shoreAng: -Math.PI / 2, shoreDist: cfg.PIER_FROM_SHORE_M };
  return pierOffShore(water, cfg);
}

/** A point of the dock's own axes (m; +z toward the shore) in the world: writes out { x, z } and returns it. */
export function pierPoint(pier, localX, localZ, out) {
  const cos = Math.cos(pier.facing);
  const sin = Math.sin(pier.facing);
  out.x = pier.x + localX * cos + localZ * sin;
  out.z = pier.z - localX * sin + localZ * cos;
  return out;
}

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

/** Berthed: afloat, at rest and near the pier. plane: { onWater, groundSpeed, pos }. */
export function isBerthed(plane, pier, cfg = RESCUE) {
  return isStoppedNear(plane, pier.berth, cfg.PIER_BERTH_RADIUS_M);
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

/** Moves a spot on the pier clear of what stands there, along the pier. */
function clearOfClutter(spot) {
  for (const [x, z, radius] of CLUTTER) {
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
function landingOn(rect, near, out) {
  out.x = clampTo(near.x, rect.x0 + EDGE_IN_M, rect.x1 - EDGE_IN_M);
  out.z = clampTo(near.z, rect.z0 + EDGE_IN_M, rect.z1 - EDGE_IN_M);
  return rect === DECK.pier ? clearOfClutter(out) : clearOfShed(out);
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
      for (const rect of RECTS) visit(side, floatZ, rect, gapToDeck(AT.x, AT.z, rect, NEAR));
    }
  }
}

/**
 * Where the party can step ashore from an aircraft stopped at the pier. craft: { x, z, yaw } (the aircraft's place
 * and its rotation.y: the nose along its own -z). Both floats are searched from end to end for the spot nearest the
 * deck; of the spots about as near, the one nearest the cabin door is taken. Writes out { ok (the gap is a step: at
 * most STEP_REACH_M from the float's middle to the deck's edge), gapM, side (+1: the float at the aircraft's +x),
 * floatZ (the spot, along the float), x, z (where they land on the deck, in the dock's own axes) } and returns it.
 */
export function landingPlan(pier, craft, out, cfg = RESCUE) {
  let nearest = Infinity;
  eachFloatSpot(pier, craft, cfg, (side, floatZ, rect, gapM) => {
    nearest = Math.min(nearest, gapM);
  });
  let fromDoor = Infinity;
  eachFloatSpot(pier, craft, cfg, (side, floatZ, rect, gapM) => {
    const off = Math.abs(floatZ - cfg.DOOR_Z_M);
    if (gapM > nearest + NEAR_ENOUGH_M || off >= fromDoor) return;
    fromDoor = off;
    out.gapM = gapM;
    out.side = side;
    out.floatZ = floatZ;
    landingOn(rect, NEAR, out);
  });
  out.ok = out.gapM <= cfg.STEP_REACH_M;
  return out;
}

/**
 * Stepping onto the deck from a point of the world (somebody standing on a float): writes out { ok (within a step:
 * STEP_REACH_M), gapM, x, z (where they land, in the dock's own axes) } and returns it.
 */
export function stepOntoDeck(pier, x, z, out, cfg = RESCUE) {
  pierLocal(pier, x, z, AT);
  out.gapM = Infinity;
  for (const rect of RECTS) {
    const gapM = gapToDeck(AT.x, AT.z, rect, NEAR);
    if (gapM >= out.gapM) continue;
    out.gapM = gapM;
    landingOn(rect, NEAR, out);
  }
  out.ok = out.gapM <= cfg.STEP_REACH_M;
  return out;
}

/** Where person `index` of `count` ends up, in the dock's own axes: the first out walks furthest, to the shed's door. */
export function standOnPier(index, count) {
  return STANDS[Math.min(STANDS.length - 1, Math.max(0, index))];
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
export function deckWalk(from, stand, corners) {
  let z = from.z;
  if (z > DECK.pier.z1) z = offPlatform(from, corners);
  const toward = stand.z >= z ? 1 : -1;
  const merge = z + toward * Math.min(MERGE_M, Math.abs(stand.z - z) / 2);
  corners.push(middleAt(merge), merge);
  if (passes(z, stand.z, AISLE.fromZ)) corners.push(AISLE.x, toward > 0 ? AISLE.fromZ : AISLE.toZ);
  if (passes(z, stand.z, AISLE.toZ)) corners.push(AISLE.x, toward > 0 ? AISLE.toZ : AISLE.fromZ);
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
