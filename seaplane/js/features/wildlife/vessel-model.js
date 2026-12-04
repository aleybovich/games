// Fishing boats and ferries: where they start, how they steer and when they stop.
// Pure. Headings are radians clockwise from north; forward is (sin h, -cos h) in (x, z).
import { BOAT, BOAT_SHAPE, FERRY } from './config.js';

const TWO_PI = Math.PI * 2;

/** Brings an angle into (-PI, PI]. */
export function wrapAngle(angle) {
  let a = angle % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  return a;
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Moves value toward target by at most maxStep. */
export function approach(value, target, maxStep) {
  if (value < target) return Math.min(target, value + maxStep);
  return Math.max(target, value - maxStep);
}

function bearingOf(dx, dz) {
  return Math.atan2(dx, -dz);
}

/** Length of a route [x0, z0, x1, z1, ...] in metres. */
export function routeLength(route) {
  let total = 0;
  for (let i = 2; i < route.length; i += 2) {
    total += Math.hypot(route[i] - route[i - 2], route[i + 1] - route[i - 1]);
  }
  return total;
}

function waypointCount(route) {
  return route.length / 2;
}

/** Puts a boat where it would be at clock time if it had been shuttling along its route forever. */
function placeOnRoute(boat, clockS, phase) {
  const route = boat.route;
  const oneWayM = routeLength(route);
  const cycleM = 2 * oneWayM;
  let along = (clockS * boat.cruiseMps + phase * cycleM) % cycleM;
  const returning = along > oneWayM;
  if (returning) along = cycleM - along;
  let leg = 0;
  let legM = Math.hypot(route[2] - route[0], route[3] - route[1]);
  while (along > legM && leg < waypointCount(route) - 2) {
    along -= legM;
    leg++;
    legM = Math.hypot(route[2 * leg + 2] - route[2 * leg], route[2 * leg + 3] - route[2 * leg + 1]);
  }
  const share = legM > 0 ? Math.min(1, along / legM) : 0;
  const fromX = route[2 * leg];
  const fromZ = route[2 * leg + 1];
  const toX = route[2 * leg + 2];
  const toZ = route[2 * leg + 3];
  boat.x = fromX + (toX - fromX) * share;
  boat.z = fromZ + (toZ - fromZ) * share;
  boat.legDir = returning ? -1 : 1;
  boat.target = returning ? leg : leg + 1;
  boat.heading = returning ? bearingOf(fromX - toX, fromZ - toZ) : bearingOf(toX - fromX, toZ - fromZ);
  boat.speed = boat.cruiseMps;
}

/** Which wheelhouse layout (an index into BOAT_SHAPE.layouts) boat variant n has. */
export function boatLayout(variant) {
  return Math.floor(variant / BOAT_SHAPE.hullColors) % BOAT_SHAPE.layouts.length;
}

/**
 * The solid boxes of a boat of the given variant, for collision-model.js: the hull up to the
 * gunwale, the wheelhouse and the mast. aheadM: the box's middle, forward of the hull's middle.
 */
export function boatSolids(variant) {
  const layout = BOAT_SHAPE.layouts[boatLayout(variant)];
  const house = BOAT_SHAPE.house;
  const mast = BOAT_SHAPE.mast;
  return [
    { aheadM: 0, halfLengthM: BOAT.halfLengthM, halfBeamM: BOAT.halfBeamM, topM: BOAT_SHAPE.gunwaleM },
    { aheadM: -(layout.houseFrontZ + house.lengthM / 2), halfLengthM: house.lengthM / 2, halfBeamM: house.halfWidthM, topM: BOAT.topM },
    { aheadM: -layout.mastZ, halfLengthM: mast.halfWidthM, halfBeamM: mast.halfWidthM, topM: mast.topM },
  ];
}

/** A ferry is one solid box, up to the top of its bridge. */
function ferrySolids() {
  return [{ aheadM: 0, halfLengthM: FERRY.halfLengthM, halfBeamM: FERRY.halfBeamM, topM: FERRY.topM }];
}

/**
 * A fishing boat from its spec (spawn-model.js). With a route it shuttles along it and is
 * placed where the clock says it should be by now; without one it drifts at its spot.
 */
export function createBoat(spec, clockS) {
  const boat = {
    id: spec.id,
    kind: 'boat',
    spec,
    x: spec.x,
    z: spec.z,
    heading: spec.phase * TWO_PI,
    speed: 0,
    cruiseMps: spec.cruiseMps,
    route: spec.route,
    target: 0,
    legDir: 1,
    driftHeading: spec.phase * TWO_PI,
    variant: spec.variant,
    halfLengthM: BOAT.halfLengthM,
    halfBeamM: BOAT.halfBeamM,
    topM: BOAT_SHAPE.mast.topM,
    solids: boatSolids(spec.variant),
    brakeMps2: BOAT.brakeMps2,
    givingWay: false,
    distanceM: 0,
    pendingS: 0,
    /** Where the stern is and which way the vessel moves, and its wake (kept by world-model.js). */
    sternX: 0,
    sternZ: 0,
    wakeHeading: 0,
    wake: null,
  };
  if (boat.route) placeOnRoute(boat, clockS, spec.phase);
  return boat;
}

function advanceWaypoint(boat) {
  const last = waypointCount(boat.route) - 1;
  if (boat.target + boat.legDir < 0 || boat.target + boat.legDir > last) boat.legDir = -boat.legDir;
  boat.target += boat.legDir;
}

function swing(boat, clockS) {
  const turn = Math.sin((clockS / BOAT.driftSwingPeriodS) * TWO_PI + boat.driftHeading);
  boat.heading = wrapAngle(boat.driftHeading + turn * BOAT.driftSwingRad);
  boat.speed = 0;
}

function steerAlongRoute(boat, dt, mustYield) {
  const dx = boat.route[2 * boat.target] - boat.x;
  const dz = boat.route[2 * boat.target + 1] - boat.z;
  if (Math.hypot(dx, dz) < BOAT.arriveM) {
    advanceWaypoint(boat);
    return;
  }
  const error = wrapAngle(bearingOf(dx, dz) - boat.heading);
  const maxTurn = BOAT.turnRateRadps * dt;
  boat.heading = wrapAngle(boat.heading + clamp(error, -maxTurn, maxTurn));
  const turnShare = 1 - (1 - BOAT.turnSpeedShare) * Math.min(1, Math.abs(error));
  const wanted = mustYield ? 0 : boat.cruiseMps * turnShare;
  const rate = wanted < boat.speed ? BOAT.brakeMps2 : BOAT.accelMps2;
  boat.speed = approach(boat.speed, wanted, rate * dt);
  boat.x += Math.sin(boat.heading) * boat.speed * dt;
  boat.z -= Math.cos(boat.heading) * boat.speed * dt;
}

/** Advances a boat by dt seconds. mustYield: something is in its way, so it slows to a stop. */
export function stepBoat(boat, dt, clockS, mustYield) {
  boat.givingWay = mustYield;
  if (boat.route) steerAlongRoute(boat, dt, mustYield);
  else swing(boat, clockS);
}

function placeFerry(ferry) {
  ferry.x = ferry.route.ax + ferry.route.ux * ferry.along;
  ferry.z = ferry.route.az + ferry.route.uz * ferry.along;
}

/**
 * A double-ended ferry from its spec. It shuttles between the two ends of its route without
 * turning round (heading stays that of the route; `dir` is +1 toward b, -1 toward a) and
 * waits FERRY.dwellS at each end. It starts where the clock says it should be by now.
 */
export function createFerry(spec, clockS) {
  const route = spec.route;
  const crossingS = route.lengthM / FERRY.cruiseMps;
  const cycleS = 2 * (crossingS + FERRY.dwellS);
  const t = (clockS + spec.phase * cycleS) % cycleS;
  const ferry = {
    id: spec.id,
    kind: 'ferry',
    spec,
    route,
    x: 0,
    z: 0,
    heading: route.bearingRad,
    along: 0,
    dir: 1,
    dwellS: 0,
    speed: FERRY.cruiseMps,
    halfLengthM: FERRY.halfLengthM,
    halfBeamM: FERRY.halfBeamM,
    topM: FERRY.topM,
    solids: ferrySolids(),
    brakeMps2: FERRY.brakeMps2,
    givingWay: false,
    distanceM: 0,
    pendingS: 0,
    /** Where the stern is and which way the vessel moves, and its wake (kept by world-model.js). */
    sternX: 0,
    sternZ: 0,
    wakeHeading: 0,
    wake: null,
  };
  if (t < crossingS) {
    ferry.along = t * FERRY.cruiseMps;
  } else if (t < crossingS + FERRY.dwellS) {
    ferry.along = route.lengthM;
    ferry.dir = -1;
    ferry.dwellS = crossingS + FERRY.dwellS - t;
    ferry.speed = 0;
  } else if (t < 2 * crossingS + FERRY.dwellS) {
    ferry.along = route.lengthM - (t - crossingS - FERRY.dwellS) * FERRY.cruiseMps;
    ferry.dir = -1;
  } else {
    ferry.dwellS = cycleS - t;
    ferry.speed = 0;
  }
  placeFerry(ferry);
  return ferry;
}

function berth(ferry) {
  ferry.along = ferry.dir > 0 ? ferry.route.lengthM : 0;
  ferry.speed = 0;
  ferry.dwellS = FERRY.dwellS;
  ferry.dir = -ferry.dir;
}

/** Advances a ferry by dt seconds. mustYield: something is in its way, so it slows to a stop. */
export function stepFerry(ferry, dt, mustYield) {
  ferry.givingWay = mustYield;
  if (ferry.dwellS > 0) {
    ferry.dwellS -= dt;
    ferry.speed = 0;
    return;
  }
  const remainingM = ferry.dir > 0 ? ferry.route.lengthM - ferry.along : ferry.along;
  const brakingLimit = Math.sqrt(2 * FERRY.brakeMps2 * Math.max(0, remainingM));
  const underWay = Math.min(FERRY.cruiseMps, Math.max(FERRY.creepMps, brakingLimit));
  const wanted = mustYield ? 0 : underWay;
  const rate = wanted < ferry.speed ? FERRY.brakeMps2 : FERRY.accelMps2;
  ferry.speed = approach(ferry.speed, wanted, rate * dt);
  const stepM = ferry.speed * dt;
  if (stepM >= remainingM) berth(ferry);
  else ferry.along += ferry.dir * stepM;
  placeFerry(ferry);
}

/** The direction a vessel is moving in (a ferry on its way back moves stern first). */
export function travelHeading(vessel) {
  if (vessel.kind === 'ferry' && vessel.dir < 0) return vessel.heading + Math.PI;
  return vessel.heading;
}
