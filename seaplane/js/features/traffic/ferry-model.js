// A ferry: one flight of the work game's own company (Coast Air, docs/ARCHITECTURE.md 4.18.4 and 4.26) from one dock to
// another, the whole way: moored off the first dock, taxi out, take off, climb out, fly the way over the water and the
// low ground (ferry-path-model.js), line up with the landing's centreline, down the glide path, land, taxi and moor off
// the other dock. Pure: the terrain comes in as heightAt(x, z), the docks as cabin records (sim.world.cabins) or
// homeDockRecord(sim.world.home); where they moor, take off and land is ferry-docks-model.js. Every way is flown in the
// planner's head first (ferry-fly-model.js): only one that clears the ground and lines up is planned.
//
// A ferry plan: { kind: 'ferry', place, taxi, runway (the take-off; null for one placed in the air), waitS, route,
// legHeightsM (the height of the leg to each point of the route), cruiseHeightM (the highest), arrival } where arrival
// is an arrival plan (spawn-model.js's shape: { kind: 'arrive', runway, taxi, berthHeadingDeg, cruiseHeightM }) that
// the pilot flies once the route is done (plan-model.js).
//
// A planner (createFerryPlanner) remembers what it has worked out (the ground, each dock's take-offs and landings, the
// way between each two), since the terrain does not change: a dock pair costs its first plan, little after.

import { angleDiffDeg, bearingDeg, offLineM, pointFrom } from './geo-model.js';
import { arrivalOptions, departureOptions, intoWind, mooringSpot, windOrder } from './ferry-docks-model.js';
import { flyWay } from './ferry-fly-model.js';
import { createGroundGrid, groundUnder, groundWithin, legHeightM, lowWay } from './ferry-path-model.js';

export { homeDockRecord, mooringSpot } from './ferry-docks-model.js';

const CALM = Object.freeze({ x: 0, z: 0 });
/** the failures of a way that a turn to a side after the climb-out may mend */
const SIDE_TRIED = new Set(['ground', 'turn', 'blocked']);

function lengthOf(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return m;
}

function xz(p) {
  return { x: p.x, z: p.z };
}

/**
 * An orbit at the line-up point, to come down from where the way comes in high: `turns` turns round a circle of
 * ORBIT_RADIUS_M on `side` (1 right, -1 left) of the centreline, tangent to it there and ending there along it, its
 * points every 360 / ORBIT_POINTS degrees, each lower by the descent there (DESCENT_MS at DESCENT_SPEED_MS) from
 * fromHeightM, never under toHeightM nor under the ground within ORBIT_SEEN_M of its centre plus TERRAIN.CLEARANCE_M
 * (where the pilot's terrain floor would hold it). -> { points, heights }.
 */
export function orbitAt(grid, lineUp, headingDeg, side, turns, fromHeightM, toHeightM, cfg) {
  const F = cfg.FERRY;
  const r = F.ORBIT_RADIUS_M;
  const centre = pointFrom(lineUp.x, lineUp.z, headingDeg, 0, side * r);
  const floorM = groundWithin(grid, centre.x, centre.z, F.ORBIT_SEEN_M) + cfg.TERRAIN.CLEARANCE_M;
  const back = (headingDeg - side * 90 + 360) % 360;
  const n = turns * F.ORBIT_POINTS;
  const stepM = 2 * Math.PI * r / F.ORBIT_POINTS;
  const points = [];
  const heights = [];
  for (let k = 1; k <= n; k++) {
    points.push(k === n ? { x: lineUp.x, z: lineUp.z } : pointFrom(centre.x, centre.z, back + side * k * 360 / F.ORBIT_POINTS, r, 0));
    heights.push(Math.max(toHeightM, floorM, fromHeightM - k * stepM * F.DESCENT_MS / F.DESCENT_SPEED_MS));
  }
  return { points, heights };
}

/**
 * The way from `start` (ferry-fly-model.js flyWay's start), by `first` (a point to fly to first: the end of a
 * take-off's climb-out; or null), to the final of `arrival`: straight to its start when the way comes in near the
 * centreline, else over the low ground (ferry-path-model.js lowWay) to a line-up point out along the centreline
 * (wayByCircuit). Where the flight in the planner's head meets the ground soon after the climb-out (in the turn back
 * from it), or turns nearly the whole way round there, the turn is made first to one side, then the other (a point
 * TURN_SIDE_M to that side and each of TURN_AHEADS_M on: a longer climb straight out first, to turn back higher).
 * log: an array each way tried is told to ({ why, x, z, h, n, route, heights }), or omitted. budget: { left } flights
 * in the planner's head it may still fly (each try takes one; none left: no way, and budget.spent is set), or omitted.
 * -> { route, legHeightsM, cruiseHeightM, lengthM }, or null when no way is flown.
 */
