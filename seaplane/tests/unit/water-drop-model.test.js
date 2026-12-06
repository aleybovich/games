// The water bomber's drop (js/core/water-drop-model.js): how the load falls, where it lands, how much of the fire
// it wets and what the pilot is told. Includes the owner's report: a drop released clearly short of the fire used
// to complete the mission.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/water-drop-model.js');
const {
  defaultWaterDropConfig, dropAt, dropRelease, dropTrack, dropFallTime, dropImpact, dropMiss, fireCoverage,
  fireAfterDrop, dropMissText, judgeDrop,
} = globalThis;

const CFG = defaultWaterDropConfig();
const FLAT = () => 0;
const FIRE = { x: 0, z: 0 };
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what || 'value'}: ${a} is not within ${tolerance} of ${b}`);

/** A level release flying north (toward -z) at `speed` m/s, `aglM` above flat ground, from (x, z). */
function releaseNorth(x, z, aglM = 80, speed = 50, air = [0, 0]) {
  return dropRelease({ x, y: aglM + CFG.hatchBelowM, z }, { x: 0, y: 0, z: -speed }, air[0], air[1], CFG);
}

/** Releases `shortM` before the fire and `rightM` to the right of it, flying north; returns the verdict. */
function dropNorth(shortM, rightM = 0, aglM = 80, speed = 50, strength = 1) {
  const impact = dropImpact(releaseNorth(rightM, shortM, aglM, speed), FLAT, CFG);
  return { impact, verdict: judgeDrop(impact, FIRE, strength, CFG) };
}

/** How far ahead of the release point the water lands, for a level release over flat ground. */
const throwOf = (aglM = 80, speed = 50) => dropImpact(releaseNorth(0, 0, aglM, speed), FLAT, CFG).throwM;

test('the load leaves with the aircraft\'s velocity over the ground, plus a little sink', () => {
  const release = dropRelease({ x: 10, y: 100, z: 20 }, { x: 30, y: -2, z: -40 }, 3, 4, CFG);
  assert.deepEqual(release, { x: 10, y: 100 - CFG.hatchBelowM, z: 20, vx: 30, vy: -2 - CFG.sinkMs, vz: -40, ax: 3, az: 4 });
  const at = dropAt(release, 0, CFG, {});
  assert.deepEqual([at.x, at.y, at.z, at.vx, at.vy, at.vz], [10, 98.5, 20, 30, -5, -40]);
});

test('the closed-form path is the path of gravity and drag toward the air, stepped finely', () => {
  const release = dropRelease({ x: 0, y: 300, z: 0 }, { x: 35, y: 4, z: -30 }, -6, 5, CFG);
  let x = release.x, y = release.y, z = release.z, vx = release.vx, vy = release.vy, vz = release.vz;
  const dt = 1e-4;
  for (let i = 0; i < 60000; i++) {
    vx += -CFG.dragPerS * (vx - release.ax) * dt;
    vz += -CFG.dragPerS * (vz - release.az) * dt;
    vy += (-CFG.gravityMs2 - CFG.dragPerS * vy) * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
  }
  const at = dropAt(release, 6, CFG, {});
  near(at.x, x, 0.02, 'x');
  near(at.y, y, 0.02, 'y');
  near(at.z, z, 0.02, 'z');
  near(at.vy, vy, 0.01, 'vy');
});

test('the water loses its forward speed: it lands well short of where a vacuum throw would put it', () => {
  const impact = dropImpact(releaseNorth(0, 0, 80, 50), FLAT, CFG);
  const vacuum = 50 * Math.sqrt(2 * 80 / 9.8);
  assert.ok(impact.throwM > 60 && impact.throwM < 0.8 * vacuum, `throw ${impact.throwM} m, vacuum ${vacuum} m`);
  near(impact.x, 0, 1e-9, 'no drift sideways in still air');
  assert.ok(impact.z < 0, 'it lands ahead of the aircraft');
  near(impact.y, 0, 0.01, 'on the ground');
  assert.deepEqual([impact.trackX, impact.trackZ], [0, -1]);
});

test('lower and slower throws less far; higher and faster farther', () => {
  assert.ok(throwOf(30, 40) < throwOf(80, 40));
  assert.ok(throwOf(80, 40) < throwOf(80, 60));
  assert.ok(throwOf(80, 60) < throwOf(200, 60));
});

test('it lands on the terrain, not at sea level: a slope ahead catches it early', () => {
  const release = releaseNorth(0, 0, 80, 50);
  const slope = (x, z) => Math.max(0, -z - 40); // rising to the north from 40 m ahead
  const flat = dropImpact(release, FLAT, CFG);
  const hill = dropImpact(release, slope, CFG);
  assert.ok(hill.t < flat.t && hill.throwM < flat.throwM);
  near(hill.y, slope(hill.x, hill.z), 0.05, 'on the slope');
  assert.ok(hill.y > 10);
});

test('a release on the ground lands at once; one that never reaches the ground is given up', () => {
  assert.equal(dropFallTime(releaseNorth(0, 0, 0, 30), () => 5, CFG), 0);
  assert.equal(dropFallTime(releaseNorth(0, 0, 80, 30), () => -1e6, CFG), CFG.maxFallS);
});

test('the wind carries the falling water: a wind from the left puts it down to the right', () => {
  const still = dropImpact(releaseNorth(0, 0, 80, 50), FLAT, CFG);
  const windy = dropImpact(releaseNorth(0, 0, 80, 50, [10, 0]), FLAT, CFG); // air moving east at 10 m/s
  assert.ok(windy.x > 15, `carried ${windy.x} m east`);
  const miss = dropMiss(windy, { x: still.x, z: still.z });
  assert.ok(miss.crossM > 15, 'right of the still-air point for an aircraft flying north');
  near(windy.t, still.t, 1e-9, 'the fall takes as long');
});

test('the miss is measured along and across the aircraft\'s track, whatever the heading', () => {
  const east = { x: 100, z: 0, trackX: 1, trackZ: 0 };
  assert.deepEqual(dropMiss(east, { x: 150, z: 0 }), { alongM: -50, crossM: 0, distM: 50 });
  assert.deepEqual(dropMiss(east, { x: 60, z: 0 }), { alongM: 40, crossM: 0, distM: 40 });
  // flying east, south (+z) is on the right
  assert.deepEqual(dropMiss(east, { x: 100, z: -30 }), { alongM: 0, crossM: 30, distM: 30 });
  // flying north, east (+x) is on the right
  const north = { x: -20, z: 0, trackX: 0, trackZ: -1 };
  assert.equal(dropMiss(north, FIRE).crossM, -20);
  assert.deepEqual(dropTrack({ vx: 0, vz: 0 }), { x: 0, z: -1 });
  const diagonal = dropTrack({ vx: 30, vz: 40 });
  near(diagonal.x, 0.6, 1e-12);
  near(diagonal.z, 0.8, 1e-12);
});

test('coverage: all of the fire under the middle of the patch, none outside it, part at its edge', () => {
  const at = (alongM, crossM) => fireCoverage({ alongM, crossM }, CFG);
  assert.equal(at(0, 0), 1);
  assert.equal(at(-30, 0), 1);
  assert.equal(at(0, 10), 1);
  assert.equal(at(-(CFG.footHalfLengthM + CFG.fireRadiusM + 1), 0), 0);
  assert.equal(at(CFG.footHalfLengthM + CFG.fireRadiusM + 1, 0), 0);
  assert.equal(at(0, CFG.footHalfWidthM + CFG.fireRadiusM + 1), 0);
  assert.equal(at(0, -(CFG.footHalfWidthM + CFG.fireRadiusM + 1)), 0);
  // with its middle on the patch's rim the fire is partly wet: a little under half, the rim curving away
  near(at(-CFG.footHalfLengthM, 0), 0.4, 0.1, 'at the end of the patch');
  near(at(0, CFG.footHalfWidthM), 0.45, 0.1, 'at its side');
  // falls steadily as the patch moves away
  let last = 1;
  for (let along = 0; along <= 80; along += 5) {
    const c = at(along, 0);
    assert.ok(c <= last, `coverage rises at ${along} m`);
    last = c;
  }
  assert.equal(at(-40, 12), at(40, -12), 'the same either side');
});

test('the owner\'s case: released clearly short of the fire, the water lands short and the fire burns on', () => {
  // DROP pressed 220 m before the fire, 80 m above it, at 50 m/s. The old task threw the water
  // 0.75 * v * sqrt(2 h / g) = 151 m ahead in a vacuum and called anything within 110 m a direct hit.
  const { impact, verdict } = dropNorth(220);
  assert.ok(impact.throwM < 140, `the water goes ${impact.throwM} m`);
  assert.ok(verdict.miss.alongM < -80, `it lands ${-verdict.miss.alongM} m short`);
  near(verdict.miss.crossM, 0, 1e-9);
  assert.equal(verdict.coverage, 0);
  assert.equal(verdict.hit, false);
  assert.equal(verdict.out, false, 'the mission is not complete');
  assert.equal(verdict.strength, 1, 'the fire is as strong as before');
  assert.equal(verdict.text, `Missed: short by ${Math.round(-verdict.miss.alongM)} m. Scoop again`);
});

test('released over the fire itself, the water carries past it: long', () => {
  const { verdict } = dropNorth(0);
  assert.ok(verdict.miss.alongM > 80);
  assert.equal(verdict.coverage, 0);
  assert.equal(verdict.out, false);
  assert.equal(verdict.text, `Missed: long by ${Math.round(verdict.miss.alongM)} m. Scoop again`);
});

test('released at the right moment but well to the side: a miss, left or right', () => {
  const right = dropNorth(throwOf(), 70).verdict;
  near(right.miss.crossM, 70, 1e-6);
  assert.equal(right.coverage, 0);
  assert.equal(right.out, false);
  assert.equal(right.text, 'Missed: right by 70 m. Scoop again');
  const left = dropNorth(throwOf(), -70).verdict;
  assert.equal(left.out, false);
  assert.equal(left.text, 'Missed: left by 70 m. Scoop again');
});

test('released so the water lands on the fire: out in one drop', () => {
  const { verdict } = dropNorth(throwOf());
  near(verdict.miss.distM, 0, 0.05);
  assert.equal(verdict.coverage, 1);
  assert.equal(verdict.out, true);
  assert.equal(verdict.strength, 0);
  assert.equal(verdict.text, 'Hit: the fire is out');
  // fair, not pixel-perfect: 30 m early or late and 15 m to the side still does it
  for (const [early, side] of [[30, 0], [-30, 0], [0, 15], [25, -12]]) {
    assert.equal(dropNorth(throwOf() + early, side).verdict.out, true, `early ${early} m, side ${side} m`);
  }
});

test('a glancing drop wets part of the fire: it weakens, and a second one finishes it', () => {
  const first = dropNorth(throwOf(), 34).verdict;
  assert.ok(first.coverage > 0.1 && first.coverage < CFG.outCoverage, `coverage ${first.coverage}`);
  assert.equal(first.hit, true);
  assert.equal(first.out, false);
  near(first.strength, 1 - first.coverage / CFG.outCoverage, 1e-12);
  assert.equal(first.text, 'Partly on the fire (right by 34 m). Scoop again');
  const second = dropNorth(throwOf(), 20, 80, 50, first.strength).verdict;
  assert.equal(second.out, true);
});

test('water that misses never weakens the fire, however many drops', () => {
  let strength = 1;
  for (let i = 0; i < 20; i++) strength = dropNorth(220, 0, 80, 50, strength).verdict.strength;
  assert.equal(strength, 1);
  assert.equal(fireAfterDrop(0.5, 0, CFG), 0.5);
  assert.equal(fireAfterDrop(1, CFG.outCoverage, CFG), 0);
  assert.equal(fireAfterDrop(0.3, 1, CFG), 0);
});

test('the words: the larger parts of the miss, nothing for a few metres', () => {
  const text = (alongM, crossM) => dropMissText({ alongM, crossM }, CFG);
  assert.equal(text(-120, 0), 'short by 120 m');
  assert.equal(text(40, 3), 'long by 40 m');
  assert.equal(text(-4, -30), 'left by 30 m');
  assert.equal(text(-120.4, 30.6), 'short by 120 m, right by 31 m');
  assert.equal(text(5, -5), 'on target');
});
