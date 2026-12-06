// Turbo's step scheduler (runTurboFrames, js/core/turbo-model.js): one drawn frame runs N simulation frames, each with
// exactly the dt a 1x frame gets (never a bigger step); the CPU budget caps N and lowers the rate instead of enlarging
// a step; a release or an auto-off during the drawn frame stops it after the frame that caused it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/turbo-model.js');
const { defaultTurboConfig, runTurboFrames } = globalThis;

const CFG = defaultTurboConfig();
const FIXED = 1 / 120; // the physics step of js/core/main.js

/**
 * A fake main loop: every simulation frame adds its dt to an accumulator and runs the fixed physics steps that fit,
 * as flyFrame does. costMs: CPU per frame (a fake clock). onFrame(n) runs after frame n (1-based), for releases.
 */
function fakeLoop({ rate = 1, costMs = 0.5, budgetMs = null, onFrame = () => {} } = {}) {
  const io = {
    clock: 0, rateNow: rate, flying: true, dts: [], steps: 0, acc: 0, simS: 0,
    now() { return this.clock; },
    runFrame(dt) {
      this.clock += costMs;
      this.dts.push(dt);
      this.simS += dt;
      this.acc += dt;
      while (this.acc >= FIXED - 1e-12) { this.steps++; this.acc -= FIXED; }
      onFrame(this.dts.length, this);
    },
    keepGoing() { return this.flying; },
    rate() { return this.rateNow; },
    budgetMs() { return budgetMs; },
  };
  return io;
}

test('N simulation frames per drawn frame, each with the 1x dt: N times the fixed physics steps, never a bigger step', () => {
  const dt = 1 / 60;
  for (const rate of [1, 2, 4, 8]) {
    const io = fakeLoop({ rate, budgetMs: Infinity });
    const n = runTurboFrames(dt, io, CFG);
    assert.equal(n, rate, `rate ${rate}`);
    assert.deepEqual(io.dts, new Array(rate).fill(dt), 'every frame gets the same dt');
    assert.equal(io.steps, 2 * rate, 'two 120 Hz steps per 1/60 s frame, N times over');
    assert.ok(Math.abs(io.simS - rate * dt) < 1e-12, 'simulated time is N times the real frame time');
  }
});

test('a drawn frame always runs at least one frame and never more than the rate', () => {
  assert.equal(runTurboFrames(1 / 60, fakeLoop({ rate: 1, budgetMs: Infinity }), CFG), 1);
  assert.equal(runTurboFrames(1 / 60, fakeLoop({ rate: 8, budgetMs: 0 }), CFG), 1, 'no budget: the ordinary frame only');
  assert.equal(runTurboFrames(1 / 60, fakeLoop({ rate: 8, costMs: 0, budgetMs: Infinity }), CFG), 8, 'free frames: still 8');
});

test('the CPU budget caps the frames run: the rate falls, the step does not grow', () => {
  const dt = 1 / 60;
  // 40 % of a 60 Hz frame is 6.7 ms; 1.5 ms a frame: 4 fit (6 ms), a fifth would not
  const io = fakeLoop({ rate: 8, costMs: 1.5 });
  const n = runTurboFrames(dt, io, CFG);
  assert.equal(n, 4);
  assert.deepEqual(io.dts, [dt, dt, dt, dt], 'the frames that run are ordinary ones');
  // an expensive frame on a slow phone: one frame per drawn frame, i.e. normal time, never one big step
  const slow = fakeLoop({ rate: 8, costMs: 9 });
  assert.equal(runTurboFrames(dt, slow, CFG), 1);
  assert.deepEqual(slow.dts, [dt]);
});

test('a release during the drawn frame stops it after the frame that saw it', () => {
  const io = fakeLoop({ rate: 8, budgetMs: Infinity, onFrame: (n, loop) => { if (n === 3) loop.rateNow = 1; } });
  assert.equal(runTurboFrames(1 / 60, io, CFG), 3);
  const down = fakeLoop({ rate: 8, budgetMs: Infinity, onFrame: (n, loop) => { if (n === 2) loop.rateNow = 4; } });
  assert.equal(runTurboFrames(1 / 60, down, CFG), 4, 'a lower rate during the frame: up to the new rate');
});

test('leaving flight (a crash and its result screen, the menu) stops the drawn frame at once', () => {
  const io = fakeLoop({ rate: 8, budgetMs: Infinity, onFrame: (n, loop) => { if (n === 5) loop.flying = false; } });
  assert.equal(runTurboFrames(1 / 60, io, CFG), 5);
});

test('a ramp 1x, 2x, 4x, 8x and back to 1x: simulated time follows the rate drawn frame by drawn frame', () => {
  const dt = 1 / 60;
  const plan = [1, 1, 2, 2, 4, 4, 8, 8, 1, 1];
  let simS = 0;
  for (const rate of plan) {
    const io = fakeLoop({ rate, budgetMs: Infinity });
    runTurboFrames(dt, io, CFG);
    assert.ok(Math.abs(io.simS - rate * dt) < 1e-12, `${rate}x: ${io.simS}`);
    simS += io.simS;
  }
  assert.ok(Math.abs(simS - plan.reduce((a, b) => a + b, 0) * dt) < 1e-12);
});
