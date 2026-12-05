// Specs for things another feature (or a test) places by hand through the `wildlife`
// service, in the same shape the cell planner produces (spawn-model.js). Pure.
import { BOAT, FERRY, GULL, HUMPBACK, ORCA, POD_RADIUS_MIN_M } from './config.js';

const TWO_PI = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;
/** A whale spawned "surfaced" is this far into its first roll (its back is just out of the water). */
const SURFACED_ROLL_SHARE = 0.45;

function positiveShare(value) {
  return ((value % 1) + 1) % 1;
}

function boatSpec(options, clockS) {
  const cruiseMps = options.speedMps || (BOAT.cruiseMinMps + BOAT.cruiseMaxMps) / 2;
  const route = options.to ? [options.x, options.z, options.to.x, options.to.z] : null;
  const lengthM = route ? Math.hypot(options.to.x - options.x, options.to.z - options.z) : 1;
  const startsNow = positiveShare((-clockS * cruiseMps) / (2 * lengthM));
  const driftPhase = positiveShare(((options.headingDeg || 0) * DEG_TO_RAD) / TWO_PI);
  return {
    kind: 'boat',
    x: options.x,
    z: options.z,
    route,
    cruiseMps,
    phase: route ? startsNow : driftPhase,
    variant: options.variant || 0,
    gulls: !!options.gulls,
    seed: options.seed || 1,
  };
}

function ferrySpec(options, clockS) {
  const dx = options.to.x - options.x;
  const dz = options.to.z - options.z;
  const lengthM = Math.hypot(dx, dz);
  const cycleS = 2 * (lengthM / FERRY.cruiseMps + FERRY.dwellS);
  return {
    kind: 'ferry',
    x: (options.x + options.to.x) / 2,
    z: (options.z + options.to.z) / 2,
    route: {
      ax: options.x,
      az: options.z,
      bx: options.to.x,
      bz: options.to.z,
      ux: dx / lengthM,
      uz: dz / lengthM,
      lengthM,
      bearingRad: Math.atan2(dx, -dz),
    },
    phase: positiveShare(-clockS / cycleS),
  };
}

function whaleSpec(options, clockS, species) {
  const config = species === 'orca' ? ORCA : HUMPBACK;
  const rolls = config.rollsMax;
  const diveS = config.diveMinS;
  const cycleS = rolls * config.rollS + diveS;
  const surfacedPhase = positiveShare((SURFACED_ROLL_SHARE * config.rollS - clockS) / cycleS);
  const divingPhase = positiveShare((rolls * config.rollS - clockS) / cycleS);
  return {
    kind: 'pod',
    species,
    x: options.x,
    z: options.z,
    radiusM: options.radiusM || POD_RADIUS_MIN_M,
    count: options.count || config.podMin,
    rolls,
    diveS,
    fluke: config.flukeChance > 0,
    clockwise: true,
    phase: options.surfaced ? surfacedPhase : divingPhase,
    seed: options.seed || 1,
  };
}

function birdSpec(options, species) {
  return {
    kind: 'flock',
    species,
    x: options.x,
    z: options.z,
    floorM: options.floorM || 0,
    count: species === 'eagle' ? 1 : options.count || GULL.countMin,
    seed: options.seed || 1,
  };
}

/** The kinds spawnable by hand. */
export const MANUAL_KINDS = ['boat', 'ferry', 'humpback', 'orcas', 'gulls', 'eagle'];

/**
 * A spec for world-model.js spawnManual, or null for an unknown kind or missing fields.
 *   'boat'      { x, z, headingDeg, to: { x, z }, speedMps, variant, gulls }  drifts at (x, z) unless `to` is given
 *   'ferry'     { x, z, to: { x, z } }                                        shuttles between the two points
 *   'humpback'  { x, z, radiusM, surfaced }                                   one whale circling (x, z)
 *   'orcas'     { x, z, radiusM, count, surfaced }                            a pod circling (x, z)
 *   'gulls'     { x, z, count, floorM }      'eagle' { x, z, floorM }         floorM: ground height to stay above
 * `surfaced: true` starts a whale in the middle of a roll; otherwise it starts a dive.
 * A boat or ferry with a route starts at (x, z), heading for `to`.
 */
export function manualSpec(kind, options, clockS) {
  const o = options || {};
  if (!Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
  if (kind === 'boat') return boatSpec(o, clockS);
  if (kind === 'ferry') return o.to ? ferrySpec(o, clockS) : null;
  if (kind === 'humpback') return whaleSpec(o, clockS, 'humpback');
  if (kind === 'orcas') return whaleSpec(o, clockS, 'orca');
  if (kind === 'gulls') return birdSpec(o, 'gull');
  if (kind === 'eagle') return birdSpec(o, 'eagle');
  return null;
}
