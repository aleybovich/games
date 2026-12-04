import test from 'node:test';
import assert from 'node:assert/strict';
import { KT_PER_MS, SHELTER_RULE, TERRAIN, TERRAIN_BUDGET } from '../../js/features/wind/config.js';
import { overrideConditions } from '../../js/features/wind/conditions-model.js';
import {
  createTerrainEffects, createTerrainTracker, slopeAlongWind, smoothstep, surfaceShelter,
} from '../../js/features/wind/terrain-model.js';
import { createWindField } from '../../js/features/wind/wind-field-model.js';

const STEP_S = 1 / 120;
const SEA_BED_M = -30;

/* ---- synthetic terrain ---- */
const openSea = () => SEA_BED_M;
/** Land `heightM` high everywhere west of x = 0, sea to the east. */
const westCoast = heightM => x => (x < 0 ? heightM : SEA_BED_M);
/** A ridge running north-south along x = 0: 600 m high, 1200 m from foot to crest. */
const ridge = x => Math.max(SEA_BED_M, 600 - Math.abs(x) * 0.5);

const EAST = [1, 0]; // a west wind: the air moves toward +x
const WEST = [-1, 0];

test('the shelter rule has the agreed constants', () => {
  assert.deepEqual([...SHELTER_RULE.distancesM], [60, 150, 350, 700, 1200]);
  assert.equal(SHELTER_RULE.heightCapM, 8);
  assert.equal(SHELTER_RULE.ratioOpen, 0.002);
  assert.equal(SHELTER_RULE.ratioCalm, 0.025);
});

test('shelter: none on open water, none without a wind direction, none from land downwind', () => {
  assert.equal(surfaceShelter(openSea, 0, 0, ...EAST), 0);
  assert.equal(surfaceShelter(westCoast(50), 100, 0, 0, 0), 0);
  assert.equal(surfaceShelter(westCoast(50), 100, 0, ...WEST), 0, 'the land is downwind');
});

test('shelter: full close under a shore, fading with distance from it, by the rule', () => {
  const shore = westCoast(50);
  const at = distanceM => surfaceShelter(shore, distanceM, 0, ...EAST);
  assert.equal(at(30), 1, '30 m off: the 60 m probe hits land, 8 / 60');
  assert.equal(at(100), 1, '100 m off: 8 / 150');
  assert.ok(Math.abs(at(300) - smoothstep(0.002, 0.025, 8 / 350)) < 1e-12);
  assert.ok(Math.abs(at(600) - smoothstep(0.002, 0.025, 8 / 700)) < 1e-12);
  assert.ok(Math.abs(at(1000) - smoothstep(0.002, 0.025, 8 / 1200)) < 1e-12);
  assert.equal(at(1300), 0, 'beyond the farthest probe');
  assert.ok(at(100) > at(300) && at(300) > at(600) && at(600) > at(1000) && at(1000) > 0);
});

test('shelter: height is capped at 8 m, low ground shelters less, the direction may have any length', () => {
  assert.equal(surfaceShelter(westCoast(800), 600, 0, ...EAST), surfaceShelter(westCoast(8), 600, 0, ...EAST));
  assert.ok(surfaceShelter(westCoast(2), 100, 0, ...EAST) < surfaceShelter(westCoast(8), 100, 0, ...EAST));
  assert.equal(surfaceShelter(westCoast(8), 300, 0, 25, 0), surfaceShelter(westCoast(8), 300, 0, 1, 0));
});

test('slope along the wind: positive on the windward side of a ridge, negative in its lee, zero over the sea', () => {
  assert.ok(Math.abs(slopeAlongWind(ridge, -600, 0, ...EAST) - 0.5) < 1e-9, 'windward: the ground rises downwind');
  assert.ok(Math.abs(slopeAlongWind(ridge, 600, 0, ...EAST) + 0.5) < 1e-9, 'lee: the ground falls away downwind');
  assert.ok(Math.abs(slopeAlongWind(ridge, 600, 0, ...WEST) - 0.5) < 1e-9, 'the other wind swaps the sides');
  assert.equal(slopeAlongWind(openSea, 0, 0, ...EAST), 0);
  assert.equal(slopeAlongWind(x => x * 3, 2000, 0, ...EAST), TERRAIN.slopeLimit, 'cliffs count as the limit');
});

