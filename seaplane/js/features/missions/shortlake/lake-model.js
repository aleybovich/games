// Short lake: finds a small stretch of water ringed by rising ground (a tarn, the head of a
// fjord, a tight cove), works out the best run and climb-out from it, and sizes the load so
// that getting out is a real decision but always possible: the sure load gets out with flaps
// and the full length, the load at the buoy is more than that. Pure: works on any height function.
import { SHORTLAKE } from '../config.js';
import { TWO_PI, distance2d, headingVector, offsetPoint, pick } from '../shared/geometry.js';
import { distanceToLand, isDeepWater } from '../shared/terrain-probe.js';
import { bestExit } from './departure-model.js';

/** Distance from (x, z) to land along each of `count` evenly spaced headings. */
export function shoreDistances(heightAt, x, z, count, stepM, maxM) {
  const distances = [];
  for (let k = 0; k < count; k++) {
    distances.push(distanceToLand(heightAt, x, z, (k / count) * TWO_PI, stepM, maxM));
  }
  return distances;
}

function countOpen(distances) {
  return distances.filter(d => d === Infinity).length;
}

/** The longest closed straight stretch through the point: { lengthM, spoke } over opposite spokes (0 when none is closed). */
export function longestStretch(distances) {
  const half = distances.length / 2;
  let lengthM = 0;
  let spoke = 0;
  for (let k = 0; k < half; k++) {
    const length = distances[k] + distances[k + half];
    if (length !== Infinity && length > lengthM) {
      lengthM = length;
      spoke = k;
    }
  }
  return { lengthM, spoke };
}

/** Mean height of the ground RIM_BACK_M behind the shore, over the closed spokes (m, never below 0). */
export function rimHeightM(heightAt, x, z, distances, cfg = SHORTLAKE) {
  let total = 0;
  let closed = 0;
  for (let k = 0; k < distances.length; k++) {
    if (distances[k] === Infinity) continue;
    const dir = headingVector((k / distances.length) * TWO_PI);
    const back = distances[k] + cfg.RIM_BACK_M;
    total += Math.max(0, heightAt(x + dir.x * back, z + dir.z * back));
    closed++;
  }
  return closed ? total / closed : 0;
}

function isEnclosedCoarse(heightAt, x, z, cfg) {
  const distances = shoreDistances(heightAt, x, z, cfg.COARSE_SPOKES, cfg.COARSE_STEP_M, cfg.PROBE_MAX_M);
  return countOpen(distances) <= cfg.COARSE_OPEN_MAX;
}

/** Moves a point to the middle of the longest stretch through it, so it sits in the lake rather than at its edge. */
function recentre(heightAt, point, cfg) {
  let centre = point;
  for (let pass = 0; pass < cfg.RECENTRE_PASSES; pass++) {
    const distances = shoreDistances(heightAt, centre.x, centre.z, cfg.SPOKES, cfg.PROBE_STEP_M, cfg.PROBE_MAX_M);
    const { lengthM, spoke } = longestStretch(distances);
    if (!lengthM) return centre;
    const heading = (spoke / cfg.SPOKES) * TWO_PI;
    const shift = (distances[spoke] - distances[spoke + cfg.SPOKES / 2]) / 2;
    centre = offsetPoint(centre, heading, shift);
  }
  return centre;
}

/**
 * Is there a lake or a tight cove at the probe point? Returns
 * { x, z, distances, lengthM, rimM, open } (centre, shore distance along each spoke, the
 * longest closed stretch, mean rim height, number of spokes that run off into open water)
 * or null.
 */
export function probeLake(heightAt, probe, cfg = SHORTLAKE) {
  if (!isDeepWater(heightAt, probe.x, probe.z)) return null;
  if (!isEnclosedCoarse(heightAt, probe.x, probe.z, cfg)) return null;
  const centre = recentre(heightAt, probe, cfg);
  if (!isDeepWater(heightAt, centre.x, centre.z)) return null;
  const distances = shoreDistances(heightAt, centre.x, centre.z, cfg.SPOKES, cfg.PROBE_STEP_M, cfg.PROBE_MAX_M);
  const open = countOpen(distances);
  if (open > cfg.OPEN_SPOKES_MAX) return null;
  const { lengthM } = longestStretch(distances);
  if (lengthM < cfg.LENGTH_MIN_M || lengthM > cfg.LENGTH_MAX_M) return null;
  if (Math.min(...distances) < cfg.HALF_WIDTH_MIN_M) return null;
  const rimM = rimHeightM(heightAt, centre.x, centre.z, distances, cfg);
  if (rimM < cfg.RIM_MIN_MEAN_M) return null;
  return { x: centre.x, z: centre.z, distances, lengthM, rimM, open };
}

