// Small synthesised sounds: glass ticks and chimes. No files, so nothing to download.
const NOTES = { c6: 1046.5, e6: 1318.5, g6: 1568, a6: 1760, c7: 2093, e7: 2637 };

export function createAudio(startOn) {
  let on = startOn;
  let context = null;

  function ready() {
    if (!on) return null;
    try {
      if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
      if (context.state === 'suspended') context.resume();
    } catch (error) {
      return null;
    }
    return context;
  }

  /** One decaying tone. `glide` bends the pitch to another frequency by the end. */
  function tone(frequency, { at = 0, length = 0.18, level = 0.12, shape = 'sine', glide = 0 } = {}) {
    const audio = ready();
    if (!audio) return;
    const start = audio.currentTime + at;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (glide) oscillator.frequency.exponentialRampToValueAtTime(glide, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + length + 0.03);
  }

  /** A struck-glass note: the tone plus a quieter, shorter overtone. */
  function chime(frequency, at = 0, level = 0.1) {
    tone(frequency, { at, length: 0.5, level });
    tone(frequency * 2.76, { at, length: 0.16, level: level * 0.35 });
  }

  const sounds = {
    lift: () => tone(620, { length: 0.05, level: 0.05, shape: 'triangle' }),
    turn: () => tone(820, { length: 0.05, level: 0.06, shape: 'triangle', glide: 1040 }),
    flip: () => tone(520, { length: 0.11, level: 0.07, shape: 'triangle', glide: 1100 }),
    back: () => tone(240, { length: 0.09, level: 0.07, glide: 170 }),
    place: () => chime(NOTES.e6 * (0.97 + Math.random() * 0.08), 0, 0.09),
    hint: () => { chime(NOTES.g6, 0, 0.07); chime(NOTES.c7, 0.09, 0.07); },
    win: () => [NOTES.c6, NOTES.e6, NOTES.g6, NOTES.c7, NOTES.e7].forEach((note, i) => chime(note, 0.12 + i * 0.11, 0.09)),
  };

  return {
    play: name => { if (sounds[name]) sounds[name](); },
    /** Call from a tap or click: phones only let sound start from one. */
    wake: ready,
    get on() { return on; },
    set on(value) { on = Boolean(value); if (on) ready(); },
  };
}
