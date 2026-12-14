// node --test danang/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const B = createRequire(import.meta.url)('../js/bike-physics.js');

const run = (s, input, seconds, surface) => { for (let t = 0; t < seconds; t += 1 / 60) B.step(s, input, 1 / 60, surface); return s; };

test('full throttle reaches town speed quickly and tops out near 75-80 km/h', () => {
  const s = B.create();
  run(s, { throttle: 1 }, 4);
  assert.ok(s.speed * 3.6 > 35, `after 4 s: ${(s.speed * 3.6).toFixed(1)} km/h`);
  run(s, { throttle: 1 }, 40);
  assert.ok(s.speed * 3.6 > 70 && s.speed * 3.6 < 80, `top: ${(s.speed * 3.6).toFixed(1)} km/h`);
});

test('brakes stop it from 50 km/h within about 20 m and do not reverse it', () => {
  const s = B.create(); s.speed = 50 / 3.6;
  const z0 = s.z; run(s, { brake: 1 }, 0.4);
  assert.ok(s.speed >= 0);
  run(s, { brake: 1 }, 2.6);
  assert.ok(Math.abs(s.speed) < 0.01 || s.speed < 0, 'stopped');
  assert.ok(s.z - z0 < 22, `stopping distance ${(s.z - z0).toFixed(1)} m`);
});

test('holding brake at a standstill walks it backwards, slowly', () => {
  const s = B.create();
  run(s, { brake: 1 }, 2);
  assert.ok(s.speed < -0.5 && s.speed > -1.3, `reverse ${s.speed}`);
  run(s, { throttle: 1 }, 1);
  assert.ok(s.speed > 0, 'throttle rides forward again');
});

test('steering right turns right and leans right; the lean is held, not overdone', () => {
  const s = B.create(); s.speed = 10;
  run(s, { throttle: 0.4, steer: 1 }, 1.5);
  assert.ok(s.yaw < -0.3, `yaw ${s.yaw}`);          // right is lower yaw
  assert.ok(s.lean > 0.2 && s.lean <= B.PARAMS.maxLean + 1e-9, `lean ${s.lean}`);
  const turnRadius = Math.abs(s.speed / s.yawRate);
  assert.ok(turnRadius > 4 && turnRadius < 30, `radius ${turnRadius}`);
});

test('a slow U-turn fits an An Thuong street (7.5 m)', () => {
  const s = B.create(); s.speed = 2.2;
  run(s, { throttle: 0.15, steer: -1 }, 1);
  const r = Math.abs(s.speed / s.yawRate);
  assert.ok(2 * r < 7.5, `U-turn diameter ${(2 * r).toFixed(1)} m`);
});

test('sand slows you down', () => {
  const a = run(B.create(), { throttle: 1 }, 10), b = run(B.create(), { throttle: 1 }, 10, { drag: 2, vmax: 9 });
  assert.ok(b.speed < a.speed * 0.6);
});

test('a head-on hit stops it, a glancing one only slows it', () => {
  const a = B.create(); a.speed = 10; const ia = B.hit(a, 0, -1);
  assert.ok(ia > 9 && a.speed < 1);
  const b = B.create(); b.speed = 10; B.hit(b, -0.95, -0.3);
  assert.ok(b.speed > 6);
});
