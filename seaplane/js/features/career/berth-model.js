// Is the aircraft at a cabin's berth, and has it just arrived there? Pure.
// Arriving means: afloat near the berth point, slow, for a moment (config.js). The same test
// will open a dock's job board in W2, so it lives on its own rather than inside discovery.
import { BERTH_DWELL_S, BERTH_MAX_SPEED_MPS, BERTH_RADIUS_M } from './config.js';

/** Distance in metres from the aircraft ({ x, z }) to the cabin's berth. */
export function distanceToBerth(aircraft, cabin) {
  return Math.hypot(aircraft.x - cabin.berthX, aircraft.z - cabin.berthZ);
}

/**
 * aircraft: { x, z, onWater, crashed, speedMps } (speed over the ground). True while it sits at the
 * berth of `cabin` (a cabin record, or null): afloat, in one piece, near the berth and slow.
 */
export function isAtBerth(aircraft, cabin) {
  if (!cabin || !aircraft.onWater || aircraft.crashed) return false;
  if (aircraft.speedMps > BERTH_MAX_SPEED_MPS) return false;
  return distanceToBerth(aircraft, cabin) <= BERTH_RADIUS_M;
}

/** Follows one visit at a time: which cabin, how long the aircraft has been at its berth. */
export function createBerthWatch() {
  return { cabinId: null, heldS: 0, arrived: false };
}

/** Forget the visit (the aircraft was put somewhere else, or a task started). */
export function resetBerthWatch(watch) {
  watch.cabinId = null;
  watch.heldS = 0;
  watch.arrived = false;
}

/**
 * Advances the watch by dt seconds. Returns the cabin on the frame the aircraft has been at its
 * berth for BERTH_DWELL_S (once per visit: leaving the berth ends the visit), otherwise null.
 */
export function updateBerthWatch(watch, dt, aircraft, cabin) {
  if (!isAtBerth(aircraft, cabin)) {
    resetBerthWatch(watch);
    return null;
  }
  if (watch.cabinId !== cabin.id) {
    resetBerthWatch(watch);
    watch.cabinId = cabin.id;
  }
  if (watch.arrived) return null;
  watch.heldS += dt;
  if (watch.heldS < BERTH_DWELL_S) return null;
  watch.arrived = true;
  return cabin;
}

/** The id of the cabin the aircraft has arrived at and still sits at, or null. */
export function berthedCabinId(watch) {
  return watch.arrived ? watch.cabinId : null;
}
