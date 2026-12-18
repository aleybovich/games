// What a traffic aircraft is doing and what it aims for: the phases of its flight and their targets for the
// autopilot (autopilot-model.js). Pure. Three kinds of flight (spawn-model.js plans them):
//   pass     cruise along a route at a height, then fly on and away
//   arrive   straight in down the glide path to the water, flare, roll out, taxi to a dock's berth, moor
//   depart   moored at a berth, start up, taxi out, line up, take off, climb, cruise away along a route
// A go-around (too high or off the line late on final, or the player in the way) climbs away and becomes a pass.
//
// Phase targets (t): lateral 'air' | 'water' | 'none', headingDeg, bankMaxDeg; vertical 'water' | 'rotate' | 'climb' |
// 'path' | 'flare' | 'rollout' | 'taxi'; heightM, vsRefMs; speedBy 'power' | 'taxi' | null with speedKt, powerBase,
// taxiMs, or a fixed power; flaps; engine (on or off).

import { alongLineM, angleDiffDeg, bearingDeg, crabHeadingDeg, distance2d, joinLineDeg, offLineM, pointFrom } from './geo-model.js';

const D2R = Math.PI / 180;

/** The pilot's state for a plan (see spawn-model.js for the plans). */
export function createPilot(plan) {
  const start = plan.kind === 'pass' ? 'cruise' : plan.kind === 'arrive' ? 'final' : 'moored';
  return { plan, phase: start, phaseS: 0, wp: 0, taxiIndex: 0, mooredS: 0, done: false, wentAround: false };
}

/** An empty target set, filled by stepPlan. */
export function createTargets() {
  return {
    lateral: 'air', headingDeg: 0, bankMaxDeg: 25, vertical: 'path', heightM: 0, vsRefMs: 0,
    speedBy: null, speedKt: 0, powerBase: 0, taxiMs: 0, power: 0, flaps: 0, engine: true,
  };
}

function setPhase(p, phase) {
  p.phase = phase;
  p.phaseS = 0;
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

/** The route's waypoint to fly to now: on to the next one within PLAN.WAYPOINT_M; within it of the last, done. */
function waypoint(p, f, cfg) {
  const route = p.plan.route;
  while (p.wp < route.length - 1 && distance2d(f.x, f.z, route[p.wp].x, route[p.wp].z) < cfg.PLAN.WAYPOINT_M) p.wp++;
  const to = route[p.wp];
  if (p.wp === route.length - 1 && distance2d(f.x, f.z, to.x, to.z) < cfg.PLAN.WAYPOINT_M) p.done = true;
  return to;
}

function cruise(p, f, t, cfg) {
  const to = waypoint(p, f, cfg);
  airTargets(t, p.done ? f.headingDeg : headingToward(f, to.x, to.z), cfg.AUTOPILOT.BANK_MAX_DEG);
  t.vertical = 'path';
  t.heightM = p.plan.cruiseHeightM;
  t.vsRefMs = 0;
  holdSpeed(t, cfg.SPEEDS.CRUISE_KT, cfg.AUTOPILOT.POWER_CRUISE);
  t.flaps = 0;
}

function climb(p, f, t, cfg) {
  const to = waypoint(p, f, cfg);
  const S = cfg.SPEEDS;
  airTargets(t, p.done ? f.headingDeg : headingToward(f, to.x, to.z), cfg.AUTOPILOT.BANK_MAX_DEG);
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
  if (f.heightM >= p.plan.cruiseHeightM - 15) setPhase(p, 'cruise');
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
  setPhase(p, p.plan.kind === 'depart' ? 'lineup' : 'moored');
}

function moored(p, f, t, cfg, io) {
  waterTargets(t, f.headingDeg);
  t.lateral = 'none';
  t.vertical = 'taxi';
  fixedPower(t, 0);
  p.mooredS += io.dt;
  t.engine = p.plan.kind === 'depart' && p.mooredS > p.plan.waitS;
  if (p.plan.kind === 'depart' && p.mooredS > p.plan.waitS + cfg.PLAN.ENGINE_WARM_S) {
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
  t.engine = true;
  _io.dt = dt;
  _io.threat = !!threat;
  _io.hold = !!hold;
  PHASES[p.phase](p, f, t, cfg, _io);
  return t;
}
