// Short lake: will this aircraft, at this weight, get off this water and out over that ground?
// The take-off run comes from the aircraft feature's calibrated estimate (handed in through an
// `air` object, see createAir); this file adds what that estimate does not cover: the climb
// after lift-off, flown as a straight climb, one climbing turn and a straight climb along the
// exit, checked against the terrain. Margins make every answer the cautious one.
// Pure: works on any height function.
import { SHORTLAKE } from '../config.js';
import { DEG, headingVector, offsetPoint, wrapAngle } from '../shared/geometry.js';
import { LAND_M, isWaterLane } from '../shared/terrain-probe.js';

/**
 * The air the departure is planned in. runForMass(massKg, headwindMs) is the estimated run in
 * metres (flaps 30, full power; Infinity when it will not fly); wind { x, z } is the air's
 * velocity (m/s). A headwind is not counted on; a tailwind is planned stronger than it is.
 * Returns { headwindMs(heading), runM(massKg, heading), groundFactor(heading) }.
 */
export function createAir(runForMass, wind = { x: 0, z: 0 }, cfg = SHORTLAKE) {
  function headwindMs(heading) {
    const dir = headingVector(heading);
    const headwind = -(wind.x * dir.x + wind.z * dir.z);
    return headwind < 0 ? headwind * cfg.TAILWIND_GUST_FACTOR : 0;
  }
  return {
    headwindMs,
    runM: (massKg, heading) => runForMass(massKg, headwindMs(heading)),
    groundFactor: heading => cfg.CLIMB_AIRSPEED_MS / (cfg.CLIMB_AIRSPEED_MS - headwindMs(heading)),
  };
}

/**
 * Height gained per metre flown in the climb after lift-off, flaps 30, full power, still air
 * (0 when too heavy to climb). A small model fitted to climbs measured in the flight physics
 * (see SHORTLAKE in config.js): gradient = numerator / mass - offset.
 */
export function climbGradient(massKg, cfg = SHORTLAKE) {
  return Math.max(0, cfg.CLIMB_GRADIENT_NUMERATOR_KG / massKg - cfg.CLIMB_GRADIENT_OFFSET);
}

/** The run to plan with along `heading`: the estimate plus its margin (m). */
export function cautiousRunM(air, massKg, heading, cfg = SHORTLAKE) {
  return air.runM(massKg, heading) * cfg.RUN_MARGIN;
}

/** The climb gradient over the ground to plan with on these headings: the model's less its margin, flattened by any tailwind. */
export function cautiousGradient(air, massKg, headings, cfg = SHORTLAKE) {
  const worstFactor = Math.min(...headings.map(heading => air.groundFactor(heading)));
  return climbGradient(massKg, cfg) * cfg.CLIMB_MARGIN * worstFactor;
}

/**
 * The climb-out path for a run from `start` { x, z } along runHeading, leaving along
 * exitHeading (radians), at massKg. Distances along the path from the start of the run:
 *   0 .. climbFromM         on the water, then the transition: no height yet
 *   climbFromM .. turnFromM straight climb to the height at which a turn is safe
 *   turnFromM .. turnToM    a climbing turn of TURN_RADIUS_M (gentler climb)
 *   turnToM ..              straight climb along exitHeading
 * Returns null when the aircraft cannot climb at this weight or will not lift off.
 */
export function planClimbOut(start, runHeading, exitHeading, massKg, air, cfg = SHORTLAKE) {
  const runM = cautiousRunM(air, massKg, runHeading, cfg);
  const gradient = cautiousGradient(air, massKg, [runHeading, exitHeading], cfg);
  if (gradient <= 0 || !Number.isFinite(runM)) return null;
  const climbFromM = runM + cfg.TRANSITION_M;
  const turn = wrapAngle(exitHeading - runHeading);
  const turnFromM = climbFromM + cfg.TURN_MIN_HEIGHT_M / gradient;
  const turnToM = turnFromM + Math.abs(turn) * cfg.TURN_RADIUS_M;
  return {
    start: { x: start.x, z: start.z },
    runHeading,
    exitHeading: runHeading + turn,
    turn,
    massKg,
    runM,
    climbFromM,
    turnFromM,
    turnToM,
    gradient,
    turnGradient: gradient * cfg.TURN_CLIMB_FACTOR,
    radiusM: cfg.TURN_RADIUS_M,
  };
}

/** Where the path is after `distanceM`: { x, z }. */
export function pathPoint(path, distanceM) {
  if (distanceM <= path.turnFromM) return offsetPoint(path.start, path.runHeading, distanceM);
  const turnStart = offsetPoint(path.start, path.runHeading, path.turnFromM);
  if (path.turn === 0) return offsetPoint(turnStart, path.runHeading, distanceM - path.turnFromM);
  const side = Math.sign(path.turn);
  const centre = offsetPoint(turnStart, path.runHeading + (side * Math.PI) / 2, path.radiusM);
  const arcM = Math.min(distanceM, path.turnToM) - path.turnFromM;
  const heading = path.runHeading + side * (arcM / path.radiusM);
  const onArc = offsetPoint(centre, heading - (side * Math.PI) / 2, path.radiusM);
  if (distanceM <= path.turnToM) return onArc;
  return offsetPoint(onArc, path.exitHeading, distanceM - path.turnToM);
}

