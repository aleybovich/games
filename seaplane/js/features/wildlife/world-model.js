// The living world as a whole: which cells are planned, what exists right now, and one
// update per frame that moves it. Things appear when the aircraft comes near their planned
// place and go when it is far away, under hard caps.
// Pure: no BABYLON, no DOM, no sim. The caller passes the terrain and the aircraft position
// and listens for spawn / despawn to keep its views in step.
import {
  AIRCRAFT,
  BIRD_ACTIVE_RADIUS_M,
  BOAT_GULLS,
  CAPS,
  CELL_SIZE_M,
  DESPAWN_RADIUS_M,
  FAR_STEP_DISTANCE_M,
  FAR_STEP_EVERY,
  FERRY,
  PLAN_CACHE_MAX_CELLS,
  PLAN_RADIUS_M,
  POD_RADIUS_MAX_M,
  POPULATE_INTERVAL_S,
  SPAWN_RADIUS_M,
  WAKE,
  WHALE_DRAW_RADIUS_M,
  WORLD_SEED,
} from './config.js';
import {
  aircraftHitsVessel, aircraftHitsWhale, aircraftIsOnTheWater, createProbes, isInTheWay, placeProbes, useProbeSet,
} from './collision-model.js';
import { createFlock, moveFlockHome, stepFlock } from './flock-model.js';
import { homeKeepOut } from './placement-model.js';
import { cellIndex, cellKey, createCellPlan, isPlanComplete, planNextStage } from './spawn-model.js';
import { createBoat, createFerry, stepBoat, stepFerry, travelHeading } from './vessel-model.js';
import { createTrail, expireTrail, recordTrail, seedTrail } from './wake-model.js';
import { createPod, updatePod } from './whale-model.js';

const KINDS = ['boat', 'ferry', 'pod', 'flock'];
/** The wake starts this share of the half length behind the middle of the hull. */
const STERN_SHARE = 0.9;
/** A cell is looked at when its centre is within the plan radius plus this share of a cell. */
const CELL_REACH_SHARE = 0.71;
/** When the plan cache is full it is cut back to this share of its size. */
const PLAN_CACHE_KEEP_SHARE = 0.8;

/** Grid offsets (dx, dz pairs) of the cells that can be in range, nearest first. */
const CELL_OFFSETS = buildCellOffsets();

function buildCellOffsets() {
  const reach = Math.ceil(PLAN_RADIUS_M / CELL_SIZE_M) + 1;
  const cells = [];
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) cells.push([dx, dz]);
  }
  cells.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  return cells.flat();
}

/**
 * options: { heightAt(x, z), quality: 'high' | 'fast', home: { x, z, heading } | null, worldSeed }.
 * Nothing that can be hit is placed near home or in its take-off lane (placement-model homeKeepOut).
 * The returned object is the state; use the functions of this module to change it.
 * Read world.lists.boat / .ferry / .pod / .flock for what exists.
 * world.listeners.spawn(entity) / .despawn(entity) / .giveWay(ferry) are called when set.
 */
export function createLivingWorld(options) {
  const caps = CAPS[options.quality === 'fast' ? 'fast' : 'high'];
  const keepOut = options.home ? homeKeepOut(options.home) : [];
  return {
    enabled: true,
    clockS: 0,
    frame: 0,
    populateInS: 0,
    heightAt: options.heightAt,
    caps,
    planOptions: {
      worldSeed: options.worldSeed == null ? WORLD_SEED : options.worldSeed,
      keepOut,
      gullsPerFlock: caps.gullsPerFlock,
    },
    plans: new Map(),
    lists: { boat: [], ferry: [], pod: [], flock: [] },
    listeners: { spawn: null, despawn: null, giveWay: null },
    manualCount: 0,
    hit: { kind: '', id: '', entity: null },
    /** Where the aircraft's probe points are (collision-model.js), rewritten by findCollision. */
    probes: createProbes(),
    /** The aircraft, for whales to keep clear of while it is on the water (reused every frame). */
    whaleAvoid: { x: 0, z: 0, active: false },
  };
}

