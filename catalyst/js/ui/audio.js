// Small synthesized sounds (Web Audio, no files): a soft pick-up tick, a docking click, a rising
// chime for a reaction (pitch climbs with the streak), a dull thud for a mismatch.
// The audio context starts on the first user gesture, as browsers require.
const KEY = 'cat.sound';

export function createAudio(game) {
  let ctx = null, master = null;
  let enabled = read();

  function read() { try { return JSON.parse(localStorage.getItem(KEY)) !== false; } catch { return true; } }

  function ensure() {
    if (ctx || !enabled) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
    return ctx;
  }

  function tone(freq, { at = 0, dur = 0.25, type = 'sine', gain = 0.4, slide = 0 } = {}) {
    if (!enabled || !ensure()) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // a pentatonic run, so streaks climb musically
  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  const note = (base, step) => base * 2 ** (SCALE[Math.min(step, SCALE.length - 1)] / 12);

  game.on('hold', () => tone(880, { dur: 0.06, type: 'triangle', gain: 0.15 }));
  game.on('dock', () => { tone(330, { dur: 0.12, type: 'triangle', gain: 0.3, slide: 1.5 }); tone(660, { at: 0.05, dur: 0.1, gain: 0.15 }); });
  game.on('cofactor', () => tone(990, { dur: 0.18, type: 'triangle', gain: 0.22, slide: 1.2 }));
  game.on('convert', ({ streak }) => {
    const base = 523.25;
    [0, 1, 2].forEach((k, i) => tone(note(base, streak - 1 + k), { at: i * 0.07, dur: 0.5, gain: 0.25 }));
    tone(note(base, streak + 1) * 2, { at: 0.2, dur: 0.7, type: 'triangle', gain: 0.08 });
  });
  game.on('reject', () => { tone(150, { dur: 0.22, type: 'sawtooth', gain: 0.12, slide: 0.6 }); tone(110, { at: 0.04, dur: 0.18, gain: 0.25 }); });
  game.on('wave-clear', () => [0, 2, 4, 5].forEach((s, i) => tone(note(392, s), { at: i * 0.12, dur: 0.7, gain: 0.22 })));
  game.on('won', () => [0, 2, 4, 5, 7].forEach((s, i) => tone(note(392, s), { at: i * 0.12, dur: 0.9, gain: 0.22 })));
  game.on('lost', () => [4, 2, 0].forEach((s, i) => tone(note(196, s), { at: i * 0.2, dur: 0.6, type: 'triangle', gain: 0.2 })));

  // unlock on the first gesture
  const unlock = () => { if (ensure()?.state === 'suspended') ctx.resume(); };
  addEventListener('pointerdown', unlock, { passive: true });
  addEventListener('keydown', unlock);

  return {
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem(KEY, JSON.stringify(enabled)); } catch { /* private mode */ }
      if (enabled) unlock();
      return enabled;
    },
  };
}