export function wayToFinal(grid, start, first, arrival, cfg, log, budget) {
  const F = cfg.FERRY;
  const joinH = arrival.joinHeightM;
  const join = xz(arrival.join);
  const fly = (route, heights) => {
    if (budget && budget.left-- <= 0) {
      budget.spent = true;
      return { ok: false, why: 'budget', x: start.x, z: start.z, heightM: start.heightM };
    }
    const plan = { route, legHeightsM: heights, arrival: { runway: arrival.runway, cruiseHeightM: joinH } };
    const flown = flyWay(grid, start, plan, arrival.finalM, cfg);
    if (log) log.push({ why: flown.why, x: Math.round(flown.x), z: Math.round(flown.z), h: Math.round(flown.heightM), n: route.length, route, heights });
    flown.way = { route, legHeightsM: heights, cruiseHeightM: Math.max(...heights), lengthM: lengthOf([start].concat(route)) };
    return flown;
  };
  const from = first || start;
  const head = first ? [xz(first)] : [];
  if (Math.abs(angleDiffDeg(bearingDeg(join.x - from.x, join.z - from.z), arrival.runway.headingDeg)) <= F.STRAIGHT_IN_DEG) {
    const straight = fly(head.concat([join]), head.map(() => joinH).concat([joinH]));
    if (straight.ok) return straight.way;
  }
  const startHeightM = first ? start.heightM + F.CLIMB_OUT_M * cfg.DEPARTURE.CLIMB_GRADIENT : start.heightM;
  const tried = wayByCircuit(grid, head, from, startHeightM, arrival, cfg, fly);
  if (tried.way || !first || !tried.flown || !SIDE_TRIED.has(tried.flown.why)) return tried.way || null;
  if (Math.hypot(tried.flown.x - first.x, tried.flown.z - first.z) > F.TURN_NEAR_M) return null;
  const outDeg = start.holdDeg != null ? start.holdDeg : start.trackDeg;
  for (const aheadM of F.TURN_AHEADS_M) {
    for (const side of [1, -1]) {
      const turn = pointFrom(first.x, first.z, outDeg, aheadM, side * F.TURN_SIDE_M);
      const climbM = Math.hypot(aheadM, F.TURN_SIDE_M) * cfg.DEPARTURE.CLIMB_GRADIENT;
      const turned = wayByCircuit(grid, head.concat([turn]), turn, startHeightM + climbM, arrival, cfg, fly);
      if (turned.way) return turned.way;
    }
  }
  return null;
}

/**
 * The way to the line-up straight (wayByLineUp), else, where it does not fly (but for coming in high: wayByLineUp's
 * orbit or longer line-up was tried), by a base point BASE_SIDE_M to one side of the line-up and then the other (the
 * side the way comes from first), and failing that a whole circuit: a downwind point DOWNWIND_M past the final's start
 * abeam it, the base point, the turn onto the final, as a pilot flies a circuit. -> as wayByLineUp.
 */
function wayByCircuit(grid, head, from, startHeightM, arrival, cfg, fly) {
  const F = cfg.FERRY;
  const straight = wayByLineUp(grid, head, from, startHeightM, arrival, cfg, fly, 0);
  const flown = straight.flown;
  if (straight.way || !flown || flown.why === 'high' || flown.why === 'lost' || flown.why === 'budget') return straight;
  const r = arrival.runway;
  const farOff = Math.hypot(flown.x - arrival.join.x, flown.z - arrival.join.z) > F.LINE_UP_MAX_M;
  if ((flown.why === 'ground' || flown.why === 'blocked') && farOff) return straight;
  const first = offLineM(r.x, r.z, r.headingDeg, from.x, from.z) >= 0 ? 1 : -1;
  for (const downwindM of [0, F.DOWNWIND_M]) {
    for (const side of [first, -first]) {
      const based = wayByLineUp(grid, head, from, startHeightM, arrival, cfg, fly, side, downwindM);
      if (based.way) return based;
    }
  }
  return straight;
}