/* ------------------------------ spawn / despawn ------------------------------ */

function sternX(vessel, heading) {
  return vessel.x - Math.sin(heading) * vessel.halfLengthM * STERN_SHARE;
}

function sternZ(vessel, heading) {
  return vessel.z + Math.cos(heading) * vessel.halfLengthM * STERN_SHARE;
}

/** Notes where the stern is and which way the vessel moves (vessel.sternX, sternZ, wakeHeading). */
function placeStern(vessel) {
  const heading = travelHeading(vessel);
  vessel.wakeHeading = heading;
  vessel.sternX = sternX(vessel, heading);
  vessel.sternZ = sternZ(vessel, heading);
}

function giveWake(world, vessel) {
  const settings = WAKE[vessel.kind];
  placeStern(vessel);
  vessel.wake = createTrail(world.caps.wakeSamples);
  if (vessel.speed < WAKE.minSpeedMps) return;
  const heading = vessel.wakeHeading;
  seedTrail(
    vessel.wake, vessel.sternX, vessel.sternZ,
    Math.sin(heading), -Math.cos(heading), vessel.speed, world.clockS, settings.spacingM, settings.maxAgeS,
  );
}

function createEntity(world, spec) {
  if (spec.kind === 'boat') {
    const boat = createBoat(spec, world.clockS);
    boat.gulls = null;
    giveWake(world, boat);
    return boat;
  }
  if (spec.kind === 'ferry') {
    const ferry = createFerry(spec, world.clockS);
    giveWake(world, ferry);
    return ferry;
  }
  if (spec.kind === 'pod') return createPod(spec);
  return createFlock(spec);
}

function spawnFromSpec(world, spec) {
  const entity = createEntity(world, spec);
  spec.entity = entity;
  world.lists[spec.kind].push(entity);
  if (world.listeners.spawn) world.listeners.spawn(entity);
  return entity;
}

function despawn(world, entity) {
  const list = world.lists[entity.kind];
  const index = list.indexOf(entity);
  if (index < 0) return;
  list[index] = list[list.length - 1];
  list.pop();
  entity.spec.entity = null;
  if (entity.kind === 'boat' && entity.gulls) despawn(world, entity.gulls);
  if (entity.kind === 'flock' && entity.follows) entity.follows.gulls = null;
  if (world.listeners.despawn) world.listeners.despawn(entity);
}

function despawnAll(world) {
  for (const kind of KINDS) {
    const list = world.lists[kind];
    while (list.length) despawn(world, list[list.length - 1]);
  }
}

/* -------------------------------- populating -------------------------------- */

function cellIsInReach(ix, iz, aircraft) {
  const centerX = (ix + 0.5) * CELL_SIZE_M;
  const centerZ = (iz + 0.5) * CELL_SIZE_M;
  const reach = PLAN_RADIUS_M + CELL_SIZE_M * CELL_REACH_SHARE;
  return Math.hypot(centerX - aircraft.x, centerZ - aircraft.z) < reach;
}

function activateSpecs(world, plan, aircraft) {
  for (let i = 0; i < plan.specs.length; i++) {
    const spec = plan.specs[i];
    if (spec.entity) continue;
    const distance = Math.hypot(spec.x - aircraft.x, spec.z - aircraft.z);
    if (spec.suppressed) {
      if (distance > DESPAWN_RADIUS_M[spec.kind]) spec.suppressed = false;
      continue;
    }
    if (distance > SPAWN_RADIUS_M[spec.kind]) continue;
    if (world.lists[spec.kind].length >= world.caps[spec.kind]) continue;
    spawnFromSpec(world, spec);
  }
}

