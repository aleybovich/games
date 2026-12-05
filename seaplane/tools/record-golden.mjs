// Records the golden trajectories (tests/fixtures/golden.json) from the current flight model, with
// replayOnRawGlobals in tests/harness/golden.mjs: still air, default aircraft, fixed 1/120 s steps.
// Re-record only when a change to the flight model is intended, and say so in the commit message
// (ARCHITECTURE.md section 8). tests/e2e/golden.test.js then holds the game to the new trajectories.
//   node tools/record-golden.mjs "<what the fixture was recorded from>"     writes the fixture
//   node tools/record-golden.mjs --dry                                     only prints the flights
import fs from 'node:fs';
import { launchGame } from '../tests/harness/game.mjs';
import { SCENARIOS, FRAME_DT, STEPS_PER_FRAME, SAMPLE_EVERY_FRAMES, replayOnRawGlobals } from '../tests/harness/golden.mjs';

const FIXTURE = new URL('../tests/fixtures/golden.json', import.meta.url);
const DRY = process.argv.includes('--dry');
const SOURCE = process.argv.slice(2).find(arg => !arg.startsWith('--'));

if (!DRY && !SOURCE) {
  console.error('Say what the fixture is recorded from, e.g. node tools/record-golden.mjs "piece 14 flight model"');
  process.exit(1);
}

function describe(name, samples) {
  const last = samples[samples.length - 1];
  console.log(`${name}: ${samples.length} samples, crashed ${last.crashed}, touchdown at ${last.touchdowns}`);
  console.log('  height  ' + samples.map(s => Math.round(s.pos[1])).join(' '));
  console.log('  water   ' + samples.map(s => (s.onWater ? 'W' : 'a')).join(''));
}

const game = await launchGame();
try {
  const result = { recordedFrom: SOURCE || 'dry run', frameDt: FRAME_DT, stepsPerFrame: STEPS_PER_FRAME, scenarios: {} };
  for (const scenario of SCENARIOS) {
    const samples = await game.evaluate(replayOnRawGlobals, [scenario, FRAME_DT, STEPS_PER_FRAME, SAMPLE_EVERY_FRAMES]);
    result.scenarios[scenario.name] = samples;
    describe(scenario.name, samples);
  }
  game.assertNoErrors();
  if (!DRY) {
    fs.writeFileSync(FIXTURE, JSON.stringify(result, null, 1) + '\n');
    console.log('written', FIXTURE.pathname);
  }
} finally {
  await game.close();
}
