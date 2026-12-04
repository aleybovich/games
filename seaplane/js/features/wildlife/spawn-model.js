// What lives in a spawn cell. The world is divided into square cells; the traffic and wildlife
// of a cell depend only on its grid position and the world seed, so a bay has the same boats
// every time the aircraft comes back to it. A cell is planned in stages (one boat, the ferry,
// the whales, the birds) so that no single frame pays for all the terrain sampling.
// Pure: the terrain comes in as heightAt(x, z).
import {
  BOAT,
  BOAT_CHANCES,
  BOAT_CLEAR_M,
  BOAT_DRIFT_CHANCE,
  BOAT_DRIFT_MIN_DEPTH_M,
  BOAT_GULLS_CHANCE,
  BOAT_MIN_DEPTH_M,
  CELL_SIZE_M,
  EAGLE,
  EAGLE_CHANCE,
  EAGLE_MIN_GROUND_M,
  EAGLE_PLACE_TRIES,
  FERRY_ANCHOR_CLEAR_M,
  FERRY_CHANCE,
  FERRY_MIN_DEPTH_M,
  GULL,
  GULL_FLOCK_CHANCES,
  GULL_PLACE_TRIES,
  HUMPBACK,
  ORCA,
  ORCA_CHANCE,
  PLACE_TRIES,
  POD_CHANCE,
  POD_RADIUS_MAX_M,
  POD_RADIUS_MIN_M,
  POD_SPACING_M,
  WHALE_CLEAR_M,
  WHALE_MIN_DEPTH_M,
  WHALE_TRACK_MIN_DEPTH_M,
  WHALE_TRACK_SAMPLES,
} from './config.js';
import {
  birdFloorHeight,
  findInArea,
  findOpenWater,
  findShoreline,
  isRingDeep,
  planBoatRoute,
  planFerryRoute,
} from './placement-model.js';

const KEY_OFFSET = 32768;
const KEY_SPAN = 65536;
const UINT32_RANGE = 4294967296;

/** A number that identifies cell (ix, iz); usable as a Map key without building a string. */
export function cellKey(ix, iz) {
  return (ix + KEY_OFFSET) * KEY_SPAN + (iz + KEY_OFFSET);
}

/** Grid index of the cell that contains a world coordinate. */
export function cellIndex(coordinate) {
  return Math.floor(coordinate / CELL_SIZE_M);
}

/** The square a cell covers: { x0, z0, sizeM }. */
export function cellArea(ix, iz) {
  return { x0: ix * CELL_SIZE_M, z0: iz * CELL_SIZE_M, sizeM: CELL_SIZE_M };
}

/** Seed for one planning stage of one cell: an unsigned 32-bit hash of its arguments. */
export function cellSeed(ix, iz, stage, worldSeed) {
  let h = Math.imul(ix | 0, 0x27d4eb2d);
  h ^= Math.imul(iz | 0, 0x165667b1);
  h ^= Math.imul(stage + 1, 0x9e3779b1);
  h ^= Math.imul(worldSeed + 1, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** A small seeded random generator (mulberry32): returns a function giving numbers in [0, 1). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
  };
}

function between(rand, min, max) {
  return min + rand() * (max - min);
}

