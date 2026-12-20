// A ferry: one flight of the work game's own company (Coast Air, docs/ARCHITECTURE.md 4.18.4 and 4.26) from one dock to
// another, the whole way: moored off the first dock, taxi out, take off, climb out, the way to the line-up, line up
// with the landing's centreline, down the glide path, land, taxi and moor off the other dock. Pure: the terrain comes
// in as heightAt(x, z), the docks as cabin records (sim.world.cabins) or homeDockRecord(sim.world.home); where they
// moor, take off and land is ferry-docks-model.js. The way is built from geometry, as a flight management system builds
// one (ferry-geo-model.js): a Dubins path (straight legs and arcs at the aircraft's turn radius) from the end of the
// climb-out to the line-up, or one through the points of the way round the high ground (ferry-path-model.js lowWay)
// wherever that could be shorter or the straight way does not fly; its heights from the aircraft's limits (its climb,
// its descent, the pilot's terrain floor), checked against the ground along it. Where it cannot climb or come down in
// time, the shapes that could are worked out from where and by how much (wayInShape): whole turns over the water to
// climb first or to come down last, a longer climb-out, a longer line-up; the shortest that flies is kept. Nothing is
// tried at random: the same inputs give the same plan.
//
// A ferry plan: { kind: 'ferry', place, taxi, runway (the take-off; null for one placed in the air), waitS, route,
// legHeightsM (the height of the leg to each point of the route), legTurnFloorsM (null, or for each leg the terrain
// floor planned for it where it is part of a descending turn over the water, else null: plan-model.js turnFloorM),
// cruiseHeightM (the highest), shape (how the way was built: wayAlong's { climb, climbSide, outM, descent,
// descentSide, lineUpM }), arrival } where arrival
// is an arrival plan (spawn-model.js's shape: { kind: 'arrive', runway, taxi, berthHeadingDeg, cruiseHeightM }) that
// the pilot flies once the route is done (plan-model.js).
//
// A planner (createFerryPlanner) remembers what it has worked out (the ground, each dock's take-offs and landings, the
// way for each take-off and landing, the pieces many ways share), since the terrain does not change; what it keeps
// never changes what it plans.

import { bearingDeg, pointFrom } from './geo-model.js';
import { arrivalOptions, departureOptions, intoWind, mooringSpot, windOrder } from './ferry-docks-model.js';
import {
  dubinsPaths, endOf, floorOverM, flyProfile, joinParts, legHeights, pathPart, turnRadiusM, turnToward,
} from './ferry-geo-model.js';
import { createGroundGrid, groundWithin, lowWay } from './ferry-path-model.js';

export { homeDockRecord, mooringSpot } from './ferry-docks-model.js';

const CALM = Object.freeze({ x: 0, z: 0 });
const TAU = 2 * Math.PI;
const KT_MS = 0.514444;

function lengthOf(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return m;
}

function xz(p) {
  return { x: p.x, z: p.z };
}

/** The turn radius ways are built with (m): FERRY.TURN_SPEED_MS at FERRY.TURN_BANK_DEG (the autopilot banks up to
 *  PILOT.FERRY_BANK_MAX_DEG, so the aircraft turns inside the arcs planned). */
export function planRadiusM(cfg) {
  return turnRadiusM(cfg.FERRY.TURN_SPEED_MS, cfg.FERRY.TURN_BANK_DEG, cfg.UNITS.GRAVITY_MS2);
}

/** Where a way to `arrival` ends before its final: lineUpM (LINE_UP_MIN_M) out along the centreline, heading along it. */
export function lineUpPose(arrival, cfg, lineUpM) {
  const r = arrival.runway;
  const p = pointFrom(arrival.join.x, arrival.join.z, r.headingDeg, -(lineUpM || cfg.FERRY.LINE_UP_MIN_M), 0);
  return { x: p.x, z: p.z, headingDeg: r.headingDeg };
}

/** Where the way of a take-off begins: the end of its straight climb-out, along the run, climbing (FERRY.CLIMB_GRADIENT
 *  from the lift-off). */
export function climbOutStart(departure, cfg) {
  return {
    x: departure.out.x, z: departure.out.z, headingDeg: departure.runway.headingDeg,
    heightM: cfg.HEIGHTS.AIRBORNE_M + cfg.FERRY.CLIMB_OUT_M * cfg.FERRY.CLIMB_GRADIENT, climbing: true,
  };
}

/**
 * What the ways over one ground are built with: the grid, the config, the turn radius, and the pieces kept (the whole
 * turns, the straight climb-outs and the line-ups, which many ways share: pathPart).
 */
