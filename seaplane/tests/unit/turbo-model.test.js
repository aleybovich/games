// Turbo (js/core/turbo-model.js): the rate for how long the button is held, every auto-off rule, the look-ahead along the flight
// path, the CPU budget that lets the rate drop rather than the frame freeze, and what the HUD shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/turbo-model.js');
const {
  defaultTurboConfig, heldTurboRate, validTurboRate, clearanceAhead, turboBlockReason, turboWantsAnother,
  smoothTurboRate, turboLabel, turboNote,
} = globalThis;

const CFG = defaultTurboConfig();

/** An aircraft cruising high over open water, far from its target: Turbo may run. */
function cruising(overrides = {}) {
  return {
    crashed: false, inAir: true, engineOut: false, stall: false, fuelLow: false, aglM: 450,
    aheadClearanceM: 400, aheadOverLand: false, targetDistM: 8000, groundSpeedMs: 50, ...overrides,
  };
}

test('held down, the rate ramps up: 2x at once, 4x after 1 s, 8x after 2.5 s', () => {
  assert.deepEqual(CFG.rates, [1, 2, 4, 8]);
  assert.deepEqual(CFG.holdSteps.map(step => [step.heldS, step.rate]), [[0, 2], [1, 4], [2.5, 8]]);
  assert.equal(heldTurboRate(0, CFG), 2, 'at once');
  assert.equal(heldTurboRate(0.99, CFG), 2);
  assert.equal(heldTurboRate(1, CFG), 4);
  assert.equal(heldTurboRate(2.49, CFG), 4);
  assert.equal(heldTurboRate(2.5, CFG), 8);
  assert.equal(heldTurboRate(600, CFG), 8, 'never beyond the last step');
  assert.equal(heldTurboRate(-1, CFG), 1, 'not held yet');
});

test('the steps come from the config, so they can be changed in one place', () => {
  const cfg = { ...CFG, holdSteps: [{ heldS: 0, rate: 4 }, { heldS: 3, rate: 16 }] };
  assert.equal(heldTurboRate(0, cfg), 4);
  assert.equal(heldTurboRate(5, cfg), 16);
  let rate = 0;
  for (let held = 0; held < 4; held += 0.1) {
    const next = heldTurboRate(held, CFG);
    assert.ok(next >= rate, 'the rate only rises while held');
    rate = next;
  }
});

test('a rate asked for becomes one of the rates, never above it and at least 1', () => {
  assert.equal(validTurboRate(4, CFG), 4);
  assert.equal(validTurboRate(5, CFG), 4);
  assert.equal(validTurboRate(100, CFG), 8);
  assert.equal(validTurboRate(0, CFG), 1);
  assert.equal(validTurboRate('x', CFG), 1);
  assert.equal(validTurboRate(-3, CFG), 1);
});

test('cruising high and far from the target, nothing stops Turbo', () => {
  assert.equal(turboBlockReason(cruising(), CFG), null);
  assert.equal(turboBlockReason(cruising({ targetDistM: Infinity }), CFG), null, 'no target at all');
});

test('every auto-off rule on its own', () => {
  const cases = [
    [{ crashed: true }, 'crash'],
    [{ inAir: false }, 'water'],
    [{ engineOut: true }, 'engine'],
    [{ stall: true }, 'stall'],
    [{ fuelLow: true }, 'fuel'],
    [{ aglM: 90 }, 'low'],
    [{ aheadClearanceM: 50, aheadOverLand: true }, 'terrain'],
    [{ aheadClearanceM: 50, aheadOverLand: false }, 'descent'],
    [{ targetDistM: 999 }, 'target'],
    [{ targetDistM: 2900, groundSpeedMs: 50 }, 'target'],
  ];
  for (const [change, reason] of cases) {
    assert.equal(turboBlockReason(cruising(change), CFG), reason, JSON.stringify(change));
    assert.ok(turboNote(reason, false).startsWith('Turbo off: '), `${reason} has a note`);
    assert.ok(turboNote(reason, true).length > 0, `${reason} has a note for a refused press`);
  }
  assert.equal(turboNote('target', false), 'Turbo off: approaching target');
});

test('the rules stop just at their limits: 300 ft, 1 km, one minute', () => {
  assert.equal(turboBlockReason(cruising({ aglM: 91.5 }), CFG), null);
  assert.equal(turboBlockReason(cruising({ aglM: 91.4 }), CFG), 'low');
  assert.equal(turboBlockReason(cruising({ targetDistM: 1001, groundSpeedMs: 10 }), CFG), null);
  assert.equal(turboBlockReason(cruising({ targetDistM: 3100, groundSpeedMs: 50 }), CFG), null, '62 s away');
  assert.equal(turboBlockReason(cruising({ targetDistM: 2950, groundSpeedMs: 50 }), CFG), 'target', '59 s away');
  assert.equal(turboBlockReason(cruising({ targetDistM: 5000, groundSpeedMs: 0 }), CFG), null, 'hovering is not arriving');
});

