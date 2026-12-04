// Short lake: the departure check (run, climb-out, terrain) and the lake survey that sizes the load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHORTLAKE, UNITS } from '../../js/features/missions/config.js';
import {
  bestExit, checkDeparture, climbGradient, createAir, exitHeadings, pathHeading, pathHeightM, pathPoint, planClimbOut,
} from '../../js/features/missions/shortlake/departure-model.js';
import {
  buoyPoint, choosePond, isBetterPond, isOut, lakeRuns, loadSharePercent, loadToOfferKg, longestStretch, offeredCargoKg,
  planLakes, planPond, probeLake, surveyLakes, surveyProbes, windVelocity,
} from '../../js/features/missions/shortlake/lake-model.js';
import { DEG, distance2d, wrapAngle } from '../../js/features/missions/shared/geometry.js';
import { estimateTakeoffRunM } from '../../js/features/aircraft/takeoff-model.js';
import { counted, openSea, roundLake, seededRand, straightShore } from './helpers/fake-terrain.js';
import { loadTerrain } from './helpers/load-terrain.js';

const BASE_KG = 1900;
/** A stand-in for the aircraft's estimate: 236 m at 1900 kg, growing with the square of the mass. */
const runForMass = massKg => 236 * (massKg / BASE_KG) ** 2;
const stillAir = createAir(runForMass);
/** The aircraft feature's own estimate, flaps 30, as the task wires it. */
const realRun = (massKg, headwindMs) => estimateTakeoffRunM({ massKg, flapNotch: SHORTLAKE.FLAP_NOTCH, headwindMs, powerScale: 1 });

/** A round lake whose rim rises at `slope` up to a plateau `capM` high. */
const cappedLake = (cx, cz, radiusM, slope, capM) => {
  const lake = roundLake(cx, cz, radiusM, slope);
  return (x, z) => Math.min(capM, lake(x, z));
};

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

test('the climb gradient falls with weight, matches the measured climbs and stops at zero', () => {
  near(climbGradient(1900), 0.163, 0.01, '1900 kg');
  near(climbGradient(2300), 0.114, 0.01, '2300 kg');
  near(climbGradient(2500), 0.084, 0.01, '2500 kg');
  assert.ok(climbGradient(2100) < climbGradient(2000));
  assert.equal(climbGradient(5000), 0);
});

test('planning air: a headwind is not counted on, a tailwind is planned stronger and flattens the climb', () => {
  assert.equal(stillAir.headwindMs(1), 0);
  assert.equal(stillAir.groundFactor(1), 1);
  const southward = createAir(runForMass, { x: 0, z: 10 }); // the air moves south: wind from the north
  assert.equal(southward.headwindMs(0), 0, 'heading north into it: not counted');
  near(southward.headwindMs(Math.PI), -10 * SHORTLAKE.TAILWIND_GUST_FACTOR, 1e-9, 'heading south');
  assert.ok(southward.groundFactor(Math.PI) < 1);
  const seen = [];
  createAir((massKg, headwindMs) => seen.push(headwindMs), { x: 0, z: 10 }).runM(2000, Math.PI);
  assert.deepEqual(seen, [-10 * SHORTLAKE.TAILWIND_GUST_FACTOR]);
});

test('the climb-out path: flat on the run, then climbing, a smooth turn onto the exit', () => {
  const start = { x: 0, z: 0 };
  const path = planClimbOut(start, 0, 90 * DEG, BASE_KG, stillAir);
  near(path.runM, 236 * SHORTLAKE.RUN_MARGIN, 1e-9, 'cautious run');
  assert.equal(pathHeightM(path, path.climbFromM), 0);
  near(pathHeightM(path, path.turnFromM), SHORTLAKE.TURN_MIN_HEIGHT_M, 1e-9, 'turn height');
  assert.ok(pathHeightM(path, path.turnToM + 100) > pathHeightM(path, path.turnToM));
  for (const d of [path.turnFromM, path.turnToM]) {
    near(distance2d(pathPoint(path, d - 0.01), pathPoint(path, d + 0.01)), 0.02, 0.01, 'continuous at ' + d);
  }
  near(wrapAngle(pathHeading(path, path.turnToM + 10) - 90 * DEG), 0, 1e-9, 'flying the exit');
  const end = pathPoint(path, path.turnToM);
  near(end.x, SHORTLAKE.TURN_RADIUS_M, 1e-6, 'a right turn ends one radius east');
  assert.equal(planClimbOut(start, 0, 0, 9000, stillAir), null, 'too heavy to climb');
  assert.equal(planClimbOut(start, 0, 0, BASE_KG, createAir(() => Infinity)), null, 'will not lift off');
});