/**
 * Every straight run across the lake through its centre, both ways: [{ start, heading, waterM }].
 * A run starts SHORE_KEEP_OFF_M off the beach behind it; waterM is the water ahead of the
 * start up to the same distance off the far beach (Infinity through the mouth of a cove).
 */
export function lakeRuns(lake, cfg = SHORTLAKE) {
  const count = lake.distances.length;
  const runs = [];
  for (let k = 0; k < count; k++) {
    const ahead = lake.distances[k];
    const behind = lake.distances[(k + count / 2) % count];
    if (behind === Infinity) continue;
    const heading = (k / count) * TWO_PI;
    const back = Math.max(0, behind - cfg.SHORE_KEEP_OFF_M);
    const start = offsetPoint(lake, heading + Math.PI, back);
    const waterM = ahead === Infinity ? Infinity : back + ahead - cfg.SHORE_KEEP_OFF_M;
    runs.push({ start, heading, waterM });
  }
  return runs;
}

function byWaterAhead(a, b) {
  if (a.waterM === b.waterM) return 0;
  return b.waterM > a.waterM ? 1 : -1;
}

/**
 * The run that is sure to lift the most cargo out of the lake:
 * { start, heading, waterM, cargoKg, exitHeading } or null when nothing gets out at all.
 * Only the RUNS_TRIED runs with the most water ahead are looked at. air: createAir in
 * departure-model.js.
 */
export function bestRun(heightAt, lake, baseMassKg, air, cfg = SHORTLAKE) {
  const runs = lakeRuns(lake, cfg).sort(byWaterAhead).slice(0, cfg.RUNS_TRIED);
  let best = null;
  for (const run of runs) {
    const beatKg = best ? best.cargoKg : -cfg.CRATE_KG;
    const exit = bestExit(heightAt, run.start, run.heading, baseMassKg, beatKg, air, cfg);
    if (exit) best = Object.assign({}, run, { cargoKg: exit.cargoKg, exitHeading: exit.exitHeading });
  }
  return best;
}

/** The load waiting at the buoy: one step more than is sure to get out, never more than the hold takes. */
export function offeredCargoKg(sureKg, cfg = SHORTLAKE) {
  return Math.min(cfg.CARGO_MAX_KG, sureKg + cfg.CARGO_TEMPTATION_KG);
}

/**
 * Turns a lake into a job, or null when the lake is no good for one:
 * { ...lake, run: { start, heading, exitHeading, waterM }, sureKg, offeredKg, decision }
 *   sureKg     what the cautious model is sure gets out with flaps 30 and the full length
 *   offeredKg  what waits at the buoy: more than that, so the pilot has a decision to make
 *   decision   false when even the full hold is sure to get out (the lake is too easy)
 */
export function planPond(heightAt, lake, baseMassKg, air, cfg = SHORTLAKE) {
  const run = bestRun(heightAt, lake, baseMassKg, air, cfg);
  if (!run || run.cargoKg < cfg.CARGO_MIN_KG) return null;
  const sureKg = run.cargoKg;
  return Object.assign({}, lake, {
    run: { start: run.start, heading: run.heading, exitHeading: run.exitHeading, waterM: run.waterM },
    sureKg,
    offeredKg: offeredCargoKg(sureKg, cfg),
    decision: sureKg < cfg.CARGO_MAX_KG,
  });
}

