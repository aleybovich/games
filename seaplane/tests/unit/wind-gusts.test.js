import test from 'node:test';
import assert from 'node:assert/strict';
import { GUST } from '../../js/features/wind/config.js';
import { latticeValue, layeredNoise2, sampleGusts, valueNoise1, valueNoise2 } from '../../js/features/wind/gust-model.js';

const STEP_S = 1 / 120;

function statsOf(values) {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return { mean, deviation: Math.sqrt(variance), min: Math.min(...values), max: Math.max(...values) };
}

test('lattice values are repeatable, within -1..1 and spread out', () => {
  const values = [];
  for (let i = -200; i < 200; i++) values.push(latticeValue(i, i * 3 + 1, 99));
  assert.equal(latticeValue(5, -7, 99), latticeValue(5, -7, 99));
  assert.notEqual(latticeValue(5, -7, 99), latticeValue(5, -7, 100));
  const stats = statsOf(values);
  assert.ok(stats.min >= -1 && stats.max < 1);
  assert.ok(Math.abs(stats.mean) < 0.12, `mean ${stats.mean}`);
  assert.ok(stats.deviation > 0.45 && stats.deviation < 0.7, `deviation ${stats.deviation}`);
});

test('noise hits the lattice values at whole numbers and stays between its neighbours', () => {
  assert.equal(valueNoise1(4, 7), latticeValue(4, 0, 7));
  assert.equal(valueNoise2(4, -2, 7), latticeValue(4, -2, 7));
  const a = latticeValue(4, 0, 7);
  const b = latticeValue(5, 0, 7);
  const mid = valueNoise1(4.5, 7);
  assert.ok(Math.abs(mid - (a + b) / 2) < 1e-12);
});

test('noise is smooth: a small step changes it only a little', () => {
  let largestStep = 0;
  for (let i = 0; i < 4000; i++) {
    const x = i * 0.01;
    largestStep = Math.max(largestStep, Math.abs(layeredNoise2(x + 0.01, 3.3, 5) - layeredNoise2(x, 3.3, 5)));
  }
  assert.ok(largestStep < 0.06, `largest step ${largestStep}`);
});

test('gusts seen from a moored aircraft: bounded, centred, and changing gently from step to step', () => {
  const frame = { dirX: 1, dirZ: 0, advectMs: 8, seed: 11 };
  const out = { speed: 0, veer: 0, lift: 0 };
  const speeds = [];
  let largestStep = 0;
  let previous = sampleGusts(frame, 100, -50, 0, out).speed;
  for (let step = 1; step <= 120 * 600; step++) {
    const now = sampleGusts(frame, 100, -50, step * STEP_S, out).speed;
    largestStep = Math.max(largestStep, Math.abs(now - previous));
    previous = now;
    if (step % 12 === 0) speeds.push(now);
  }
  const stats = statsOf(speeds);
  assert.ok(stats.min >= -1 && stats.max <= 1);
  assert.ok(Math.abs(stats.mean) < 0.15, `mean ${stats.mean}`);
  assert.ok(stats.deviation > 0.2 && stats.deviation < 0.5, `deviation ${stats.deviation}`);
  assert.ok(stats.max > 0.5 && stats.min < -0.5, 'real gusts and real lulls occur');
  assert.ok(largestStep < 0.01, `largest change in one physics step ${largestStep}`);
});

test('gusts still come and go in a dead calm, and the three channels are unrelated', () => {
  const frame = { dirX: 0, dirZ: -1, advectMs: 0, seed: 3 };
  const out = { speed: 0, veer: 0, lift: 0 };
  const speeds = [];
  const veers = [];
  for (let t = 0; t < 400; t += 0.5) {
    sampleGusts(frame, 0, 0, t, out);
    speeds.push(out.speed);
    veers.push(out.veer);
  }
  assert.ok(statsOf(speeds).deviation > 0.2);
  const speedStats = statsOf(speeds);
  const veerStats = statsOf(veers);
  let covariance = 0;
  for (let i = 0; i < speeds.length; i++) covariance += (speeds[i] - speedStats.mean) * (veers[i] - veerStats.mean);
  const correlation = covariance / speeds.length / (speedStats.deviation * veerStats.deviation);
  assert.ok(Math.abs(correlation) < 0.3, `correlation ${correlation}`);
});

test('the pattern travels with the wind: downstream sees the same gust one travel time later', () => {
  const frame = { dirX: 0.6, dirZ: 0.8, advectMs: 10, seed: 21 };
  const here = { speed: 0, veer: 0, lift: 0 };
  const there = { speed: 0, veer: 0, lift: 0 };
  const travelS = 1;
  const distanceM = frame.advectMs * travelS;
  let largestGap = 0;
  let largestChange = 0;
  for (let t = 0; t < 60; t += 0.7) {
    sampleGusts(frame, 0, 0, t, here);
    sampleGusts(frame, frame.dirX * distanceM, frame.dirZ * distanceM, t + travelS, there);
    largestGap = Math.max(largestGap, Math.abs(here.speed - there.speed));
    sampleGusts(frame, 0, 0, t + travelS, there);
    largestChange = Math.max(largestChange, Math.abs(here.speed - there.speed));
  }
  assert.ok(largestGap < 0.3, `carried gust differs by ${largestGap}`);
  assert.ok(largestGap < largestChange, 'the gust is carried along rather than replaced');
  assert.ok(GUST.evolveS > travelS);
});