test('lift on the windward slope, sink and turbulence in the lee, nothing at the surface', () => {
  const effects = createTerrainEffects({ heightAt: ridge });
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const groundAt = x => Math.max(0, ridge(x));
  const windward = { ...effects.evaluate(-600, groundAt(-600) + 100, 0, ...EAST, out) };
  const lee = { ...effects.evaluate(600, groundAt(600) + 100, 0, ...EAST, out) };
  assert.ok(windward.lift > 0.2, `windward lift ${windward.lift} of the wind speed`);
  assert.equal(windward.turbulence, 0);
  assert.ok(Math.abs(lee.lift + windward.lift) < 1e-12, 'the lee sinks as much as the windward side lifts');
  assert.ok(lee.turbulence > 0.6, `lee turbulence ${lee.turbulence}`);
  assert.ok(lee.heave > 0.5 && lee.heave <= lee.turbulence, `up and down gusts in the lee ${lee.heave}`);
  const onTheGround = effects.evaluate(-600, groundAt(-600), 0, ...EAST, out);
  assert.equal(onTheGround.lift, 0, 'the air cannot blow through the ground');
  const onTheLeeGround = effects.evaluate(600, groundAt(600), 0, ...EAST, out);
  assert.ok(onTheLeeGround.turbulence > 0.9 && onTheLeeGround.heave === 0, 'gusty on the lee ground, but not up and down');
});

test('lift and turbulence die away with height above the ground', () => {
  const effects = createTerrainEffects({ heightAt: ridge });
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const liftAt = aboveM => effects.evaluate(-600, 300 + aboveM, 0, ...EAST, out).lift;
  const turbulenceAt = aboveM => effects.evaluate(600, 300 + aboveM, 0, ...EAST, out).turbulence;
  assert.ok(liftAt(100) > liftAt(400) && liftAt(400) > liftAt(1200));
  assert.ok(liftAt(1200) < 0.02);
  assert.ok(turbulenceAt(50) > turbulenceAt(600));
  assert.ok(liftAt(5) < liftAt(60), 'and build up from nothing over the first metres');
});

test('shelter is felt near the surface and has faded out above it', () => {
  const effects = createTerrainEffects({ heightAt: westCoast(50) });
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const shelterAt = heightM => effects.evaluate(100, heightM, 0, ...EAST, out).shelter;
  assert.equal(shelterAt(2), 1);
  assert.equal(shelterAt(TERRAIN.shelterFullBelowM), 1);
  assert.ok(shelterAt(30) > 0 && shelterAt(30) < 1);
  assert.equal(shelterAt(TERRAIN.shelterGoneAboveM), 0);
  assert.equal(shelterAt(500), 0);
});

test('a shelter function supplied by the world is used instead of the built-in rule', () => {
  const calls = [];
  const effects = createTerrainEffects({
    heightAt: openSea,
    shelterAt: (x, z, dirX, dirZ) => {
      calls.push([x, z, dirX, dirZ]);
      return 0.5;
    },
  });
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  assert.equal(effects.evaluate(7, 2, 9, ...EAST, out).shelter, 0.5);
  assert.deepEqual(calls, [[7, 9, 1, 0]]);
});

test('the tracker looks at the terrain ten times a second, not on every step, and never steps', () => {
  let heightSamples = 0;
  const counted = x => {
    heightSamples++;
    return ridge(x);
  };
  const effects = createTerrainEffects({ heightAt: counted });
  const tracker = createTerrainTracker(effects);
  const exact = createTerrainEffects({ heightAt: ridge });
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const truth = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  let previousLift = null;
  let largestStep = 0;
  let largestError = 0;
  const seconds = 30;
  for (let step = 0; step < seconds * 120; step++) {
    const timeS = step * STEP_S;
    const x = -750 + 50 * timeS; // flying east over the ridge at 50 m/s, 150 m above the crest
    tracker.at(x, 750, 0, ...EAST, timeS, out);
    exact.evaluate(x, 750, 0, ...EAST, truth);
    if (previousLift !== null) largestStep = Math.max(largestStep, Math.abs(out.lift - previousLift));
    previousLift = out.lift;
    largestError = Math.max(largestError, Math.abs(out.lift - truth.lift));
  }
  const looksAtMost = seconds / TERRAIN_BUDGET.refreshS + 1;
  assert.ok(tracker.looks() > looksAtMost * 0.9 && tracker.looks() <= looksAtMost, `${tracker.looks()} looks in ${seconds} s`);
  assert.ok(heightSamples <= tracker.looks() * 10, `${heightSamples / tracker.looks()} height samples per look`);
  assert.ok(largestStep < 0.01, `largest change in one step ${largestStep}`);
  assert.ok(largestError < 0.05, `lags the exact value by at most ${largestError}`);
});

