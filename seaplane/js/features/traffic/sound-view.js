// The engine of the nearest traffic aircraft, heard from the player: a radial's drone (the player's engine sound's
// recipe, js/core/audio.js) that grows louder and clearer as it comes near, rises in pitch as it closes and falls
// as it goes (Doppler). A small WebAudio graph of its own, made the first time an aircraft is within RANGE.soundM
// while the Sound setting is On; silent while Sound is Off.

import { RANGE, SOUND } from './config.js';

const RAMP_S = 0.25;
const SILENT = 0;

/** The loudness 0..1 at distanceM: falls off to nothing at RANGE.soundM. */
export function engineLevel(distanceM) {
  const share = 1 - distanceM / RANGE.soundM;
  return share > 0 ? share * share : 0;
}

/** The pitch factor for a source closing at closingMs (m/s, negative going away). */
export function dopplerFactor(closingMs) {
  const c = SOUND.SOUND_MS;
  return c / Math.max(c * 0.5, c - closingMs);
}

/** options: { soundOn: () => boolean }. Returns { update(source | null), stop() }. */
export function createEngineSound(options) {
  let context = null;
  let saw = null;
  let square = null;
  let filter = null;
  let gain = null;

  function build() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return false;
    try {
      context = new Context();
    } catch (err) {
      return false;
    }
    saw = context.createOscillator();
    saw.type = 'sawtooth';
    square = context.createOscillator();
    square.type = 'square';
    const half = context.createGain();
    half.gain.value = 0.35;
    filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.5;
    gain = context.createGain();
    gain.gain.value = SILENT;
    saw.connect(filter);
    square.connect(half);
    half.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    saw.start();
    square.start();
    return true;
  }

  function ready() {
    if (!context && !build()) return false;
    if (context.state === 'suspended') context.resume().catch(() => {});
    return context.state !== 'closed';
  }

  /** source: { distanceM, closingMs, rpm } of the nearest aircraft, or null for silence. */
  function update(source) {
    const level = source && options.soundOn() ? engineLevel(source.distanceM) : 0;
    if (!level) {
      if (context) gain.gain.setTargetAtTime(SILENT, context.currentTime, RAMP_S);
      return;
    }
    if (!ready()) return;
    const t = context.currentTime;
    const hz = (SOUND.BASE_HZ + source.rpm * SOUND.PER_RPM_HZ) * dopplerFactor(source.closingMs);
    saw.frequency.setTargetAtTime(hz, t, 0.08);
    square.frequency.setTargetAtTime(hz * 0.5, t, 0.08);
    // far away the high notes are lost first
    filter.frequency.setTargetAtTime(220 + 1400 * level, t, 0.1);
    gain.gain.setTargetAtTime(SOUND.GAIN * level, t, RAMP_S);
  }

  function stop() {
    if (context) gain.gain.setTargetAtTime(SILENT, context.currentTime, 0.05);
  }

  return { update, stop };
}
