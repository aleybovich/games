// Search and rescue: where the stranded party is. Builds a search area (a compass sector
// and a distance band from a reference point), puts the party inside it, either camped on
// a shore or adrift in a boat, always next to water an aircraft can land on, and decides
// when the pilot can make them out. Pure: works on any height function.
import { RESCUE } from '../config.js';
import { DEG, TWO_PI, clamp, distance2d, headingBetween, headingVector, offsetPoint, pick, randomPointInRing } from '../shared/geometry.js';
import {
  climbToSummit, distanceToLand, distanceToWater, findLandingWater, hasLineOfSight, isClearWater, isDeepWater, isWaterLane,
} from '../shared/terrain-probe.js';
import { SECTOR_NAMES, isInSector, sectorHeading, sectorOf } from '../shared/compass.js';
import { isStoppedNear } from '../shared/stop-model.js';
import { bandAround } from './tip-model.js';

const KM = 1000;
const SECTOR_COUNT = SECTOR_NAMES.length;
const FULL_SCORE = 100;

/** The area a tip describes: a sector of a ring around `reference`. */
export function createSearchArea(reference, sector, bandKm, cfg = RESCUE) {
  return {
    reference: { x: reference.x, z: reference.z },
    sector,
    bandKm: [bandKm[0], bandKm[1]],
    minM: bandKm[0] * KM,
    maxM: bandKm[1] * KM,
    widthDeg: cfg.SECTOR_WIDTH_DEG,
  };
}

export function isInSearchArea(area, point) {
  const d = distance2d(area.reference, point);
  if (d < area.minM || d > area.maxM) return false;
  return isInSector(headingBetween(area.reference, point), area.sector, area.widthDeg);
}

/** A random point inside the area (uniform in bearing and distance). */
export function randomPointInArea(area, rand) {
  const halfWidth = (area.widthDeg / 2) * DEG;
  const heading = sectorHeading(area.sector) + (rand() * 2 - 1) * halfWidth;
  const d = area.minM + rand() * (area.maxM - area.minM);
  return offsetPoint(area.reference, heading, d);
}

function landingSpec(cfg) {
  return {
    searchM: cfg.LANDING_SEARCH_M,
    clearRadiusM: cfg.LANDING_CLEAR_RADIUS_M,
    laneM: cfg.LANDING_LANE_M,
    laneHalfWidthM: cfg.LANDING_LANE_HALF_WIDTH_M,
    laneStepM: cfg.LANDING_LANE_STEP_M,
    headings: cfg.LANDING_HEADINGS,
  };
}

/** Landable water near a pickup point that can be taxied from in a straight line; or null. */
export function findLandingFor(heightAt, pickup, cfg = RESCUE) {
  const landing = findLandingWater(heightAt, pickup, landingSpec(cfg));
  if (!landing) return null;
  const taxiHeading = headingBetween(landing, pickup);
  const taxiM = distance2d(landing, pickup);
  if (!isWaterLane(heightAt, landing.x, landing.z, taxiHeading, taxiM, cfg.TAXI_LANE_HALF_WIDTH_M, cfg.TAXI_LANE_STEP_M)) return null;
  return landing;
}

/**
 * A camp on the shore nearest to a water probe point: low ground just behind the beach,
 * with a pickup point in deep water in front of it and landable water close by; or null.
 */
export function probeCamp(heightAt, probe, firstHeading, cfg = RESCUE) {
  if (!isDeepWater(heightAt, probe.x, probe.z)) return null;
  for (let k = 0; k < cfg.CAMP_SPOKES; k++) {
    const heading = firstHeading + (k / cfg.CAMP_SPOKES) * TWO_PI;
    const camp = campAlong(heightAt, probe, heading, cfg);
    if (camp) return camp;
  }
  return null;
}

