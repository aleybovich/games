// Where a ferry (ferry-model.js) moors, takes off and lands at a dock (docs/ARCHITECTURE.md 4.26). Pure: the terrain
// comes in as heightAt(x, z) (m, the sea bed negative), a dock as a cabin record (sim.world.cabins) or
// homeDockRecord(sim.world.home).
//
// A dock's own run of water (runwayHeadingDeg, either way) is tried first from its approach point; where that does not
// do, other headings (every HEADING_STEP_DEG) and other spots out on the water it can taxi to (TAXI_SPOTS_M out, every
// TAXI_SPOT_BEARINGS), so that a dock in a bay or a narrow sound is flown from and to as well.

import { angleDiffDeg, bearingDeg, headingVector, pointFrom } from './geo-model.js';
import { climbOutClear, glidePathClear, touchdownPoint, waterRunM } from './spawn-model.js';

const D2R = Math.PI / 180;
const AROUND = 8;

/** Home as the record a ferry plans with (home: { x, z, heading (radians) }, the berth every flight starts at). */
export function homeDockRecord(home, cfg) {
  const headingDeg = ((home.heading / D2R) % 360 + 360) % 360;
  const approach = pointFrom(home.x, home.z, headingDeg, cfg.FERRY.HOME_APPROACH_M, 0);
  return {
    id: 'home', berthX: home.x, berthZ: home.z, berthHeadingDeg: headingDeg, approachX: approach.x, approachZ: approach.z,
    approachHeadingDeg: (headingDeg + 180) % 360, runwayHeadingDeg: headingDeg,
  };
}

/** Is the water at least depthM deep at (x, z) and radiusM all round it? */
function deepAround(heightAt, x, z, depthM, radiusM) {
  if (heightAt(x, z) > -depthM) return false;
  for (let i = 0; i < AROUND; i++) {
    const a = i * Math.PI * 2 / AROUND;
    if (heightAt(x + Math.cos(a) * radiusM, z + Math.sin(a) * radiusM) > -depthM) return false;
  }
  return true;
}

/** Is there water at least depthM deep all the way from (ax, az) to (bx, bz)? */
export function waterAlong(heightAt, ax, az, bx, bz, depthM, stepM) {
  const length = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(length / stepM));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    if (heightAt(ax + (bx - ax) * f, az + (bz - az) * f) > -depthM) return false;
  }
  return true;
}

/**
 * Where a company aircraft moors off a dock: not at its berth (that is the player's), but a little out toward the
 * approach point and to one side of the lane, on deep water it can taxi to from the approach point. -> { x, z,
 * headingDeg (nose out along the lane), atBerth (no such spot: the berth itself) }.
 */
export function mooringSpot(heightAt, dock, cfg) {
  const F = cfg.FERRY;
  const outDeg = bearingDeg(dock.approachX - dock.berthX, dock.approachZ - dock.berthZ);
  for (const out of F.MOOR_OUT_M) {
    for (const side of F.MOOR_SIDE_M) {
      const p = pointFrom(dock.berthX, dock.berthZ, outDeg, out, side);
      if (!deepAround(heightAt, p.x, p.z, F.MOOR_DEPTH_M, F.MOOR_RADIUS_M)) continue;
      if (!waterAlong(heightAt, dock.approachX, dock.approachZ, p.x, p.z, F.MOOR_DEPTH_M, F.MOOR_PATH_STEP_M)) continue;
      return { x: p.x, z: p.z, headingDeg: outDeg, atBerth: false };
    }
  }
  return { x: dock.berthX, z: dock.berthZ, headingDeg: dock.berthHeadingDeg, atBerth: true };
}

/**
 * The spots a take-off or a landing may be lined up on: the approach point first, then spots TAXI_SPOTS_M out from it
 * (every 360 / TAXI_SPOT_BEARINGS degrees) on deep water it can taxi to straight. -> [{ x, z, taxiM }].
 */
export function waterSpots(heightAt, dock, cfg) {
  const F = cfg.FERRY;
  const ax = dock.approachX;
  const az = dock.approachZ;
  const spots = [{ x: ax, z: az, taxiM: 0 }];
  for (const out of F.TAXI_SPOTS_M) {
    for (let k = 0; k < F.TAXI_SPOT_BEARINGS; k++) {
      const p = pointFrom(ax, az, k * 360 / F.TAXI_SPOT_BEARINGS, out, 0);
      if (heightAt(p.x, p.z) > -F.MOOR_DEPTH_M) continue;
      if (!waterAlong(heightAt, ax, az, p.x, p.z, F.MOOR_DEPTH_M, F.MOOR_PATH_STEP_M)) continue;
      spots.push({ x: p.x, z: p.z, taxiM: out });
    }
  }
  return spots;
}

