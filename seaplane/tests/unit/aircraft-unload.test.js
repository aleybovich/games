import test from 'node:test';
import assert from 'node:assert/strict';
import { UNLOAD_CONFIRM_WINDOW_S, UNLOAD_STEP_KG } from '../../js/features/aircraft/config.js';
import {
  canLeaveCargo, createUnloadPrompt, pressPrompt, promptLabel, unloadStepKg, updatePrompt,
} from '../../js/features/aircraft/unload-model.js';

const stopped = () => ({ onWater: true, crashed: false, groundSpeedMs: 0.2, throttle: 0, waterTimeS: 10, leavableKg: 120 });

test('cargo can be left only when stopped on the water at idle with something to leave', () => {
  assert.equal(canLeaveCargo(stopped()), true);
  assert.equal(canLeaveCargo({ ...stopped(), onWater: false }), false);
  assert.equal(canLeaveCargo({ ...stopped(), crashed: true }), false);
  assert.equal(canLeaveCargo({ ...stopped(), groundSpeedMs: 4 }), false);
  assert.equal(canLeaveCargo({ ...stopped(), throttle: 0.5 }), false);
  assert.equal(canLeaveCargo({ ...stopped(), waterTimeS: 0.5 }), false, 'not right after touching down');
  assert.equal(canLeaveCargo({ ...stopped(), leavableKg: 0 }), false);
});

test('one press is a step of at most UNLOAD_STEP_KG', () => {
  assert.equal(unloadStepKg(500), UNLOAD_STEP_KG);
  assert.equal(unloadStepKg(12), 12);
});

test('it takes two presses within the window; a lone press runs out', () => {
  const prompt = createUnloadPrompt();
  assert.equal(promptLabel(prompt), null);
  assert.equal(pressPrompt(prompt), 'ignored');
  assert.equal(updatePrompt(prompt, true, 120, 0.1), true);
  assert.equal(promptLabel(prompt), 'UNLOAD 50 KG');
  assert.equal(updatePrompt(prompt, true, 120, 0.1), false, 'nothing changed: the button is left alone');
  assert.equal(pressPrompt(prompt), 'armed');
  assert.match(promptLabel(prompt), /^SURE\?/);
  updatePrompt(prompt, true, 120, UNLOAD_CONFIRM_WINDOW_S + 0.1);
  assert.equal(prompt.phase, 'offered', 'the confirmation ran out');
  pressPrompt(prompt);
  assert.equal(pressPrompt(prompt), 'confirmed');
  assert.equal(updatePrompt(prompt, false, 0, 0.1), true);
  assert.equal(promptLabel(prompt), null);
});

test('the step follows what is left', () => {
  const prompt = createUnloadPrompt();
  updatePrompt(prompt, true, 30, 0.1);
  assert.equal(promptLabel(prompt), 'UNLOAD 30 KG');
});
