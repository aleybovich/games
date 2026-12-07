// Scenic flight: finds things worth showing a passenger (a peak, a narrow fjord, an
// island, a cliff over the water) from the terrain alone, and orders them into a tour.
// Pure: works on any height function.
import { SCENIC } from '../config.js';
import { TWO_PI, distance2d, headingBetween, headingVector, offsetPoint, randomPointInRing } from '../shared/geometry.js';
import { climbToSummit, distanceToLand, distanceToWater, isDeepWater } from '../shared/terrain-probe.js';
import { uniquePlaceName } from '../shared/names.js';

export const SIGHT_KINDS = ['peak', 'fjord', 'island', 'cliff'];

const COMPASS_SPOKES = 8;

/** A summit in the wanted height band, reached by walking uphill from a probe point; or null. */
export function probePeak(heightAt, probe, cfg = SCENIC) {
  if (heightAt(probe.x, probe.z) < cfg.PEAK_MIN_M / 2) return null;
  const top = climbToSummit(heightAt, probe.x, probe.z, cfg.PEAK_CLIMB_STEP_M, cfg.PEAK_CLIMB_STEPS);
  if (top.y < cfg.PEAK_MIN_M || top.y > cfg.PEAK_MAX_M) return null;
  return { kind: 'peak', x: top.x, z: top.z, y: top.y };
}

/**
 * A narrow channel: water with land close on both sides of one axis, walls behind both
 * shores and open water both ways along the other axis; or null.
 */
export function probeFjord(heightAt, probe, cfg = SCENIC) {
  if (!isDeepWater(heightAt, probe.x, probe.z)) return null;
  const axes = COMPASS_SPOKES / 2;
  for (let k = 0; k < axes; k++) {
    const across = (k / COMPASS_SPOKES) * TWO_PI;
    if (isFjordAcross(heightAt, probe, across, cfg)) return { kind: 'fjord', x: probe.x, z: probe.z, y: 0 };
  }
  return null;
}

function isFjordAcross(heightAt, probe, across, cfg) {
  const reach = cfg.FJORD_MAX_WIDTH_M;
  const left = distanceToLand(heightAt, probe.x, probe.z, across, cfg.FJORD_PROBE_STEP_M, reach);
  const right = distanceToLand(heightAt, probe.x, probe.z, across + Math.PI, cfg.FJORD_PROBE_STEP_M, reach);
  const width = left + right;
  if (width > cfg.FJORD_MAX_WIDTH_M || width < cfg.FJORD_MIN_WIDTH_M) return false;
  if (!hasWall(heightAt, probe, across, left, cfg)) return false;
  if (!hasWall(heightAt, probe, across + Math.PI, right, cfg)) return false;
  const along = across + Math.PI / 2;
  const ahead = distanceToLand(heightAt, probe.x, probe.z, along, cfg.FJORD_PROBE_STEP_M, cfg.FJORD_ALONG_M);
  const behind = distanceToLand(heightAt, probe.x, probe.z, along + Math.PI, cfg.FJORD_PROBE_STEP_M, cfg.FJORD_ALONG_M);
  return ahead === Infinity && behind === Infinity;
}

function hasWall(heightAt, probe, heading, shoreDistance, cfg) {
  const dir = headingVector(heading);
  const back = shoreDistance + cfg.FJORD_WALL_BACK_M;
  return heightAt(probe.x + dir.x * back, probe.z + dir.z * back) >= cfg.FJORD_WALL_MIN_M;
}

/** A small island: its top, with deep water close by in every direction; or null. */
export function probeIsland(heightAt, probe, cfg = SCENIC) {
  if (heightAt(probe.x, probe.z) < cfg.ISLAND_MIN_HEIGHT_M) return null;
  const top = climbToSummit(heightAt, probe.x, probe.z, cfg.PEAK_CLIMB_STEP_M, cfg.PEAK_CLIMB_STEPS);
  if (top.y > cfg.ISLAND_MAX_HEIGHT_M) return null;
  for (let k = 0; k < cfg.ISLAND_SPOKES; k++) {
    const heading = (k / cfg.ISLAND_SPOKES) * TWO_PI;
    const toWater = distanceToWater(heightAt, top.x, top.z, heading, cfg.ISLAND_PROBE_STEP_M, cfg.ISLAND_MAX_RADIUS_M);
    if (toWater === Infinity) return null;
  }
  return { kind: 'island', x: top.x, z: top.z, y: top.y };
}

