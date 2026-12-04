// Default behaviour must not drift: the scripted flights recorded from the original
// single-file game are replayed through sim.debug and compared sample by sample.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launchGame } from '../harness/game.mjs';
import { SCENARIOS, FRAME_DT, SAMPLE_EVERY_FRAMES, replayOnRawGlobals, STEPS_PER_FRAME } from '../harness/golden.mjs';

const GOLDEN = JSON.parse(fs.readFileSync(new URL('../fixtures/golden.json', import.meta.url), 'utf8'));
const TOLERANCE = 1e-9;

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

/** Page-side: flies a scenario with sim.debug only and samples it once per simulated second.
 *  Trim Manual: the scripted pilot holds steady inputs, which Auto trim would (rightly) take over;
 *  the golden flights were recorded with the trim left at take-off trim. */
function replayThroughDebugApi([scenario, sampleSeconds]) {
  const sim = window.SeaplaneSim;
  const manual = [...document.querySelectorAll('#settings [data-setting="trim"] button')].find(b => b.textContent === 'Manual');
  manual.click();
  sim.startTask('free');
  sim.debug.reset(scenario.start);
  sim.debug.setPilot((0, eval)(`(${scenario.pilot})`)());
  const samples = [];
  for (let t = 0; t < scenario.seconds; t += sampleSeconds) {
    sim.debug.advance(sampleSeconds);
    const s = sim.debug.snapshot();
    samples.push({
      time: s.time, pos: s.pos, vel: s.vel, q: s.q, w: s.angVel, rpm: s.rpm, flapPos: s.flapPos,
      onWater: s.onWater, crashed: s.crashed, touchdowns: s.lastTouch ? s.lastTouch.time : null,
    });
  }
  sim.debug.setPilot(null);
  return samples;
}

function assertClose(actual, expected, label) {
  if (typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) <= TOLERANCE, `${label}: ${actual} differs from golden ${expected}`);
  } else if (Array.isArray(expected)) {
    expected.forEach((value, i) => assertClose(actual[i], value, `${label}[${i}]`));
  } else {
    assert.equal(actual, expected, label);
  }
}

function assertMatchesGolden(samples, golden, name) {
  assert.equal(samples.length, golden.length, `${name}: number of samples`);
  golden.forEach((expected, i) => {
    for (const key of Object.keys(expected)) {
      assertClose(samples[i][key], expected[key], `${name} t=${i + 1}s ${key}`);
    }
  });
}

for (const scenario of SCENARIOS) {
  test(`golden flight "${scenario.name}" is unchanged when flown through sim.debug`, async () => {
    const sampleSeconds = SAMPLE_EVERY_FRAMES * FRAME_DT;
    const samples = await game.evaluate(replayThroughDebugApi, [scenario, sampleSeconds]);
    assertMatchesGolden(samples, GOLDEN.scenarios[scenario.name], scenario.name);
  });

  test(`golden flight "${scenario.name}" is unchanged on the raw core functions`, async () => {
    const samples = await game.evaluate(replayOnRawGlobals, [scenario, FRAME_DT, STEPS_PER_FRAME, SAMPLE_EVERY_FRAMES]);
    assertMatchesGolden(samples, GOLDEN.scenarios[scenario.name], scenario.name);
  });
}

test('the golden flights exercise take-off, a turn, a touchdown and no crash', () => {
  const climb = GOLDEN.scenarios['takeoff-and-climb'];
  assert.equal(climb[0].onWater, true);
  assert.equal(climb[climb.length - 1].onWater, false);
  assert.ok(climb[climb.length - 1].pos[1] > 150, 'climbed');
  const landing = GOLDEN.scenarios['approach-and-landing'];
  assert.equal(landing[0].onWater, false);
  assert.equal(landing[landing.length - 1].onWater, true);
  assert.ok(landing[landing.length - 1].touchdowns > 0, 'touched down');
  assert.ok([...climb, ...landing].every(sample => !sample.crashed));
});

test('no errors were logged', () => game.assertNoErrors());
