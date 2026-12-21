// The engine of the nearest traffic aircraft, heard from the player: a radial's drone (the player's engine sound's
// recipe, js/core/audio.js) that grows louder and clearer as it comes near, rises in pitch as it closes and falls
// as it goes (Doppler); or, for a type with two turboprops (type-config.js `sound`: 'twinTurbine'), their hum, whine
// and hiss by the player's own recipe (js/api/engine-sound.js twinTurbineSound), from outside. A small WebAudio graph
// of its own, made the first time an aircraft is within RANGE.soundM while the Sound setting is On (the turboprops'
// voices the first time one is heard); silent while Sound is Off.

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

/** The engine kinds heard (type-config.js TYPE_BODIES' `sound`, js/api/airframes.js's names). */
export const TWIN_TURBINE = 'twinTurbine';
/** The twin's voices are the player's recipe times this (heard from outside, among the world's other sounds). */
const TWIN_GAIN = 1.6;
const NOISE_S = 2;

/**
 * What a twin turboprop sounds like from the player at engine speed rpm, loudness `level` (engineLevel) and closing
 * speed closingMs: the recipe's notes (recipe: js/api/engine-sound.js twinTurbineSound) shifted by the Doppler factor,
 * its loudness times the level; the hum's lowpass closes with the distance, as the radial's does. -> { humHz, hum2Hz,
 * lowpassHz, humGain, whineHz, whine2Hz, whineGain, hissHz, hissGain }.
 */
export function twinVoices(recipe, rpm, level, closingMs) {
  const s = recipe(rpm, { away: true });
  const shift = dopplerFactor(closingMs);
  const loud = level * TWIN_GAIN;
  return {
    humHz: s.humHz * shift, hum2Hz: s.hum2Hz * shift, lowpassHz: s.lowpassHz * (0.4 + 0.6 * level), humGain: s.humGain * loud,
    whineHz: s.whineHz * shift, whine2Hz: s.whine2Hz * shift, whineGain: s.whineGain * loud * level,
    hissHz: s.hissHz, hissGain: s.hissGain * loud * level,
  };
}

/** options: { soundOn: () => boolean, twinRecipe: () => js/api/engine-sound.js's twinTurbineSound (or null) }.
 *  Returns { update(source | null), stop(), levels() }. */
export function createEngineSound(options) {
  let context = null;
  let saw = null;
  let square = null;
  let filter = null;
  let gain = null;
  let twin = null;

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

  /** The turboprops' voices: a hum per engine through one lowpass, two turbines' whine, a band of noise as their hiss. */
  function buildTwin() {
    const out = level => {
      const g = context.createGain();
      g.gain.value = level;
      g.connect(context.destination);
      return g;
    };
    const osc = (type, to) => {
      const o = context.createOscillator();
      o.type = type;
      o.connect(to);
      o.start();
      return o;
    };
    const humG = out(SILENT);
    const whineG = out(SILENT);
    const hissG = out(SILENT);
    const humF = context.createBiquadFilter();
    humF.type = 'lowpass';
    humF.Q.value = 0.8;
    humF.connect(humG);
    const hissF = context.createBiquadFilter();
    hissF.type = 'bandpass';
    hissF.Q.value = 1.1;
    hissF.connect(hissG);
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * NOISE_S), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    noise.connect(hissF);
    noise.start();
    return { hum: osc('sawtooth', humF), hum2: osc('sawtooth', humF), humF, humG, whine: osc('sine', whineG), whine2: osc('sine', whineG), whineG, hissF, hissG };
  }

  function quietTwin(t, ramp) {
    if (!twin) return;
    for (const g of [twin.humG, twin.whineG, twin.hissG]) g.gain.setTargetAtTime(SILENT, t, ramp);
  }

  function playTwin(t, source, level) {
    const recipe = options.twinRecipe && options.twinRecipe();
    if (!recipe) return false;
    if (!twin) twin = buildTwin();
    const v = twinVoices(recipe, source.rpm, level, source.closingMs);
    twin.hum.frequency.setTargetAtTime(v.humHz, t, 0.08);
    twin.hum2.frequency.setTargetAtTime(v.hum2Hz, t, 0.08);
    twin.humF.frequency.setTargetAtTime(v.lowpassHz, t, 0.1);
    twin.humG.gain.setTargetAtTime(v.humGain, t, RAMP_S);
    twin.whine.frequency.setTargetAtTime(v.whineHz, t, 0.25);
    twin.whine2.frequency.setTargetAtTime(v.whine2Hz, t, 0.25);
    twin.whineG.gain.setTargetAtTime(v.whineGain, t, RAMP_S);
    twin.hissF.frequency.setTargetAtTime(v.hissHz, t, 0.2);
    twin.hissG.gain.setTargetAtTime(v.hissGain, t, RAMP_S);
    return true;
  }

  /** source: { distanceM, closingMs, rpm, sound ('twinTurbine' or the radial) } of the nearest aircraft, or null for silence. */
  function update(source) {
    const level = source && options.soundOn() ? engineLevel(source.distanceM) : 0;
    if (!level) {
      if (context) gain.gain.setTargetAtTime(SILENT, context.currentTime, RAMP_S);
      if (context) quietTwin(context.currentTime, RAMP_S);
      return;
    }
    if (!ready()) return;
    const t = context.currentTime;
    if (source.sound === TWIN_TURBINE && playTwin(t, source, level)) {
      gain.gain.setTargetAtTime(SILENT, t, RAMP_S);
      return;
    }
    quietTwin(t, RAMP_S);
    const hz = (SOUND.BASE_HZ + source.rpm * SOUND.PER_RPM_HZ) * dopplerFactor(source.closingMs);
    saw.frequency.setTargetAtTime(hz, t, 0.08);
    square.frequency.setTargetAtTime(hz * 0.5, t, 0.08);
    // far away the high notes are lost first
    filter.frequency.setTargetAtTime(220 + 1400 * level, t, 0.1);
    gain.gain.setTargetAtTime(SOUND.GAIN * level, t, RAMP_S);
  }

  function stop() {
    if (context) gain.gain.setTargetAtTime(SILENT, context.currentTime, 0.05);
    if (context) quietTwin(context.currentTime, 0.05);
  }

  /** The voices' loudness as aimed for now, for the tests: { radial, hum, whine, hiss } (the twin's null until made),
   *  or null before any sound. */
  function levels() {
    if (!context) return null;
    const of = g => (twin ? twin[g].gain.value : null);
    return { radial: gain.gain.value, hum: of('humG'), whine: of('whineG'), hiss: of('hissG') };
  }

  return { update, stop, levels };
}
