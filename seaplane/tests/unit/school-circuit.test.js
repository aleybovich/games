// Landing school's circuit geometry and site choice (js/features/school/circuit-model.js, site-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../js/features/school/config.js';
import {
  angleDiffDeg, bearingDeg, circuitCorners, createCircuit, joinTrackDeg, offLineM, pathHeightM, remainingM,
  spokenHeading, takeoffStart, toLocal, toWorld, turnRadiusM,
} from '../../js/features/school/circuit-model.js';
import { chooseCircuit, circuitIsClear, landingDirections, plannedPath } from '../../js/features/school/site-model.js';

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what || 'value'}: ${actual} not within ${tolerance} of ${expected}`);

/** A seeded rand() in 0..1 (mulberry32). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('bearings: north is 0, east 90 (world -z is north), differences wrap', () => {
  assert.equal(bearingDeg(0, -1), 0);
  assert.equal(bearingDeg(1, 0), 90);
  assert.equal(bearingDeg(0, 1), 180);
  assert.equal(bearingDeg(-1, 0), 270);
  assert.equal(angleDiffDeg(10, 350), 20);
  assert.equal(angleDiffDeg(350, 10), -20);
  assert.equal(spokenHeading(4), '360°');
  assert.equal(spokenHeading(87), '090°');
  assert.equal(spokenHeading(266), '270°');
});

test('a left-hand circuit landing north: the legs turn left all the way round', () => {
  const c = createCircuit({ x: 100, z: 200, headingDeg: 0, side: 'left' }, CFG.CIRCUIT);
  assert.equal(c.legs.upwind.bearingDeg, 0);
  assert.equal(c.legs.crosswind.bearingDeg, 270);
  assert.equal(c.legs.downwind.bearingDeg, 180);
  assert.equal(c.legs.base.bearingDeg, 90);
  assert.equal(c.legs.final.bearingDeg, 0);
  // the downwind leg is to the west (left of north), WIDTH_M out
  const abeam = toWorld(c, 0, c.widthM, {});
  near(abeam.x, 100 - CFG.CIRCUIT.WIDTH_M, 1e-9, 'downwind x');
  near(abeam.z, 200, 1e-9, 'downwind z');
  const right = createCircuit({ x: 0, z: 0, headingDeg: 0, side: 'right' }, CFG.CIRCUIT);
  assert.equal(right.legs.crosswind.bearingDeg, 90);
  assert.equal(right.legs.downwind.bearingDeg, 180);
});

test('the circuit frame goes both ways, and the take-off starts on the lane before the touchdown point', () => {
  const c = createCircuit({ x: -300, z: 500, headingDeg: 237, side: 'left' }, CFG.CIRCUIT);
  const p = toWorld(c, 420, -180, {});
  const back = toLocal(c, p.x, p.z, {});
  near(back.along, 420, 1e-9);
  near(back.cross, -180, 1e-9);
  const start = toLocal(c, takeoffStart(c).x, takeoffStart(c).z, {});
  near(start.along, -CFG.CIRCUIT.TAKEOFF_BACK_M, 1e-9);
  near(start.cross, 0, 1e-9);
  const corners = circuitCorners(c);
  assert.equal(corners.length, 6);
  const last = toLocal(c, corners[5].x, corners[5].z, {});
  near(last.along, 0, 1e-9);
});

test('off the line: positive to the right, and the track to join turns back toward it', () => {
  const c = createCircuit({ x: 0, z: 0, headingDeg: 0, side: 'left' }, CFG.CIRCUIT);
  const final = c.legs.final;
  assert.ok(offLineM(final, 50, -500) > 0, 'east of a northbound final is right of it');
  near(offLineM(final, 50, -500), 50, 1e-9);
  const track = joinTrackDeg(final, 50, -500, 0.3, 25);
  near(angleDiffDeg(track, 0), -15, 1e-9, 'right of the line: turn left');
  near(angleDiffDeg(joinTrackDeg(final, -500, -500, 0.3, 25), 0), 25, 1e-9, 'capped');
});

test('the path down: circuit height until abeam, an even descent, then the glide path', () => {
  const c = createCircuit({ x: 0, z: 0, headingDeg: 0, side: 'left' }, CFG.CIRCUIT);
  near(pathHeightM(c, 'downwind', 300, c.widthM), c.heightM, 1e-9, 'before abeam');
  near(pathHeightM(c, 'downwind', 0, c.widthM), c.heightM, 1e-9, 'abeam');
  const finalTurn = pathHeightM(c, 'final', -c.finalM, 0);
  near(finalTurn, c.finalM * Math.tan(CFG.CIRCUIT.GLIDE_DEG * Math.PI / 180), 1e-9, 'top of the glide path');
  near(pathHeightM(c, 'final', 0, 0), 0, 1e-9, 'touchdown');
  // continuous where the legs meet, even when a turn starts early
  near(pathHeightM(c, 'downwind', -c.finalM, c.widthM), pathHeightM(c, 'base', -c.finalM, c.widthM), 1e-9, 'downwind / base');
  near(remainingM(c, 'base', -c.finalM, 0), remainingM(c, 'final', -c.finalM, 0), 1e-9, 'base / final');
  // and it only ever goes down
  let last = Infinity;
  for (let along = 0; along > -c.finalM; along -= 50) {
    const h = pathHeightM(c, 'downwind', along, c.widthM);
    assert.ok(h <= last + 1e-9);
    last = h;
  }
  assert.ok(turnRadiusM(40, 25) > 300 && turnRadiusM(40, 25) < 400);
});

test('landing directions: into the wind first and never more than 30° off it; any direction in a calm', () => {
  const rand = seeded(1);
  const windy = landingDirections({ calm: false, speedKt: 12, fromDeg: 270 }, rand, CFG.SITE);
  assert.equal(windy[0], 270);
  for (const d of windy) assert.ok(Math.abs(angleDiffDeg(d, 270)) <= CFG.SITE.INTO_WIND_MAX_DEG + 1e-9, `${d}`);
  const calm = landingDirections({ calm: false, speedKt: 2, fromDeg: 270 }, rand, CFG.SITE);
  assert.equal(calm.length, CFG.SITE.DIRECTIONS);
  assert.equal(landingDirections(null, rand, CFG.SITE).length, CFG.SITE.DIRECTIONS);
});

test('the site: open water and a clear circuit, into the wind; a fallback when there is no water', () => {
  // a sea with one hill: the circuit must keep clear of it
  const hill = { x: 1500, z: 0, r: 700, top: 400 };
  const heightAt = (x, z) => {
    const d = Math.hypot(x - hill.x, z - hill.z);
    return d < hill.r ? hill.top * (1 - d / hill.r) : -20;
  };
  const wind = { calm: false, speedKt: 15, fromDeg: 180 };
  const { circuit, found } = chooseCircuit(heightAt, { x: 0, z: 0 }, wind, seeded(7), CFG);
  assert.equal(found, true);
  assert.ok(Math.abs(angleDiffDeg(circuit.headingDeg, 180)) <= CFG.SITE.INTO_WIND_MAX_DEG, `lands on ${circuit.headingDeg}`);
  assert.ok(circuitIsClear(heightAt, circuit, CFG.SITE));
  for (const point of plannedPath(circuit, CFG.SITE)) {
    const p = toWorld(circuit, point.along, point.cross, {});
    assert.ok(heightAt(p.x, p.z) < point.heightM, 'the planned path is above the ground');
  }
  const dry = chooseCircuit(() => 50, { x: 10, z: 20 }, null, seeded(3), CFG);
  assert.equal(dry.found, false);
  assert.equal(dry.circuit.tdZ, 20 - CFG.SITE.FALLBACK_AHEAD_M);
});
