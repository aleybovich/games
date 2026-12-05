// Synthetic flights for the crash debrief's unit tests: the last seconds before a crash, sampled like the
// flight record (js/features/debrief/record-model.js), and the sample at the impact.
import { RECORD_EVERY_S } from '../../../js/features/debrief/config.js';
import { createSample } from '../../../js/features/debrief/record-model.js';

/** Simulation time of the crash in every synthetic flight. */
export const CRASH_T = 100;

/**
 * A sample `before` seconds before the crash. shape(secondsBefore) returns the fields that differ from a steady glide:
 * 63 kt, 500 ft/min down, 3° nose-up, flaps 30, power 30%, 1,900 kg, still air.
 */
export function sampleAt(t, before, shape) {
  return Object.assign(createSample(), {
    t, iasKt: 63, gsKt: 63, vsFpm: -500, pitchDeg: 3, bankDeg: 0, aglFt: 40 + before * 8, groundM: 0, altM: 12 + before * 2.5,
    flaps: 2, throttle: 0.3, rpm: 0.4, stall: false, onWater: false, engineOn: true, massKg: 1900, headwindKt: 0, driftKt: 0,
  }, shape ? shape(before) : {});
}

/** Samples every RECORD_EVERY_S for `seconds` before the crash, oldest first. */
export function flight(seconds, shape) {
  const history = [];
  for (let before = seconds; before > 1e-9; before -= RECORD_EVERY_S) history.push(sampleAt(CRASH_T - before, before, shape));
  return history;
}

/** The sample at the impact: the glide's fields with these changed. */
export function impactSample(fields) {
  return sampleAt(CRASH_T, 0, () => fields);
}