function intBetween(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

function specId(kind, plan, slot) {
  return `${kind}:${plan.ix}:${plan.iz}:${slot}`;
}

function planBoat(plan, slot, heightAt, options, rand) {
  if (rand() >= BOAT_CHANCES[slot]) return;
  const start = findOpenWater(heightAt, rand, cellArea(plan.ix, plan.iz), {
    tries: PLACE_TRIES,
    minDepthM: BOAT_MIN_DEPTH_M,
    clearM: BOAT_CLEAR_M,
    keepOut: options.keepOut,
  });
  if (!start) return;
  const drifts = rand() < BOAT_DRIFT_CHANCE;
  const route = drifts ? null : planBoatRoute(heightAt, rand, start, options.keepOut);
  const deepEnoughToFish = heightAt(start.x, start.z) < -BOAT_DRIFT_MIN_DEPTH_M;
  if (!route && !deepEnoughToFish) return;
  plan.specs.push({
    id: specId('boat', plan, slot),
    kind: 'boat',
    x: start.x,
    z: start.z,
    route,
    cruiseMps: between(rand, BOAT.cruiseMinMps, BOAT.cruiseMaxMps),
    phase: rand(),
    variant: Math.floor(rand() * BOAT.variants),
    gulls: rand() < BOAT_GULLS_CHANCE,
    seed: Math.floor(rand() * UINT32_RANGE),
  });
}

function planFerry(plan, heightAt, options, rand) {
  if (rand() >= FERRY_CHANCE) return;
  const anchor = findOpenWater(heightAt, rand, cellArea(plan.ix, plan.iz), {
    tries: PLACE_TRIES,
    minDepthM: FERRY_MIN_DEPTH_M,
    clearM: FERRY_ANCHOR_CLEAR_M,
    keepOut: options.keepOut,
  });
  if (!anchor) return;
  const route = planFerryRoute(heightAt, rand, anchor, options.keepOut);
  if (!route) return;
  plan.specs.push({
    id: specId('ferry', plan, 0),
    kind: 'ferry',
    x: (route.ax + route.bx) / 2,
    z: (route.az + route.bz) / 2,
    route,
    phase: rand(),
  });
}

function planPod(plan, heightAt, options, rand) {
  if (rand() >= POD_CHANCE) return;
  const species = rand() < ORCA_CHANCE ? 'orca' : 'humpback';
  const kindConfig = species === 'orca' ? ORCA : HUMPBACK;
  const anchor = findOpenWater(heightAt, rand, cellArea(plan.ix, plan.iz), {
    tries: PLACE_TRIES,
    minDepthM: WHALE_MIN_DEPTH_M,
    clearM: WHALE_CLEAR_M,
    keepOut: options.keepOut,
    marginM: POD_RADIUS_MAX_M + POD_SPACING_M * kindConfig.podMax,
  });
  if (!anchor) return;
  const radiusM = between(rand, POD_RADIUS_MIN_M, POD_RADIUS_MAX_M);
  if (!isRingDeep(heightAt, anchor.x, anchor.z, radiusM, WHALE_TRACK_MIN_DEPTH_M, WHALE_TRACK_SAMPLES)) return;
  plan.specs.push({
    id: specId('pod', plan, 0),
    kind: 'pod',
    species,
    x: anchor.x,
    z: anchor.z,
    radiusM,
    count: intBetween(rand, kindConfig.podMin, kindConfig.podMax),
    rolls: intBetween(rand, kindConfig.rollsMin, kindConfig.rollsMax),
    diveS: between(rand, kindConfig.diveMinS, kindConfig.diveMaxS),
    fluke: rand() < kindConfig.flukeChance,
    clockwise: rand() < 0.5,
    phase: rand(),
    seed: Math.floor(rand() * UINT32_RANGE),
  });
}

function planGulls(plan, slot, heightAt, options, rand) {
  if (rand() >= GULL_FLOCK_CHANCES[slot]) return;
  const home = findShoreline(heightAt, rand, cellArea(plan.ix, plan.iz), GULL_PLACE_TRIES);
  if (!home) return;
  plan.specs.push({
    id: specId('gulls', plan, slot),
    kind: 'flock',
    species: 'gull',
    x: home.x,
    z: home.z,
    floorM: birdFloorHeight(heightAt, home.x, home.z, GULL.wanderM + GULL.ringMaxM),
    count: intBetween(rand, GULL.countMin, options.gullsPerFlock),
    seed: Math.floor(rand() * UINT32_RANGE),
  });
}

function planEagle(plan, heightAt, rand) {
  if (rand() >= EAGLE_CHANCE) return;
  const isHighGround = (x, z) => heightAt(x, z) > EAGLE_MIN_GROUND_M;
  const home = findInArea(rand, cellArea(plan.ix, plan.iz), EAGLE_PLACE_TRIES, isHighGround);
  if (!home) return;
  plan.specs.push({
    id: specId('eagle', plan, 0),
    kind: 'flock',
    species: 'eagle',
    x: home.x,
    z: home.z,
    floorM: birdFloorHeight(heightAt, home.x, home.z, EAGLE.wanderM + EAGLE.ringMaxM),
    count: 1,
    seed: Math.floor(rand() * UINT32_RANGE),
  });
}

function planBirds(plan, heightAt, options, rand) {
  for (let slot = 0; slot < GULL_FLOCK_CHANCES.length; slot++) {
    planGulls(plan, slot, heightAt, options, rand);
  }
  planEagle(plan, heightAt, rand);
}

const STAGES = [
  (plan, heightAt, options, rand) => planBoat(plan, 0, heightAt, options, rand),
  (plan, heightAt, options, rand) => planBoat(plan, 1, heightAt, options, rand),
  (plan, heightAt, options, rand) => planFerry(plan, heightAt, options, rand),
  (plan, heightAt, options, rand) => planPod(plan, heightAt, options, rand),
  (plan, heightAt, options, rand) => planBirds(plan, heightAt, options, rand),
];

/** Number of stages a cell plan goes through. */
export const PLAN_STAGE_COUNT = STAGES.length;

/** An empty plan for cell (ix, iz): { key, ix, iz, stage, specs }. Fill it with planNextStage. */
export function createCellPlan(ix, iz) {
  return { key: cellKey(ix, iz), ix, iz, stage: 0, specs: [] };
}

export function isPlanComplete(plan) {
  return plan.stage >= PLAN_STAGE_COUNT;
}

/**
 * Runs the next planning stage of a cell and appends what it found to plan.specs.
 * options: { worldSeed, keepOut: [{ x, z, radiusM }], gullsPerFlock }.
 * Spec kinds: 'boat' { x, z, route | null, cruiseMps, phase, variant, gulls, seed },
 * 'ferry' { x, z, route, phase }, 'pod' { species, x, z, radiusM, count, rolls, diveS, fluke,
 * clockwise, phase, seed }, 'flock' { species, x, z, floorM, count, seed }. Every spec has a
 * unique id. Returns true when the plan is complete.
 */
export function planNextStage(plan, heightAt, options) {
  if (isPlanComplete(plan)) return true;
  const rand = createRng(cellSeed(plan.ix, plan.iz, plan.stage, options.worldSeed));
  STAGES[plan.stage](plan, heightAt, options, rand);
  plan.stage++;
  return isPlanComplete(plan);
}

/** Plans a whole cell at once (tests and tools; the game plans one stage at a time). */
export function planCell(ix, iz, heightAt, options) {
  const plan = createCellPlan(ix, iz);
  while (!planNextStage(plan, heightAt, options)) {
    // each call runs one stage
  }
  return plan;
}
