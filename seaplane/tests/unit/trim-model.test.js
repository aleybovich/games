// Elevator trim (js/core/trim-model.js): limits, the wheel's rate, the angle of attack it trims to, and
// the Auto state machine that trims off a held stick and gives the stick back when it is centred.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/trim-model.js');
const {
  defaultTrimConfig, createTrimState, resetTrimState, trimAlphaRad, turnTrimWheel, autoTrimStep, manualTrimStep,
} = globalThis;

const CFG = defaultTrimConfig();
const FRAME_S = 1 / 60;
const close = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

/**
 * Facts of an aircraft that has settled on the stick: its angle of attack beyond the stick-neutral one is
 * always what the input the controls get holds (the trim moves the neutral, the controls get less: no change).
 * alphaPerInput 2: about 65 kt clean, one unit of stick holds 2 rad of alpha.
 */
function settled(state, alphaPerInput = 2, canTrim = true) {
  const facts = { canTrim, alphaPerInput, input: 0 };
  Object.defineProperty(facts, 'alphaBeyondNeutralRad', { get: () => (facts.input - state.absorbed) * alphaPerInput });
  return facts;
}

/** Runs Auto for `seconds` with a constant input; returns the last effective input. */
function holdAuto(state, input, seconds, facts = settled(state)) {
  let effective = input;
  facts.input = input;
  for (let t = 0; t < seconds - 1e-9; t += FRAME_S) effective = autoTrimStep(state, input, FRAME_S, facts, CFG);
  return effective;
}

/** One frame of Auto on a settled aircraft. */
function stepAuto(state, input, facts = settled(state)) {
  facts.input = input;
  return autoTrimStep(state, input, FRAME_S, facts, CFG);
}

test('a new or reset trim sits at take-off trim with nothing taken over', () => {
  const state = createTrimState();
  assert.deepEqual(state, { position: CFG.takeoffPosition, absorbed: 0, holdS: 0, heldInput: 0 });
  state.position = 0.7;
  state.absorbed = 0.1;
  state.holdS = 3;
  resetTrimState(state);
  assert.deepEqual(state, createTrimState());
  assert.equal(trimAlphaRad(CFG.takeoffPosition), 0, 'take-off trim leaves the flight model as it was');
});

test('the trim shifts the stick-neutral angle of attack, more nose-up than nose-down', () => {
  assert.equal(trimAlphaRad(1), CFG.noseUpAlphaRad);
  assert.equal(trimAlphaRad(-1), -CFG.noseDownAlphaRad);
  close(trimAlphaRad(0.5), CFG.noseUpAlphaRad / 2, 1e-12, 'half nose-up');
  assert.ok(CFG.noseUpAlphaRad > CFG.noseDownAlphaRad);
});

test('the wheel turns at its rate and stops at the ends', () => {
  const state = createTrimState();
  turnTrimWheel(state, 1, 1);
  close(state.position, CFG.ratePerS, 1e-12, 'one second nose-up');
  for (let i = 0; i < 20; i++) turnTrimWheel(state, 1, 1);
  assert.equal(state.position, 1, 'stops at full nose-up');
  for (let i = 0; i < 40; i++) turnTrimWheel(state, -1, 1);
  assert.equal(state.position, -1, 'stops at full nose-down');
  turnTrimWheel(state, 0, 5);
  assert.equal(state.position, -1, 'not turned: stays');
  const fromStopToStop = 2 / CFG.ratePerS;
  assert.ok(fromStopToStop >= 6 && fromStopToStop <= 15, `stop to stop in ${fromStopToStop} s, like a real trim wheel`);
});

test('Auto: a held input is trimmed off after the hold time, and the controls get less of it as it goes', () => {
  const state = createTrimState();
  const input = 0.06;
  assert.equal(holdAuto(state, input, CFG.autoHoldS - 0.1), input, 'before the hold time nothing happens');
  assert.equal(state.position, 0);
  const effective = holdAuto(state, input, 6);
  close(effective, 0, 1e-9, 'all of the input trimmed off');
  close(state.absorbed, input, 1e-9, 'taken over');
  close(trimAlphaRad(state.position), input * 2, 1e-9, 'the trim holds the same angle of attack');
});

test('Auto: the wheel runs no faster than by hand', () => {
  const state = createTrimState();
  holdAuto(state, 0.9, CFG.autoHoldS);
  const before = state.position;
  holdAuto(state, 0.9, 1);
  assert.ok(state.position - before <= CFG.ratePerS + 1e-9, `moved ${state.position - before} in 1 s`);
  holdAuto(state, 0.9, 30);
  assert.equal(state.position, 1, 'stops at full nose-up');
  assert.ok(state.absorbed < 0.9, 'what the trim cannot hold stays with the pilot');
});

