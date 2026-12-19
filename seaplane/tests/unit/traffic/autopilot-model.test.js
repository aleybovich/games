// The traffic pilot's hands: the signs of the control laws and their convergence on a toy aircraft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bankForHeadingDeg, createAutopilot, pathVsMs, primeAutopilot, stepAutopilot } from '../../../js/features/traffic/autopilot-model.js';
import { createTargets } from '../../../js/features/traffic/plan-model.js';
import { createFlight } from '../../../js/features/traffic/flight-model.js';
import { AUTOPILOT as A } from '../../../js/features/traffic/config.js';

function airborne() {
  const f = createFlight();
  Object.assign(f, { onWater: false, heightM: 300, kt: 95, iasMs: 48.9, gsMs: 48.9, headingDeg: 0, trackDeg: 0, throttle: 0.6 });
  return f;
}

function cruiseTargets(over) {
  return Object.assign(createTargets(), {
    lateral: 'air', headingDeg: 0, bankMaxDeg: 25, vertical: 'path', heightM: 300, vsRefMs: 0,
    speedBy: 'power', speedKt: 95, powerBase: 0.6, flaps: 0,
  }, over);
}

const out = () => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, trim: 0 });

test('the bank toward a heading: the side of the error, in proportion, within the limit', () => {
  assert.ok(bankForHeadingDeg(0, 10, 25, A) > 0, 'to the right');
  assert.ok(bankForHeadingDeg(0, 350, 25, A) < 0, 'to the left');
  assert.equal(bankForHeadingDeg(0, 120, 25, A), 25);
  assert.equal(bankForHeadingDeg(10, 10, 25, A), 0);
});

test('the bank is rolled in at a steady rate, the roll input commanding it (60° full input)', () => {
  const ap = primeAutopilot(createAutopilot(), airborne());
  const c = stepAutopilot(ap, airborne(), cruiseTargets({ headingDeg: 90 }), 0.5, A, out());
  assert.ok(Math.abs(ap.bankDeg - A.BANK_RATE_DEG_S * 0.5) < 1e-9);
  assert.ok(Math.abs(c.roll - ap.bankDeg / A.ROLL_FULL_BANK_DEG) < 1e-9);
});

test('on a path: below the height the stick comes back, above it goes forward', () => {
  const t = cruiseTargets();
  const low = airborne();
  low.heightM = 250;
  const ap1 = primeAutopilot(createAutopilot(), low);
  let c;
  for (let i = 0; i < 40; i++) c = stepAutopilot(ap1, low, t, 0.05, A, out());
  assert.ok(c.pitch > 0);
  const high = airborne();
  high.heightM = 350;
  const ap2 = primeAutopilot(createAutopilot(), high);
  for (let i = 0; i < 40; i++) c = stepAutopilot(ap2, high, t, 0.05, A, out());
  assert.ok(c.pitch < 0);
  assert.ok(pathVsMs(t, low, A) <= A.PATH_VS_MAX_MS && pathVsMs(t, low, A) > 0);
});

test('power: slow opens the throttle, fast closes it, at the lever rate', () => {
  const f = airborne();
  f.kt = 80;
  const ap = primeAutopilot(createAutopilot(), f);
  const c = stepAutopilot(ap, f, cruiseTargets(), 0.1, A, out());
  assert.ok(c.throttle > 0.6 && c.throttle <= 0.6 + A.THROTTLE_RATE_S * 0.1 + 1e-9);
  f.kt = 110;
  const ap2 = primeAutopilot(createAutopilot(), f);
  ap2.lastKt = 110;
  assert.ok(stepAutopilot(ap2, f, cruiseTargets(), 0.1, A, out()).throttle < 0.6);
});

test('on the water the rudder steers and the wings stay level', () => {
  const f = createFlight();
  Object.assign(f, { onWater: true, headingDeg: 0, trackDeg: 0, gsMs: 3 });
  const t = Object.assign(createTargets(), { lateral: 'water', headingDeg: 30, vertical: 'taxi', speedBy: 'taxi', taxiMs: 4 });
  const ap = primeAutopilot(createAutopilot(), f);
  const c = stepAutopilot(ap, f, t, 0.1, A, out());
  assert.ok(c.yaw > 0);
  assert.equal(c.roll, 0);
  assert.ok(c.throttle > 0, 'slower than the taxi speed: power on');
});

test('a held pitch input runs the trim wheel the same way; on the water it goes back to take-off trim', () => {
  const f = airborne();
  f.heightM = 250;
  const ap = primeAutopilot(createAutopilot(), f);
  for (let i = 0; i < 100; i++) stepAutopilot(ap, f, cruiseTargets(), 0.05, A, out());
  assert.ok(ap.trim > 0);
  f.onWater = true;
  const t = Object.assign(createTargets(), { lateral: 'water', vertical: 'taxi', speedBy: 'taxi', taxiMs: 0 });
  for (let i = 0; i < 400; i++) stepAutopilot(ap, f, t, 0.05, A, out());
  assert.equal(ap.trim, 0);
});

test('closed loop on a toy aircraft: the height and the heading are reached and held', () => {
  // toy: the vertical speed follows the pitch input, the bank follows the roll input, a coordinated turn
  const f = airborne();
  f.heightM = 220;
  f.headingDeg = 300;
  f.trackDeg = 300;
  const t = cruiseTargets({ heightM: 300, headingDeg: 40 });
  const ap = primeAutopilot(createAutopilot(), f);
  let bank = 0;
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 150; i++) {
    const c = stepAutopilot(ap, f, t, dt, A, out());
    f.vsMs += ((c.pitch + c.trim * 0.3) * 25 - f.vsMs) * dt / 1.5;
    f.heightM += f.vsMs * dt;
    bank += (c.roll * 60 - bank) * dt / 0.8;
    f.bankDeg = bank;
    f.headingDeg = (f.headingDeg + 9.81 * Math.tan(bank * Math.PI / 180) / f.iasMs * 180 / Math.PI * dt + 360) % 360;
    f.trackDeg = f.headingDeg;
  }
  assert.ok(Math.abs(f.heightM - 300) < 3, `height ${f.heightM}`);
  assert.ok(Math.abs(((f.headingDeg - 40 + 540) % 360) - 180) < 2, `heading ${f.headingDeg}`);
});
