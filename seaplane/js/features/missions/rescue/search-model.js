// Somebody adrift: a boat on open water with room for an aircraft to land beside it and a straight taxi to it.
// Pure: works on any height function.
import { RESCUE } from '../config.js';
import { distance2d, headingBetween } from '../shared/geometry.js';
import { findLandingWater, isClearWater, isWaterLane } from '../shared/terrain-probe.js';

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

/** A boat adrift on open water at the probe point, with room to land beside it; or null. */
export function probeBoat(heightAt, probe, cfg = RESCUE) {
  if (!isClearWater(heightAt, probe.x, probe.z, cfg.BOAT_CLEAR_RADIUS_M, cfg.CAMP_SPOKES)) return null;
  const landing = findLandingFor(heightAt, probe, cfg);
  if (!landing) return null;
  return { x: probe.x, z: probe.z, landing };
}