test('Auto: centring the stick after trimming leaves the trim where it is and gives no push the other way', () => {
  const state = createTrimState();
  holdAuto(state, 0.06, 8);
  const trimmed = state.position;
  const effective = stepAuto(state, 0);
  assert.equal(effective, 0, 'stick centred: no input at all');
  assert.equal(state.position, trimmed);
  for (let t = 0; t < 20; t += FRAME_S) stepAuto(state, 0);
  assert.equal(state.position, trimmed, 'a centred stick is never trimmed');
});

test('Auto: easing the stick back toward centre keeps the effective input at zero all the way', () => {
  const state = createTrimState();
  holdAuto(state, 0.06, 10);
  for (let input = 0.06; input >= 0; input -= 0.003) {
    const effective = stepAuto(state, input);
    close(effective, 0, 1e-9, `at ${input}`);
  }
});

test('Auto: pulling further after trimming gives the extra pull straight to the controls', () => {
  const state = createTrimState();
  holdAuto(state, 0.05, 8);
  const effective = stepAuto(state, 0.25);
  close(effective, 0.2, 1e-9, 'the extra 0.2');
});

test('Auto: quick inputs (a flare, gust corrections) are not trimmed', () => {
  const state = createTrimState();
  // a flare: a progressive pull over 3 s, then released
  for (let t = 0; t < 3; t += FRAME_S) stepAuto(state, 0.3 * (t / 3));
  // gust corrections: +-0.2 every 0.7 s for 20 s
  for (let t = 0; t < 20; t += FRAME_S) stepAuto(state, Math.floor(t / 0.7) % 2 ? 0.2 : -0.2);
  assert.equal(state.position, 0, 'the trim has not moved');
});

test('Auto: no trimming when it cannot trim (take-off run, too slow), and a tiny input is "centred"', () => {
  const state = createTrimState();
  holdAuto(state, 0.3, 10, settled(state, 2, false));
  assert.equal(state.position, 0, 'not allowed');
  holdAuto(state, CFG.autoMinInput / 2, 10);
  assert.equal(state.position, 0, 'below the smallest input');
});

test('Auto: a held pull the aircraft is still answering (a zoom, the stall) is not trimmed', () => {
  const state = createTrimState();
  // the angle of attack lags far behind what the stick asks for, as when pulling up hard or at the stall
  const zooming = { canTrim: true, alphaPerInput: 2, alphaBeyondNeutralRad: 0.05 };
  assert.equal(holdAuto(state, 0.12, 10, zooming), 0.12, 'the controls get all of it');
  assert.equal(state.position, 0, 'the trim has not moved');
  // once the aircraft has caught up, the same held input is trimmed
  holdAuto(state, 0.12, 1);
  assert.ok(state.position > 0, 'settled: trimmed');
});

test('Auto: nose-down works the same way', () => {
  const state = createTrimState();
  const cruise = settled(state, 1);
  const effective = holdAuto(state, -0.03, 10, cruise);
  close(effective, 0, 1e-9, 'trimmed off');
  close(trimAlphaRad(state.position), -0.03 * cruise.alphaPerInput, 1e-9, 'same angle of attack');
});

test('Auto: reversing the stick drops what was taken over in the other direction', () => {
  const state = createTrimState();
  holdAuto(state, 0.06, 8);
  const effective = stepAuto(state, -0.1);
  assert.equal(effective, -0.1);
  assert.equal(state.absorbed, 0);
});

test('Auto, taxiing after a landing: the wheel runs back to take-off trim at its rate', () => {
  const { returnToTakeoffTrim } = globalThis;
  const state = createTrimState();
  holdAuto(state, 0.06, 8);
  const trimmed = state.position;
  assert.ok(trimmed > 0.5);
  returnToTakeoffTrim(state, 1, CFG);
  close(state.position, trimmed - CFG.ratePerS, 1e-12, 'one second back');
  assert.equal(state.absorbed, 0, 'nothing taken over on the water');
  for (let i = 0; i < 10; i++) returnToTakeoffTrim(state, 1, CFG);
  assert.equal(state.position, CFG.takeoffPosition, 'stops at take-off trim');
  state.position = -0.3;
  for (let i = 0; i < 10; i++) returnToTakeoffTrim(state, 1, CFG);
  assert.equal(state.position, CFG.takeoffPosition, 'from nose-down too');
});

test('Manual: the input goes through untouched and Auto forgets what it held', () => {
  const state = createTrimState();
  holdAuto(state, 0.06, 8);
  assert.equal(manualTrimStep(state, 0.06), 0.06);
  assert.equal(state.absorbed, 0);
  assert.equal(state.holdS, 0);
});
