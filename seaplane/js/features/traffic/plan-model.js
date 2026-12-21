// What a traffic aircraft is doing and what it aims for: the phases of its flight and their targets for the
// autopilot (autopilot-model.js). Pure. Three kinds of flight (spawn-model.js plans them):
//   pass     cruise along a route at a height, then fly on and away
//   arrive   straight in down the glide path to the water, flare, roll out, taxi to a dock's berth, moor
//   depart   moored at a berth, start up, taxi out, line up, take off, climb, cruise away along a route
//   ferry    a depart (or a cruise, placed in the air) whose route ends where an arrival's final begins: then that
//            arrival (the plan's `arrival`), down to the water and on to a mooring (ferry-model.js, the work game's
//            company aircraft)
// A go-around (too high or off the line late on final, or the player in the way) climbs away and becomes a pass.
//
// Phase targets (t): lateral 'air' | 'water' | 'none', headingDeg, bankMaxDeg; vertical 'water' | 'rotate' | 'climb' |
// 'path' | 'flare' | 'rollout' | 'taxi'; heightM, vsRefMs, vsDownMaxMs (0: the autopilot's own limit); speedBy 'power' | 'taxi' | null with speedKt, powerBase,
// taxiMs, or a fixed power; flaps; engine (on or off).

import { alongLineM, angleDiffDeg, bearingDeg, clamp, crabHeadingDeg, distance2d, joinLineDeg, offLineM, pointFrom } from './geo-model.js';

const D2R = Math.PI / 180;

/**
 * The pilot's state for a plan (see spawn-model.js for the plans). A plan cut from a flight under way (leg-track-
 * model.js flightFrom) says where its pilot begins: `begin` (the phase), `beginWp` (the route point flown to) and
 * `beginTaxi` (the taxi point).
 */
export function createPilot(plan) {
  const start = plan.kind === 'pass' ? 'cruise' : plan.kind === 'arrive' ? 'final' : plan.kind === 'ferry' && !plan.place.onWater ? 'cruise' : 'moored';
  return {
    plan, phase: plan.begin || start, phaseS: 0, wp: plan.beginWp || 0, taxiIndex: plan.beginTaxi || 0, mooredS: 0, done: false,
    wentAround: false,
  };
}

/** An empty target set, filled by stepPlan. */
export function createTargets() {
  return {
    lateral: 'air', headingDeg: 0, bankMaxDeg: 25, vertical: 'path', heightM: 0, vsRefMs: 0, vsDownMaxMs: 0,
    speedBy: null, speedKt: 0, powerBase: 0, taxiMs: 0, power: 0, flaps: 0, engine: true,
  };
}

function setPhase(p, phase) {
  p.phase = phase;
  p.phaseS = 0;
}

/** A depart or a ferry leaves its berth (or mooring) and takes off; an arrival stays. */
function leaves(plan) {
  return plan.kind === 'depart' || plan.kind === 'ferry';
}

/** A ferry at the end of its route: its arrival begins, on the final. */
function beginArrival(p) {
  p.plan = p.plan.arrival;
  p.wp = 0;
  p.done = false;
  setPhase(p, 'final');
}

function airTargets(t, headingDeg, bankMaxDeg) {
  t.lateral = 'air';
  t.headingDeg = headingDeg;
  t.bankMaxDeg = bankMaxDeg;
  t.engine = true;
}

function holdSpeed(t, speedKt, powerBase) {
  t.speedBy = 'power';
  t.speedKt = speedKt;
  t.powerBase = powerBase;
}

function fixedPower(t, power) {
  t.speedBy = null;
  t.power = power;
}

/** The heading to fly toward (x, z), allowing for the wind. */
function headingToward(f, x, z) {
  return crabHeadingDeg(bearingDeg(x - f.x, z - f.z), f.iasMs, f.windX, f.windZ);
}

/* ---------------- in the air ---------------- */

/**
 * How far before a point a turn for the next leg begins, flying along trackDeg: a ferry leads its turns by
 * PLAN.TURN_RADIUS_M times the tangent of half the turn (so it rounds the corner close to both legs), within
 * PLAN.LEAD_MIN_M and PLAN.WAYPOINT_M.
 */
