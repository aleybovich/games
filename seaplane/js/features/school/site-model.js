// Where to hold the lesson: a lane of open water long enough to take off and land on, landing into the wind,
// with a whole circuit around it clear of the terrain. Pure: asks a height function heightAt(x, z) (m,
// negative = sea bed) and a rand() in 0..1.

import { createCircuit, toWorld } from './circuit-model.js';

/** Is the lane deep water from the take-off start to LANE_PAST_M past the touchdown point, the full width? */
function laneIsOpen(heightAt, circuit, site) {
  const p = {};
  for (let along = -circuit.takeoffBackM; along <= site.LANE_PAST_M; along += site.LANE_STEP_M) {
    for (const cross of [-site.LANE_HALF_WIDTH_M, 0, site.LANE_HALF_WIDTH_M]) {
      toWorld(circuit, along, cross, p);
      if (heightAt(p.x, p.z) > -site.LANE_DEPTH_M) return false;
    }
  }
  return true;
}

/**
 * The flight path the lesson plans for, as points in the circuit frame with the lowest height the aircraft
 * should be at there (m): a slow climb from the lift-off (CLIMB_GRADIENT) round to the downwind leg, then the
 * circuit's own descent (abeam, base, final). Each point has the direction of its leg (dirAlong, dirCross).
 */
export function plannedPath(circuit, site) {
  const points = [];
  const step = site.PATH_STEP_M;
  const u = circuit.upwindM;
  const w = circuit.widthM;
  const f = circuit.finalM;
  const liftoff = -circuit.takeoffBackM / 2;
  let flown = 0;
  const climbHeight = () => Math.min(circuit.heightM, flown * site.CLIMB_GRADIENT);
  for (let along = liftoff; along < u; along += step, flown += step) points.push({ along, cross: 0, heightM: climbHeight(), dirAlong: 1, dirCross: 0 });
  for (let cross = 0; cross < w; cross += step, flown += step) points.push({ along: u, cross, heightM: climbHeight(), dirAlong: 0, dirCross: 1 });
  for (let along = u; along > 0; along -= step, flown += step) points.push({ along, cross: w, heightM: climbHeight(), dirAlong: -1, dirCross: 0 });
  const descentTop = circuit.heightM;
  for (let along = 0; along > -f; along -= step) {
    const remaining = f + w + (along + f);
    points.push({ along, cross: w, heightM: Math.min(descentTop, f * circuit.glideTan + (remaining - f) * circuit.descentTan), dirAlong: -1, dirCross: 0 });
  }
  for (let cross = w; cross > 0; cross -= step) {
    points.push({ along: -f, cross, heightM: f * circuit.glideTan + cross * circuit.descentTan, dirAlong: 0, dirCross: -1 });
  }
  for (let along = -f; along < 0; along += step) points.push({ along, cross: 0, heightM: -along * circuit.glideTan, dirAlong: 1, dirCross: 0 });
  return points;
}

/** The highest the ground may be under a point planned at heightM: CLEARANCE_M below it, less when low. */
function groundLimitM(heightM, site) {
  return heightM > 2 * site.CLEARANCE_M ? heightM - site.CLEARANCE_M : heightM / 2;
}

/** How far either side of the path the ground is checked (m): narrow near the water, SWATH_M up high. */
function swathM(heightM, site) {
  return Math.min(site.SWATH_M, 80 + heightM * 1.5);
}

/** Is the whole circuit clear of the ground, also a swath either side of the path? */
export function circuitIsClear(heightAt, circuit, site) {
  const p = {};
  for (const point of plannedPath(circuit, site)) {
    const limit = groundLimitM(point.heightM, site);
    const swath = swathM(point.heightM, site);
    for (const k of [0, -1, 1, -0.5, 0.5]) {
      // the swath runs across the leg: in the frame that is (-dirCross, dirAlong) turned a quarter
      const along = point.along - point.dirCross * swath * k;
      const cross = point.cross + point.dirAlong * swath * k;
      toWorld(circuit, along, cross, p);
      if (heightAt(p.x, p.z) > limit) return false;
    }
  }
  return true;
}

/** Landing directions to try (degrees): straight into the wind first and up to INTO_WIND_MAX_DEG either side; any in a calm. */
export function landingDirections(wind, rand, site) {
  const calm = !wind || wind.calm || !(wind.speedKt >= site.CALM_KT);
  const step = 360 / site.DIRECTIONS;
  const out = [];
  if (calm) {
    const start = rand() * 360;
    for (let k = 0; k < site.DIRECTIONS; k++) out.push((start + k * step) % 360);
    return out;
  }
  out.push(wind.fromDeg % 360);
  for (let off = step; off <= site.INTO_WIND_MAX_DEG + 1e-9; off += step) {
    out.push((wind.fromDeg + off) % 360, (wind.fromDeg - off + 360) % 360);
  }
  return out;
}

function randomWater(heightAt, origin, rand, site) {
  const angle = rand() * Math.PI * 2;
  const radius = site.SEARCH_MIN_M + rand() * (site.SEARCH_MAX_M - site.SEARCH_MIN_M);
  const x = origin.x + Math.cos(angle) * radius;
  const z = origin.z + Math.sin(angle) * radius;
  return heightAt(x, z) < -site.LANE_DEPTH_M ? { x, z } : null;
}

/**
 * Chooses the lesson's circuit: { circuit, found }. Tries CANDIDATES touchdown points around origin { x, z };
 * at each the landing directions into the wind (wind: { calm, speedKt, fromDeg }, or null), a left-hand circuit
 * first, then a right-hand one where the terrain wants it. `cfg` is the feature config (CIRCUIT, SITE).
 * When nothing fits, a circuit FALLBACK_AHEAD_M north of origin is returned with found: false.
 */
export function chooseCircuit(heightAt, origin, wind, rand, cfg) {
  const site = cfg.SITE;
  for (let n = 0; n < site.CANDIDATES; n++) {
    const td = randomWater(heightAt, origin, rand, site);
    if (!td) continue;
    for (const headingDeg of landingDirections(wind, rand, site)) {
      const left = createCircuit({ x: td.x, z: td.z, headingDeg, side: 'left' }, cfg.CIRCUIT);
      if (!laneIsOpen(heightAt, left, site)) continue;
      if (circuitIsClear(heightAt, left, site)) return { circuit: left, found: true };
      const right = createCircuit({ x: td.x, z: td.z, headingDeg, side: 'right' }, cfg.CIRCUIT);
      if (circuitIsClear(heightAt, right, site)) return { circuit: right, found: true };
    }
  }
  const fallback = { x: origin.x, z: origin.z - site.FALLBACK_AHEAD_M, headingDeg: 0, side: 'left' };
  return { circuit: createCircuit(fallback, cfg.CIRCUIT), found: false };
}
