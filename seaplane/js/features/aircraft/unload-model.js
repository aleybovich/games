// Leaving cargo behind on the water: when the offer shows and the two-press confirmation.
// Pure: no DOM, no BABYLON, no sim.
//
// The prompt has three phases: 'hidden' (nothing on the action button), 'offered' (first press
// arms it) and 'armed' (a second press within the confirmation window unloads one step).
import {
  MASS_EPSILON_KG,
  UNLOAD_CONFIRM_WINDOW_S,
  UNLOAD_MAX_SPEED_MS,
  UNLOAD_MAX_THROTTLE,
  UNLOAD_MIN_WATER_TIME_S,
  UNLOAD_STEP_KG,
} from './config.js';

export function createUnloadPrompt() {
  return { phase: 'hidden', stepKg: 0, armedS: 0 };
}

/**
 * true when the aircraft is stopped on the water with cargo the pilot may leave behind.
 * facts: { onWater, crashed, groundSpeedMs, throttle, waterTimeS, leavableKg }
 */
export function canLeaveCargo(facts) {
  if (!facts.onWater || facts.crashed) return false;
  if (!(facts.leavableKg > MASS_EPSILON_KG)) return false;
  if (facts.groundSpeedMs > UNLOAD_MAX_SPEED_MS) return false;
  if (facts.throttle > UNLOAD_MAX_THROTTLE) return false;
  return facts.waterTimeS >= UNLOAD_MIN_WATER_TIME_S;
}

/** How much one confirmed press leaves behind: a full step, or the rest when less is aboard. */
export function unloadStepKg(leavableKg) {
  return Math.min(UNLOAD_STEP_KG, leavableKg);
}

function hide(prompt) {
  prompt.phase = 'hidden';
  prompt.stepKg = 0;
  prompt.armedS = 0;
}

/**
 * Advances the prompt by `seconds`. `available` is canLeaveCargo() for this moment.
 * Returns true when what is on the action button has to change.
 */
export function updatePrompt(prompt, available, leavableKg, seconds) {
  const before = prompt.phase;
  const stepBefore = prompt.stepKg;
  if (!available) {
    hide(prompt);
  } else {
    if (prompt.phase === 'hidden') prompt.phase = 'offered';
    prompt.stepKg = unloadStepKg(leavableKg);
    if (prompt.phase === 'armed') {
      prompt.armedS += seconds;
      if (prompt.armedS > UNLOAD_CONFIRM_WINDOW_S) {
        prompt.phase = 'offered';
        prompt.armedS = 0;
      }
    }
  }
  return prompt.phase !== before || prompt.stepKg !== stepBefore;
}

/**
 * The pilot pressed the action button. Returns 'armed' after the first press, 'confirmed'
 * after the second (unload prompt.stepKg now) and 'ignored' when nothing was on offer.
 */
export function pressPrompt(prompt) {
  if (prompt.phase === 'offered') {
    prompt.phase = 'armed';
    prompt.armedS = 0;
    return 'armed';
  }
  if (prompt.phase === 'armed') {
    prompt.phase = 'offered';
    prompt.armedS = 0;
    return 'confirmed';
  }
  return 'ignored';
}

/** Text for the action button, or null when the prompt is hidden. */
export function promptLabel(prompt) {
  const kg = Math.round(prompt.stepKg);
  if (prompt.phase === 'offered') return 'UNLOAD ' + kg + ' KG';
  if (prompt.phase === 'armed') return 'SURE? LEAVE ' + kg + ' KG';
  return null;
}