export function createWayContext(grid, cfg) {
  const F = cfg.FERRY;
  return {
    grid, cfg, r: planRadiusM(cfg), kept: new Map(),
    climbR: turnRadiusM(F.CLIMB_TURN_SPEED_MS, F.TURN_BANK_DEG, cfg.UNITS.GRAVITY_MS2),
  };
}

function poseKey(pose) {
  return pose.x.toFixed(2) + ',' + pose.z.toFixed(2) + ',' + pose.headingDeg.toFixed(3);
}

/** A piece of segments from a pose (at turn radius r; turn and floorM as pathPart's), walked once and kept. */
function keptPart(ctx, pose, segs, r, turn, floorM) {
  const key = poseKey(pose) + ':' + segs.map(g => g.t + g.m.toFixed(2) + (g.whole ? 'w' : '')).join(',') + ':' + (r || ctx.r)
    + ':' + (turn || '') + ':' + floorM;
  if (!ctx.kept.has(key)) ctx.kept.set(key, pathPart(ctx.grid, pose, segs, ctx.cfg, r || ctx.r, turn, floorM));
  return ctx.kept.get(key);
}

/** A whole climbing turn (side 1 right, -1 left) from a pose at the climb's radius. */
function turnPart(ctx, pose, side) {
  return keptPart(ctx, pose, [{ t: side === 1 ? 'R' : 'L', m: TAU * ctx.climbR }], ctx.climbR, 'climb');
}

/**
 * A whole turn to come down in at a line-up (side 1 right, -1 left): the pilot flies it with the terrain floor
 * planned for it (plan.legTurnFloorsM), the highest ground within the radius and FERRY.TURN_FLOOR_MARGIN_M of the
 * circle's centre, plus TERRAIN.CLEARANCE_M.
 */
function descentTurnPart(ctx, pose, side) {
  const h = pose.headingDeg * Math.PI / 180;
  const floorM = groundWithin(ctx.grid, pose.x + side * ctx.r * Math.cos(h), pose.z + side * ctx.r * Math.sin(h),
    ctx.r + ctx.cfg.FERRY.TURN_FLOOR_MARGIN_M) + ctx.cfg.TERRAIN.CLEARANCE_M;
  return keptPart(ctx, pose, [{ t: side === 1 ? 'R' : 'L', m: TAU * ctx.r }], ctx.r, 'down', floorM);
}

/** The line-up: lineUpM straight along the centreline to the start of the final, one leg. */
function lineUpPart(ctx, arrival, lineUpM) {
  return keptPart(ctx, lineUpPose(arrival, ctx.cfg, lineUpM), [{ t: 'S', m: lineUpM, whole: true }], ctx.r, 'lineUp');
}

/** Can a way end at this final along a line-up of lineUpM at all: is the pilot's terrain floor on it low enough? */
function lineUpClear(ctx, arrival, lineUpM) {
  const part = lineUpPart(ctx, arrival, lineUpM);
  return floorOverM(part, arrival.joinHeightM + arrival.finalM * ctx.cfg.FERRY.ARRIVE_HIGH_SHARE, ctx.cfg) <= 0;
}

/** The side (1 right, -1 left) of a pose to turn whole turns on: where the ground round its circle is lower. */
function turnSide(grid, pose, r) {
  const h = pose.headingDeg * Math.PI / 180;
  const at = side => groundWithin(grid, pose.x + side * r * Math.cos(h), pose.z + side * r * Math.sin(h), r + grid.cellM);
  return at(-1) < at(1) ? -1 : 1;
}

/** The pose `m` metres straight on from a pose. */
function aheadOf(pose, m) {
  const p = pointFrom(pose.x, pose.z, pose.headingDeg, m, 0);
  return { x: p.x, z: p.z, headingDeg: pose.headingDeg };
}

/**
 * The way from `start` ({ x, z, headingDeg, heightM, climbing }) to the final of `arrival` in a shape: shape.climb
 * whole turns (to shape.climbSide) at the start, then shape.outM straight on (a longer climb-out), then the way between
 * (middle(from, to): a pathPart from that pose to the line-up, or null), then shape.descent whole turns (to
 * shape.descentSide) at the line-up, then the line-up, shape.lineUpM straight along the centreline to the start of
 * the final. withStart: the start is the route's first point (the end of a climb-out). -> { way: { route, legHeightsM,
 * legTurnFloorsM, cruiseHeightM, lengthM, shape } }, flyProfile's failure with the way's length and where each piece
 * begins ({ why, s, climbing, needM, overM, lengthM, partS: { out, middle, descent, lineUp } }), or null when there is
 * no way between.
 */