export function turnLeadM(trackDeg, nextDeg, cfg) {
  const half = Math.min(Math.abs(angleDiffDeg(nextDeg, trackDeg)) / 2, 80) * D2R;
  return clamp(cfg.PLAN.TURN_RADIUS_M * Math.tan(half), cfg.PLAN.LEAD_MIN_M, cfg.PLAN.WAYPOINT_M);
}

/**
 * A route's point `wp` is passed within this (m): PLAN.WAYPOINT_M, a ferry's the lead of its turn there (turnLeadM):
 * the turn planned there, from the leg into it (the track flown, for its first point) to the leg out of it, so an
 * aircraft still turning onto a leg does not count the points of a tight loop as passed at once.
 */
export function passWithinM(plan, wp, trackDeg, cfg) {
  const next = plan.kind === 'ferry' ? plan.route[wp + 1] : null;
  if (!next) return cfg.PLAN.WAYPOINT_M;
  const at = plan.route[wp];
  const before = wp > 0 ? plan.route[wp - 1] : null;
  const inDeg = before && distance2d(before.x, before.z, at.x, at.z) >= 1 ? bearingDeg(at.x - before.x, at.z - before.z) : trackDeg;
  return turnLeadM(inDeg, bearingDeg(next.x - at.x, next.z - at.z), cfg);
}

/**
 * Is a route's point `wp` passed at (x, z): within passWithinM of it, or, a ferry's, level with it (or past it) along
 * its leg from the point before less that lead, so an aircraft that turns inside it does not circle it for ever.
 */
export function pointPassed(plan, wp, x, z, trackDeg, cfg) {
  const at = plan.route[wp];
  const within = passWithinM(plan, wp, trackDeg, cfg);
  if (distance2d(x, z, at.x, at.z) < within) return true;
  const before = plan.kind === 'ferry' && wp > 0 ? plan.route[wp - 1] : null;
  if (!before) return false;
  const legM = distance2d(before.x, before.z, at.x, at.z);
  if (legM < 1) return true;
  const along = ((x - before.x) * (at.x - before.x) + (z - before.z) * (at.z - before.z)) / legM;
  return along >= legM - within;
}

/** The route's waypoint to fly to now: on to the next one once passed (pointPassed); within WAYPOINT_M of the last, done. */
function waypoint(p, f, cfg) {
  const route = p.plan.route;
  while (p.wp < route.length - 1 && pointPassed(p.plan, p.wp, f.x, f.z, f.trackDeg, cfg)) p.wp++;
  const to = route[p.wp];
  if (p.wp === route.length - 1 && distance2d(f.x, f.z, to.x, to.z) < cfg.PLAN.WAYPOINT_M) p.done = true;
  return to;
}

/**
 * The terrain floor planned for the leg a ferry flies now (m), when that leg is part of a descending turn over the
 * water (plan.legTurnFloorsM, ferry-model.js); else null.
 */
export function turnFloorM(p) {
  const floors = p.plan.legTurnFloorsM;
  const floor = floors && p.phase === 'cruise' ? floors[p.wp] : null;
  return floor == null ? null : floor;
}

/**
 * How far a ferry on its last leg (along the extended centreline, to the start of its final) is from the start of the
 * final (m): its pilot looks for the ground ahead no farther, the final's glide path beyond was found clear
 * (spawn-model.js glidePathClear); else null.
 */
export function finalAheadM(p, f) {
  if (!lastFerryLeg(p) || p.phase !== 'cruise') return null;
  const join = p.plan.route[p.plan.route.length - 1];
  return distance2d(f.x, f.z, join.x, join.z);
}

/** Is a ferry on its last leg, to the start of its final? */
function lastFerryLeg(p) {
  return p.plan.kind === 'ferry' && !!p.plan.arrival && p.wp === p.plan.route.length - 1;
}