/**
 * The way by `head` (points flown first) and on from `from` over the low ground to a line-up point LINE_UP_MIN_M out
 * along the centreline (side 1 or -1: BASE_LINE_UP_M out, by a base point BASE_SIDE_M to that side of it first, and
 * with downwindM, by a downwind point that far past the final's start abeam it before that), then the final. Where
 * the flight in the planner's head (fly) comes in too high, an orbit
 * there to come down (orbitAt), else a line-up farther out (long enough to come down); where it comes in off the line,
 * or meets the ground near the line-up (in the turn onto it), one LINE_UP_STEP_M farther out. -> { way } when flown,
 * else { flown } (the last flight tried, or null when there was no way over the low ground).
 */
function wayByLineUp(grid, head, from, startHeightM, arrival, cfg, fly, side, downwindM) {
  const F = cfg.FERRY;
  const heading = arrival.runway.headingDeg;
  const joinH = arrival.joinHeightM;
  const join = xz(arrival.join);
  let lineUpM = side ? F.BASE_LINE_UP_M : F.LINE_UP_MIN_M;
  let flown = null;
  for (let tries = 0; tries < F.LINE_UP_TRIES; tries++) {
    const lineUp = pointFrom(join.x, join.z, heading, -lineUpM, 0);
    const base = side ? pointFrom(lineUp.x, lineUp.z, heading, 0, side * F.BASE_SIDE_M) : null;
    const downwind = base && downwindM ? pointFrom(base.x, base.z, heading, lineUpM + downwindM, 0) : null;
    const legs = lowWay(grid, from, downwind || base || lineUp, startHeightM, cfg);
    if (!legs) return { flown };
    const heights = legs.slice(1).map(p => p.heightM);
    const route = head.concat(legs.slice(1).map(xz));
    if (downwind) {
      route.push(xz(base));
      heights.push(Math.max(joinH, legHeightM(groundUnder(grid, downwind, base), cfg)));
    }
    if (base) {
      route.push(lineUp);
      heights.push(Math.max(joinH, legHeightM(groundUnder(grid, base, lineUp), cfg)));
    }
    const before = head.map(() => heights[0] || joinH).concat(heights);
    flown = fly(route.concat([join]), before.concat([joinH]));
    if (flown.ok) return { way: flown.way };
    if (flown.why === 'high') {
      const turns = Math.ceil((flown.heightM - joinH + F.ORBIT_MARGIN_M) / (2 * Math.PI * F.ORBIT_RADIUS_M * F.DESCENT_MS / F.DESCENT_SPEED_MS));
      if (turns <= F.ORBIT_TURNS_MAX) {
        for (const side of [1, -1]) {
          const orbit = orbitAt(grid, lineUp, heading, side, turns, before[before.length - 1], joinH, cfg);
          const circled = fly(route.concat(orbit.points, [join]), before.concat(orbit.heights, [joinH]));
          if (circled.ok) return { way: circled.way };
        }
      }
    }
    const nearLineUp = (flown.why === 'ground' || flown.why === 'blocked') && Math.hypot(flown.x - lineUp.x, flown.z - lineUp.z) < F.TURN_NEAR_M;
    if ((flown.why !== 'high' && flown.why !== 'line' && flown.why !== 'turn' && !nearLineUp) || lineUpM >= F.LINE_UP_MAX_M) return { flown };
    const longer = flown.why === 'high' ? (flown.heightM - joinH) / F.DESCENT_MS * F.DESCENT_SPEED_MS : F.LINE_UP_STEP_M;
    lineUpM = Math.min(F.LINE_UP_MAX_M, lineUpM + longer);
  }
  return { flown };
}

function arrivalPlan(arrival) {
  return {
    kind: 'arrive', runway: arrival.runway, taxi: arrival.taxi, berthHeadingDeg: arrival.berthHeadingDeg,
    cruiseHeightM: arrival.joinHeightM,
  };
}

/** An arrival placed at the start of the final (as spawn-model.js's arrive plan), on to the mooring off the dock. */
function finalPlan(arrival, cfg) {
  const plan = arrivalPlan(arrival);
  plan.place = {
    x: arrival.join.x, y: arrival.joinHeightM + cfg.UNITS.FLOAT_DEPTH_M, z: arrival.join.z, headingDeg: arrival.runway.headingDeg,
    speedMs: cfg.SPEEDS.PLACE_INBOUND_MS, onWater: false,
  };
  return plan;
}