export function wayAlong(ctx, start, middle, arrival, shape, withStart) {
  const cfg = ctx.cfg;
  const F = cfg.FERRY;
  const from = aheadOf(start, shape.outM);
  const lineUp = lineUpPose(arrival, cfg, shape.lineUpM);
  const between = middle(from, lineUp);
  if (!between) return null;
  const parts = [];
  for (let k = 0; k < shape.climb; k++) parts.push(turnPart(ctx, start, shape.climbSide));
  if (shape.outM > 0) parts.push(keptPart(ctx, start, [{ t: 'S', m: shape.outM }]));
  parts.push(between);
  for (let k = 0; k < shape.descent; k++) parts.push(descentTurnPart(ctx, lineUp, shape.descentSide));
  parts.push(lineUpPart(ctx, arrival, shape.lineUpM));
  const track = joinParts(parts, withStart ? start : null);
  const at = k => track.partS[k];
  const out = shape.climb;
  const mid = out + (shape.outM > 0 ? 1 : 0);
  const partS = { out: at(out), middle: at(mid), descent: at(mid + 1), lineUp: at(parts.length - 1) };
  // the last point is the start of the final, exactly
  const points = track.points;
  points[points.length - 1] = { x: arrival.join.x, z: arrival.join.z, s: points[points.length - 1].s };
  const legHeightsM = legHeights(track, shape.climb ? partS.out : -1, arrival.joinHeightM, cfg);
  const flown = flyProfile(ctx.grid, track, legHeightsM, {
    startHeightM: start.heightM, climbing: start.climbing, joinHeightM: arrival.joinHeightM,
    highM: arrival.finalM * F.ARRIVE_HIGH_SHARE, lineUpFromS: partS.lineUp,
  }, cfg);
  if (!flown.ok) return Object.assign({ partS, lengthM: track.lengthM }, flown);
  return {
    way: {
      route: points.map(xz), legHeightsM, legTurnFloorsM: turnFloors(points, shape, partS, parts[mid + 1]),
      cruiseHeightM: Math.max(...legHeightsM), lengthM: track.lengthM, shape: Object.assign({}, shape),
    },
  };
}

/** The terrain floor of each leg of a way that is part of its descending turns (the legs to the points in them), else
 *  null; null for a way with none. */
function turnFloors(points, shape, partS, turn) {
  if (!shape.descent) return null;
  return points.map(q => (q.s > partS.descent + 1e-6 && q.s <= partS.lineUp + 1e-6 ? turn.floorM : null));
}

/** Up to the next EXTEND_STEP_M. */
function stepUp(m, cfg) {
  const step = cfg.FERRY.EXTEND_STEP_M;
  return Math.max(step, Math.ceil(m / step) * step);
}

function shapeKey(shape) {
  return [shape.climb, shape.climbSide, shape.outM, shape.descent, shape.descentSide, shape.lineUpM].join(',');
}

/**
 * The shapes that could mend a way that failed (wayAlong's failure `tried`, of the shape tried at node), each with
 * how much longer it makes the way at least (addM) and what it changes (step): too low while still climbing, whole
 * climbing turns first, as many as climb what it lacked at FERRY.CLIMB_TURN_GRADIENT, or a longer climb-out straight
 * on by what it lacked at CLIMB_GRADIENT (EXTEND_STEP_M at a time; not where the climb-out itself meets the ground,
 * nor again where the last one got it no farther); in its climbing turns, the other way round; too high, whole
 * descending turns at the line-up, as many as come down by it at TURN_DOWN_PLAN_MS (not again where the last ones
 * brought it no lower), or a longer line-up by what it has too much at DESCENT_MS (likewise), or, with turns, the turns
 * EXTEND_STEP_M twice farther out along the centreline; in its descending turns, the other way round or farther out;
 * a longer line-up meeting the ground, turns at the shortest line-up instead.
 */