test('the tracker starts afresh after a jump or when time runs backwards', () => {
  const effects = createTerrainEffects({ heightAt: ridge });
  const tracker = createTerrainTracker(effects);
  const out = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const truth = { shelter: 0, lift: 0, turbulence: 0, heave: 0 };
  const assertExact = (x, label) => {
    effects.evaluate(x, 500, 0, ...EAST, truth);
    assert.ok(Math.abs(out.lift - truth.lift) < 1e-12 && Math.abs(out.turbulence - truth.turbulence) < 1e-12, label);
    assert.notEqual(truth.lift, 0);
  };
  tracker.at(-600, 500, 0, ...EAST, 10, out);
  assertExact(-600, 'the first look is exact');
  tracker.at(600, 500, 0, ...EAST, 10.01, out); // a kilometre away one step later: a reset
  assertExact(600, 'exact after a jump');
  tracker.at(-600, 500, 0, ...EAST, 0, out); // the clock was set back
  assertExact(-600, 'exact after the clock was set back');
  assert.equal(tracker.looks(), 3);
});

/* ---- the wind field with terrain ---- */

function fieldOver(heightAt, speedKt, terrainScale) {
  const effects = createTerrainEffects({ heightAt });
  const tracker = createTerrainTracker(effects);
  const field = createWindField({ terrain: { tracked: tracker.at, exact: effects.evaluate } });
  field.setConditions(overrideConditions({ speedKt, fromDeg: 270 }), 0, terrainScale);
  return field;
}

test('wind field: in the lee of a shore the surface wind drops; aloft and on open water it does not', () => {
  const field = fieldOver(westCoast(50), 20, 1);
  const out = { x: 0, y: 0, z: 0 };
  const speedAt = (x, y) => Math.hypot(field.sampleExact(x, y, 0, 5, out).x, out.z) * KT_PER_MS;
  // (the drop behind the shore also stirs the air a little, hence the margins)
  assert.ok(Math.abs(speedAt(100, 2) - 20 * (1 - TERRAIN.shelterMaxReduction)) < 0.5, `in the lee ${speedAt(100, 2)} kt`);
  assert.ok(Math.abs(speedAt(100, 200) - 20) < 1.5, `above the shelter ${speedAt(100, 200)} kt`);
  assert.ok(Math.abs(speedAt(3000, 2) - 20) < 1e-9, 'far out on open water');
  assert.ok(speedAt(600, 2) > speedAt(100, 2) && speedAt(600, 2) < 20, 'partly sheltered in between');
});

test('wind field: lift and sink scale with the wind speed and with the level', () => {
  const out = { x: 0, y: 0, z: 0 };
  const verticalAt = (field, x) => field.sampleExact(x, Math.max(0, ridge(x)) + 100, 0, 5, out).y;
  const WINDWARD_X = -600;
  const LEE_X = 600;
  const strong = fieldOver(ridge, 20, 1);
  const light = fieldOver(ridge, 10, 1);
  const easy = fieldOver(ridge, 20, 0.4);
  const up = verticalAt(strong, WINDWARD_X);
  assert.ok(up > 2 && up < 4, `20 kt on a steep windward slope lifts at ${up} m/s`);
  assert.ok(Math.abs(verticalAt(light, WINDWARD_X) - up / 2) < 1e-9, 'half the wind, half the lift');
  assert.ok(Math.abs(verticalAt(easy, WINDWARD_X) - up * 0.4) < 1e-9, 'mild in Easy');
  const samples = [];
  for (let t = 0; t < 120; t += 0.5) samples.push(strong.sampleExact(LEE_X, 400, 0, t, out).y);
  const meanSink = samples.reduce((sum, v) => sum + v, 0) / samples.length;
  assert.ok(meanSink < -1.5, `the lee sinks at ${meanSink} m/s on average`);
  assert.ok(Math.max(...samples) - Math.min(...samples) > 1, 'and is turbulent');
  assert.equal(verticalAt(fieldOver(openSea, 20, 1), 0), 0, 'no vertical wind over open water');
});

test('wind field: the aircraft sampler agrees with the exact one when it holds still', () => {
  const field = fieldOver(ridge, 20, 1);
  const tracked = { x: 0, y: 0, z: 0 };
  const exact = { x: 0, y: 0, z: 0 };
  field.sample(-600, 400, 0, 5, tracked);
  field.sampleExact(-600, 400, 0, 5, exact);
  assert.deepEqual(tracked, exact);
});
