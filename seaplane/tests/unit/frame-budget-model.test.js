// Frame budget ladder (js/core/frame-budget-model.js): details are shed before the resolution is lowered, the
// floors per graphics setting, Sharp never lowers the resolution, and the rungs come back when frames are quick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/frame-budget-model.js');
const {
  defaultFrameBudgetConfig, createFrameBudgetState, availableDetails, resolutionFloor, resolutionSteps,
  frameBudgetLadder, detailsShedAt, pixelRatioAt, frameBudgetStep, fadeToward,
} = globalThis;

const CFG = defaultFrameBudgetConfig();
const PHONE_HIGH = { mode: 'adaptive', quality: 'high', pixelRatio: 1.5, has: { post: true, cascades: true } }; // a 3x phone on High
const PHONE_FAST = { mode: 'adaptive', quality: 'low', pixelRatio: 1.3, has: { post: false, cascades: false } }; // ... on Fast

/** Feeds `seconds` of frames of `ms` each; returns the levels visited. */
function feed(state, ms, seconds, top) {
  const levels = [];
  for (let t = 0; t < seconds * 1000; t += ms) {
    if (frameBudgetStep(state, CFG, ms, top) !== 0) levels.push(state.level);
  }
  return levels;
}

test('the floor per graphics setting keeps a phone crisp', () => {
  assert.equal(resolutionFloor(CFG, 'high', 1.5), 1.125, 'High on a 3x (or 2x) phone: never below 1.125');
  assert.equal(resolutionFloor(CFG, 'low', 1.3), 0.85, 'Fast on a phone: never below 0.85');
  assert.equal(resolutionFloor(CFG, 'high', 1), 1, 'High at 1x: the setting\'s own ratio, never lowered');
  assert.equal(resolutionSteps(CFG, 'high', 1), 0);
  assert.ok(resolutionFloor(CFG, 'high', 1.5) >= 1.0, 'never below 1.0 on High');
  for (const [quality, ratio] of [['high', 1.5], ['high', 1.25], ['low', 1.3], ['low', 1]]) {
    const high = quality === 'high';
    const ladder = frameBudgetLadder(CFG, { mode: 'adaptive', quality, pixelRatio: ratio, has: { post: high, cascades: high } });
    const lowest = pixelRatioAt(CFG, ladder, { quality, pixelRatio: ratio }, ladder.top);
    assert.ok(Math.abs(lowest - resolutionFloor(CFG, quality, ratio)) < 1e-9, `${quality} ${ratio}: the deepest rung is the floor (${lowest})`);
    assert.ok(lowest <= ratio);
  }
});

test('the ladder sheds details first, in the configured order, and resolution last', () => {
  const ladder = frameBudgetLadder(CFG, PHONE_HIGH);
  assert.equal(ladder.details, CFG.details.length, 'High has every detail');
  assert.ok(ladder.resolutionSteps >= 2);
  for (let level = 0; level <= ladder.details; level++) {
    assert.equal(pixelRatioAt(CFG, ladder, PHONE_HIGH, level), 1.5, `level ${level}: full resolution while details remain`);
    assert.equal(detailsShedAt(ladder, level), level);
  }
  assert.ok(pixelRatioAt(CFG, ladder, PHONE_HIGH, ladder.details + 1) < 1.5, 'then the resolution steps down');
  const fast = frameBudgetLadder(CFG, PHONE_FAST);
  assert.deepEqual(availableDetails(CFG, PHONE_FAST.has).map(d => d.id), ['envMapRate', 'wakeFoam'], 'Fast has no cascades, bloom or reflection to shed');
  assert.equal(fast.details, 2);
  assert.deepEqual(CFG.details.map(d => d.id), ['envMapRate', 'farShadows', 'wakeFoam', 'bloom', 'reflection'], 'the order: most saved for least missed first');
});

test('Sharp sheds details but never lowers the resolution', () => {
  const sharp = { ...PHONE_HIGH, mode: 'sharp' };
  const ladder = frameBudgetLadder(CFG, sharp);
  assert.equal(ladder.resolutionSteps, 0);
  assert.equal(ladder.top, ladder.details);
  const state = createFrameBudgetState(CFG);
  feed(state, 40, 60, ladder.top); // a minute at 25 fps
  assert.equal(state.level, ladder.top, 'every detail shed');
  assert.equal(pixelRatioAt(CFG, ladder, sharp, state.level), 1.5, 'the resolution untouched');
});

test('slow frames walk down one rung at a time; quick frames walk back up to the full picture', () => {
  const ladder = frameBudgetLadder(CFG, PHONE_HIGH);
  const state = createFrameBudgetState(CFG);
  assert.deepEqual(feed(state, 1000 / 60, 5, ladder.top), [], 'nothing changes at 60 fps');
  const down = feed(state, 30, 60, ladder.top);
  assert.deepEqual(down, Array.from({ length: ladder.top }, (_, i) => i + 1), 'one rung at a time to the bottom');
  assert.equal(feed(state, 30, 10, ladder.top).length, 0, 'and no further');
  const up = feed(state, 1000 / 60, 120, ladder.top);
  assert.deepEqual(up, Array.from({ length: ladder.top }, (_, i) => ladder.top - 1 - i), 'back up in reverse order');
  assert.equal(state.level, 0);
});

test('one slow second does not shed anything; long pauses are not slow frames', () => {
  const state = createFrameBudgetState(CFG);
  feed(state, 1000 / 60, 3, 6);
  feed(state, 30, 1, 6);
  feed(state, 1000 / 60, 3, 6);
  assert.equal(state.level, 0);
  feed(state, 400, 20, 6);
  assert.equal(state.level, 0);
});

test('a step up that is undone at once makes the next step up wait longer (no swinging)', () => {
  const state = createFrameBudgetState(CFG);
  feed(state, 30, 30, 3);
  assert.equal(state.level, 3, 'at the bottom of a three-rung ladder');
  feed(state, 1000 / 60, 6, 3); // one rung back up
  assert.equal(state.level, 2);
  feed(state, 30, 3, 3); // ... and straight back down
  assert.equal(state.level, 3);
  assert.equal(state.quickForS, CFG.quickForS * 2, 'the next step up waits twice as long');
});

test('a lower top (Sharp chosen mid-flight) pulls the level up at once', () => {
  const state = createFrameBudgetState(CFG);
  feed(state, 30, 30, 8);
  assert.ok(state.level > 4);
  frameBudgetStep(state, CFG, 16, 4);
  assert.equal(state.level, 4);
});

test('details fade over fadeS', () => {
  let a = 1;
  for (let t = 0; t < CFG.fadeS / 2 - 1e-6; t += 1 / 60) a = fadeToward(a, 0, 1 / 60, CFG);
  assert.ok(a > 0.4 && a < 0.6, `half way: ${a}`);
  for (let i = 0; i < 60; i++) a = fadeToward(a, 0, 1 / 60, CFG);
  assert.equal(a, 0);
  for (let i = 0; i < 60; i++) a = fadeToward(a, 1, 1 / 60, CFG);
  assert.equal(a, 1);
});
