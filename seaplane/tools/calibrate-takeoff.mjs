// Measures take-off runs in the real flight physics (headless, through the test harness), compares them
// with the estimate of js/features/aircraft/takeoff-model.js and fits the model's constants to them.
//   node tools/calibrate-takeoff.mjs          table of measured vs estimated runs, errors, and the best fit
// Use it after a change to the physics, then copy the fitted constants into js/features/aircraft/config.js
// and run it again: the second table shows the errors of the model as configured.
// Takes a few minutes (every run is simulated).
import { launchGame } from '../tests/harness/game.mjs';
import { measureTakeoff } from '../tests/harness/flights.mjs';
import { estimateTakeoffRunM, liftoffAirspeedMs } from '../js/features/aircraft/takeoff-model.js';
import { TAKEOFF_REF_MASS_KG, TAKEOFF_WIND_FACTOR_MAX, TAKEOFF_WIND_FACTOR_MIN } from '../js/features/aircraft/config.js';

const MASSES_KG = [1700, 1900, 2100, 2300, 2500, 2700];
const FLAPS = [0, 1, 2];
const HEADWINDS_MS = [-3, 0, 4, 8];

// The search ranges of the fit
const MASS_EXPONENTS = range(0.9, 1.8, 0.01);
const THRUST_LIMITS_KG = range(2800, 5000, 10);
const WIND_EXPONENTS = range(1, 3, 0.01);
// Not fitted: a tailwind's effect follows the square of the ground speed at lift-off
const TAILWIND_EXPONENT_THEORY = 2;

function range(from, to, step) {
  const values = [];
  for (let v = from; v <= to + step / 2; v += step) values.push(+v.toFixed(4));
  return values;
}

function percent(value) {
  return (value * 100).toFixed(1) + '%';
}

async function measureAll(game) {
  const rows = [];
  for (const flaps of FLAPS) {
    for (const massKg of MASSES_KG) {
      for (const headwindMs of HEADWINDS_MS) {
        if (headwindMs !== 0 && massKg !== 1900 && massKg !== 2500) continue;
        const run = await game.evaluate(measureTakeoff, { massKg, flaps, headwindMs });
        const estimate = estimateTakeoffRunM({ massKg, flapNotch: flaps, headwindMs, powerScale: 1 });
        rows.push({ massKg, flaps, headwindMs, run, estimate });
        const measured = run ? run.runM.toFixed(0) + ' m at ' + run.ias.toFixed(1) + ' m/s' : 'no lift-off';
        const error = run ? percent(estimate / run.runM - 1) : '';
        console.log(`${massKg} kg  flaps ${flaps}  headwind ${headwindMs} m/s: ${measured}; estimate ${estimate.toFixed(0)} m (lift-off ${liftoffAirspeedMs(massKg, flaps).toFixed(1)} m/s) ${error}`);
      }
    }
  }
  return rows;
}

function summarize(rows) {
  const errors = rows.filter(row => row.run).map(row => Math.abs(row.estimate / row.run.runM - 1));
  const mean = errors.reduce((sum, error) => sum + error, 0) / errors.length;
  console.log(`\n${errors.length} runs: mean error ${percent(mean)}, worst ${percent(Math.max(...errors))} (model as configured)`);
}

/* ---- the fit: the same formulas as takeoff-model.js, with the constants as parameters ---- */

function stillRun(p, massKg, flaps) {
  const margin = p.thrustLimitKg - massKg;
  if (!(margin > 0)) return Infinity;
  return p.refRunM[flaps] * Math.pow(massKg / TAKEOFF_REF_MASS_KG, p.massExponent) * ((p.thrustLimitKg - TAKEOFF_REF_MASS_KG) / margin);
}

function windFactor(p, headwindMs, liftoffMs) {
  const share = 1 - headwindMs / liftoffMs;
  if (share <= 0) return TAKEOFF_WIND_FACTOR_MIN;
  const factor = Math.pow(share, headwindMs >= 0 ? p.headwindExponent : p.tailwindExponent);
  return Math.min(TAKEOFF_WIND_FACTOR_MAX, Math.max(TAKEOFF_WIND_FACTOR_MIN, factor));
}

