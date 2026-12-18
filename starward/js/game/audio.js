// All sound is synthesised: no files. One master gain, an engine drone, short effects, and a slow ambient score.
import { clamp } from '../model/rng.js';

const MASTER_GAIN = 0.55;
const MUSIC_GAIN = 0.16;
// the score: slow chords drawn from one dark mode, each note a soft sine with a long tail
const CHORDS = [[146.83, 220, 349.23], [130.81, 196, 311.13], [174.61, 261.63, 392], [116.54, 174.61, 293.66], [146.83, 233.08, 349.23]];
const CHORD_SECONDS = 9;

export const audio = {
  ctx: null, master: null, noise: null, engine: null, music: null, musicTimer: null, sound: true, musicOn: true,

  /** Call from a user gesture: browsers only start audio then. */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const ctx = this.ctx = new Context();
      this.master = ctx.createGain();
      this.master.gain.value = this.sound ? MASTER_GAIN : 0;
      this.master.connect(ctx.destination);
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buffer;
      // engine: filtered noise for the rush, a low saw for the rumble
      const rush = ctx.createBufferSource(); rush.buffer = buffer; rush.loop = true;
      const rushFilter = ctx.createBiquadFilter(); rushFilter.type = 'lowpass'; rushFilter.frequency.value = 150;
      const rushGain = ctx.createGain(); rushGain.gain.value = 0;
      const rumble = ctx.createOscillator(); rumble.type = 'sawtooth'; rumble.frequency.value = 42;
      const rumbleFilter = ctx.createBiquadFilter(); rumbleFilter.type = 'lowpass'; rumbleFilter.frequency.value = 180;
      const rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
      rush.connect(rushFilter); rushFilter.connect(rushGain); rushGain.connect(this.master);
      rumble.connect(rumbleFilter); rumbleFilter.connect(rumbleGain); rumbleGain.connect(this.master);
      rush.start(); rumble.start();
      this.engine = { rushFilter, rushGain, rumble, rumbleGain };
      // score bus: a long echo makes three sines sound like a room
      const bus = ctx.createGain(); bus.gain.value = this.musicOn ? MUSIC_GAIN : 0;
      const echo = ctx.createDelay(1.5); echo.delayTime.value = 0.83;
      const feedback = ctx.createGain(); feedback.gain.value = 0.46;
      const soften = ctx.createBiquadFilter(); soften.type = 'lowpass'; soften.frequency.value = 1400;
      bus.connect(soften); soften.connect(this.master);
      soften.connect(echo); echo.connect(feedback); feedback.connect(soften);
      this.music = { bus, step: 0 };
      this.playChord();
      this.musicTimer = setInterval(() => this.playChord(), CHORD_SECONDS * 1000);
    } catch (error) { this.ctx = null; }
  },
  setSound(on) { this.sound = on; if (this.master) this.master.gain.value = on ? MASTER_GAIN : 0; },
  setMusic(on) { this.musicOn = on; if (this.music) this.music.bus.gain.setTargetAtTime(on ? MUSIC_GAIN : 0, this.ctx.currentTime, 0.5); },
  playChord() {
    if (!this.ctx || !this.music || !this.musicOn || this.ctx.state !== 'running') return;
    const chord = CHORDS[(this.music.step++ * 3 + Math.floor(Math.random() * 2)) % CHORDS.length];
    const now = this.ctx.currentTime;
    chord.forEach((frequency, i) => {
      const osc = this.ctx.createOscillator(); osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.value = frequency * (i === 2 && Math.random() < 0.4 ? 2 : 1);
      osc.detune.value = (Math.random() - 0.5) * 10;
      const gain = this.ctx.createGain();
      const start = now + i * 0.7 + Math.random() * 0.4;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5 / (i + 1.4), start + 2.6);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + CHORD_SECONDS + 1.5);
      osc.connect(gain); gain.connect(this.music.bus);
      osc.start(start); osc.stop(start + CHORD_SECONDS + 1.6);
    });
  },
  tone(from, to, seconds, type, volume, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + seconds);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t); osc.stop(t + seconds + 0.02);
  },
  hiss(seconds, from, to, volume, q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const source = this.ctx.createBufferSource(); source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + seconds);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.start(t, Math.random()); source.stop(t + seconds + 0.05);
  },
  laser() { this.tone(1500 + Math.random() * 200, 170, 0.11, 'sawtooth', 0.07); this.tone(420, 90, 0.07, 'square', 0.03); },
  enemyLaser(distance) { const v = 0.05 * clamp(1 - distance / 3000, 0, 1); if (v > 0.004) this.tone(700, 120, 0.13, 'square', v); },
  boom(scale, distance) {
    const v = clamp(1 - distance / 9000, 0, 1) * 0.55 * Math.min(1.6, scale);
    if (v > 0.01) { this.hiss(0.7 + scale * 0.6, 1800, 60, v); this.tone(90, 30, 0.6, 'sine', v * 0.7); this.hiss(1.6, 500, 40, v * 0.4, 0.5); }
  },
  hit() { this.hiss(0.18, 3000, 300, 0.18); this.tone(180, 60, 0.18, 'square', 0.08); },
  shieldHit() { this.tone(900, 300, 0.16, 'sine', 0.07); this.hiss(0.1, 5000, 1200, 0.07); },
  hitMarker() { this.tone(2200, 1800, 0.035, 'square', 0.035); },
  beep() { this.tone(880, 880, 0.08, 'sine', 0.08); this.tone(1320, 1320, 0.08, 'sine', 0.07, 0.09); },
  alarm() { for (let i = 0; i < 3; i++) this.tone(600, 900, 0.14, 'square', 0.06, i * 0.2); },
  jump() { this.hiss(3, 200, 4000, 0.25, 2); this.tone(60, 600, 2.8, 'sawtooth', 0.06); },
  dock() { this.tone(523, 523, 0.12, 'sine', 0.08); this.tone(659, 659, 0.12, 'sine', 0.08, 0.13); this.tone(784, 784, 0.25, 'sine', 0.08, 0.26); },
  cash(up) { this.tone(up ? 660 : 880, up ? 880 : 660, 0.07, 'sine', 0.05); },
  boost() { this.hiss(0.5, 300, 2600, 0.12, 1.5); },
  shock() { this.tone(70, 1800, 0.5, 'sawtooth', 0.12); this.hiss(1.2, 6000, 80, 0.3); },
  rock() { this.hiss(0.35, 900, 90, 0.16); },
  /** Call every frame: the engine follows the throttle. */
  engineTick(active, throttle, cruise, boosting) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    const push = throttle + (boosting ? 0.8 : 0);
    this.engine.rushFilter.frequency.setTargetAtTime(110 + push * 420 + (cruise ? 900 : 0), t, 0.2);
    this.engine.rushGain.gain.setTargetAtTime(active ? 0.05 + push * 0.09 + (cruise ? 0.06 : 0) : 0, t, 0.3);
    this.engine.rumble.frequency.setTargetAtTime(38 + push * 30, t, 0.3);
    this.engine.rumbleGain.gain.setTargetAtTime(active ? 0.02 + push * 0.03 : 0, t, 0.3);
  },
};