/** A cliff: a shore close to a water probe point with steeply rising ground behind it; or null. */
export function probeCliff(heightAt, probe, cfg = SCENIC) {
  if (!isDeepWater(heightAt, probe.x, probe.z)) return null;
  for (let k = 0; k < cfg.CLIFF_SPOKES; k++) {
    const heading = (k / cfg.CLIFF_SPOKES) * TWO_PI;
    const shore = distanceToLand(heightAt, probe.x, probe.z, heading, cfg.CLIFF_PROBE_STEP_M, cfg.CLIFF_SHORE_MAX_M);
    if (shore === Infinity) continue;
    const dir = headingVector(heading);
    const back = shore + cfg.CLIFF_BACK_M;
    const top = heightAt(probe.x + dir.x * back, probe.z + dir.z * back);
    if (top < cfg.CLIFF_MIN_RISE_M) continue;
    return { kind: 'cliff', x: probe.x + dir.x * shore, z: probe.z + dir.z * shore, y: 0 };
  }
  return null;
}

const PROBES = { peak: probePeak, fjord: probeFjord, island: probeIsland, cliff: probeCliff };

function isSpacedFrom(sights, candidate, spacingM) {
  return sights.every(sight => distance2d(sight, candidate) >= spacingM);
}

function inRing(origin, point, cfg) {
  const d = distance2d(origin, point);
  return d >= cfg.SEARCH_MIN_M && d <= cfg.SEARCH_MAX_M;
}

/** Looks for one sight of `kind` that is far enough from the ones already chosen; or null. */
export function findSight(heightAt, origin, kind, chosen, rand, cfg = SCENIC) {
  const probe = PROBES[kind];
  for (let attempt = 0; attempt < cfg.PROBES_PER_KIND; attempt++) {
    const point = randomPointInRing(origin, cfg.SEARCH_MIN_M, cfg.SEARCH_MAX_M, rand);
    const sight = probe(heightAt, point, cfg);
    if (!sight) continue;
    if (!inRing(origin, sight, cfg)) continue;
    if (!isSpacedFrom(chosen, sight, cfg.SIGHT_SPACING_M)) continue;
    return sight;
  }
  return null;
}

/**
 * Orders sights into a round trip from `origin`: by bearing, clockwise or anticlockwise,
 * starting after the widest gap, so the tour sweeps round once and comes home.
 */
export function orderTour(origin, sights, clockwise) {
  if (sights.length < 2) return sights.slice();
  const byBearing = sights
    .map(sight => ({ sight, bearing: headingBetween(origin, sight) }))
    .sort((a, b) => a.bearing - b.bearing);
  const start = indexAfterWidestGap(byBearing);
  const ordered = [];
  for (let i = 0; i < byBearing.length; i++) {
    ordered.push(byBearing[(start + i) % byBearing.length].sight);
  }
  return clockwise ? ordered : ordered.reverse();
}

function indexAfterWidestGap(byBearing) {
  let widest = -1;
  let index = 0;
  for (let i = 0; i < byBearing.length; i++) {
    const next = byBearing[(i + 1) % byBearing.length].bearing;
    const gap = (next - byBearing[i].bearing + TWO_PI) % TWO_PI;
    if (gap > widest) {
      widest = gap;
      index = (i + 1) % byBearing.length;
    }
  }
  return index;
}

/** Length of the round trip origin -> sights in order -> origin (m). */
export function tourLength(origin, sights) {
  let total = 0;
  let previous = origin;
  for (const sight of sights) {
    total += distance2d(previous, sight);
    previous = sight;
  }
  return total + distance2d(previous, origin);
}

/**
 * Up to cfg.LANDMARK_SIGHTS of the landmarks offered (sights with a name, kind 'landmark'), drawn with `rand` among
 * those between cfg.SEARCH_MIN_M and cfg.LANDMARK_MAX_M from the origin and far enough from each other. Draws
 * nothing from `rand` when no landmark is in reach, so a tour without landmarks is the tour it always was.
 */
export function pickLandmarks(origin, landmarks, rand, cfg = SCENIC) {
  const inReach = (landmarks || []).filter(sight => {
    const d = distance2d(origin, sight);
    return d >= cfg.SEARCH_MIN_M && d <= cfg.LANDMARK_MAX_M;
  });
  const chosen = [];
  while (inReach.length && chosen.length < cfg.LANDMARK_SIGHTS) {
    const sight = inReach.splice(Math.floor(rand() * inReach.length), 1)[0];
    if (isSpacedFrom(chosen, sight, cfg.SIGHT_SPACING_M)) chosen.push(Object.assign({}, sight));
  }
  return chosen;
}

