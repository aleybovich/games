// Dead stick: can a glider with this aircraft's performance reach that water? Used to set up
// a fair engine failure (landable water within reach of a competent pilot, over real terrain)
// and to score the landing and the water the pilot chose. Pure: works on any height function.
import { DEADSTICK } from '../config.js';
import { DEG, TWO_PI, clamp, distance2d, headingBetween, lerp, offsetPoint, randomPointInRing, wrapAngle } from '../shared/geometry.js';
import { distanceToLand, findLandingWater, isDeepWater, maxGroundBetween } from '../shared/terrain-probe.js';

const FULL_SCORE = 100;
const EITHER_SIDE_CHANCE = 0.5;

/** Height lost in a gliding turn through `turn` radians (m). */
export function turnLossM(turn, cfg = DEADSTICK) {
  return Math.abs(turn) * cfg.TURN_LOSS_M_PER_RAD;
}

/** How far the aircraft glides from `heightM` in still air at the planning glide ratio (m). */
export function fairGlideRangeM(heightM, cfg = DEADSTICK) {
  return Math.max(0, heightM) * cfg.FAIR_GLIDE_RATIO;
}

/**
 * The glide-range check. From `start` { x, y, z, heading } (y = height above the sea, m;
 * heading in radians) the aircraft turns toward `target` { x, z } and glides straight at
 * the fair glide ratio. Returns
 *   { ok, distanceM, turn, arrivalHeightM, minClearanceM }
 * ok: it arrives with the reserve height and never comes closer to the ground than the
 * clearance on the way (the last stretch, below the reserve, is over the water itself).
 */
export function checkGlide(heightAt, start, target, cfg = DEADSTICK) {
  const distanceM = distance2d(start, target);
  const turn = wrapAngle(headingBetween(start, target) - start.heading);
  const startHeight = start.y - turnLossM(turn, cfg);
  const arrivalHeightM = startHeight - distanceM / cfg.FAIR_GLIDE_RATIO;
  const minClearanceM = minClearanceOnGlide(heightAt, start, target, startHeight, arrivalHeightM, cfg);
  const ok = arrivalHeightM >= cfg.ARRIVAL_RESERVE_M && minClearanceM >= cfg.TERRAIN_CLEARANCE_M;
  return { ok, distanceM, turn, arrivalHeightM, minClearanceM };
}

function minClearanceOnGlide(heightAt, start, target, startHeight, arrivalHeight, cfg) {
  const distanceM = distance2d(start, target);
  const steps = Math.max(1, Math.ceil(distanceM / cfg.GLIDE_STEP_M));
  let lowest = Infinity;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ground = Math.max(0, heightAt(lerp(start.x, target.x, t), lerp(start.z, target.z, t)));
    const clearance = lerp(startHeight, arrivalHeight, t) - ground;
    if (clearance < lowest) lowest = clearance;
  }
  return lowest;
}

function safeWaterSpec(cfg) {
  return {
    searchM: cfg.SAFE_RADIUS_M,
    clearRadiusM: cfg.SAFE_RADIUS_M,
    laneM: cfg.SAFE_LANE_M,
    laneHalfWidthM: cfg.SAFE_LANE_HALF_WIDTH_M,
    laneStepM: cfg.SAFE_LANE_STEP_M,
    headings: cfg.SAFE_HEADINGS,
  };
}

/** Cruise height for a start over ground of the given height (m above the sea). */
export function cruiseHeightM(groundM, rand, cfg = DEADSTICK) {
  const wanted = lerp(cfg.CRUISE_MIN_M, cfg.CRUISE_MAX_M, rand());
  return Math.max(wanted, groundM + cfg.GROUND_MARGIN_M);
}

/** A first heading that is well off the direct course to the water, to either side. */
export function offCourseHeading(course, rand, cfg = DEADSTICK) {
  const off = lerp(cfg.OFF_COURSE_MIN_DEG, cfg.OFF_COURSE_MAX_DEG, rand()) * DEG;
  return rand() < EITHER_SIDE_CHANCE ? course + off : course - off;
}

/**
 * One attempt at a set-up from a start point; null when it is not fair or not interesting.
 * Returns { start, failure, safe, delayS, check }:
 *   start    { x, y, z, heading }  where the flight begins (cruise)
 *   failure  { x, y, z, heading }  where the engine quits after delayS at cruise speed
 *   safe     { x, z, heading, radiusM }  the marked water and the heading of its lane
 *   check    the result of checkGlide(failure -> safe)
 */