/** The headings to try at a dock: along its run both ways first, then the others nearest its run first. */
export function dockHeadings(dock, cfg) {
  const lane = ((dock.runwayHeadingDeg % 360) + 360) % 360;
  const out = [lane, (lane + 180) % 360];
  const step = cfg.FERRY.HEADING_STEP_DEG;
  for (let k = 1; k * step < 90; k++) {
    for (const base of [lane, lane + 180]) {
      out.push((base + k * step) % 360, (base - k * step + 360) % 360);
    }
  }
  out.push((lane + 90) % 360, (lane + 270) % 360);
  return out;
}

/** Is flying along `headingDeg` into the wind (or the wind too light to matter)? */
export function intoWind(headingDeg, wind, cfg) {
  if (Math.hypot(wind.x, wind.z) < cfg.PLACES.CALM_MS) return true;
  const v = headingVector(headingDeg, {});
  return v.x * wind.x + v.z * wind.z <= 0;
}

function apart(list, headingDeg, cfg) {
  return list.every(o => Math.abs(angleDiffDeg(o.runway.headingDeg, headingDeg)) >= cfg.FERRY.OPTION_APART_DEG);
}

function taxiTo(dock, spot) {
  const approach = { x: dock.approachX, z: dock.approachZ };
  return spot.taxiM > 0 ? [approach, { x: spot.x, z: spot.z }] : [approach];
}

/**
 * The take-offs from a dock, whatever the wind: each from a spot (waterSpots) along a heading (dockHeadings) with the
 * water ahead long enough and the climb-out clear, no two within OPTION_APART_DEG of each other, at most
 * DEPARTURES_MAX. -> [{ key, runway, taxi (the approach point, then the spot), out (where the straight climb-out ends),
 * taxiM }].
 */
export function departureOptions(heightAt, dock, cfg) {
  const D = cfg.DEPARTURE;
  const F = cfg.FERRY;
  const out = [];
  const headings = dockHeadings(dock, cfg);
  for (const spot of waterSpots(heightAt, dock, cfg)) {
    for (const headingDeg of headings) {
      if (out.length >= F.DEPARTURES_MAX) return out;
      if (!apart(out, headingDeg, cfg)) continue;
      if (waterRunM(heightAt, spot.x, spot.z, headingDeg, cfg.PLACES) < D.RUN_MIN_M) continue;
      if (!climbOutClear(heightAt, spot.x, spot.z, headingDeg, cfg)) continue;
      out.push({
        key: 'd' + out.length,
        runway: { x: spot.x, z: spot.z, headingDeg },
        taxi: taxiTo(dock, spot),
        out: pointFrom(spot.x, spot.z, headingDeg, D.LIFTOFF_M + F.CLIMB_OUT_M, 0),
        taxiM: spot.taxiM,
      });
    }
  }
  return out;
}

/**
 * The landings at a dock, whatever the wind: each along a heading through a spot, the touchdown inside the water
 * (spawn-model.js touchdownPoint) with LANDING_RUN_M of water ahead of it, with each final of FINALS_M whose glide
 * path is clear (the longest first: a short hop or a tight bay may need a short one); then taxi to the spot, the
 * approach point and the mooring. No two headings within OPTION_APART_DEG, at most ARRIVALS_MAX headings.
 * -> [{ key, runway, join (where the final begins), joinHeightM, finalM, taxi, berthHeadingDeg, taxiM }].
 */
export function arrivalOptions(heightAt, dock, moor, cfg) {
  const F = cfg.FERRY;
  const glide = Math.tan(cfg.APPROACH.GLIDE_DEG * D2R);
  const out = [];
  let headingsTaken = 0;
  const headings = dockHeadings(dock, cfg);
  for (const spot of waterSpots(heightAt, dock, cfg)) {
    for (const headingDeg of headings) {
      if (headingsTaken >= F.ARRIVALS_MAX) return out;
      if (!apart(out, headingDeg, cfg)) continue;
      const t = touchdownPoint(heightAt, spot.x, spot.z, headingDeg, cfg);
      if (!t || waterRunM(heightAt, t.x, t.z, headingDeg, cfg.PLACES) < F.LANDING_RUN_M) continue;
      const finals = F.FINALS_M.filter(m => glidePathClear(heightAt, t.x, t.z, headingDeg, m, cfg));
      if (!finals.length) continue;
      headingsTaken++;
      const taxi = (spot.taxiM > 0 ? [{ x: spot.x, z: spot.z }] : []).concat([{ x: dock.approachX, z: dock.approachZ }, { x: moor.x, z: moor.z }]);
      for (const finalM of finals) {
        out.push({
          key: 'a' + out.length,
          runway: { x: t.x, z: t.z, headingDeg },
          join: pointFrom(t.x, t.z, headingDeg, -finalM, 0),
          joinHeightM: finalM * glide,
          finalM,
          taxi,
          berthHeadingDeg: moor.headingDeg,
          taxiM: spot.taxiM,
        });
      }
    }
  }
  return out;
}

/** Options in the order to fly them in this wind: into the wind first, else as found. */
export function windOrder(options, wind, cfg) {
  const into = options.filter(o => intoWind(o.runway.headingDeg, wind, cfg));
  return into.concat(options.filter(o => !into.includes(o)));
}