test('a departure needs water for the cautious run and must clear the ground beyond it', () => {
  const start = { x: 0, z: 0 };
  assert.ok(checkDeparture(openSea(), start, 0, 0, 2400, stillAir).ok, 'open sea');
  const shortWater = straightShore(-200, 1);
  const blocked = checkDeparture(shortWater, start, 0, 0, BASE_KG, stillAir);
  assert.equal(blocked.ok, false, 'land 200 m ahead');
  assert.equal(blocked.clearanceM, -Infinity, 'no water for the run');
  const wall = straightShore(-700, 1);
  const hit = checkDeparture(wall, start, 0, 0, BASE_KG, stillAir);
  assert.equal(hit.ok, false, 'a steep slope after 700 m of water');
  assert.ok(Number.isFinite(hit.clearanceM) && hit.clearanceM < SHORTLAKE.DEPARTURE_CLEARANCE_M);
});

test('the best exit turns away from a ridge ahead; a lower rim lets more cargo out', () => {
  assert.equal(exitHeadings(0).length, 1 + 2 * (SHORTLAKE.EXIT_TURN_MAX_DEG / SHORTLAKE.EXIT_TURN_STEP_DEG));
  const ridgeAhead = straightShore(-1000, 1);
  const start = { x: 0, z: 0 };
  assert.equal(checkDeparture(ridgeAhead, start, 0, 0, BASE_KG, stillAir).ok, false, 'straight at the ridge');
  const best = bestExit(ridgeAhead, start, 0, BASE_KG, -SHORTLAKE.CRATE_KG, stillAir);
  assert.ok(best, 'a turn gets out');
  assert.notEqual(wrapAngle(best.exitHeading), 0, 'not straight at the ridge');
  const low = bestExit(cappedLake(0, -300, 380, 0.3, 30), { x: 0, z: 30 }, 0, BASE_KG, -SHORTLAKE.CRATE_KG, stillAir);
  const high = bestExit(cappedLake(0, -300, 380, 0.3, 60), { x: 0, z: 30 }, 0, BASE_KG, -SHORTLAKE.CRATE_KG, stillAir);
  assert.ok(low && high, JSON.stringify({ low, high }));
  assert.ok(low.cargoKg > high.cargoKg, `${low.cargoKg} kg over the low rim vs ${high.cargoKg} kg over the high one`);
  assert.equal(bestExit(cappedLake(0, -300, 380, 0.3, 400), { x: 0, z: 30 }, 0, BASE_KG, -SHORTLAKE.CRATE_KG, stillAir), null, 'a deep pit');
});

test('a lake is found from an off-centre probe; open sea, big water and a low rim are not lakes', () => {
  const lake = roundLake(3000, 0, 350, 0.3);
  const found = probeLake(lake, { x: 3100, z: 80 });
  assert.ok(found, 'found');
  assert.ok(distance2d(found, { x: 3000, z: 0 }) < 40, `centred: ${found.x}, ${found.z}`);
  assert.equal(found.open, 0);
  near(found.lengthM, 700, 2 * SHORTLAKE.PROBE_STEP_M, 'longest stretch');
  assert.equal(probeLake(openSea(), { x: 0, z: 0 }), null);
  assert.equal(probeLake(roundLake(0, 0, 700, 0.3), { x: 0, z: 0 }), null, 'too long');
  assert.equal(probeLake(roundLake(0, 0, 350, 0.05), { x: 0, z: 0 }), null, 'no rising ground');
  assert.deepEqual(longestStretch([100, Infinity, 200, 300]), { lengthM: 300, spoke: 0 });
});

test('runs cross the lake both ways, keeping off the beaches', () => {
  const lake = probeLake(roundLake(0, 0, 350, 0.3), { x: 0, z: 0 });
  const runs = lakeRuns(lake);
  assert.equal(runs.length, SHORTLAKE.SPOKES);
  for (const run of runs) {
    near(distance2d(run.start, lake), 350 - SHORTLAKE.SHORE_KEEP_OFF_M, SHORTLAKE.PROBE_STEP_M, 'start off the beach');
    near(run.waterM, 700 - 2 * SHORTLAKE.SHORE_KEEP_OFF_M, 2 * SHORTLAKE.PROBE_STEP_M, 'water ahead');
  }
});

