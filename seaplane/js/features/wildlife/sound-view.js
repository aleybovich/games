// Ferry horns and gull cries. A small WebAudio graph of its own, made the first time something
// is to be heard while the Sound setting is On (after the player has clicked Start, so the
// browser lets it play); nothing sounds while Sound is Off. Loudness falls off with distance.
import { GULL_CRY, HORN } from './config.js';

/** Attack and release of a horn blast, seconds. */
const HORN_ATTACK_S = 0.08;
const HORN_RELEASE_S = 0.35;
const HORN_FILTER_HZ = 900;
const CRY_FILTER_Q = 4;
/** A gain envelope cannot ramp exponentially to zero: it fades to this instead. */
const SILENT_GAIN = 0.0001;

function loudness(distanceM, rangeM) {
  const share = 1 - distanceM / rangeM;
  return share > 0 ? share * share : 0;
}

/**
 * options: { soundOn: () => boolean }. horn(distanceM) sounds a ferry horn; cry(distanceM, notes)
 * a gull's call of that many notes. Both do nothing while sound is off or out of range.
 */
export function createSounds(options) {
  let context = null;
  let output = null;

  function ready() {
    if (!options.soundOn()) return false;
    if (!context) {
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Context) return false;
      try {
        context = new Context();
      } catch (err) {
        return false;
      }
      output = context.createGain();
      output.connect(context.destination);
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
    return context.state !== 'closed';
  }

  function envelope(peak, startS, holdS, attackS, releaseS) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(SILENT_GAIN, startS);
    gain.gain.exponentialRampToValueAtTime(peak, startS + attackS);
    gain.gain.setValueAtTime(peak, startS + attackS + holdS);
    gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, startS + attackS + holdS + releaseS);
    gain.connect(output);
    return gain;
  }

  function horn(distanceM) {
    const level = loudness(distanceM, HORN.rangeM);
    if (level <= 0 || !ready()) return;
    const start = context.currentTime;
    const end = start + HORN_ATTACK_S + HORN.lengthS + HORN_RELEASE_S;
    const gain = envelope(HORN.gain * level, start, HORN.lengthS, HORN_ATTACK_S, HORN_RELEASE_S);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = HORN_FILTER_HZ;
    filter.connect(gain);
    for (const hz of [HORN.lowHz, HORN.highHz]) {
      const tone = context.createOscillator();
      tone.type = 'sawtooth';
      tone.frequency.value = hz;
      tone.connect(filter);
      tone.start(start);
      tone.stop(end);
    }
  }

  function cry(distanceM, notes) {
    const level = loudness(distanceM, GULL_CRY.rangeM);
    if (level <= 0 || !ready()) return;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = (GULL_CRY.startHz + GULL_CRY.endHz) / 2;
    filter.Q.value = CRY_FILTER_Q;
    filter.connect(output);
    let start = context.currentTime;
    for (let i = 0; i < notes; i++) {
      const gain = envelope(GULL_CRY.gain * level, start, GULL_CRY.noteS * 0.4, GULL_CRY.noteS * 0.15, GULL_CRY.noteS * 0.45);
      gain.disconnect();
      gain.connect(filter);
      const tone = context.createOscillator();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(GULL_CRY.startHz, start);
      tone.frequency.exponentialRampToValueAtTime(GULL_CRY.endHz, start + GULL_CRY.noteS);
      tone.connect(gain);
      tone.start(start);
      tone.stop(start + GULL_CRY.noteS);
      start += GULL_CRY.noteS + GULL_CRY.gapS;
    }
  }

  return { horn, cry };
}