/**
 * The heading for the leg to `to`: straight at it; a ferry's last leg joins the extended centreline of its landing (at
 * most AUTOPILOT.LINE_MAX_DEG across it) and flies along it, done once it is level with the start of the final.
 */
function legHeadingDeg(p, f, to, cfg) {
  if (!lastFerryLeg(p)) return headingToward(f, to.x, to.z);
  const r = p.plan.arrival.runway;
  if (alongLineM(r.x, r.z, r.headingDeg, f.x, f.z) >= alongLineM(r.x, r.z, r.headingDeg, to.x, to.z)) p.done = true;
  const A = cfg.AUTOPILOT;
  return crabHeadingDeg(joinLineDeg(r.x, r.z, r.headingDeg, f.x, f.z, A.LINE_DEG_PER_M, A.LINE_MAX_DEG), f.iasMs, f.windX, f.windZ);
}

/**
 * The height to cruise at: a ferry's leg its own (legHeightsM, one for the leg to each point of the route), coming
 * down to the start of its glide path on the last leg, along the centreline.
 */
function cruiseHeightM(p) {
  const plan = p.plan;
  if (plan.arrival && p.wp === plan.route.length - 1) return plan.arrival.cruiseHeightM;
  return plan.legHeightsM ? plan.legHeightsM[p.wp] : plan.cruiseHeightM;
}

/** The most bank in the cruise and the climb: a ferry's planned arcs are flown at up to PILOT.FERRY_BANK_MAX_DEG,
 *  any other flight's turns at AUTOPILOT.BANK_MAX_DEG. */
function bankMaxDeg(p, cfg) {
  return p.plan.kind === 'ferry' ? cfg.PILOT.FERRY_BANK_MAX_DEG : cfg.AUTOPILOT.BANK_MAX_DEG;
}

function cruise(p, f, t, cfg, io) {
  const to = waypoint(p, f, cfg);
  if (p.done && p.plan.arrival) {
    beginArrival(p);
    finalApproach(p, f, t, cfg, io);
    return;
  }
  // a ferry's leg much higher than the last: it climbs to it as after a take-off
  if (p.plan.legHeightsM && cruiseHeightM(p) - f.heightM > cfg.PILOT.CLIMB_FOR_FLOOR_M) {
    setPhase(p, 'climb');
    climb(p, f, t, cfg, io);
    return;
  }
  airTargets(t, p.done ? f.headingDeg : legHeadingDeg(p, f, to, cfg), bankMaxDeg(p, cfg));
  t.vertical = 'path';
  t.heightM = cruiseHeightM(p);
  t.vsRefMs = 0;
  t.flaps = 0;
  if (turnFloorM(p) != null) {
    // a planned descending turn over the water: power back, down faster
    t.vsDownMaxMs = cfg.PILOT.TURN_DOWN_MS;
    holdSpeed(t, cfg.PILOT.TURN_DOWN_KT, cfg.PILOT.TURN_DOWN_POWER);
    return;
  }
  holdSpeed(t, cfg.SPEEDS.CRUISE_KT, cfg.AUTOPILOT.POWER_CRUISE);
}

function climb(p, f, t, cfg, io) {
  const to = waypoint(p, f, cfg);
  const S = cfg.SPEEDS;
  if (p.done && p.plan.arrival) {
    beginArrival(p);
    finalApproach(p, f, t, cfg, io);
    return;
  }
  airTargets(t, p.done ? f.headingDeg : legHeadingDeg(p, f, to, cfg), bankMaxDeg(p, cfg));
  if (f.heightM < cfg.HEIGHTS.FLAPS_UP_M) {
    // straight out over the water first, along the run
    if (p.plan.runway) t.headingDeg = p.plan.runway.headingDeg;
    t.bankMaxDeg = 10;
  }
  t.vertical = 'climb';
  const clean = f.heightM >= cfg.HEIGHTS.FLAPS_UP_M;
  t.speedKt = clean ? S.CLIMB_CLEAN_KT : S.CLIMB_KT;
  t.flaps = clean ? 0 : 1;
  fixedPower(t, 1);
  // a ferry on its last leg climbs only to the start of the glide path (cruiseHeightM); any other plan to its cruise
  if (f.heightM >= cruiseHeightM(p) - 15) setPhase(p, 'cruise');
}