function mooredPlace(moor) {
  return { x: moor.x, y: 0, z: moor.z, headingDeg: moor.headingDeg, speedMs: 0, onWater: true };
}

function airPlace(at, toward, heightM, cfg) {
  return {
    x: at.x, y: heightM + cfg.UNITS.FLOAT_DEPTH_M, z: at.z, headingDeg: bearingDeg(toward.x - at.x, toward.z - at.z),
    speedMs: cfg.SPEEDS.PLACE_CRUISE_MS, onWater: false,
  };
}

/** Where the way of a take-off begins in the planner's head: at the lift-off, holding the run's heading, climbing. */
function liftOff(departure, cfg) {
  const r = departure.runway;
  const p = pointFrom(r.x, r.z, r.headingDeg, cfg.DEPARTURE.LIFTOFF_M, 0);
  return { x: p.x, z: p.z, trackDeg: r.headingDeg, heightM: cfg.HEIGHTS.AIRBORNE_M, holdDeg: r.headingDeg, climbing: true };
}

/** A way's score: its length and its final's, more for each downwind take-off or landing and for the taxiing. */
function scoreOf(lengthM, departure, arrival, wind, cfg) {
  const F = cfg.FERRY;
  let score = lengthM + arrival.finalM + ((departure && departure.taxiM) || 0) * F.TAXI_COST + arrival.taxiM * F.TAXI_COST;
  if (departure && !intoWind(departure.runway.headingDeg, wind, cfg)) score += F.DOWNWIND_PENALTY_M;
  if (!intoWind(arrival.runway.headingDeg, wind, cfg)) score += F.DOWNWIND_PENALTY_M;
  return score;
}

/**
 * The full flight, cut where a run in the cruise puts it: `fraction` (0..1) of the way from the end of the climb-out
 * to the start of the final, at that leg's height (on the line-up leg, on the way down to the final), heading for
 * the next point of the route. -> the plan from there.
 */
function cutAt(full, fraction, cfg) {
  const points = full.route;
  let left = Math.max(0, Math.min(1, fraction)) * lengthOf(points);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left > length && i < points.length - 1) {
      left -= length;
      continue;
    }
    const share = length > 0 ? Math.min(1, left / length) : 1;
    const at = { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share };
    const before = full.legHeightsM[i - 1];
    const heightM = before + (full.legHeightsM[i] - before) * share;
    return Object.assign({}, full, {
      place: airPlace(at, b, heightM, cfg), taxi: [], runway: null, waitS: 0,
      route: points.slice(i), legHeightsM: full.legHeightsM.slice(i),
    });
  }
  return full;
}

/**
 * A planner of ferries over one terrain. -> {
 *   plan(from, to, start, wind): the flight from dock `from` to dock `to` (records as above) in this wind ({ x, z } m/s,
 *     toward), or null when none fits. start says where it begins:
 *       { kind: 'moored', waitS }  moored off `from`, the engine started after waitS
 *       { kind: 'air', fraction }  in the cruise, `fraction` of the way along (cutAt)
 *       { kind: 'air', x, z, headingDeg, heightM }  in the air there (gone round): a way from there
 *       { kind: 'final' }          at the start of the final to `to` (an arrival plan)
 *   route(from, to): the flight in a calm, as the company's route takes it: null when none fits, else { km (of the
 *     way from the end of the climb-out to the start of the final: the cruise), path ([{ x, z }]: that way, the
 *     points a start { kind: 'air', fraction } is cut along) }
 * }. Of the take-offs and landings that fit, the shortest way flown, into the wind where it can.
 */