/** The heading being flown after `distanceM` (radians). */
export function pathHeading(path, distanceM) {
  if (distanceM <= path.turnFromM) return path.runHeading;
  if (distanceM >= path.turnToM) return path.exitHeading;
  return path.runHeading + Math.sign(path.turn) * ((distanceM - path.turnFromM) / path.radiusM);
}

/** Height above the water that the aircraft is sure to have after `distanceM` (m). */
export function pathHeightM(path, distanceM) {
  if (distanceM <= path.climbFromM) return 0;
  const straightBefore = Math.min(distanceM, path.turnFromM) - path.climbFromM;
  const inTurn = Math.max(0, Math.min(distanceM, path.turnToM) - path.turnFromM);
  const straightAfter = Math.max(0, distanceM - path.turnToM);
  return (straightBefore + straightAfter) * path.gradient + inTurn * path.turnGradient;
}

function highestGroundAcross(heightAt, point, heading, halfWidthM) {
  const dir = headingVector(heading);
  const centre = heightAt(point.x, point.z);
  const left = heightAt(point.x - dir.z * halfWidthM, point.z + dir.x * halfWidthM);
  const right = heightAt(point.x + dir.z * halfWidthM, point.z - dir.x * halfWidthM);
  return Math.max(centre, left, right);
}

/**
 * Smallest gap (m) between the path and the ground under it, from the end of the run out to
 * DEPARTURE_CHECK_M. Water is no obstacle. Stops early (returning the gap found) as soon as it
 * drops below `enoughM`. Infinity when nothing is in the way.
 */
export function pathClearanceM(heightAt, path, enoughM, cfg = SHORTLAKE) {
  let smallest = Infinity;
  for (let d = path.runM; d <= cfg.DEPARTURE_CHECK_M; d += cfg.DEPARTURE_STEP_M) {
    const ground = highestGroundAcross(heightAt, pathPoint(path, d), pathHeading(path, d), cfg.DEPARTURE_HALF_WIDTH_M);
    if (ground <= LAND_M) continue;
    const gap = pathHeightM(path, d) - ground;
    if (gap < smallest) smallest = gap;
    if (smallest < enoughM) return smallest;
  }
  return smallest;
}

/**
 * Checks one departure: a run from `start` along runHeading at massKg, then the climb-out
 * leaving along exitHeading, in `air` (createAir). Returns { ok, path, clearanceM }: ok when
 * there is deep water for the whole cautious run and the climb-out clears the ground by the margin.
 */
export function checkDeparture(heightAt, start, runHeading, exitHeading, massKg, air, cfg = SHORTLAKE) {
  const path = planClimbOut(start, runHeading, exitHeading, massKg, air, cfg);
  if (!path) return { ok: false, path: null, clearanceM: -Infinity };
  const hasWater = isWaterLane(heightAt, start.x, start.z, runHeading, path.runM, cfg.LANE_HALF_WIDTH_M, cfg.LANE_STEP_M);
  if (!hasWater) return { ok: false, path, clearanceM: -Infinity };
  const clearanceM = pathClearanceM(heightAt, path, cfg.DEPARTURE_CLEARANCE_M, cfg);
  return { ok: clearanceM >= cfg.DEPARTURE_CLEARANCE_M, path, clearanceM };
}

/** The exit headings worth trying for a run: straight ahead first, then wider turns to either side. */
export function exitHeadings(runHeading, cfg = SHORTLAKE) {
  const headings = [runHeading];
  for (let turnDeg = cfg.EXIT_TURN_STEP_DEG; turnDeg <= cfg.EXIT_TURN_MAX_DEG; turnDeg += cfg.EXIT_TURN_STEP_DEG) {
    headings.push(runHeading + turnDeg * DEG);
    headings.push(runHeading - turnDeg * DEG);
  }
  return headings;
}

/**
 * The heaviest cargo (whole crates, more than `beatKg`, at most CARGO_MAX_KG) that the run
 * from `start` along runHeading is sure to lift out by some exit, with that exit:
 * { cargoKg, exitHeading } or null when it cannot beat `beatKg`. baseMassKg is the aircraft
 * without cargo. Pass beatKg = -CRATE_KG to accept an empty hold.
 */
export function bestExit(heightAt, start, runHeading, baseMassKg, beatKg, air, cfg = SHORTLAKE) {
  let best = null;
  let cargoKg = beatKg + cfg.CRATE_KG;
  for (const exitHeading of exitHeadings(runHeading, cfg)) {
    while (cargoKg <= cfg.CARGO_MAX_KG && checkDeparture(heightAt, start, runHeading, exitHeading, baseMassKg + cargoKg, air, cfg).ok) {
      best = { cargoKg, exitHeading };
      cargoKg += cfg.CRATE_KG;
    }
  }
  return best;
}