function campAlong(heightAt, probe, heading, cfg) {
  const shore = distanceToLand(heightAt, probe.x, probe.z, heading, cfg.CAMP_PROBE_STEP_M, cfg.CAMP_WATER_MAX_M * 2);
  if (shore === Infinity) return null;
  const site = firstCampGround(heightAt, probe, heading, shore, cfg);
  if (!site) return null;
  const seaward = heading + Math.PI;
  const toWater = distanceToWater(heightAt, site.x, site.z, seaward, cfg.CAMP_PROBE_STEP_M, cfg.CAMP_WATER_MAX_M);
  if (toWater === Infinity) return null;
  const pickup = offsetPoint(site, seaward, toWater + cfg.PICKUP_PAST_SHORE_M);
  if (!isDeepWater(heightAt, pickup.x, pickup.z)) return null;
  const landing = findLandingFor(heightAt, pickup, cfg);
  if (!landing) return null;
  return { kind: 'shore', x: site.x, z: site.z, y: site.y, pickup, landing, seaward };
}

/** Walks inland from the shore until the ground is high enough to camp on (and not too high). */
function firstCampGround(heightAt, probe, heading, shore, cfg) {
  const dir = headingVector(heading);
  for (let inland = 0; inland <= cfg.CAMP_WATER_MAX_M / 2; inland += cfg.CAMP_PROBE_STEP_M) {
    const x = probe.x + dir.x * (shore + inland);
    const z = probe.z + dir.z * (shore + inland);
    const y = heightAt(x, z);
    if (y > cfg.CAMP_MAX_HEIGHT_M) return null;
    if (y >= cfg.CAMP_MIN_HEIGHT_M) return { x, z, y };
  }
  return null;
}

/** A boat adrift on open water at the probe point, with room to land beside it; or null. */
export function probeBoat(heightAt, probe, cfg = RESCUE) {
  if (!isClearWater(heightAt, probe.x, probe.z, cfg.BOAT_CLEAR_RADIUS_M, cfg.CAMP_SPOKES)) return null;
  const landing = findLandingFor(heightAt, probe, cfg);
  if (!landing) return null;
  const pickup = { x: probe.x, z: probe.z };
  return { kind: 'boat', x: probe.x, z: probe.z, y: 0, pickup, landing, seaward: 0 };
}

/**
 * Where a drifting boat is after `timeS`: it drifts along `drift` (radians) at BOAT_DRIFT_MS,
 * for at most BOAT_DRIFT_MAX_M, so it stays inside the clear water it was put in. Writes `out`.
 */
export function boatPosition(target, drift, timeS, out, cfg = RESCUE) {
  const along = Math.min(cfg.BOAT_DRIFT_MAX_M, Math.max(0, timeS) * cfg.BOAT_DRIFT_MS);
  out.x = target.x + Math.sin(drift) * along;
  out.z = target.z - Math.cos(drift) * along;
  return out;
}

/** Looks for a target of `kind` inside the area; or null when the probes run out. */
export function findTargetInArea(heightAt, area, kind, rand, cfg = RESCUE) {
  for (let attempt = 0; attempt < cfg.PROBES; attempt++) {
    const probe = randomPointInArea(area, rand);
    const target = kind === 'boat' ? probeBoat(heightAt, probe, cfg) : probeCamp(heightAt, probe, rand() * TWO_PI, cfg);
    if (!target || !isInSearchArea(area, target)) continue;
    if (distance2d(area.reference, target) < cfg.MIN_HOME_DISTANCE_M) continue;
    return target;
  }
  return null;
}

/**
 * A summit near the target that a tip can be given from; or null. The landmark is
 * { x, z, y } and the target lies LANDMARK_MIN..MAX_DISTANCE_M from it.
 */
export function findLandmark(heightAt, target, rand, cfg = RESCUE) {
  for (let attempt = 0; attempt < cfg.LANDMARK_PROBES; attempt++) {
    const probe = randomPointInRing(target, cfg.LANDMARK_MIN_DISTANCE_M, cfg.LANDMARK_MAX_DISTANCE_M, rand);
    const top = climbToSummit(heightAt, probe.x, probe.z, cfg.SUMMIT_STEP_M, cfg.SUMMIT_STEPS);
    if (top.y < cfg.LANDMARK_MIN_HEIGHT_M) continue;
    const d = distance2d(top, target);
    if (d < cfg.LANDMARK_MIN_DISTANCE_M || d > cfg.LANDMARK_MAX_DISTANCE_M) continue;
    return top;
  }
  return null;
}

