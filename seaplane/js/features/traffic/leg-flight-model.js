// A ferry flown whole, ahead of time (docs/ARCHITECTURE.md 4.26, *Whole flights*): the planned ferry of a dock pair
// flown from the mooring to the mooring by the traffic's own pilot (pilot-model.js) on the core's flight model
// (flight-core.js: a body as sim.world.createAircraftBody gives), at a fixed step, with no player about, in still air.
// What comes out is the flight's length, the times of its marks (the take-off run, the lift-off, the final, the
// touchdown) and its track: the same for the same plan on any device, at any frame rate. The work game's captains fly
// by it (4.18.4). Pure but for the body it is given.
import { createFlight, readFlight } from './flight-model.js';
import { LEG_FLIGHT, TRACK_CODE } from './leg-flight-config.js';
import { createTrafficPilot, stepTrafficPilot } from './pilot-model.js';
import { typeBody } from './type-config.js';

const OUT_CODES = Object.freeze({ moored: TRACK_CODE.MOORED, taxi: TRACK_CODE.TAXI_OUT, lineup: TRACK_CODE.LINEUP, takeoff: TRACK_CODE.TAKEOFF });
const IN_CODES = Object.freeze({
  final: TRACK_CODE.FINAL, flare: TRACK_CODE.FLARE, rollout: TRACK_CODE.ROLLOUT, taxi: TRACK_CODE.TAXI_IN, moored: TRACK_CODE.ARRIVED,
});

function roundTo(value, step) {
  return Math.round(value / step) * step;
}

/** A number kept to `step` with no stray digits (0.1 + 0.2). */
function kept(value, step) {
  return Number(roundTo(value, step).toFixed(4));
}