function mendShapes(ctx, shape, tried, node) {
  const cfg = ctx.cfg;
  const F = cfg.FERRY;
  const out = [];
  const add = (changes, addM, step) => out.push({ shape: Object.assign({}, shape, changes), addM, step });
  const outward = 2 * F.EXTEND_STEP_M;
  const moveOut = () => {
    if (shape.lineUpM + outward <= F.LINE_UP_MAX_M) add({ lineUpM: shape.lineUpM + outward, descentSide: 0 }, outward, 'move');
  };
  if (tried.why === 'floor') return out;
  if (tried.why === 'high') {
    const overM = tried.overM;
    const gained = node.parentOverM == null || overM < node.parentOverM - 1;
    const turnDownPerM = F.TURN_DOWN_PLAN_MS / (cfg.PILOT.TURN_DOWN_KT * KT_MS);
    const turns = Math.max(1, Math.ceil(overM / (TAU * ctx.r * turnDownPerM)));
    if ((node.step !== 'descent' || gained) && shape.descent + turns <= F.DESCENT_TURNS_MAX) {
      add({ descent: shape.descent + turns }, turns * TAU * ctx.r, 'descent');
    }
    const moreM = stepUp(overM / (F.DESCENT_MS / F.DESCENT_SPEED_MS), cfg);
    if ((node.step !== 'lineUp' || gained) && shape.lineUpM + moreM <= F.LINE_UP_MAX_M) {
      add({ lineUpM: shape.lineUpM + moreM, descentSide: 0 }, moreM, 'lineUp');
    }
    if (shape.descent > 0) moveOut();
    return out;
  }
  const p = tried.partS;
  const where = tried.s <= p.out ? 'climb' : tried.s < p.middle ? 'out'
    : tried.s >= p.descent && tried.s < p.lineUp ? 'descent' : tried.s >= p.lineUp ? 'lineUp' : 'middle';
  if (where === 'climb' && shape.climb > 0) {
    add({ climbSide: -shape.climbSide }, 0, 'side');
    return out;
  }
  if (where === 'descent' && shape.descent > 0) {
    add({ descentSide: -shape.descentSide }, 0, 'side');
    moveOut();
    return out;
  }
  if (where === 'lineUp' && shape.lineUpM > F.LINE_UP_MIN_M) {
    add({ lineUpM: F.LINE_UP_MIN_M, descentSide: 0, descent: Math.max(1, shape.descent) }, 0, 'descent');
    return out;
  }
  if (!tried.climbing) return out;
  const turns = Math.max(1, Math.ceil(tried.needM / (TAU * ctx.climbR * F.CLIMB_TURN_GRADIENT)));
  if (shape.climb + turns <= F.CLIMB_TURNS_MAX) {
    add({ climb: shape.climb + turns, outM: where === 'out' ? 0 : shape.outM }, turns * TAU * ctx.climbR, 'climb');
  }
  const moreM = stepUp(tried.needM / F.CLIMB_GRADIENT, cfg);
  const gotFarther = node.step !== 'out' || tried.s > node.parentS + 1;
  if (where !== 'out' && gotFarther && shape.outM + moreM <= F.CLIMB_OUT_MAX_M) {
    add({ outM: shape.outM + moreM }, moreM, 'out');
  }
  return out;
}

/**
 * The shortest way through `middle` (as wayAlong) in the shape it needs, worked out from where and by how much each
 * try fails (none tried at random): first none of the extras, then the shapes that could mend it (mendShapes), the one
 * that could be shortest first, until none could be shorter than a way that flies or SHAPE_TRIES_MAX were tried.
 * Each turn to the side where the ground round the circle is lower first. -> the way, or null.
 */
export function wayInShape(ctx, start, middle, arrival, withStart) {
  const F = ctx.cfg.FERRY;
  if (!lineUpClear(ctx, arrival, F.LINE_UP_MIN_M)) return null;
  const first = {
    climb: 0, climbSide: turnSide(ctx.grid, start, ctx.climbR), outM: 0,
    descent: 0, descentSide: 0, lineUpM: F.LINE_UP_MIN_M,
  };
  const open = [{ shape: first, leastM: 0, step: null, parentS: null, parentOverM: null }];
  const seen = new Set();
  let found = null;
  let tries = 0;
  while (open.length && tries < F.SHAPE_TRIES_MAX) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i].leastM < open[k].leastM) k = i;
    const node = open.splice(k, 1)[0];
    if (found && node.leastM >= found.lengthM) break;
    const shape = node.shape;
    if (!shape.descentSide) shape.descentSide = turnSide(ctx.grid, lineUpPose(arrival, ctx.cfg, shape.lineUpM), ctx.r);
    const key = shapeKey(shape);
    if (seen.has(key)) continue;
    seen.add(key);
    tries++;
    const tried = wayAlong(ctx, start, middle, arrival, shape, withStart);
    if (!tried) continue;
    if (tried.way) {
      if (!found || tried.way.lengthM < found.lengthM) found = tried.way;
      continue;
    }
    for (const next of mendShapes(ctx, shape, tried, node)) {
      open.push({ shape: next.shape, leastM: tried.lengthM + next.addM, step: next.step, parentS: tried.s, parentOverM: tried.overM });
    }
  }
  return found;
}

