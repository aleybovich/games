import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_WATER_DEPTH_M, TAKEOFF_MARGIN_MARGINAL, TAKEOFF_MARGIN_OK, TAKEOFF_REF_MASS_KG, TAKEOFF_REF_RUN_M,
  WATER_SCAN_MAX_M, WATER_SCAN_STEP_M,
} from '../../js/features/aircraft/config.js';
import {
  createTakeoffOutlook, estimateTakeoffRunM, headwindMs, liftoffAirspeedMs, stillAirRunM, takeoffMargin,
  waterAhead, windRunFactor,
} from '../../js/features/aircraft/takeoff-model.js';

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

test('headwind component from the air velocity and the heading', () => {
  // heading north (-z); air moving south (+z) blows into the nose
  close(headwindMs(0, 5, 0), 5, 1e-12);
  close(headwindMs(0, -5, 0), -5, 1e-12, 'tailwind');
  close(headwindMs(5, 0, 0), 0, 1e-12, 'pure crosswind');
  close(headwindMs(-5, 0, 90), 5, 1e-12, 'heading east, air moving west');
});

/** Terrain for the scans: open water up to `shoreM` north of the origin, land beyond. */
function lakeNorth(shoreM) {
  return (x, z) => (-z >= shoreM ? 3 : -5);
}

test('water ahead is measured to the first sounding too shallow for the floats', () => {
  const found = waterAhead(lakeNorth(400), 0, 0, 0);
  assert.equal(found.capped, false);
  assert.ok(found.distanceM <= 400 && found.distanceM > 400 - WATER_SCAN_STEP_M * 1.5, `${found.distanceM}`);
  const shallow = (x, z) => (-z > 200 ? -MIN_WATER_DEPTH_M / 2 : -5);
  assert.ok(waterAhead(shallow, 0, 0, 0).distanceM <= 200);
  const sideways = waterAhead(lakeNorth(400), 0, 0, 90);
  assert.deepEqual(sideways, { distanceM: WATER_SCAN_MAX_M, capped: true }, 'open water to the east');
});

test('margin: ok with room to climb out, marginal when tight, short when it does not fit', () => {
  assert.equal(takeoffMargin(300, 300 * TAKEOFF_MARGIN_OK, false), 'ok');
  assert.equal(takeoffMargin(300, 300 * TAKEOFF_MARGIN_MARGINAL, false), 'marginal');
  assert.equal(takeoffMargin(300, 300, false), 'short');
  assert.equal(takeoffMargin(Infinity, 2500, true), 'short');
  assert.equal(takeoffMargin(300, 2500, true), 'ok');
});

test('the outlook rescans only after moving or turning', () => {
  let soundings = 0;
  const terrain = lakeNorth(800);
  const counted = (x, z) => {
    soundings++;
    return terrain(x, z);
  };
  const outlook = createTakeoffOutlook(counted);
  const facts = { x: 0, z: 0, headingDeg: 0, massKg: 1900, flapNotch: 1, powerScale: 1, headwindMs: 0 };
  const first = outlook.update(facts);
  const firstRunM = first.runM;
  const afterFirst = soundings;
  assert.ok(afterFirst > 0);
  assert.equal(first.margin, 'ok');
  facts.x = 1;
  facts.headingDeg = 1;
  outlook.update(facts);
  assert.equal(soundings, afterFirst, 'small moves reuse the scan');
  facts.headingDeg = 90;
  const turned = outlook.update(facts);
  assert.ok(soundings > afterFirst);
  assert.equal(turned.capped, true);
  facts.massKg = 2600;
  assert.equal(outlook.update(facts), first, 'the same object every time');
  assert.ok(first.runM > firstRunM, 'the run follows the weight at once');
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