test('the most urgent reason wins', () => {
  assert.equal(turboBlockReason(cruising({ crashed: true, inAir: false, stall: true }), CFG), 'crash');
  assert.equal(turboBlockReason(cruising({ stall: true, aglM: 10, targetDistM: 10 }), CFG), 'stall');
  assert.equal(turboBlockReason(cruising({ aglM: 10, targetDistM: 10 }), CFG), 'low');
});

test('the look-ahead finds the lowest point along the path, over land or water', () => {
  const out = { clearanceM: 0, overLand: false };
  const flatSea = () => -20;
  clearanceAhead(flatSea, 0, 400, 0, 50, 0, 0, CFG, out);
  assert.equal(out.clearanceM, 400);
  assert.equal(out.overLand, false);
  // descending at 15 m/s: 20 s ahead the floats are 100 m up
  clearanceAhead(flatSea, 0, 400, 0, 50, -15, 0, CFG, out);
  assert.equal(out.clearanceM, 100);
  // a ridge 400 m high beginning 700 m to the east: reached within 16 s at 50 m/s
  const ridge = x => (x > 700 ? 400 : -20);
  clearanceAhead(ridge, 0, 450, 0, 50, 0, 0, CFG, out);
  assert.equal(out.clearanceM, 50);
  assert.equal(out.overLand, true);
  assert.equal(turboBlockReason(cruising({ aheadClearanceM: out.clearanceM, aheadOverLand: out.overLand }), CFG), 'terrain');
  // flying away from it
  clearanceAhead(ridge, 0, 450, 0, -50, 0, 0, CFG, out);
  assert.equal(out.clearanceM, 450);
});

test('the budget: never beyond the rate, the first frame always runs, more only while they fit', () => {
  const dt = 1 / 60;
  assert.equal(turboWantsAnother(0, 1, 0, dt, CFG), true, 'the ordinary frame always runs');
  assert.equal(turboWantsAnother(1, 1, 0.1, dt, CFG), false, '1x: one frame');
  assert.equal(turboWantsAnother(3, 4, 0.3, dt, CFG), true, 'cheap frames: up to the rate');
  assert.equal(turboWantsAnother(4, 4, 0.4, dt, CFG), false);
  // 1.5 ms a frame against 40 % of a 60 Hz frame (6.7 ms): four fit, a fifth would not
  assert.equal(turboWantsAnother(3, 8, 4.5, dt, CFG), true);
  assert.equal(turboWantsAnother(4, 8, 6.0, dt, CFG), false);
  // a fixed budget replaces the share (sim.debug.frame)
  assert.equal(turboWantsAnother(1, 8, 0.1, dt, CFG, 0), false);
  assert.equal(turboWantsAnother(7, 8, 1000, dt, CFG, Infinity), true);
  // a very short frame still gets the minimum budget
  assert.equal(turboWantsAnother(1, 8, 1.0, 1 / 240, CFG), true);
});

test('the budget scales with the frame time, so a slow frame does not starve itself', () => {
  // each simulation frame costs in proportion to dt (its physics steps): the frames that fit stay the same
  const costPerSecondOfSim = 300; // ms of CPU per second of simulated time (a slow phone)
  for (const dt of [1 / 60, 1 / 30, 1 / 20]) {
    let n = 0;
    while (turboWantsAnother(n, 8, n * costPerSecondOfSim * dt, dt, CFG)) n++;
    assert.equal(n, 1, `dt ${dt}`);
  }
  const fast = 40;
  for (const dt of [1 / 60, 1 / 30]) {
    let n = 0;
    while (turboWantsAnother(n, 8, n * fast * dt, dt, CFG)) n++;
    assert.ok(n >= 4 && n <= 8, `dt ${dt}: ${n}`);
  }
});

test('the measured rate follows the frames run, smoothly', () => {
  let actual = 1;
  for (let i = 0; i < 6; i++) actual = smoothTurboRate(actual, 4, 1 / 60, CFG);
  assert.ok(actual > 1 && actual < 2, String(actual));
  for (let i = 0; i < 600; i++) actual = smoothTurboRate(actual, 4, 1 / 60, CFG);
  assert.ok(Math.abs(actual - 4) < 1e-6);
  assert.equal(smoothTurboRate(2, 3, 0, CFG), 2, 'no time, no change');
});

test('the HUD label: the rate chosen, and the measured one when the device cannot keep up', () => {
  assert.deepEqual(turboLabel(1, 1, CFG), { label: 'TURBO', value: 'HOLD' }, 'at normal time: how to use it');
  assert.deepEqual(turboLabel(1, 3, CFG), { label: 'TURBO', value: 'HOLD' }, 'let go: no rate, whatever was measured');
  assert.deepEqual(turboLabel(2, 2, CFG), { label: 'TURBO', value: '2×' });
  assert.deepEqual(turboLabel(4, 3.9, CFG), { label: 'TURBO', value: '4×' });
  assert.deepEqual(turboLabel(8, 2.64, CFG), { label: 'TURBO 8×', value: '2.6×' });
  assert.deepEqual(turboLabel(2, 1, CFG), { label: 'TURBO 2×', value: '1.0×' });
});
