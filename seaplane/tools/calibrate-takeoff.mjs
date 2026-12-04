// Measures take-off runs in the real flight physics (headless, through the test harness) and
// compares them with the estimate of js/features/aircraft/takeoff-model.js.
//   node tools/calibrate-takeoff.mjs          table of measured vs estimated runs, errors
// Use it after a change to the physics or to the take-off constants in
// js/features/aircraft/config.js. Takes a few minutes (every run is simulated).
import { launchGame } from '../tests/harness/game.mjs';
import { measureTakeoff } from '../tests/harness/flights.mjs';
import { estimateTakeoffRunM, liftoffAirspeedMs } from '../js/features/aircraft/takeoff-model.js';

const MASSES_KG = [1700, 1900, 2100, 2300, 2500, 2700];
const FLAPS = [0, 1, 2];
const HEADWINDS_MS = [-3, 0, 4, 8];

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
  console.log(`\n${errors.length} runs: mean error ${percent(mean)}, worst ${percent(Math.max(...errors))}`);
}

const game = await launchGame();
try {
  await game.startTask('free', { seed: 1 });
  summarize(await measureAll(game));
} finally {
  await game.close();
}