/**
 * The shortest way straight from `start` to the final of `arrival`: each Dubins path (ferry-geo-model.js dubinsPaths,
 * the WORDS_MAX shortest) from the end of the climb-out to the line-up, in the shape it needs (wayInShape); none tried
 * that could not be shorter than one found. -> the way, or null.
 */
export function directWay(ctx, start, arrival, withStart) {
  const F = ctx.cfg.FERRY;
  let found = null;
  for (const path of dubinsPaths(start, lineUpPose(arrival, ctx.cfg), ctx.r).slice(0, F.WORDS_MAX)) {
    if (found && path.m + F.LINE_UP_MIN_M >= found.lengthM) break;
    // with a longer climb-out or line-up, the same word between the new ends
    const middle = (from, to) => {
      const same = dubinsPaths(from, to, ctx.r).find(w => w.word === path.word);
      return same ? pathPart(ctx.grid, from, same.segs, ctx.cfg) : null;
    };
    const way = wayInShape(ctx, start, middle, arrival, withStart);
    if (way && (!found || way.lengthM < found.lengthM)) found = way;
  }
  return found;
}

/**
 * The way round the high ground: the low way's points (ferry-path-model.js lowWay, over the water and the low ground)
 * flown over, a turn then straight to each (turnToward), then one of the DETOUR_ENDS_MAX shortest Dubins paths from
 * the last to the line-up, in the shape it needs (wayInShape). shorterThanM: none is built where the low way's points
 * alone (and the shortest line-up) are already that long. -> the first that flies, or null.
 */
export function detourWay(ctx, start, arrival, withStart, shorterThanM) {
  const { grid, cfg, r } = ctx;
  const legs = lowWay(grid, start, lineUpPose(arrival, cfg), start.heightM, cfg);
  if (!legs) return null;
  if (shorterThanM != null && lengthOf(legs) + cfg.FERRY.LINE_UP_MIN_M >= shorterThanM) return null;
  const inner = legs.slice(1, -1);
  for (let end = 0; end < cfg.FERRY.DETOUR_ENDS_MAX; end++) {
    const middle = (from, to) => {
      const segs = [];
      let pose = from;
      for (const p of inner) {
        const turn = turnToward(pose, p, r);
        if (!turn) continue;
        segs.push(...turn);
        pose = endOf(pose, turn, r);
      }
      const last = dubinsPaths(pose, to, r)[end];
      return last ? pathPart(grid, from, segs.concat(last.segs), cfg) : null;
    };
    const way = wayInShape(ctx, start, middle, arrival, withStart);
    if (way) return way;
  }
  return null;
}

/**
 * The shortest way from `start` to the final of `arrival`: straight there (directWay) or round the high ground
 * (detourWay), the latter built only where it could be the shorter. -> the way, or null.
 */
export function shortestWay(ctx, start, arrival, withStart) {
  const direct = directWay(ctx, start, arrival, withStart);
  const round = detourWay(ctx, start, arrival, withStart, direct ? direct.lengthM : null);
  return round && (!direct || round.lengthM < direct.lengthM) ? round : direct;
}

function arrivalPlan(arrival) {
  return {
    kind: 'arrive', runway: arrival.runway, taxi: arrival.taxi, berthHeadingDeg: arrival.berthHeadingDeg,
    cruiseHeightM: arrival.joinHeightM,
  };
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
      legTurnFloorsM: full.legTurnFloorsM ? full.legTurnFloorsM.slice(i) : null,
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
 * }. Of the take-offs and landings that fit, the shortest way that flies, into the wind where it can.
 */
