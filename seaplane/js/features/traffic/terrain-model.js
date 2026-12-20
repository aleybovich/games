// Keeping clear of the ground (docs/ARCHITECTURE.md 4.26). Pure: the terrain comes in as heightAt(x, z) (m, the sea
// bed negative). The height to hold is the highest ground ahead plus a clearance; when the ground ahead rises faster
// than the aircraft can climb along the way it wants to go, it turns toward the nearest way out.

import { headingVector } from './geo-model.js';

const _dir = { x: 0, z: 0 };

/** The highest ground (m, the water counts as 0) along trackDeg at the times cfg.LOOK_S at speedMs, and SPREAD_DEG either
 *  side; no farther than aheadMaxM when given. */
export function groundAheadM(heightAt, x, z, trackDeg, speedMs, cfg, aheadMaxM) {
  let highest = 0;
  for (let side = -1; side <= 1; side++) {
    headingVector(trackDeg + side * cfg.SPREAD_DEG, _dir);
    for (let i = 0; i < cfg.LOOK_S.length; i++) {
      const d = cfg.LOOK_S[i] * speedMs;
      if (d > aheadMaxM) break;
      const h = heightAt(x + _dir.x * d, z + _dir.z * d);
      if (h > highest) highest = h;
    }
  }
  return highest;
}

/** The height (m above the water) to hold at least: the highest ground ahead (no farther than aheadMaxM when given)
 *  plus the clearance. */
export function terrainFloorM(heightAt, x, z, trackDeg, speedMs, cfg, aheadMaxM) {
  return groundAheadM(heightAt, x, z, trackDeg, speedMs, cfg, aheadMaxM) + cfg.CLEARANCE_M;
}

/**
 * Is the way along headingDeg blocked: does the ground within lookM (and SPREAD_DEG either side) rise above what a
 * climb at CLIMB_GRADIENT from heightM reaches, less half the clearance?
 */
export function wayBlocked(heightAt, x, z, headingDeg, heightM, lookM, cfg) {
  for (let side = -1; side <= 1; side++) {
    headingVector(headingDeg + side * cfg.SPREAD_DEG, _dir);
    for (let d = cfg.ESCAPE_STEP_M; d <= lookM; d += cfg.ESCAPE_STEP_M) {
      const reach = heightM + d * cfg.CLIMB_GRADIENT - cfg.CLEARANCE_M * 0.5;
      if (heightAt(x + _dir.x * d, z + _dir.z * d) > reach) return true;
    }
  }
  return false;
}

/**
 * null when the way along the wanted heading is open (within wantedLookM, ESCAPE_LOOK_M when not given: a heading
 * held for a short while, such as a turn away from the player, is looked along less far) and the way straight on is
 * not blocked close ahead; otherwise the heading to fly instead: the one taken before (`before`, or null) while it is
 * still open, so the aircraft does not swing between two ways out, else the smallest open turn (ESCAPE_TURNS_DEG
 * either side, the side with the lower ground first) from the wanted heading, or from the track when the ground is
 * close ahead, else the reverse course.
 */
export function escapeHeadingDeg(heightAt, x, z, wantedDeg, trackDeg, heightM, cfg, before, wantedLookM) {
  const look = cfg.ESCAPE_LOOK_M;
  const close = wayBlocked(heightAt, x, z, trackDeg, heightM, cfg.CLOSE_LOOK_M, cfg);
  if (!close && !wayBlocked(heightAt, x, z, wantedDeg, heightM, wantedLookM || look, cfg)) return null;
  if (before != null && !wayBlocked(heightAt, x, z, before, heightM, look, cfg)) return before;
  const from = close ? trackDeg : wantedDeg;
  for (let i = 0; i < cfg.ESCAPE_TURNS_DEG.length; i++) {
    const turn = cfg.ESCAPE_TURNS_DEG[i];
    const right = (from + turn) % 360;
    const left = (from - turn + 360) % 360;
    const rightOpen = !wayBlocked(heightAt, x, z, right, heightM, look, cfg);
    const leftOpen = !wayBlocked(heightAt, x, z, left, heightM, look, cfg);
    if (rightOpen && leftOpen) return lowerSide(heightAt, x, z, right, left, cfg);
    if (rightOpen) return right;
    if (leftOpen) return left;
  }
  return (from + 180) % 360;
}

function lowerSide(heightAt, x, z, right, left, cfg) {
  const r = groundAheadM(heightAt, x, z, right, cfg.ESCAPE_LOOK_M / cfg.LOOK_S[cfg.LOOK_S.length - 1], cfg);
  const l = groundAheadM(heightAt, x, z, left, cfg.ESCAPE_LOOK_M / cfg.LOOK_S[cfg.LOOK_S.length - 1], cfg);
  return l < r ? left : right;
}

/**
 * The way out for the pilot of a ferry on a leg of its planned way (ferry-model.js, checked against this rule by its
 * planner): null while the way along the wanted heading is open as far as the leg's end (legM) or LEG_LOOK_M, the
 * nearer, whatever lies beyond it or across the track in a turn; otherwise as escapeHeadingDeg.
 */
export function legEscapeDeg(heightAt, x, z, wantedDeg, trackDeg, heightM, cfg, before, legM) {
  if (!wayBlocked(heightAt, x, z, wantedDeg, heightM, Math.min(legM, cfg.LEG_LOOK_M), cfg)) return null;
  return escapeHeadingDeg(heightAt, x, z, wantedDeg, trackDeg, heightM, cfg, before);
}
