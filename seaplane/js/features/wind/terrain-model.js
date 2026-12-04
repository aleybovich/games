// What the terrain does to the wind: shelter in the lee of land near the surface, lift on
// windward slopes, sink and turbulence behind ridges. Pure: the caller supplies heightAt(x, z)
// (terrain height in metres, negative under water). Allocation-free.
import { SHELTER_RULE, TERRAIN, TERRAIN_BUDGET } from './config.js';

const DIRECTION_EPSILON = 1e-6;

export function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Shelter factor 0..1 at the surface point (x, z) for a wind blowing toward (windDirX, windDirZ)
 * (any length; no direction gives 0): 0 is open water, 1 a full lee. See SHELTER_RULE.
 */
export function surfaceShelter(heightAt, x, z, windDirX, windDirZ, rule = SHELTER_RULE) {
  const length = Math.hypot(windDirX, windDirZ);
  if (!(length > DIRECTION_EPSILON)) return 0;
  const upwindX = -windDirX / length;
  const upwindZ = -windDirZ / length;
  let steepest = 0;
  for (let i = 0; i < rule.distancesM.length; i++) {
    const distanceM = rule.distancesM[i];
    const heightM = heightAt(x + upwindX * distanceM, z + upwindZ * distanceM);
    const ratio = clamp(heightM, 0, rule.heightCapM) / distanceM;
    if (ratio > steepest) steepest = ratio;
  }
  return smoothstep(rule.ratioOpen, rule.ratioCalm, steepest);
}

function landHeight(heightAt, x, z) {
  return Math.max(0, heightAt(x, z)); // the sea bed does not steer the wind
}

/**
 * Slope of the land along the wind at (x, z), rise over run, averaged over the probe
 * distances: positive where the ground rises downwind (a windward slope), negative in the lee.
 * (dirX, dirZ) is the unit vector the wind blows toward.
 */
export function slopeAlongWind(heightAt, x, z, dirX, dirZ) {
  const probes = TERRAIN.slopeProbesM;
  let sum = 0;
  for (let i = 0; i < probes.length; i++) {
    const reachM = probes[i];
    const ahead = landHeight(heightAt, x + dirX * reachM, z + dirZ * reachM);
    const behind = landHeight(heightAt, x - dirX * reachM, z - dirZ * reachM);
    sum += (ahead - behind) / (2 * reachM);
  }
  return clamp(sum / probes.length, -TERRAIN.slopeLimit, TERRAIN.slopeLimit);
}

/**
 * createTerrainEffects({ heightAt, shelterAt }) -> { evaluate }
 *   heightAt(x, z)                               terrain height in m
 *   shelterAt(x, z, windDirX, windDirZ)          optional; defaults to surfaceShelter on heightAt
 *   evaluate(x, y, z, dirX, dirZ, out) -> out    for a wind blowing toward the unit vector (dirX, dirZ):
 *     out.shelter     0..1  how much of the shelter of the surface is felt at this height
 *     out.lift        vertical air speed as a fraction of the wind speed (up positive)
 *     out.turbulence  0..1  how deep in the lee of a steep slope the point is
 *     out.heave       0..1  the same for up and down gusts, which vanish at the surface
 * One call costs about ten height samples: see createTerrainTracker for the aircraft.
 */
export function createTerrainEffects(world) {
  const heightAt = world.heightAt;
  const shelterAt = world.shelterAt || ((x, z, dirX, dirZ) => surfaceShelter(heightAt, x, z, dirX, dirZ));

  function evaluate(x, y, z, dirX, dirZ, out) {
    const aboveGroundM = Math.max(0, y - landHeight(heightAt, x, z));
    const slope = slopeAlongWind(heightAt, x, z, dirX, dirZ);
    const aloft = Math.exp(-aboveGroundM / TERRAIN.liftDecayM);
    const offTheSurface = smoothstep(0, TERRAIN.liftBuildUpM, aboveGroundM);
    const nearTheSurface = 1 - smoothstep(TERRAIN.shelterFullBelowM, TERRAIN.shelterGoneAboveM, aboveGroundM);
    out.shelter = nearTheSurface > 0 ? shelterAt(x, z, dirX, dirZ) * nearTheSurface : 0;
    out.lift = slope * TERRAIN.liftPerSlope * offTheSurface * aloft;
    out.turbulence = clamp(-slope / TERRAIN.slopeLimit, 0, 1) * aloft;
    out.heave = out.turbulence * offTheSurface;
    return out;
  }

  return { evaluate };
}

function copyEffects(from, to) {
  to.shelter = from.shelter;
  to.lift = from.lift;
  to.turbulence = from.turbulence;
  to.heave = from.heave;
}

function blendEffects(from, to, t, out) {
  out.shelter = from.shelter + (to.shelter - from.shelter) * t;
  out.lift = from.lift + (to.lift - from.lift) * t;
  out.turbulence = from.turbulence + (to.turbulence - from.turbulence) * t;
  out.heave = from.heave + (to.heave - from.heave) * t;
}

/**
 * Follows one moving object (the aircraft) through the terrain effects on a budget: it looks
 * at the terrain every TERRAIN_BUDGET.refreshS of simulation time and blends from the last
 * look to the new one in between, so the values never step.
 * createTerrainTracker(effects) -> { at(x, y, z, dirX, dirZ, timeS, out) -> out, looks() }
 * looks() is the number of terrain evaluations so far (for tests and cost measurements).
 */
export function createTerrainTracker(effects, budget = TERRAIN_BUDGET) {
  const from = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const to = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const look = { timeS: 0, x: 0, z: 0, count: 0 };

  function movedFar(x, z) {
    return Math.hypot(x - look.x, z - look.z) > budget.jumpM;
  }

  function lookAgain(x, y, z, dirX, dirZ, timeS, startAfresh) {
    copyEffects(to, from); // the blend had reached `to` by now
    effects.evaluate(x, y, z, dirX, dirZ, to);
    if (startAfresh) copyEffects(to, from);
    look.timeS = timeS;
    look.x = x;
    look.z = z;
    look.count++;
  }

  function at(x, y, z, dirX, dirZ, timeS, out) {
    const elapsedS = timeS - look.timeS;
    const startAfresh = look.count === 0 || elapsedS < 0 || movedFar(x, z);
    if (startAfresh || elapsedS >= budget.refreshS) lookAgain(x, y, z, dirX, dirZ, timeS, startAfresh);
    blendEffects(from, to, clamp((timeS - look.timeS) / budget.refreshS, 0, 1), out);
    return out;
  }

  return { at, looks: () => look.count };
}