export function createFerryPlanner(heightAt, cfg) {
  const grid = createGroundGrid(heightAt, cfg.FERRY.GRID_M);
  const docks = new Map();
  const ways = new Map();

  function dockOf(dock) {
    let d = docks.get(dock.id);
    if (!d) {
      const moor = mooringSpot(heightAt, dock, cfg);
      d = { moor, departures: departureOptions(heightAt, dock, cfg), arrivals: arrivalOptions(heightAt, dock, moor, cfg) };
      docks.set(dock.id, d);
    }
    return d;
  }

  /** The way for one take-off and landing (kept, unless the budget ran out while it was worked out). */
  function wayOf(from, departure, to, arrival, budget) {
    const key = from.id + '/' + departure.key + '>' + to.id + '/' + arrival.key;
    if (ways.has(key)) return ways.get(key);
    budget.spent = false;
    const way = wayToFinal(grid, liftOff(departure, cfg), departure.out, arrival, cfg, null, budget);
    if (way || !budget.spent) ways.set(key, way);
    return way;
  }

  /**
   * The best take-off, landing and way between: the ways worked out in order of their straight length, while one could
   * still be shorter, the WAYS_MAX shortest at most, and FLIGHTS_MAX flights in the planner's head in all (so a pair
   * of docks hemmed in by ridges costs no more than a moment).
   */
  function best(from, to, wind) {
    const departures = windOrder(dockOf(from).departures, wind, cfg);
    const arrivals = windOrder(dockOf(to).arrivals, wind, cfg);
    const tries = [];
    for (const departure of departures) {
      for (const arrival of arrivals) {
        const straightM = Math.hypot(arrival.join.x - departure.runway.x, arrival.join.z - departure.runway.z);
        tries.push({ departure, arrival, least: scoreOf(straightM - cfg.DEPARTURE.LIFTOFF_M, departure, arrival, wind, cfg) });
      }
    }
    tries.sort((p, q) => p.least - q.least);
    let found = null;
    const budget = { left: cfg.FERRY.FLIGHTS_MAX, spent: false };
    for (const t of tries.slice(0, cfg.FERRY.WAYS_MAX)) {
      if (found && t.least >= found.score) break;
      if (budget.left <= 0) break;
      const way = wayOf(from, t.departure, to, t.arrival, budget);
      if (!way) continue;
      const score = scoreOf(way.lengthM, t.departure, t.arrival, wind, cfg);
      if (!found || score < found.score) found = { departure: t.departure, arrival: t.arrival, way, score };
    }
    return found;
  }

  function fullPlan(from, found, waitS) {
    return {
      kind: 'ferry',
      place: mooredPlace(dockOf(from).moor),
      taxi: found.departure.taxi,
      runway: found.departure.runway,
      waitS: Math.max(0, waitS || 0),
      route: found.way.route,
      legHeightsM: found.way.legHeightsM,
      cruiseHeightM: found.way.cruiseHeightM,
      arrival: arrivalPlan(found.arrival),
    };
  }

  /** From where a gone-round aircraft is: a way to one of the landings, the shortest (FLIGHTS_MAX flights in all). */
  function fromHere(to, start, wind) {
    const origin = {
      x: start.x, z: start.z, trackDeg: start.headingDeg || 0, heightM: start.heightM || cfg.HEIGHTS.GO_AROUND_M,
      holdDeg: null, climbing: true,
    };
    let found = null;
    const budget = { left: cfg.FERRY.FLIGHTS_MAX, spent: false };
    for (const arrival of windOrder(dockOf(to).arrivals, wind, cfg)) {
      const way = wayToFinal(grid, origin, null, arrival, cfg, null, budget);
      if (!way) continue;
      const score = scoreOf(way.lengthM, null, arrival, wind, cfg);
      if (!found || score < found.score) found = { arrival, way, score };
    }
    if (!found) return null;
    return {
      kind: 'ferry', place: airPlace(origin, found.way.route[0], origin.heightM, cfg), taxi: [], runway: null, waitS: 0,
      route: found.way.route, legHeightsM: found.way.legHeightsM, cruiseHeightM: found.way.cruiseHeightM,
      arrival: arrivalPlan(found.arrival),
    };
  }

  function plan(from, to, start, wind) {
    const w = wind || CALM;
    if (start.kind === 'air' && start.fraction == null) return fromHere(to, start, w);
    const found = best(from, to, w);
    if (!found) return null;
    if (start.kind === 'final') return finalPlan(found.arrival, cfg);
    const full = fullPlan(from, found, start.waitS);
    return start.kind === 'air' ? cutAt(full, start.fraction, cfg) : full;
  }

  function route(from, to) {
    const found = best(from, to, CALM);
    if (!found) return null;
    const path = found.way.route.map(xz);
    return { km: lengthOf(path) / 1000, path };
  }

  return { plan, route, grid };
}

/** One ferry with a planner of its own (a test, a one-off): createFerryPlanner(world.heightAt).plan(...). */
export function planFerry(world, from, to, start, cfg) {
  return createFerryPlanner(world.heightAt, cfg).plan(from, to, start, world.wind);
}