/** The search area that a tip given from `landmark` describes: the sector the target is in, and a 2 km band. */
export function areaFromLandmark(landmark, target, cfg = RESCUE) {
  const sector = sectorOf(headingBetween(landmark, target));
  const bandKm = bandAround(distance2d(landmark, target), cfg.LANDMARK_BAND_KM);
  const area = createSearchArea(landmark, sector, bandKm, cfg);
  return isInSearchArea(area, target) ? area : null;
}

/**
 * Everything one search needs: { target, area, landmark } where target is
 * { kind, x, z, y, pickup, landing, seaward }, area is what the tip describes (the target is
 * always inside it) and landmark is { x, z, y } when the tip is given from one, else null.
 * Returns null when the terrain around `home` offers nothing (the caller falls back).
 */
export function planRescue(heightAt, home, rand, cfg = RESCUE) {
  const kind = rand() < cfg.SHORE_CHANCE ? 'shore' : 'boat';
  const firstSector = Math.floor(rand() * SECTOR_COUNT);
  for (let turn = 0; turn < SECTOR_COUNT; turn++) {
    const sector = (firstSector + turn) % SECTOR_COUNT;
    const bandKm = pick(cfg.BANDS_KM, rand);
    const area = createSearchArea(home, sector, bandKm, cfg);
    const target = findTargetInArea(heightAt, area, kind, rand, cfg);
    if (target) return withLandmark(heightAt, target, area, rand, cfg);
  }
  return null;
}

function withLandmark(heightAt, target, homeArea, rand, cfg) {
  const wantsLandmark = rand() < cfg.LANDMARK_CHANCE;
  const landmark = wantsLandmark ? findLandmark(heightAt, target, rand, cfg) : null;
  const landmarkArea = landmark ? areaFromLandmark(landmark, target, cfg) : null;
  if (!landmarkArea) return { target, area: homeArea, landmark: null };
  return { target, area: landmarkArea, landmark };
}

/**
 * Can the pilot make the target out from `eye` { x, y, z }? Close enough, and nothing
 * between the eye and the top of the signal. `signal` is { x, y, z }.
 */
export function canSpot(heightAt, eye, signal, rangeM, cfg = RESCUE) {
  if (distance2d(eye, signal) > rangeM) return false;
  return hasLineOfSight(heightAt, eye, signal, cfg.LOS_STEP_M);
}

/** Has the aircraft come to a stop on the water alongside the pickup? plane: { onWater, groundSpeed, pos }. */
export function isAtPickup(plane, pickup, cfg = RESCUE) {
  return isStoppedNear(plane, pickup, cfg.PICKUP_RADIUS_M);
}

/** Time score 0..1: 1 up to the par time, falling to 0 at the slow time. */
export function timeScore(seconds, cfg = RESCUE) {
  if (seconds <= cfg.PAR_TIME_S) return 1;
  if (seconds >= cfg.SLOW_TIME_S) return 0;
  return 1 - (seconds - cfg.PAR_TIME_S) / (cfg.SLOW_TIME_S - cfg.PAR_TIME_S);
}

/**
 * One landing score 0..100 for the two landings of a rescue (beside the party, then at the pier): the mean of those
 * that were made, 0 with none. Each is a landing { score } or null.
 */
export function landingsScore(pickupLanding, pierLanding) {
  const made = [pickupLanding, pierLanding].filter(Boolean);
  if (!made.length) return 0;
  return made.reduce((sum, landing) => sum + landing.score, 0) / made.length;
}

/** The score out of 100: { score, time, landing } (points, rounded). landingScore is 0..100. */
export function rescueScore(seconds, landingScore, cfg = RESCUE) {
  const time = Math.round(cfg.TIME_POINTS * timeScore(seconds, cfg));
  const landing = Math.round(cfg.LANDING_POINTS * clamp(landingScore, 0, FULL_SCORE) / FULL_SCORE);
  return { score: time + landing, time, landing };
}