function fittedRun(p, row) {
  const liftoffMs = p.liftoffMs[row.flaps] * Math.sqrt(row.massKg / TAKEOFF_REF_MASS_KG);
  return stillRun(p, row.massKg, row.flaps) * windFactor(p, row.headwindMs, liftoffMs);
}

function meanError(p, rows) {
  let sum = 0;
  for (const row of rows) sum += Math.abs(fittedRun(p, row) / row.run.runM - 1);
  return sum / rows.length;
}

/** For a mass exponent and thrust limit, the reference runs that centre the still-air errors per flap notch. */
function bestRefRuns(p, stillRows) {
  return FLAPS.map(flaps => {
    const mine = stillRows.filter(row => row.flaps === flaps);
    const logRatio = mine.reduce((sum, row) => sum + Math.log(row.run.runM / stillRun({ ...p, refRunM: [1, 1, 1] }, row.massKg, flaps)), 0) / mine.length;
    return Math.round(Math.exp(logRatio));
  });
}

function fitStillAir(stillRows, liftoffMs) {
  let best = null;
  for (const massExponent of MASS_EXPONENTS) {
    for (const thrustLimitKg of THRUST_LIMITS_KG) {
      const p = { massExponent, thrustLimitKg, liftoffMs, headwindExponent: 1, tailwindExponent: 1 };
      p.refRunM = bestRefRuns(p, stillRows);
      const error = meanError(p, stillRows);
      if (!best || error < best.error) best = { p, error };
    }
  }
  return best.p;
}

function fitWindExponent(p, windRows, key) {
  let best = null;
  for (const exponent of WIND_EXPONENTS) {
    const error = meanError({ ...p, [key]: exponent }, windRows);
    if (!best || error < best.error) best = { exponent, error };
  }
  return best.exponent;
}

function fit(rows) {
  const measured = rows.filter(row => row.run);
  const still = measured.filter(row => row.headwindMs === 0);
  const liftoffMs = FLAPS.map(flaps => {
    const ref = still.find(row => row.flaps === flaps && row.massKg === TAKEOFF_REF_MASS_KG);
    return +ref.run.ias.toFixed(1);
  });
  const p = fitStillAir(still, liftoffMs);
  p.headwindExponent = fitWindExponent(p, measured.filter(row => row.headwindMs > 0), 'headwindExponent');
  const tailwindRows = measured.filter(row => row.headwindMs < 0);
  const tailwindFit = fitWindExponent(p, tailwindRows, 'tailwindExponent');
  console.log(`\nTailwind exponent that fits the ${tailwindRows.length} tailwind runs best: ${tailwindFit}; the model keeps`);
  console.log(`${TAILWIND_EXPONENT_THEORY} (the run grows with the square of the ground speed): too few runs, and a tailwind is no place to be optimistic`);
  p.tailwindExponent = TAILWIND_EXPONENT_THEORY;
  const errors = measured.map(row => Math.abs(fittedRun(p, row) / row.run.runM - 1));
  console.log('\nBest fit (copy into js/features/aircraft/config.js):');
  console.log(`  TAKEOFF_REF_RUN_M = [${p.refRunM.join(', ')}]`);
  console.log(`  LIFTOFF_AIRSPEED_MS = [${p.liftoffMs.join(', ')}]`);
  console.log(`  TAKEOFF_MASS_EXPONENT = ${p.massExponent}`);
  console.log(`  THRUST_LIMIT_MASS_KG = ${p.thrustLimitKg}`);
  console.log(`  TAKEOFF_HEADWIND_EXPONENT = ${p.headwindExponent}`);
  console.log(`  TAKEOFF_TAILWIND_EXPONENT = ${p.tailwindExponent}`);
  console.log(`  ${errors.length} runs: mean error ${percent(errors.reduce((a, b) => a + b, 0) / errors.length)}, worst ${percent(Math.max(...errors))}`);
}

// Trim Manual at take-off trim: the scripted pilots measure the flight model itself, not what Auto trim adds.
const game = await launchGame({ storage: { 'ff.set.trim': '"manual"' } });
try {
  await game.startTask('free', { seed: 1 });
  const rows = await measureAll(game);
  summarize(rows);
  fit(rows);
} finally {
  await game.close();
}