function planAndActivateCells(world, aircraft) {
  const centerX = cellIndex(aircraft.x);
  const centerZ = cellIndex(aircraft.z);
  let plannedOne = false;
  for (let i = 0; i < CELL_OFFSETS.length; i += 2) {
    const ix = centerX + CELL_OFFSETS[i];
    const iz = centerZ + CELL_OFFSETS[i + 1];
    if (!cellIsInReach(ix, iz, aircraft)) continue;
    let plan = world.plans.get(cellKey(ix, iz));
    if (!plan) {
      plan = createCellPlan(ix, iz);
      world.plans.set(plan.key, plan);
    }
    if (!plannedOne && !isPlanComplete(plan)) {
      planNextStage(plan, world.heightAt, world.planOptions);
      plannedOne = true;
    }
    activateSpecs(world, plan, aircraft);
  }
}

function entityX(entity) {
  return entity.kind === 'flock' ? entity.homeX : entity.x;
}

function entityZ(entity) {
  return entity.kind === 'flock' ? entity.homeZ : entity.z;
}

function retireFarEntities(world, aircraft) {
  for (let k = 0; k < KINDS.length; k++) {
    const kind = KINDS[k];
    const list = world.lists[kind];
    for (let i = list.length - 1; i >= 0; i--) {
      const entity = list[i];
      if (entity.spec.manual) continue;
      const distance = Math.hypot(entityX(entity) - aircraft.x, entityZ(entity) - aircraft.z);
      if (distance > DESPAWN_RADIUS_M[kind]) despawn(world, entity);
    }
  }
}

function attachGulls(world, boat) {
  const spec = {
    id: `${boat.id}:gulls`,
    kind: 'flock',
    species: 'gull',
    x: boat.x,
    z: boat.z,
    floorM: 0,
    count: Math.min(BOAT_GULLS.count, world.caps.gullsPerFlock),
    seed: boat.spec.seed,
    aroundBoat: true,
    manual: !!boat.spec.manual,
  };
  const flock = spawnFromSpec(world, spec);
  flock.follows = boat;
  boat.gulls = flock;
}

function attachBoatGulls(world, aircraft) {
  const boats = world.lists.boat;
  for (let i = 0; i < boats.length; i++) {
    const boat = boats[i];
    if (!boat.spec.gulls || boat.gulls) continue;
    if (world.lists.flock.length >= world.caps.flock) return;
    if (Math.hypot(boat.x - aircraft.x, boat.z - aircraft.z) < SPAWN_RADIUS_M.flock) attachGulls(world, boat);
  }
}

function planIsIdle(plan) {
  for (let i = 0; i < plan.specs.length; i++) {
    if (plan.specs[i].entity) return false;
  }
  return true;
}

function trimPlans(world, aircraft) {
  if (world.plans.size <= PLAN_CACHE_MAX_CELLS) return;
  const keep = Math.floor(PLAN_CACHE_MAX_CELLS * PLAN_CACHE_KEEP_SHARE);
  for (const plan of world.plans.values()) {
    if (world.plans.size <= keep) return;
    if (cellIsInReach(plan.ix, plan.iz, aircraft) || !planIsIdle(plan)) continue;
    world.plans.delete(plan.key);
  }
}

function populate(world, aircraft) {
  planAndActivateCells(world, aircraft);
  retireFarEntities(world, aircraft);
  attachBoatGulls(world, aircraft);
  trimPlans(world, aircraft);
}

/* ---------------------------------- stepping --------------------------------- */

function leaveWake(world, vessel) {
  const settings = WAKE[vessel.kind];
  placeStern(vessel);
  expireTrail(vessel.wake, world.clockS, settings.maxAgeS);
  if (vessel.speed < WAKE.minSpeedMps) return;
  recordTrail(vessel.wake, vessel.sternX, vessel.sternZ, world.clockS, settings.spacingM);
}

/** The aircraft's probe set (probe-set-model.js): its own `probeSet`, else the standard airframe's (config AIRCRAFT). */
function probeSetOf(aircraft) {
  return aircraft.probeSet || AIRCRAFT;
}

function ferryIsInTheWay(world, boat, heading) {
  const ferries = world.lists.ferry;
  for (let i = 0; i < ferries.length; i++) {
    if (isInTheWay(boat, heading, ferries[i].x, ferries[i].z, FERRY.halfLengthM)) return true;
  }
  return false;
}

