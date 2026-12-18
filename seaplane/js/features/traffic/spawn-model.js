// When a traffic aircraft turns up and what flight it makes (docs/ARCHITECTURE.md 4.26). Pure: the terrain comes in
// as heightAt(x, z), the places as cabin records (sim.world.cabins), randomness as rand() in [0, 1).
//
// - pass:   cruising by along the low ground. A route is laid through a point beside where the player will be in
//           PASS.LEAD_S, in PASS.DIRECTIONS directions, each bending along the lowest ground (lowRoute) so it follows
//           the fjords and sounds; the higher the ground under a route, the higher it must fly and the less likely
//           it is chosen. It starts out of sight (RANGE.spawnMinM).
// - arrive: down the glide path to a cabin's water and on to its berth. The landing goes along the cabin's run of
//           water (runwayHeadingDeg, either way: into the wind first), with the touchdown inside the water and the
//           glide path clear of the ground; the aircraft starts out on the extended centreline, out of sight.
// - depart: from a cabin's berth: taxi to its approach point, take off along the run (into the wind first) where the
//           water ahead is long enough and the climb-out clears the ground, then away.
// A plan: { kind, place: { x, y, z, headingDeg, speedMs, onWater }, route?, cruiseHeightM, runway?, taxi?, waitS?, cabinId? }.

import { angleDiffDeg, bearingDeg, distance2d, headingVector, pointFrom } from './geo-model.js';

const D2R = Math.PI / 180;

/** Seconds until the next aircraft: an exponential wait of the density's mean, never under its minimum. */
export function nextSpawnDelayS(density, rand) {
  return Math.max(density.minGapS, -Math.log(1 - rand()) * density.meanGapS);
}

/** Seconds until the first aircraft of a flight. */
export function firstSpawnDelayS(density, rand) {
  const [a, b] = density.firstAfterS;
  return a + (b - a) * rand();
}

/** 'pass' | 'arrive' | 'depart', by weight. */
export function chooseScenario(weights, rand) {
  const kinds = Object.keys(weights);
  let total = 0;
  for (const k of kinds) total += weights[k];
  let r = rand() * total;
  for (const k of kinds) {
    r -= weights[k];
    if (r < 0) return k;
  }
  return kinds[kinds.length - 1];
}

/* ---------------- terrain ---------------- */

const _dir = { x: 0, z: 0 };

/** Metres of usable water (sea bed deeper than PLACES.WATER_DEPTH_M) straight on from (x, z) along headingDeg. */
export function waterRunM(heightAt, x, z, headingDeg, cfg) {
  headingVector(headingDeg, _dir);
  let run = 0;
  for (let d = cfg.RUN_STEP_M; d <= cfg.RUN_LOOK_M; d += cfg.RUN_STEP_M) {
    if (heightAt(x + _dir.x * d, z + _dir.z * d) > -cfg.WATER_DEPTH_M) return run;
    run = d;
  }
  return run;
}

/* ---------------- a pass ---------------- */

/**
 * A route along the low ground from (x, z), starting along headingDeg, for lengthM: every ROUTE_STEP_M the way on
 * is the turn (of ROUTE_TURNS_DEG) with the least ground over the next ROUTE_LOOK_M, a little against turning and
 * against straying from the heading, so it follows a fjord or a sound rather than crossing an island.
 * Returns { points: [{ x, z }] (every ROUTE_POINT_EVERY steps, the last always), highestM (ground under it, with a
 * swath either side) }.
 */
export function lowRoute(heightAt, x, z, headingDeg, lengthM, cfg) {
  const P = cfg.PASS;
  const points = [];
  let highest = 0;
  let hdg = headingDeg;
  let px = x;
  let pz = z;
  const steps = Math.ceil(lengthM / P.ROUTE_STEP_M);
  for (let i = 1; i <= steps; i++) {
    hdg = lowestTurnDeg(heightAt, px, pz, hdg, headingDeg, P);
    headingVector(hdg, _dir);
    px += _dir.x * P.ROUTE_STEP_M;
    pz += _dir.z * P.ROUTE_STEP_M;
    for (let side = -1; side <= 1; side++) {
      const h = heightAt(px - _dir.z * P.SWATH_M * side, pz + _dir.x * P.SWATH_M * side);
      if (h > highest) highest = h;
    }
    if (i % P.ROUTE_POINT_EVERY === 0 || i === steps) points.push({ x: px, z: pz });
  }
  return { points, highestM: highest };
}