export function createFerryPlanner(heightAt, cfg) {
  const F = cfg.FERRY;
  const grid = createGroundGrid(heightAt, F.GRID_M);
  const ctx = createWayContext(grid, cfg);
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

  /** The way for one take-off and landing, kept (the ground does not change): the shorter of the way straight there
   *  and the way round the high ground (shortestWay). */
  function wayOf(from, departure, to, arrival) {
    const key = from.id + '/' + departure.key + '>' + to.id + '/' + arrival.key;
    if (!ways.has(key)) ways.set(key, shortestWay(ctx, climbOutStart(departure, cfg), arrival, true));
    return ways.get(key);
  }

  /**
   * The best take-off, landing and way between: of the WAYS_MAX pairs nearest each other (in order of their straight
   * length, while one could still be shorter), the shortest way between (wayOf). The shortest by score kept.
   */
  function best(from, to, wind) {
    const departures = windOrder(dockOf(from).departures, wind, cfg);
    const arrivals = windOrder(dockOf(to).arrivals, wind, cfg);
    const tries = [];
    for (const departure of departures) {
      for (const arrival of arrivals) {
        const straightM = Math.hypot(arrival.join.x - departure.out.x, arrival.join.z - departure.out.z);
        tries.push({ departure, arrival, least: scoreOf(straightM, departure, arrival, wind, cfg) });
      }
    }
    tries.sort((p, q) => p.least - q.least);
    let found = null;
    const take = (t, way) => {
      if (!way) return;
      const score = scoreOf(way.lengthM, t.departure, t.arrival, wind, cfg);
      if (!found || score < found.score) found = { departure: t.departure, arrival: t.arrival, way, score };
    };
    for (const t of tries.slice(0, F.WAYS_MAX)) {
      if (found && t.least >= found.score) break;
      take(t, wayOf(from, t.departure, to, t.arrival));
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
      legTurnFloorsM: found.way.legTurnFloorsM,
      cruiseHeightM: found.way.cruiseHeightM,
      shape: found.way.shape,
      arrival: arrivalPlan(found.arrival),
    };
  }

  /** From where a gone-round aircraft is: the shortest way to one of the landings, straight there or round. */
  function fromHere(to, start, wind) {
    const origin = {
      x: start.x, z: start.z, headingDeg: start.headingDeg || 0, heightM: start.heightM || cfg.HEIGHTS.GO_AROUND_M,
      climbing: true,
    };
    let found = null;
    for (const arrival of windOrder(dockOf(to).arrivals, wind, cfg)) {
      const way = shortestWay(ctx, origin, arrival, false);
      if (!way) continue;
      const score = scoreOf(way.lengthM, null, arrival, wind, cfg);
      if (!found || score < found.score) found = { arrival, way, score };
    }
    if (!found) return null;
    return {
      kind: 'ferry', place: airPlace(origin, found.way.route[0], origin.heightM, cfg), taxi: [], runway: null, waitS: 0,
      route: found.way.route, legHeightsM: found.way.legHeightsM, legTurnFloorsM: found.way.legTurnFloorsM,
      cruiseHeightM: found.way.cruiseHeightM,
      shape: found.way.shape, arrival: arrivalPlan(found.arrival),
    };
  }

  function plan(from, to, start, wind) {
    const w = wind || CALM;
    if (start.kind === 'air' && start.fraction == null) return fromHere(to, start, w);
    const found = best(from, to, w);
    if (!found) return null;
    return ferryFrom(fullPlan(from, found, 0), start, cfg);
  }

  function route(from, to) {
    const found = best(from, to, CALM);
    if (!found) return null;
    const path = found.way.route.map(xz);
    return { km: lengthOf(path) / 1000, path };
  }

  return { plan, route, grid };
}

/**
 * The ferry from where `start` puts it, out of the whole flight (a plan from the mooring, as plan() gives it for
 * { kind: 'moored' }): moored, waiting start.waitS; in the cruise (start.fraction, cutAt); or at the start of the final
 * (an arrival plan). Pure and cheap: the work game asks for the whole flight once (off the page's thread) and cuts it
 * where its run is when the aircraft is shown.
 */
export function ferryFrom(full, start, cfg) {
  if (start.kind === 'final') {
    const join = full.route[full.route.length - 1];
    const plan = Object.assign({}, full.arrival);
    plan.place = {
      x: join.x, y: plan.cruiseHeightM + cfg.UNITS.FLOAT_DEPTH_M, z: join.z, headingDeg: plan.runway.headingDeg,
      speedMs: cfg.SPEEDS.PLACE_INBOUND_MS, onWater: false,
    };
    return plan;
  }
  const moored = Object.assign({}, full, { waitS: Math.max(0, (start.kind === 'moored' && start.waitS) || 0) });
  return start.kind === 'air' ? cutAt(moored, start.fraction, cfg) : moored;
}

/** One ferry with a planner of its own (a test, a one-off): createFerryPlanner(world.heightAt).plan(...). */
export function planFerry(world, from, to, start, cfg) {
  return createFerryPlanner(world.heightAt, cfg).plan(from, to, start, world.wind);
}