export function trySetup(heightAt, startPoint, rand, cfg = DEADSTICK) {
  const ground = heightAt(startPoint.x, startPoint.z);
  if (ground < cfg.START_GROUND_MIN_M) return null;
  const y = cruiseHeightM(ground, rand, cfg);
  const waterProbe = randomPointInRing(startPoint, cfg.WATER_MIN_M, cfg.WATER_MAX_M, rand);
  const water = findLandingWater(heightAt, waterProbe, safeWaterSpec(cfg));
  if (!water) return null;
  const heading = offCourseHeading(headingBetween(startPoint, water), rand, cfg);
  const delayS = lerp(cfg.DELAY_MIN_S, cfg.DELAY_MAX_S, rand());
  const start = { x: startPoint.x, y, z: startPoint.z, heading };
  const ahead = offsetPoint(start, heading, delayS * cfg.CRUISE_SPEED_MS);
  const failure = { x: ahead.x, y, z: ahead.z, heading };
  if (maxGroundBetween(heightAt, start, failure, cfg.GLIDE_STEP_M) > y - cfg.GROUND_MARGIN_M / 2) return null;
  const check = checkGlide(heightAt, failure, water, cfg);
  if (!check.ok) return null;
  if (check.arrivalHeightM - cfg.ARRIVAL_RESERVE_M > cfg.ARRIVAL_SPARE_MAX_M) return null;
  const safe = { x: water.x, z: water.z, heading: water.heading, radiusM: cfg.SAFE_RADIUS_M };
  return { start, failure, safe, delayS, check };
}

/** A fair engine-failure set-up somewhere around `home`, or null when the probes run out. */
export function planDeadStick(heightAt, home, rand, cfg = DEADSTICK) {
  for (let attempt = 0; attempt < cfg.PROBES; attempt++) {
    const startPoint = randomPointInRing(home, cfg.START_MIN_M, cfg.START_MAX_M, rand);
    const setup = trySetup(heightAt, startPoint, rand, cfg);
    if (setup) return setup;
  }
  return null;
}

/**
 * Room around a point on the water: the distance to the nearest land over ROOM_SPOKES
 * directions, up to ROOM_FULL_M (m). 0 when the point itself is not deep water.
 */
export function waterRoomM(heightAt, x, z, cfg = DEADSTICK) {
  if (!isDeepWater(heightAt, x, z)) return 0;
  let room = cfg.ROOM_FULL_M;
  for (let k = 0; k < cfg.ROOM_SPOKES; k++) {
    const heading = (k / cfg.ROOM_SPOKES) * TWO_PI;
    room = Math.min(room, distanceToLand(heightAt, x, z, heading, cfg.ROOM_STEP_M, room));
  }
  return room;
}

/** Points for the water: all of them with ROOM_FULL_M of open water all round, none in a squeeze. */
export function waterPoints(roomM, cfg = DEADSTICK) {
  const share = (roomM - cfg.ROOM_NONE_M) / (cfg.ROOM_FULL_M - cfg.ROOM_NONE_M);
  return cfg.WATER_POINTS * clamp(share, 0, 1);
}

/** Points for the landing itself, from its 0..100 score. */
export function landingPoints(landingScore, cfg = DEADSTICK) {
  return cfg.LANDING_POINTS * clamp(landingScore, 0, FULL_SCORE) / FULL_SCORE;
}

/** The score out of 100 for a dead-stick landing: { score, landing, water } (points, rounded). */
export function deadStickScore(landingScore, roomM, cfg = DEADSTICK) {
  const landing = Math.round(landingPoints(landingScore, cfg));
  const water = Math.round(waterPoints(roomM, cfg));
  return { score: landing + water, landing, water };
}

const FALLBACK_START_M = 2000;

/**
 * A set-up for terrain where the search found nothing fair: cruise over the water south of
 * home at the top of the band, gliding back to home, which is always open water.
 */
export function fallbackSetup(home, cfg = DEADSTICK) {
  const start = { x: home.x, y: cfg.CRUISE_MAX_M, z: home.z + FALLBACK_START_M, heading: Math.PI / 2 };
  const failure = { x: start.x + cfg.DELAY_MIN_S * cfg.CRUISE_SPEED_MS, y: start.y, z: start.z, heading: start.heading };
  const safe = { x: home.x, z: home.z, heading: 0, radiusM: cfg.SAFE_RADIUS_M };
  return { start, failure, safe, delayS: cfg.DELAY_MIN_S, check: null };
}
