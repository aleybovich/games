// Search and rescue: the pier the party is brought to. A wooden dock of sim.world.addDock (ARCHITECTURE 4.7) off a
// shore near home: where it stands, where the aircraft berths, when it is berthed, and where the party climbs out
// and stands on the deck. Pure.
import { RESCUE } from '../config.js';
import { isStoppedNear } from '../shared/stop-model.js';

/** Where each person ends up on the deck, in the dock's own axes (m): clear of the crates and the drum. */
const STANDS = Object.freeze([
  Object.freeze({ x: 0.45, z: -6.2 }),
  Object.freeze({ x: -0.5, z: -4.6 }),
  Object.freeze({ x: 0.5, z: -3.0 }),
  Object.freeze({ x: -0.45, z: -1.4 }),
]);
/** They come up the ladder from this far below the deck (m) and step onto it this far in from the end (m). */
const LADDER_DROP_M = 1.3;
const LADDER_STEP_IN_M = 0.9;
const LADDER_OUT_M = 0.35;
/** The share of the way ashore spent on the ladder. */
const LADDER_SHARE = 0.3;
/** Past the ladder they walk down this line (the dock's x, m) between these z: the gap between the crates and the drum. */
const AISLE = Object.freeze({ x: -0.05, fromZ: -10.9, toZ: -7.1 });

/**
 * The pier off a shore. water: { x, z, shoreAng, shoreDist } as sim.world.findShoreWater gives it (open water at
 * x, z; high ground shoreDist metres away along shoreAng, radians, atan2(dz, dx)).
 * -> { x, z, facing (the dock's rotation.y: its +z toward the shore), berth: { x, z } }
 */
export function pierOffShore(water, cfg = RESCUE) {
  const toShore = { x: Math.cos(water.shoreAng), z: Math.sin(water.shoreAng) };
  const outM = Math.max(0, water.shoreDist - cfg.PIER_FROM_SHORE_M);
  const x = water.x + toShore.x * outM;
  const z = water.z + toShore.z * outM;
  return {
    x,
    z,
    facing: Math.atan2(toShore.x, toShore.z),
    berth: { x: x - toShore.x * cfg.PIER_BERTH_M, z: z - toShore.z * cfg.PIER_BERTH_M },
  };
}

/** A pier for a coast that offers no shore: standing in the open water north of home, its berth toward home. */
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

/** Berthed: afloat, at rest and alongside. plane: { onWater, groundSpeed, pos }. */
export function isBerthed(plane, pier, cfg = RESCUE) {
  return isStoppedNear(plane, pier.berth, cfg.PIER_BERTH_RADIUS_M);
}

/** Where person `index` of `count` stands on the deck, in the dock's own axes: the first out walks furthest. */
export function standOnPier(index, count) {
  return STANDS[Math.min(STANDS.length - 1, Math.max(0, count - 1 - index))];
}

/** The corners of the walk from the top of the ladder to a place on the deck: through the aisle. */
function walkCorners(stand, cfg) {
  WALK[0] = cfg.PIER_LADDER_X_M;
  WALK[1] = cfg.PIER_END_Z_M + LADDER_STEP_IN_M;
  WALK[2] = WALK[4] = AISLE.x;
  WALK[3] = AISLE.fromZ;
  WALK[5] = AISLE.toZ;
  WALK[6] = stand.x;
  WALK[7] = stand.z;
  return WALK;
}

const WALK = [0, 0, 0, 0, 0, 0, 0, 0]; // x, z of the four corners: reused, so a frame allocates nothing

const CORNERS = [0, 1, 2].map(count => count * 2); // where each leg of the walk starts in walkCorners()

function legLength(corners, at) {
  return Math.hypot(corners[at + 2] - corners[at], corners[at + 3] - corners[at + 1]);
}

function walkLength(corners) {
  return legLength(corners, 0) + legLength(corners, 2) + legLength(corners, 4);
}

/** The point `share` 0..1 of the way along the walk: writes out.x, out.z. */
function onWalk(corners, share, out) {
  let left = share * walkLength(corners);
  for (const at of CORNERS) {
    const length = legLength(corners, at);
    if (left <= length || at === CORNERS[CORNERS.length - 1]) {
      const along = length > 0 ? Math.min(1, left / length) : 1;
      out.x = mix(corners[at], corners[at + 2], along);
      out.z = mix(corners[at + 1], corners[at + 3], along);
      return out;
    }
    left -= length;
  }
  return out;
}

/** How long the longest way ashore takes (s): the ladder and the walk to the furthest place. */
export function ashoreSeconds(count, cfg = RESCUE) {
  return walkLength(walkCorners(standOnPier(0, count), cfg)) / cfg.PIER_WALK_MS / (1 - LADDER_SHARE);
}

function mix(from, to, t) {
  return from + (to - from) * t;
}

function onLadder(up, out, cfg) {
  out.x = cfg.PIER_LADDER_X_M;
  out.z = mix(cfg.PIER_END_Z_M - LADDER_OUT_M, cfg.PIER_END_Z_M + LADDER_STEP_IN_M, up * up);
  out.y = cfg.PIER_DECK_M - LADDER_DROP_M * (1 - up);
  return out;
}

/**
 * Person `index` on the way from the water to their place, `progress` 0..1: up the ladder at the berth end, then
 * along the deck. Writes out { x, z (the dock's own axes), y (above the sea), climbing } and returns it.
 */
export function ashorePoint(index, count, progress, out, cfg = RESCUE) {
  out.climbing = progress < LADDER_SHARE;
  if (out.climbing) return onLadder(progress / LADDER_SHARE, out, cfg);
  out.y = cfg.PIER_DECK_M;
  return onWalk(walkCorners(standOnPier(index, count), cfg), (progress - LADDER_SHARE) / (1 - LADDER_SHARE), out);
}