function stepVessel(world, vessel, index, dt, aircraft, aircraftIsLow) {
  vessel.distanceM = Math.hypot(vessel.x - aircraft.x, vessel.z - aircraft.z);
  vessel.pendingS += dt;
  const isFar = vessel.distanceM > FAR_STEP_DISTANCE_M;
  if (isFar && (world.frame + index) % FAR_STEP_EVERY !== 0) return;
  const stepS = vessel.pendingS;
  vessel.pendingS = 0;
  const heading = travelHeading(vessel);
  const aircraftAhead = aircraftIsLow && isInTheWay(vessel, heading, aircraft.x, aircraft.z, probeSetOf(aircraft).halfSpanM);
  if (vessel.kind === 'boat') {
    stepBoat(vessel, stepS, world.clockS, aircraftAhead || ferryIsInTheWay(world, vessel, heading));
  } else {
    const startsToYield = aircraftAhead && !vessel.givingWay;
    stepFerry(vessel, stepS, aircraftAhead);
    if (startsToYield && world.listeners.giveWay) world.listeners.giveWay(vessel);
  }
  leaveWake(world, vessel);
}

function stepVessels(world, dt, aircraft) {
  const aircraftIsLow = aircraftIsOnTheWater(aircraft);
  const boats = world.lists.boat;
  const ferries = world.lists.ferry;
  for (let i = 0; i < boats.length; i++) stepVessel(world, boats[i], i, dt, aircraft, aircraftIsLow);
  for (let i = 0; i < ferries.length; i++) stepVessel(world, ferries[i], i, dt, aircraft, aircraftIsLow);
}

function stepPods(world, dt, aircraft) {
  const pods = world.lists.pod;
  const avoid = world.whaleAvoid;
  avoid.x = aircraft.x;
  avoid.z = aircraft.z;
  avoid.active = aircraftIsOnTheWater(aircraft);
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i];
    pod.distanceM = Math.hypot(pod.x - aircraft.x, pod.z - aircraft.z);
    pod.near = pod.distanceM < WHALE_DRAW_RADIUS_M;
    if (pod.near) updatePod(pod, world.clockS, dt, avoid);
  }
}

function stepFlocks(world, dt, aircraft) {
  const flocks = world.lists.flock;
  for (let i = 0; i < flocks.length; i++) {
    const flock = flocks[i];
    if (flock.follows) moveFlockHome(flock, flock.follows.x, flock.follows.z);
    flock.distanceM = Math.hypot(flock.homeX - aircraft.x, flock.homeZ - aircraft.z);
    flock.active = flock.distanceM < BIRD_ACTIVE_RADIUS_M;
    if (flock.active) stepFlock(flock, dt, world.clockS);
  }
}

/**
 * Advances the world by dt seconds. aircraft: { x, y, z, probeSet } (y = height of its reference
 * point above sea level; probeSet: probe-set-model.js probeSetFor, left out for the standard
 * airframe). Does nothing while the world is switched off.
 */
export function updateWorld(world, dt, aircraft) {
  if (!world.enabled) return;
  world.clockS += dt;
  world.frame++;
  world.populateInS -= dt;
  if (world.populateInS <= 0) {
    world.populateInS = POPULATE_INTERVAL_S;
    populate(world, aircraft);
  }
  stepVessels(world, dt, aircraft);
  stepPods(world, dt, aircraft);
  stepFlocks(world, dt, aircraft);
}

/* --------------------------------- collisions -------------------------------- */

function reportHit(world, kind, entity) {
  world.hit.kind = kind;
  world.hit.id = entity.id;
  world.hit.entity = entity;
  return world.hit;
}

function vesselHit(world, kind, aircraft) {
  const list = world.lists[kind];
  for (let i = 0; i < list.length; i++) {
    if (aircraftHitsVessel(aircraft, world.probes, list[i])) return reportHit(world, kind, list[i]);
  }
  return null;
}