/** The grid probes over the ring around `home`, nearest rows first: [{ x, z }]. */
export function surveyProbes(home, cfg = SHORTLAKE) {
  const probes = [];
  const reach = Math.ceil(cfg.SEARCH_MAX_M / cfg.GRID_STEP_M) * cfg.GRID_STEP_M;
  for (let dx = -reach; dx <= reach; dx += cfg.GRID_STEP_M) {
    for (let dz = -reach; dz <= reach; dz += cfg.GRID_STEP_M) {
      const distanceM = Math.hypot(dx, dz);
      if (distanceM < cfg.SEARCH_MIN_M || distanceM > cfg.SEARCH_MAX_M) continue;
      probes.push({ x: home.x + dx, z: home.z + dz });
    }
  }
  return probes;
}

/**
 * Every lake in the ring around `home`, from terrain alone: [[lake, ...], ...], one list per
 * lake holding up to CENTRES_PER_LAKE probes of it (each recentred a little differently, so one
 * of them may give a better run). Deterministic: the same terrain gives the same lakes.
 */
export function surveyLakes(heightAt, home, cfg = SHORTLAKE) {
  const groups = [];
  for (const probe of surveyProbes(home, cfg)) {
    const lake = probeLake(heightAt, probe, cfg);
    if (!lake) continue;
    let group = groups.find(other => distance2d(other[0], lake) < cfg.LAKE_SPACING_M);
    if (!group) {
      group = [];
      groups.push(group);
    }
    if (group.length < cfg.CENTRES_PER_LAKE) group.push(lake);
  }
  return groups;
}

/** Is pond a better job than best (null: anything is)? One with a decision first, then the bigger sure load. */
export function isBetterPond(pond, best) {
  if (!best) return true;
  if (pond.decision !== best.decision) return pond.decision;
  return pond.sureKg > best.sureKg;
}

/** The best job each lake offers at this weight and in this air: [pond], lakes with none left out. */
export function planLakes(heightAt, groups, baseMassKg, air, cfg = SHORTLAKE) {
  const ponds = [];
  for (const group of groups) {
    let best = null;
    for (const lake of group) {
      const pond = planPond(heightAt, lake, baseMassKg, air, cfg);
      if (pond && isBetterPond(pond, best)) best = pond;
    }
    if (best) ponds.push(best);
  }
  return ponds;
}

/** One pond for a flight: one with a real decision to make when there is one, else any; null for none. */
export function choosePond(ponds, rand) {
  const tight = ponds.filter(pond => pond.decision);
  const pool = tight.length ? tight : ponds;
  return pool.length ? pick(pool, rand) : null;
}

/** Where the pickup buoy goes: a little into the lake from the start of the planned run. */
export function buoyPoint(pond, cfg = SHORTLAKE) {
  return offsetPoint(pond.run.start, pond.run.heading, cfg.BUOY_INTO_LAKE_M);
}

/** Has the aircraft got out: airborne, this far from the lake and clear of the ground below? */
export function isOut(pond, position, groundM, cfg = SHORTLAKE) {
  if (distance2d(pond, position) < cfg.EXIT_DISTANCE_M) return false;
  return position.y - Math.max(0, groundM) >= cfg.EXIT_CLEARANCE_M;
}

/** The part of the load that made it out, in whole percent. */
export function loadSharePercent(outKg, offeredKg) {
  if (!(offeredKg > 0)) return 0;
  return Math.round((outKg / offeredKg) * 100);
}

/** The load to put aboard: what waits at the buoy, but no more whole crates than keep the aircraft within limitKg of cargo. */
export function loadToOfferKg(offeredKg, limitKg, cfg = SHORTLAKE) {
  const crates = Math.floor(Math.max(0, limitKg) / cfg.CRATE_KG);
  return Math.min(offeredKg, crates * cfg.CRATE_KG);
}

/**
 * The air's velocity { x, z } (m/s) to plan with, from a wind report { speedKt, gustKt, fromDeg }
 * (null: still air): the strongest gust, blowing away from where the wind comes from.
 */
export function windVelocity(report, ktPerMs) {
  if (!report || report.calm) return { x: 0, z: 0 };
  const speedMs = Math.max(report.speedKt || 0, report.gustKt || 0) / ktPerMs;
  const toward = ((report.fromDeg + 180) * Math.PI) / 180;
  return { x: Math.sin(toward) * speedMs, z: -Math.cos(toward) * speedMs };
}
