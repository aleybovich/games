import test from 'node:test';
import assert from 'node:assert/strict';
import { TAKEOFF_REF_MASS_KG, TAKEOFF_REF_RUN_M } from '../../js/features/aircraft/config.js';
import { estimateTakeoffRunM, liftoffAirspeedMs, stillAirRunM, windRunFactor } from '../../js/features/aircraft/takeoff-model.js';

const close = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what || ''} ${actual} vs ${expected}`);

test('at the reference mass the still-air run is the reference figure', () => {
  for (let notch = 0; notch < TAKEOFF_REF_RUN_M.length; notch++) {
    close(stillAirRunM(TAKEOFF_REF_MASS_KG, notch, 1), TAKEOFF_REF_RUN_M[notch], 1e-9, `notch ${notch}`);
  }
});

test('heavier is longer, more than in proportion; flaps shorten the run', () => {
  const light = stillAirRunM(1700, 1, 1);
  const ref = stillAirRunM(1900, 1, 1);
  const heavy = stillAirRunM(2300, 1, 1);
  assert.ok(light < ref && ref < heavy);
  assert.ok(heavy / ref > 2300 / 1900, 'grows faster than the mass');
  assert.ok(stillAirRunM(1900, 2, 1) < stillAirRunM(1900, 0, 1));
  assert.ok(liftoffAirspeedMs(2300, 1) > liftoffAirspeedMs(1900, 1));
});

test('no power, or too much weight for the power: it will not fly', () => {
  assert.equal(stillAirRunM(1900, 1, 0), Infinity);
  assert.equal(stillAirRunM(9000, 1, 1), Infinity);
  assert.equal(estimateTakeoffRunM({ massKg: 1900, flapNotch: 1, headwindMs: 0, powerScale: 0 }), Infinity);
  assert.ok(stillAirRunM(1900, 1, 0.7) > stillAirRunM(1900, 1, 1));
});

test('a headwind shortens and a tailwind lengthens the run, within limits', () => {
  const still = estimateTakeoffRunM({ massKg: 1900, flapNotch: 1, headwindMs: 0, powerScale: 1 });
  const head = estimateTakeoffRunM({ massKg: 1900, flapNotch: 1, headwindMs: 8, powerScale: 1 });
  const tail = estimateTakeoffRunM({ massKg: 1900, flapNotch: 1, headwindMs: -4, powerScale: 1 });
  assert.ok(head < still * 0.75 && tail > still * 1.1, `${head} ${still} ${tail}`);
  assert.equal(windRunFactor(0, 30), 1);
  assert.equal(windRunFactor(NaN, 30), 1, 'unknown wind: still air');
  assert.ok(windRunFactor(40, 30) > 0, 'a gale stronger than the lift-off speed still gives a figure');
});

test('a fit: more lift flies slower and shortens the run; power above the rated one counts in part', () => {
  close(stillAirRunM(2220, 1, 1, 1), stillAirRunM(2220, 1, 1), 0, 'liftScale 1 is the standard wing');
  close(stillAirRunM(2220, 1, 1, 1.15), stillAirRunM(2220, 1, 1) / 1.15, 1e-9, 'run');
  close(liftoffAirspeedMs(2220, 1, 1.15), liftoffAirspeedMs(2220, 1) / Math.sqrt(1.15), 1e-9, 'lift-off speed');
  assert.equal(liftoffAirspeedMs(2220, 1, 0), liftoffAirspeedMs(2220, 1), 'a bad scale reads as 1');
  // measured with tools/measure-fit.mjs: 480 m at 2220 kg; 407 m with 12 % more power; 396 m with 15 % more lift
  const base = estimateTakeoffRunM({ massKg: 2220, flapNotch: 1, headwindMs: 0, powerScale: 1 });
  close(estimateTakeoffRunM({ massKg: 2220, flapNotch: 1, headwindMs: 0, powerScale: 1.12 }) / base, 407 / 480, 0.08, 'propeller');
  close(estimateTakeoffRunM({ massKg: 2220, flapNotch: 1, headwindMs: 0, powerScale: 1, liftScale: 1.15 }) / base, 396 / 480, 0.08, 'STOL');
  close(estimateTakeoffRunM({ massKg: 3060, flapNotch: 1, headwindMs: 0, powerScale: 1.36, liftScale: 1.1 }), 639, 50, 'a loaded Otter');
});