function whaleHit(world, aircraft) {
  const pods = world.lists.pod;
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i];
    if (!pod.near) continue;
    for (let j = 0; j < pod.whales.length; j++) {
      if (aircraftHitsWhale(aircraft, world.probes, pod.whales[j].pose, pod.config)) return reportHit(world, 'whale', pod);
    }
  }
  return null;
}

/**
 * What the aircraft is touching right now: { kind: 'boat' | 'ferry' | 'whale', id, entity }
 * (the same object every time, valid until the next call) or null.
 * aircraft: { x, y, z, q, probeSet } (q: its attitude quaternion, see collision-model.js placeProbes;
 * probeSet: the points of the airframe flown, probe-set-model.js, left out for the standard one).
 */
export function findCollision(world, aircraft) {
  const set = probeSetOf(aircraft);
  if (!world.enabled || aircraft.y - set.reachM > FERRY.topM) return null;
  placeProbes(aircraft, useProbeSet(world.probes, set));
  return vesselHit(world, 'boat', aircraft) || vesselHit(world, 'ferry', aircraft) || whaleHit(world, aircraft);
}

/* ------------------------------ switches and edits ---------------------------- */

/** Switches the whole living world on or off. Switching off removes everything, also what was spawned by hand. */
export function setWorldEnabled(world, on) {
  world.enabled = !!on;
  world.populateInS = 0;
  if (!world.enabled) despawnAll(world);
}

function reachOf(entity) {
  if (entity.kind === 'pod') return POD_RADIUS_MAX_M;
  if (entity.kind === 'ferry') return FERRY.halfLengthM;
  return 0;
}

/**
 * Takes away the boats, ferries and whales within radiusM of a point and keeps them away
 * until the aircraft has left the area (used when the aircraft is put somewhere).
 * Things spawned by hand stay.
 */
export function clearAround(world, x, z, radiusM) {
  for (const kind of ['boat', 'ferry', 'pod']) {
    const list = world.lists[kind];
    for (let i = list.length - 1; i >= 0; i--) {
      const entity = list[i];
      if (entity.spec.manual) continue;
      if (Math.hypot(entity.x - x, entity.z - z) > radiusM + reachOf(entity)) continue;
      entity.spec.suppressed = true;
      despawn(world, entity);
    }
  }
}

function farthestAutomatic(list) {
  let farthest = null;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (entity.spec.manual) continue;
    if (!farthest || entity.distanceM > farthest.distanceM) farthest = entity;
  }
  return farthest;
}

/** Frees a place under the cap for something spawned by hand; false when the cap is all hand-made things. */
function makeRoom(world, kind) {
  const list = world.lists[kind];
  if (list.length < world.caps[kind]) return true;
  const victim = farthestAutomatic(list);
  if (!victim) return false;
  despawn(world, victim);
  return true;
}

/**
 * Adds something from a hand-made spec (see manual-model.js) regardless of cells and distance.
 * It stays until removeManual, clearManual or the world is switched off, and counts toward
 * the caps (the farthest automatic thing of its kind gives way). Returns the entity or null.
 */
export function spawnManual(world, spec) {
  if (!world.enabled || !makeRoom(world, spec.kind)) return null;
  world.manualCount++;
  spec.id = `manual:${spec.kind}:${world.manualCount}`;
  spec.manual = true;
  if (spec.kind === 'flock') spec.count = Math.min(spec.count, world.caps.gullsPerFlock);
  return spawnFromSpec(world, spec);
}

function findManual(world, id) {
  for (const kind of KINDS) {
    const list = world.lists[kind];
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id && list[i].spec.manual) return list[i];
    }
  }
  return null;
}

/** Removes something spawned by hand. Returns true when it existed. */
export function removeManual(world, id) {
  const entity = findManual(world, id);
  if (!entity) return false;
  despawn(world, entity);
  return true;
}

/** Removes everything spawned by hand. */
export function clearManual(world) {
  for (const kind of KINDS) {
    const list = world.lists[kind];
    for (let i = list.length - 1; i >= 0; i--) {
      if (i < list.length && list[i].spec.manual) despawn(world, list[i]);
    }
  }
}
