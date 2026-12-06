// A float on the ground (js/core/ground-contact-model.js): Coulomb friction that holds a float on a beach and lets
// it slide once pushed past the static limit, and the rule for running aground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/ground-contact-model.js');
const { defaultGroundContactConfig, createGroundGrip, releaseGroundGrip, groundContactForce, agroundReason } = globalThis;

const CFG = defaultGroundContactConfig();
const G = 9.81;
const out = () => ({ x: 0, y: 0, z: 0, slipping: false, loadN: 0 });

/** One point mass on flat or sloping ground (rise per metre slopeZ along z), pushed along +z by thrustN (reached over
    half a second, as an engine spools up), for seconds. */
function slide({ massKg = 300, thrustN = 0, slopeZ = 0, v0 = 0, seconds = 4, dt = 1 / 120 }) {
  const ground = z => z * slopeZ;
  const p = { x: 0, y: ground(0) + CFG.skinM - massKg * G / CFG.springNPerM, z: 0 }; // resting on the ground
  const v = { x: 0, y: 0, z: v0 };
  const grip = createGroundGrip();
  const f = out();
  let slipped = false, v1 = 0;
  for (let t = 0; t < seconds; t += dt) {
    groundContactForce(p, v, ground(p.z), 0, slopeZ, grip, CFG, f);
    slipped ||= f.slipping;
    v.x += f.x / massKg * dt;
    v.y += (f.y / massKg - G) * dt;
    v.z += (f.z + thrustN * Math.min(1, t / 0.5)) / massKg * dt;
    if (Math.abs(t - 1) < dt / 2) v1 = v.z;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
  }
  return { p, v, slipped, v1 };
}

test('friction: float keel on sand or gravel, static above kinetic', () => {
  assert.ok(CFG.staticFriction >= 0.5 && CFG.staticFriction <= 0.7);
  assert.ok(CFG.kineticFriction >= 0.5 && CFG.kineticFriction < CFG.staticFriction);
});

test('a float resting on flat ground carries its weight and stays put', () => {
  const r = slide({ seconds: 3 });
  assert.ok(Math.abs(r.p.z) < 0.005, `moved ${r.p.z} m`);
  assert.ok(Math.abs(r.v.y) < 0.01);
});

test('a push below the static limit holds it; above, it slides and kinetic friction brakes it', () => {
  const massKg = 300, weight = massKg * G;
  const held = slide({ massKg, thrustN: 0.6 * weight, seconds: 3 });
  assert.equal(held.slipped, false);
  assert.ok(Math.abs(held.p.z) < 0.1, `held, yet moved ${held.p.z} m`);
  const pushed = slide({ massKg, thrustN: 0.8 * weight, seconds: 2 });
  assert.equal(pushed.slipped, true);
  // sliding at full push: net 0.8 - 0.55 = 0.25 g forward, about 2.5 m/s gained in the second second
  const expected = (0.8 - CFG.kineticFriction) * G;
  assert.ok(Math.abs(pushed.v.z - pushed.v1 - expected) < 0.2, `gained ${pushed.v.z - pushed.v1} m/s, expected about ${expected}`);
});

test('a float sliding onto ground stops in about v^2 / (2 mu g)', () => {
  const v0 = 3;
  const r = slide({ v0, seconds: 3 });
  const expected = v0 * v0 / (2 * CFG.kineticFriction * G);
  assert.ok(Math.abs(r.v.z) < 0.05, `still at ${r.v.z} m/s`);
  assert.ok(Math.abs(r.p.z - expected) < 0.25, `stopped after ${r.p.z} m, expected about ${expected}`);
});

test('the slope: full power (45 % of the weight) cannot push a float up a hill, and it does not slide down a beach', () => {
  const massKg = 300, thrustN = 0.45 * massKg * G;
  const hill = slide({ massKg, thrustN, slopeZ: 0.3, seconds: 4 });
  assert.ok(hill.p.z < 0.1, `climbed ${hill.p.z} m up the hill`);
  const beach = slide({ massKg, slopeZ: 0.1, seconds: 4 });
  assert.ok(Math.abs(beach.p.z) < 0.02, `slid ${beach.p.z} m on a gentle beach`);
});

test('a released grip takes hold again where the float next touches', () => {
  const grip = createGroundGrip();
  const f = out();
  groundContactForce({ x: 0, y: -0.01, z: 0 }, { x: 0, y: 0, z: 0 }, 0, 0, 0, grip, CFG, f);
  assert.equal(grip.on, true);
  releaseGroundGrip(grip);
  assert.equal(grip.on, false);
  groundContactForce({ x: 5, y: -0.01, z: 2 }, { x: 0, y: 0, z: 0 }, 0, 0, 0, grip, CFG, f);
  assert.deepEqual([grip.x, grip.z], [5, 2]);
  assert.ok(Math.abs(f.x) < 1e-9 && Math.abs(f.z) < 1e-9, 'no pull back toward the old place');
});

test('running aground: dry floats that move more than a few metres, or sit on a steep bank', () => {
  const dt = 0.1;
  const run = (dry, speed, slope, seconds) => {
    const state = { dryRunM: 0, dryS: 0 };
    let reason = null;
    for (let t = 0; t < seconds - 1e-9 && !reason; t += dt) reason = agroundReason(state, dry, speed, slope, dt, CFG);
    return reason;
  };
  assert.equal(run(false, 5, 0.6, 10), null, 'a float with its stern in the water is never aground');
  assert.equal(run(true, 0, 0.1, 10), null, 'resting dry on a gentle beach');
  assert.equal(run(true, 2, 0.1, 10), 'Ran aground', 'pushed 3 m over dry ground');
  assert.equal(run(true, 0.2, 0.1, 10), null, 'creeping 2 m in 10 s');
  assert.equal(run(true, 0, 0.5, 0.5), null, 'a swell lifting the sterns clear for a moment');
  assert.equal(run(true, 0, 0.5, 2), 'Ran aground on a steep bank');
  const state = { dryRunM: 0, dryS: 0 };
  agroundReason(state, true, 2, 0, 1, CFG);
  agroundReason(state, false, 2, 0, 1, CFG);
  assert.deepEqual(state, { dryRunM: 0, dryS: 0 }, 'back in the water starts afresh');
});