/** Distance (m) along the runway's line from its touchdown point: negative before it. */
function runwayAlong(p, f) {
  const r = p.plan.runway;
  return alongLineM(r.x, r.z, r.headingDeg, f.x, f.z);
}

function shouldGoAround(p, f, cfg, threat) {
  const A = cfg.APPROACH;
  const r = p.plan.runway;
  const along = runwayAlong(p, f);
  const off = Math.abs(offLineM(r.x, r.z, r.headingDeg, f.x, f.z));
  if (threat) return true;
  if (f.heightM > A.GO_AROUND_HEIGHT_M && along > A.GO_AROUND_PAST_M) return true;
  return off > A.GO_AROUND_OFF_LINE_M && along > -A.GO_AROUND_LATE_M;
}

function finalApproach(p, f, t, cfg, io) {
  const A = cfg.APPROACH;
  const S = cfg.SPEEDS;
  const r = p.plan.runway;
  if (shouldGoAround(p, f, cfg, io.threat)) {
    goAround(p, f, cfg);
    return;
  }
  const along = runwayAlong(p, f);
  const track = joinLineDeg(r.x, r.z, r.headingDeg, f.x, f.z, cfg.AUTOPILOT.LINE_DEG_PER_M, cfg.AUTOPILOT.LINE_MAX_DEG);
  airTargets(t, crabHeadingDeg(track, f.iasMs, f.windX, f.windZ), cfg.AUTOPILOT.BANK_MAX_FINAL_DEG);
  const glide = Math.tan(A.GLIDE_DEG * D2R);
  t.vertical = 'path';
  t.heightM = Math.max(0, -along) * glide;
  t.vsRefMs = -f.gsMs * glide;
  const near = -along < A.FLAPS_FULL_M;
  if (near) holdSpeed(t, S.APPROACH_KT, cfg.AUTOPILOT.POWER_APPROACH);
  else holdSpeed(t, S.INBOUND_KT, cfg.AUTOPILOT.POWER_INBOUND);
  t.flaps = near && f.kt < S.FLAPS_30_BELOW_KT ? 2 : 1;
  if (f.heightM < cfg.HEIGHTS.FLARE_M && along > -400) setPhase(p, 'flare');
}

function flare(p, f, t, cfg) {
  const r = p.plan.runway;
  airTargets(t, r.headingDeg, 5);
  t.vertical = 'flare';
  fixedPower(t, f.heightM > cfg.HEIGHTS.FLARE_IDLE_M ? cfg.AUTOPILOT.POWER_FLARE : 0);
  t.flaps = 2;
  if (f.onWater && f.waterS > 0.3) setPhase(p, 'rollout');
}

/** Full power, flaps 15, climb straight ahead (turning away if the player is in the way), then fly on as a pass. */
function goAround(p, f, cfg) {
  const r = p.plan.runway;
  const ahead = pointFrom(f.x, f.z, r.headingDeg, cfg.DEPARTURE.EXIT_M, 0);
  p.plan = {
    kind: 'pass', route: [ahead], cruiseHeightM: Math.max(cfg.HEIGHTS.GO_AROUND_M, p.plan.cruiseHeightM || 0),
    runway: { x: r.x, z: r.z, headingDeg: r.headingDeg },
  };
  p.wp = 0;
  p.wentAround = true;
  setPhase(p, 'climb');
}

/* ---------------- on the water ---------------- */

function waterTargets(t, headingDeg) {
  t.lateral = 'water';
  t.headingDeg = headingDeg;
  t.bankMaxDeg = 0;
  t.flaps = 0;
}

function rollout(p, f, t, cfg) {
  waterTargets(t, p.plan.runway.headingDeg);
  t.vertical = 'rollout';
  fixedPower(t, 0);
  t.engine = true;
  if (f.gsMs < cfg.APPROACH.ROLLOUT_END_MS) {
    p.taxiIndex = 0;
    setPhase(p, 'taxi');
  }
}