/**
 * The tour for one flight: up to cfg.SIGHT_COUNT named sights: first the landmarks in reach (pickLandmarks), then
 * one of each kind where the terrain has them, more peaks and cliffs where it does not. Returns [] when fewer than
 * cfg.SIGHT_COUNT_MIN were found (the caller then widens the search).
 */
export function planTour(heightAt, origin, rand, cfg = SCENIC, landmarks = []) {
  const sights = pickLandmarks(origin, landmarks, rand, cfg);
  for (const kind of SIGHT_KINDS) addSight(heightAt, origin, kind, sights, rand, cfg);
  for (const kind of SIGHT_KINDS) {
    if (sights.length >= cfg.SIGHT_COUNT) break;
    addSight(heightAt, origin, kind, sights, rand, cfg);
  }
  if (sights.length < cfg.SIGHT_COUNT_MIN) return [];
  const names = [];
  for (const sight of sights) {
    if (!sight.name) sight.name = uniquePlaceName(sight.kind, rand, names);
    names.push(sight.name);
  }
  return orderTour(origin, sights, rand() < CLOCKWISE_CHANCE);
}

const CLOCKWISE_CHANCE = 0.5;
const FALLBACK_BEARINGS = 3;
const FALLBACK_RADIUS_SHARE = 0.5;

/**
 * Last resort for terrain that offers nothing nameable: viewpoints at evenly spread bearings
 * halfway out the search ring.
 */
export function fallbackTour(heightAt, origin, rand, cfg = SCENIC) {
  const radius = cfg.SEARCH_MIN_M + (cfg.SEARCH_MAX_M - cfg.SEARCH_MIN_M) * FALLBACK_RADIUS_SHARE;
  const first = rand() * TWO_PI;
  const sights = [];
  const names = [];
  for (let k = 0; k < FALLBACK_BEARINGS; k++) {
    const point = offsetPoint(origin, first + (k / FALLBACK_BEARINGS) * TWO_PI, radius);
    const name = uniquePlaceName('cove', rand, names);
    names.push(name);
    sights.push({ kind: 'view', x: point.x, z: point.z, y: Math.max(0, heightAt(point.x, point.z)), name });
  }
  return sights;
}

/**
 * The tour for a flight: the normal search, a wider one, or the fallback. Never empty. landmarks: the landmarks
 * around the origin as sights ({ kind: 'landmark', what, name, x, z, y }; the 'landmarks' service), if any.
 */
export function chooseTour(heightAt, origin, rand, cfg = SCENIC, landmarks = []) {
  const tour = planTour(heightAt, origin, rand, cfg, landmarks);
  if (tour.length) return tour;
  const wide = Object.assign({}, cfg, { SEARCH_MAX_M: cfg.WIDE_SEARCH_MAX_M });
  const wideTour = planTour(heightAt, origin, rand, wide, landmarks);
  if (wideTour.length) return wideTour;
  return fallbackTour(heightAt, origin, rand, cfg);
}

const KIND_WORDS = { peak: 'peak', fjord: 'narrow fjord', island: 'island', cliff: 'sea cliff', view: 'view' };

/** "Osprey Peak, a peak": what the passenger is told about a sight. */
export function describeSight(sight) {
  const words = sight.what || KIND_WORDS[sight.kind] || sight.kind;
  return sight.name + ' (' + words + ')';
}

/** Where the marker floats: MARKER_ABOVE_M over the sight (never below the sea). */
export function markerPoint(sight, cfg = SCENIC) {
  return { x: sight.x, y: Math.max(0, sight.y) + cfg.MARKER_ABOVE_M, z: sight.z };
}

function addSight(heightAt, origin, kind, sights, rand, cfg) {
  if (sights.length >= cfg.SIGHT_COUNT) return;
  const sight = findSight(heightAt, origin, kind, sights, rand, cfg);
  if (sight) sights.push(sight);
}

/** Has the aircraft at `position` { x, y, z } flown past `sight` closely and low enough? */
export function isSightSeen(sight, position, cfg = SCENIC) {
  if (distance2d(sight, position) > cfg.VIEW_RADIUS_M) return false;
  return position.y <= sight.y + cfg.VIEW_MAX_ABOVE_M;
}