function turnDeg(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/** What the pilot does now as a track code, and the route or taxi point it flies to. */
export function trackCode(pilot) {
  const phase = pilot.phase;
  if (phase === 'climb') return TRACK_CODE.CLIMB;
  if (phase === 'cruise') return TRACK_CODE.CRUISE;
  const codes = pilot.plan.kind === 'arrive' ? IN_CODES : OUT_CODES;
  return codes[phase];
}

function trackIndex(pilot, code) {
  if (code === TRACK_CODE.TAXI_OUT || code === TRACK_CODE.TAXI_IN) return pilot.taxiIndex;
  return code === TRACK_CODE.CLIMB || code === TRACK_CODE.CRUISE ? pilot.wp : 0;
}

/** How long a flight of `plan` may take before it is given up (s). */
export function flightLimitS(plan, cfg = LEG_FLIGHT) {
  let m = 0;
  let before = plan.place;
  for (const point of plan.route || []) {
    m += Math.hypot(point.x - before.x, point.z - before.z);
    before = point;
  }
  return cfg.LIMIT_BASE_S + m * cfg.LIMIT_PER_M;
}

/** The marks of a flight as the track codes pass: the first take-off run, the lift-off, the final, the touchdown. */
function noteMark(marks, code, tS) {
  if (code === TRACK_CODE.TAKEOFF && marks.rollS == null) marks.rollS = tS;
  if (code === TRACK_CODE.CLIMB && marks.airS == null) marks.airS = tS;
  if (code === TRACK_CODE.FINAL && marks.finalS == null) marks.finalS = tS;
  if (code === TRACK_CODE.ROLLOUT && marks.waterS == null) marks.waterS = tS;
}

/** Puts the body where the plan begins, as the traffic puts an aircraft into the world (index.js launch). */
function placeBody(body, plan, clockS, trafficCfg) {
  const p = plan.place;
  if (p.onWater) {
    body.placeOnWater({ x: p.x, z: p.z }, p.headingDeg, clockS);
    body.setEngine(false);
    return;
  }
  const inbound = plan.kind === 'arrive';
  body.placeAirborne({ x: p.x, y: p.y, z: p.z }, p.headingDeg, p.speedMs, clockS);
  body.command({ throttle: inbound ? trafficCfg.AUTOPILOT.POWER_INBOUND : trafficCfg.AUTOPILOT.POWER_CRUISE, flaps: inbound ? 1 : 0 }, 0);
}

/**
 * A flight of `plan` (a whole ferry from the mooring: ferry-model.js; or the rest of one, cut from a moment of it:
 * leg-track-model.js flightFrom) to be flown in steps. world: { createAircraftBody,
 * heightAt } (flight-core.js, or sim.world); type: the aircraft type, whose body is flown (type-config.js typeBody:
 * its airframe, its standard mass, its fit); trafficCfg: the config of that type's pilot (type-config.js typeConfig;
 * config.js for the Beaver). -> { step(steps) -> done (flies up to that many steps of the flight model), result() }. The result, once
 * done: { ok: true, s (from the mooring to moored at the far dock), rollS, airS, finalS, waterS, track } or { ok:
 * false, reason: 'crash' | 'goaround' | 'timeout', detail, s }. A flight that goes round is not a flight a captain
 * takes: with no player in the way it means the plan does not fly.
 */
export function createLegFlight(plan, world, trafficCfg, type, cfg = LEG_FLIGHT) {
  const kind = typeBody(type);
  const body = world.createAircraftBody(Object.assign({ massKg: kind.massKg, airframe: kind.airframe }, kind.fit));
  const tp = createTrafficPilot(plan);
  const f = createFlight();
  const limitS = flightLimitS(plan, cfg);
  const marks = { rollS: null, airS: null, finalS: null, waterS: null };
  const track = [];
  const last = { tS: -Infinity, headingDeg: 0, speedMs: 0, climbMs: 0, code: -1, index: -1 };
  let clockS = cfg.CLOCK_S;
  let tS = 0;
  let lookedS = -Infinity;
  let failed = null;
  let done = false;

  placeBody(body, plan, clockS, trafficCfg);
  body.onCrash(reason => {
    failed = { reason: 'crash', detail: String(reason) };
  });

  function keep(code, index) {
    const s = body.state;
    track.push(kept(tS, cfg.TIME_STEP_S), kept(s.pos.x, cfg.PLACE_STEP_M), kept(s.pos.z, cfg.PLACE_STEP_M),
      kept(s.pos.y, cfg.PLACE_STEP_M), kept(s.heading, cfg.ANGLE_STEP_DEG), code, index);
    Object.assign(last, { tS, headingDeg: s.heading, speedMs: f.gsMs, climbMs: s.vel.y, code, index });
  }

  /** Looks at the flight now: a point of the track when something changed enough since the last one kept. */
  function look(force) {
    const code = trackCode(tp.pilot);
    const index = trackIndex(tp.pilot, code);
    const changed = code !== last.code || index !== last.index;
    if (!force && !changed && tS - lookedS < cfg.SAMPLE_S) return;
    lookedS = tS;
    noteMark(marks, code, kept(tS, cfg.TIME_STEP_S));
    const s = body.state;
    if (force || changed || tS - last.tS >= cfg.KEEP_S || turnDeg(s.heading, last.headingDeg) >= cfg.KEEP_TURN_DEG
      || Math.abs(Math.hypot(s.vel.x, s.vel.z) - last.speedMs) >= cfg.KEEP_SPEED_MS
      || Math.abs(s.vel.y - last.climbMs) >= cfg.KEEP_CLIMB_MS) keep(code, index);
  }

  function stepOnce() {
    const dt = body.state.onWater ? cfg.WATER_STEP_S : cfg.AIR_STEP_S;
    readFlight(body.state, f);
    const c = stepTrafficPilot(tp, f, null, world.heightAt, dt, trafficCfg);
    body.command(c, dt);
    body.setTrim(c.trim);
    body.setEngine(tp.targets.engine);
    body.setClock(clockS);
    body.step(dt);
    clockS += dt;
    tS += dt;
  }

  function ended() {
    const pilot = tp.pilot;
    if (failed) return true;
    if (pilot.wentAround) failed = { reason: 'goaround', detail: '' };
    else if (tS >= limitS) failed = { reason: 'timeout', detail: pilot.phase };
    return !!failed || (pilot.plan.kind === 'arrive' && pilot.phase === 'moored');
  }

  function step(steps) {
    if (done) return true;
    if (!track.length) look(true);
    for (let i = 0; i < steps && !done; i++) {
      stepOnce();
      readFlight(body.state, f);
      done = ended();
      look(done);
    }
    return done;
  }

  function result() {
    if (!done) return null;
    const s = kept(tS, cfg.TIME_STEP_S);
    if (failed) return { ok: false, reason: failed.reason, detail: failed.detail, s };
    return { ok: true, s, rollS: marks.rollS, airS: marks.airS, finalS: marks.finalS, waterS: marks.waterS, track };
  }

  return { step, result };
}

/** The flight of `plan` flown at once, to its end: createLegFlight's result. */
export function flyLeg(plan, world, trafficCfg, type, cfg = LEG_FLIGHT) {
  const flight = createLegFlight(plan, world, trafficCfg, type, cfg);
  while (!flight.step(4096)) { /* flown in runs of steps */ }
  return flight.result();
}