/** Taxi through the plan's taxi points; at the last one moor (an arrival) or line up for the take-off (a departure). */
function taxi(p, f, t, cfg, io) {
  const hold = io.hold;
  const points = p.plan.taxi;
  const to = points[p.taxiIndex];
  const last = p.taxiIndex === points.length - 1;
  const distance = distance2d(f.x, f.z, to.x, to.z);
  waterTargets(t, bearingDeg(to.x - f.x, to.z - f.z));
  t.vertical = 'taxi';
  t.engine = true;
  t.speedBy = 'taxi';
  const slow = last && distance < cfg.PLAN.TAXI_SLOW_FROM_M;
  t.taxiMs = hold ? 0 : slow ? cfg.SPEEDS.TAXI_SLOW_MS : cfg.SPEEDS.TAXI_MS;
  if (hold) fixedPower(t, 0);
  if (distance > (last ? cfg.PLAN.TAXI_ARRIVED_M : cfg.PLAN.TAXI_PASS_M)) return;
  if (!last) {
    p.taxiIndex++;
    return;
  }
  setPhase(p, leaves(p.plan) ? 'lineup' : 'moored');
}

function moored(p, f, t, cfg, io) {
  waterTargets(t, f.headingDeg);
  t.lateral = 'none';
  t.vertical = 'taxi';
  fixedPower(t, 0);
  p.mooredS += io.dt;
  t.engine = leaves(p.plan) && p.mooredS > p.plan.waitS;
  if (leaves(p.plan) && p.mooredS > p.plan.waitS + cfg.PLAN.ENGINE_WARM_S) {
    p.taxiIndex = 0;
    setPhase(p, 'taxi');
  }
}

function lineup(p, f, t, cfg, io) {
  const hold = io.hold;
  const r = p.plan.runway;
  waterTargets(t, r.headingDeg);
  t.vertical = 'taxi';
  t.speedBy = 'taxi';
  t.taxiMs = hold ? 0 : cfg.SPEEDS.TAXI_SLOW_MS;
  t.engine = true;
  if (!hold && Math.abs(angleDiffDeg(f.headingDeg, r.headingDeg)) < cfg.DEPARTURE.LINED_UP_DEG) setPhase(p, 'takeoff');
}

function takeoff(p, f, t, cfg) {
  const r = p.plan.runway;
  const S = cfg.SPEEDS;
  const track = joinLineDeg(r.x, r.z, r.headingDeg, f.x, f.z, cfg.AUTOPILOT.LINE_DEG_PER_M, 10);
  if (f.onWater) waterTargets(t, track);
  else airTargets(t, track, 5);
  t.engine = true;
  t.flaps = 1;
  fixedPower(t, 1);
  t.vertical = f.kt < S.ROTATE_KT ? 'water' : 'rotate';
  if (!f.onWater && f.heightM > cfg.HEIGHTS.AIRBORNE_M) {
    p.wp = 0;
    setPhase(p, 'climb');
  }
}

const _io = { dt: 0, threat: false, hold: false };
const PHASES = { cruise, climb, final: finalApproach, flare, rollout, taxi, moored, lineup, takeoff };

/** Phases in which the aircraft is in the air under way (avoidance and the terrain floor apply). */
export const AIR_PHASES = Object.freeze(['cruise', 'climb']);
/** Phases on the water under its own power (it holds still for the player). */
export const TAXI_PHASES = Object.freeze(['taxi', 'lineup']);

/**
 * One step of the plan: writes the targets for this moment into t and returns it. threat: the player is in the way
 * (on final it means a go-around); hold: stop taxiing (the player is close on the water).
 */
export function stepPlan(p, f, dt, cfg, t, threat, hold) {
  p.phaseS += dt;
  t.speedBy = null;
  t.vsDownMaxMs = 0;
  t.engine = true;
  _io.dt = dt;
  _io.threat = !!threat;
  _io.hold = !!hold;
  PHASES[p.phase](p, f, t, cfg, _io);
  return t;
}
