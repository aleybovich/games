// The wind field: turns the conditions of a flight into the velocity of the air at a point
// and a time. Mean wind (drifting slowly) + gusts and lulls + what the terrain does to it.
// Pure and allocation-free: sample() runs on every physics step.
import { CALM_BELOW_KT, DRIFT, GUST, KT_PER_MS, TERRAIN } from './config.js';
import { normalizeDeg } from './conditions-model.js';
import { sampleGusts, valueNoise1 } from './gust-model.js';

const DEG_PER_RAD = 180 / Math.PI;
const HALF_TURN_DEG = 180;
const SPEED_DRIFT_SEED = 1013; // offsets that keep the two drift patterns apart from the gusts
const DIRECTION_DRIFT_SEED = 2027;

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function writeStillAir(out) {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  return out;
}

// A world without terrain, in the two shapes the field asks for (see createWindField).
const FLAT_WORLD = {
  tracked: (x, y, z, dirX, dirZ, timeS, out) => writeNoEffects(out),
  exact: (x, y, z, dirX, dirZ, out) => writeNoEffects(out),
};

function writeNoEffects(out) {
  out.shelter = 0;
  out.lift = 0;
  out.turbulence = 0;
  out.heave = 0;
  return out;
}

/**
 * createWindField({ terrain }) -> { setConditions, sample, sampleExact, meanAt, report }
 *   terrain (optional): { tracked(x, y, z, dirX, dirZ, timeS, out), exact(x, y, z, dirX, dirZ, out) }
 *     both write { shelter, lift, turbulence, heave } as terrain-model.js defines them; `tracked` is the
 *     budgeted version that follows the aircraft, `exact` looks at the terrain on every call.
 *     Without it the world is flat.
 *   setConditions(conditions, startTimeS, terrainScale)
 *     conditions from conditions-model.js; the slow drift starts from nothing at startTimeS;
 *     terrainScale 0..1 scales lift, sink and lee turbulence (shelter is always in full)
 *   sample(x, y, z, timeS, out) -> out       air velocity in m/s (world axes, +x east, +y up, -z north)
 *                                            at the aircraft: call it for one moving object only
 *   sampleExact(x, y, z, timeS, out) -> out  the same anywhere else (about ten terrain samples a call)
 *   meanAt(timeS, out) -> out                { speedMs, toRad }: the mean wind without gusts and
 *                                            terrain; toRad is the heading the air moves toward
 *   report(timeS) -> { speedKt, fromDeg, gustKt, calm }   a new object, for read-outs
 */
export function createWindField(options = {}) {
  const terrain = options.terrain || FLAT_WORLD;
  const bend = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  // the mean wind as rolled, and how it may wander
  const flow = {
    speedMs: 0, toRad: 0, gustMs: 0, veerRad: 0, shiftRad: 0, driftFraction: 0, startS: 0, seed: 0, moving: false, terrainScale: 0,
  };
  // the frame the gust cells live in: fixed for a flight, so a drifting direction does not smear them
  const frame = { dirX: 0, dirZ: -1, advectMs: 0, seed: 0 };
  const mean = { speedMs: 0, toRad: 0 };
  const gusts = { speed: 0, veer: 0, lift: 0 };

  function setConditions(conditions, startTimeS, terrainScale) {
    flow.terrainScale = terrainScale || 0;
    const gustFraction = conditions.speedKt > 0 ? conditions.gustKt / conditions.speedKt - 1 : 0;
    flow.speedMs = conditions.speedKt / KT_PER_MS;
    flow.toRad = normalizeDeg(conditions.fromDeg + HALF_TURN_DEG) / DEG_PER_RAD;
    flow.gustMs = Math.max(0, conditions.gustKt - conditions.speedKt) / KT_PER_MS;
    flow.veerRad = (GUST.veerDegPerGustFraction * gustFraction) / DEG_PER_RAD;
    flow.shiftRad = conditions.shiftDeg / DEG_PER_RAD;
    flow.driftFraction = conditions.speedDriftFraction;
    flow.startS = startTimeS || 0;
    flow.seed = conditions.seed | 0;
    flow.moving = flow.speedMs > 0 || flow.gustMs > 0;
    frame.dirX = Math.sin(flow.toRad);
    frame.dirZ = -Math.cos(flow.toRad);
    frame.advectMs = flow.speedMs;
    frame.seed = flow.seed;
  }

  function meanAt(timeS, out) {
    const elapsedS = Math.abs(timeS - flow.startS);
    const amount = smoothstep(0, DRIFT.easeInS, elapsedS);
    const phase = elapsedS / DRIFT.periodS;
    const speedDrift = flow.driftFraction * amount * valueNoise1(phase, flow.seed + SPEED_DRIFT_SEED);
    const directionDrift = flow.shiftRad * amount * valueNoise1(phase, flow.seed + DIRECTION_DRIFT_SEED);
    out.speedMs = flow.speedMs * (1 + speedDrift);
    out.toRad = flow.toRad + directionDrift;
    return out;
  }

  // The air velocity from the mean wind (in `mean`), the gusts (in `gusts`) and the terrain (in `bend`).
  function compose(out) {
    const leeGustMs = mean.speedMs * TERRAIN.leeTurbulenceFraction * flow.terrainScale;
    const turbulenceMs = leeGustMs * bend.turbulence;
    const openSpeedMs = Math.max(0, mean.speedMs + flow.gustMs * gusts.speed + turbulenceMs * gusts.veer);
    const speedMs = openSpeedMs * (1 - TERRAIN.shelterMaxReduction * bend.shelter);
    const toRad = mean.toRad + flow.veerRad * gusts.veer;
    out.x = Math.sin(toRad) * speedMs;
    out.y = mean.speedMs * bend.lift * flow.terrainScale + leeGustMs * bend.heave * gusts.lift;
    out.z = -Math.cos(toRad) * speedMs;
    return out;
  }

  function sample(x, y, z, timeS, out) {
    if (!flow.moving) return writeStillAir(out);
    meanAt(timeS, mean);
    sampleGusts(frame, x, z, timeS, gusts);
    terrain.tracked(x, y, z, Math.sin(mean.toRad), -Math.cos(mean.toRad), timeS, bend);
    return compose(out);
  }

  function sampleExact(x, y, z, timeS, out) {
    if (!flow.moving) return writeStillAir(out);
    meanAt(timeS, mean);
    sampleGusts(frame, x, z, timeS, gusts);
    terrain.exact(x, y, z, Math.sin(mean.toRad), -Math.cos(mean.toRad), bend);
    return compose(out);
  }

  function report(timeS) {
    meanAt(timeS, mean);
    const speedKt = mean.speedMs * KT_PER_MS;
    return {
      speedKt,
      fromDeg: normalizeDeg(mean.toRad * DEG_PER_RAD + HALF_TURN_DEG),
      gustKt: speedKt + flow.gustMs * KT_PER_MS,
      calm: speedKt < CALM_BELOW_KT,
    };
  }

  return { setConditions, sample, sampleExact, meanAt, report };
}