const _look = { x: 0, z: 0 };
function lowestTurnDeg(heightAt, x, z, hdg, baseDeg, P) {
  let best = hdg;
  let bestScore = Infinity;
  for (const turn of P.ROUTE_TURNS_DEG) {
    const h = (hdg + turn + 360) % 360;
    headingVector(h, _look);
    // the ground summed along the look (the water as 0): a way that stays low for longer scores lower
    let ground = 0;
    for (let d = P.ROUTE_STEP_M; d <= P.ROUTE_LOOK_M; d += P.ROUTE_STEP_M) {
      ground += Math.max(0, heightAt(x + _look.x * d, z + _look.z * d));
    }
    const stray = Math.abs(angleDiffDeg(h, baseDeg));
    const score = ground + Math.abs(turn) * P.ROUTE_TURN_COST_M + Math.max(0, stray - P.ROUTE_FREE_STRAY_DEG) * P.ROUTE_STRAY_COST_M;
    if (score < bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best;
}

/**
 * A pass through (cx, cz) along headingDeg: the low route on from it and, flown backward, the low route back to its
 * start. Returns { start, headingDeg (at the start), route (to its end, through c), heightM } or null when too high.
 */
function passLine(heightAt, cx, cz, headingDeg, cfg) {
  const P = cfg.PASS;
  const on = lowRoute(heightAt, cx, cz, headingDeg, P.AFTER_M, cfg);
  const back = lowRoute(heightAt, cx, cz, (headingDeg + 180) % 360, P.BEFORE_M, cfg);
  const heightM = Math.max(P.MIN_HEIGHT_M, Math.max(on.highestM, back.highestM, heightAt(cx, cz)) + P.CLEARANCE_M);
  if (heightM > P.MAX_HEIGHT_M) return null;
  const route = back.points.slice(0, -1).reverse().concat([{ x: cx, z: cz }], on.points);
  const start = back.points[back.points.length - 1];
  return { start, headingDeg: bearingDeg(route[0].x - start.x, route[0].z - start.z), route, heightM };
}

function pickWeighted(items, weightOf, rand) {
  let total = 0;
  for (const item of items) total += weightOf(item);
  let r = rand() * total;
  for (const item of items) {
    r -= weightOf(item);
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

/** A pass near the player ({ x, z, vx, vz }), or null when no line can be flown. */
export function planPass(heightAt, player, rand, cfg) {
  const P = cfg.PASS;
  const lead = { x: player.x + player.vx * P.LEAD_S, z: player.z + player.vz * P.LEAD_S };
  const offset = (P.OFFSET_MIN_M + (P.OFFSET_MAX_M - P.OFFSET_MIN_M) * rand()) * (rand() < 0.5 ? -1 : 1);
  const turn = rand() * 360;
  const lines = [];
  // every other direction first, so that the first few found are spread round; enough found: no more looking
  for (let k = 0; k < P.DIRECTIONS && lines.length < P.ENOUGH_LINES; k++) {
    const i = (k * 2 + (k >= P.DIRECTIONS / 2 ? 1 : 0)) % P.DIRECTIONS;
    const headingDeg = (turn + i * 360 / P.DIRECTIONS) % 360;
    const c = pointFrom(lead.x, lead.z, headingDeg, 0, offset);
    const line = passLine(heightAt, c.x, c.z, headingDeg, cfg);
    if (!line || distance2d(line.start.x, line.start.z, player.x, player.z) < cfg.RANGE.spawnMinM) continue;
    lines.push(line);
  }
  if (!lines.length) return null;
  const lowest = Math.min(...lines.map(l => l.heightM));
  const line = pickWeighted(lines, l => Math.pow(0.5, (l.heightM - lowest) / P.HALF_WEIGHT_PER_M), rand);
  const cruiseHeightM = line.heightM + P.EXTRA_HEIGHT_M * rand();
  return {
    kind: 'pass',
    place: placeInAir(line.start, cruiseHeightM, line.headingDeg, cfg.SPEEDS.PLACE_CRUISE_MS, cfg),
    route: line.route,
    cruiseHeightM,
  };
}

function placeInAir(at, heightM, headingDeg, speedMs, cfg) {
  return { x: at.x, y: heightM + cfg.UNITS.FLOAT_DEPTH_M, z: at.z, headingDeg, speedMs, onWater: false };
}

/* ---------------- places: cabins ---------------- */

/**
 * The cabins one may land at or leave from: those whose berth is between minM and maxM from the player and clear of
 * the player, of home and of the map target. avoid: { player: { x, z }, home: { x, z }, target: { x, z } | null }.
 */
export function usableCabins(cabins, avoid, minM, maxM, cfg) {
  const P = cfg.PLACES;
  return cabins.filter(c => {
    const d = distance2d(c.berthX, c.berthZ, avoid.player.x, avoid.player.z);
    if (d < Math.max(minM, P.CLEAR_OF_PLAYER_M) || d > maxM) return false;
    if (distance2d(c.berthX, c.berthZ, avoid.home.x, avoid.home.z) < P.CLEAR_OF_HOME_M) return false;
    return !(avoid.target && distance2d(c.berthX, c.berthZ, avoid.target.x, avoid.target.z) < P.CLEAR_OF_TARGET_M);
  });
}

/** The two directions of a cabin's run of water, into the wind (toward windX, windZ) first; calm: at random. */
export function runDirections(cabin, wind, rand, cfg) {
  const a = cabin.runwayHeadingDeg % 360;
  const b = (a + 180) % 360;
  const speed = Math.hypot(wind.x, wind.z);
  if (speed < cfg.PLACES.CALM_MS) return rand() < 0.5 ? [a, b] : [b, a];
  const v = headingVector(a, {});
  // flying along a with the wind blowing toward +v is downwind: land and take off the other way
  return v.x * wind.x + v.z * wind.z > 0 ? [b, a] : [a, b];
}

function shuffled(list, rand) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ---------------- an arrival ---------------- */

/** Is the glide path down to (tx, tz) along headingDeg clear of the ground out to lengthM? */
export function glidePathClear(heightAt, tx, tz, headingDeg, lengthM, cfg) {
  const A = cfg.APPROACH;
  const glide = Math.tan(A.GLIDE_DEG * D2R);
  for (let d = A.STEP_M; d <= lengthM; d += A.STEP_M) {
    const pathM = d * glide;
    const room = pathM - Math.min(A.CLEARANCE_M, pathM * 0.6);
    const swath = Math.min(A.SWATH_M, 40 + d * 0.08);
    for (let side = -1; side <= 1; side++) {
      const p = pointFrom(tx, tz, headingDeg, -d, swath * side);
      if (heightAt(p.x, p.z) > room) return false;
    }
  }
  return true;
}

/** The touchdown point for a landing along headingDeg through the approach point, or null when the water is too short. */
export function touchdownPoint(heightAt, ax, az, headingDeg, cfg) {
  const A = cfg.APPROACH;
  const behind = waterRunM(heightAt, ax, az, headingDeg + 180, cfg.PLACES);
  const ahead = waterRunM(heightAt, ax, az, headingDeg, cfg.PLACES);
  const before = Math.min(behind - A.TOUCHDOWN_INSET_M, A.TOUCHDOWN_BEFORE_POINT_MAX_M);
  if (before < 0 || before + ahead < A.RUN_MIN_M) return null;
  return pointFrom(ax, az, headingDeg, -before, 0);
}

function arrivalAt(heightAt, cabin, headingDeg, player, rand, cfg) {
  const A = cfg.APPROACH;
  const t = touchdownPoint(heightAt, cabin.approachX, cabin.approachZ, headingDeg, cfg);
  if (!t) return null;
  const distanceM = A.PLACE_MIN_M + (A.PLACE_MAX_M - A.PLACE_MIN_M) * rand();
  const start = pointFrom(t.x, t.z, headingDeg, -distanceM, 0);
  if (distance2d(start.x, start.z, player.x, player.z) < cfg.RANGE.spawnMinM) return null;
  if (!glidePathClear(heightAt, t.x, t.z, headingDeg, distanceM, cfg)) return null;
  const heightM = distanceM * Math.tan(A.GLIDE_DEG * D2R);
  return {
    kind: 'arrive',
    cabinId: cabin.id,
    place: placeInAir(start, heightM, headingDeg, cfg.SPEEDS.PLACE_INBOUND_MS, cfg),
    runway: { x: t.x, z: t.z, headingDeg },
    taxi: [{ x: cabin.approachX, z: cabin.approachZ }, { x: cabin.berthX, z: cabin.berthZ }],
    berthHeadingDeg: cabin.berthHeadingDeg,
    cruiseHeightM: heightM,
  };
}

/** An arrival at one of the cabins (records of sim.world.cabins), or null. wind: { x, z } (m/s, toward). */
export function planArrival(heightAt, cabins, avoid, wind, rand, cfg) {
  const P = cfg.PLACES;
  for (const cabin of shuffled(usableCabins(cabins, avoid, P.ARRIVE_MIN_M, P.ARRIVE_MAX_M, cfg), rand)) {
    for (const headingDeg of runDirections(cabin, wind, rand, cfg)) {
      const plan = arrivalAt(heightAt, cabin, headingDeg, avoid.player, rand, cfg);
      if (plan) return plan;
    }
  }
  return null;
}

/* ---------------- a departure ---------------- */

/** Is the climb-out from (ax, az) along headingDeg clear of the ground (from the lift-off on, at the planned gradient)? */
export function climbOutClear(heightAt, ax, az, headingDeg, cfg) {
  const D = cfg.DEPARTURE;
  for (let d = D.STEP_M; d <= D.CHECK_M; d += D.STEP_M) {
    const heightM = d * D.CLIMB_GRADIENT;
    const room = heightM - Math.min(D.CLEARANCE_M, heightM * 0.6);
    const swath = Math.min(D.SWATH_M, 40 + d * 0.08);
    for (let side = -1; side <= 1; side++) {
      const p = pointFrom(ax, az, headingDeg, D.LIFTOFF_M + d, swath * side);
      if (heightAt(p.x, p.z) > room) return false;
    }
  }
  return true;
}

function departureFrom(heightAt, cabin, headingDeg, rand, cfg) {
  const D = cfg.DEPARTURE;
  const ax = cabin.approachX;
  const az = cabin.approachZ;
  if (waterRunM(heightAt, ax, az, headingDeg, cfg.PLACES) < D.RUN_MIN_M) return null;
  if (!climbOutClear(heightAt, ax, az, headingDeg, cfg)) return null;
  const out = pointFrom(ax, az, headingDeg, D.LIFTOFF_M + D.CHECK_M, 0);
  // then away along the low ground, like a pass
  const away = lowRoute(heightAt, out.x, out.z, headingDeg, D.EXIT_M - D.LIFTOFF_M - D.CHECK_M, cfg);
  const cruiseHeightM = Math.min(cfg.PASS.MAX_HEIGHT_M, Math.max(cfg.PASS.MIN_HEIGHT_M, away.highestM + cfg.PASS.CLEARANCE_M));
  const [w0, w1] = D.WAIT_S;
  return {
    kind: 'depart',
    cabinId: cabin.id,
    place: { x: cabin.berthX, y: 0, z: cabin.berthZ, headingDeg: cabin.berthHeadingDeg, speedMs: 0, onWater: true },
    taxi: [{ x: ax, z: az }],
    runway: { x: ax, z: az, headingDeg },
    route: [out].concat(away.points),
    cruiseHeightM,
    waitS: w0 + (w1 - w0) * rand(),
  };
}

/** A departure from one of the cabins, or null. */
export function planDeparture(heightAt, cabins, avoid, wind, rand, cfg) {
  const P = cfg.PLACES;
  for (const cabin of shuffled(usableCabins(cabins, avoid, P.DEPART_MIN_M, P.DEPART_MAX_M, cfg), rand)) {
    for (const headingDeg of runDirections(cabin, wind, rand, cfg)) {
      const plan = departureFrom(heightAt, cabin, headingDeg, rand, cfg);
      if (plan) return plan;
    }
  }
  return null;
}

/** A plan of the chosen kind, falling back to a pass when no place for it is found; null when not even a pass fits. */
export function planFlight(kind, world, rand, cfg) {
  let plan = null;
  if (kind === 'arrive') plan = planArrival(world.heightAt, world.cabins, world.avoid, world.wind, rand, cfg);
  if (kind === 'depart') plan = planDeparture(world.heightAt, world.cabins, world.avoid, world.wind, rand, cfg);
  return plan || planPass(world.heightAt, world.player, rand, cfg);
}