test('a pond job: the sure load from the best run, a little more waiting at the buoy', () => {
  const heightAt = cappedLake(0, 0, 380, 0.3, 45);
  const lake = probeLake(heightAt, { x: 0, z: 0 });
  const pond = planPond(heightAt, lake, BASE_KG, stillAir);
  assert.ok(pond, 'a job');
  assert.ok(pond.sureKg >= SHORTLAKE.CARGO_MIN_KG && pond.sureKg < SHORTLAKE.CARGO_MAX_KG, String(pond.sureKg));
  assert.equal(pond.decision, true);
  assert.equal(pond.offeredKg, offeredCargoKg(pond.sureKg));
  const run = pond.run;
  assert.ok(checkDeparture(heightAt, run.start, run.heading, run.exitHeading, BASE_KG + pond.sureKg, stillAir).ok, 'the sure load is sure');
  const buoy = buoyPoint(pond);
  near(distance2d(buoy, run.start), SHORTLAKE.BUOY_INTO_LAKE_M, 1e-9, 'buoy');
  assert.equal(offeredCargoKg(SHORTLAKE.CARGO_MAX_KG), SHORTLAKE.CARGO_MAX_KG, 'never more than the hold');
  assert.equal(planPond(cappedLake(0, 0, 380, 0.3, 400), lake, BASE_KG, stillAir), null, 'nothing gets out');
});

test('the survey: grid probes in the ring, one group per lake, the same answer every time', () => {
  const home = { x: 0, z: 0 };
  for (const probe of surveyProbes(home)) {
    const distanceM = distance2d(probe, home);
    assert.ok(distanceM >= SHORTLAKE.SEARCH_MIN_M && distanceM <= SHORTLAKE.SEARCH_MAX_M);
  }
  const world = counted(cappedLake(3000, 1000, 380, 0.3, 45));
  const groups = surveyLakes(world.heightAt, home);
  assert.equal(groups.length, 1, 'one lake');
  assert.ok(groups[0].length >= 1 && groups[0].length <= SHORTLAKE.CENTRES_PER_LAKE);
  assert.deepEqual(surveyLakes(world.heightAt, home), groups, 'deterministic');
  const ponds = planLakes(world.heightAt, groups, BASE_KG, stillAir);
  assert.equal(ponds.length, 1);
  assert.equal(choosePond(ponds, seededRand(1)), ponds[0]);
  assert.equal(choosePond([], seededRand(1)), null);
});

test('choosing: a pond with a decision beats an easy one, then the bigger sure load', () => {
  const easy = { decision: false, sureKg: 600 };
  const small = { decision: true, sureKg: 150 };
  const big = { decision: true, sureKg: 300 };
  assert.ok(isBetterPond(easy, null));
  assert.ok(isBetterPond(small, easy));
  assert.ok(!isBetterPond(easy, small));
  assert.ok(isBetterPond(big, small));
  for (let seed = 1; seed < 20; seed++) assert.notEqual(choosePond([easy, small, big], seededRand(seed)), easy);
  assert.equal(choosePond([easy], seededRand(1)), easy, 'an easy one when nothing else');
});

test('out of the lake, the share that got out, the load within limits and the planning wind', () => {
  const pond = { x: 0, z: 0 };
  assert.equal(isOut(pond, { x: 0, y: 200, z: -1000 }, 0), false, 'too close');
  assert.equal(isOut(pond, { x: 0, y: 40, z: -1400 }, 30), false, 'too low over the ground');
  assert.equal(isOut(pond, { x: 0, y: 80, z: -1400 }, 30), true);
  assert.equal(isOut(pond, { x: 0, y: 30, z: -1400 }, -20), true, 'over water');
  assert.equal(loadSharePercent(250, 300), 83);
  assert.equal(loadSharePercent(0, 0), 0);
  assert.equal(loadToOfferKg(350, 410), 350);
  assert.equal(loadToOfferKg(600, 410), 400, 'whole crates within the limit');
  assert.equal(loadToOfferKg(600, -20), 0);
  assert.deepEqual(windVelocity(null, UNITS.KT_PER_MS), { x: 0, z: 0 });
  const north = windVelocity({ speedKt: 10, gustKt: 14, fromDeg: 0, calm: false }, UNITS.KT_PER_MS);
  near(north.x, 0, 1e-9, 'x');
  near(north.z, 14 / UNITS.KT_PER_MS, 1e-9, 'from the north the air moves south, at the gust');
});

test('on the real terrain the survey finds lakes with a decision near home, quickly enough to run at a start', () => {
  const { terrainHeight } = loadTerrain();
  const begin = performance.now();
  const groups = surveyLakes(terrainHeight, { x: 0, z: 0 });
  const ponds = planLakes(terrainHeight, groups, BASE_KG, createAir(realRun));
  const ms = performance.now() - begin;
  const tight = ponds.filter(pond => pond.decision);
  assert.ok(tight.length >= 2, `${tight.length} tight lakes`);
  for (const pond of tight) {
    assert.ok(pond.sureKg >= SHORTLAKE.CARGO_MIN_KG);
    assert.ok(pond.offeredKg > pond.sureKg);
  }
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
});
