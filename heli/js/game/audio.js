// All sound is made here with Web Audio: no files. Three groups of voices run into one limiter:
//   the helicopter (rotor slap, turbines, tail rotor, wind), always running and driven every frame from the
//   simulation; the cockpit's warning tones, a few steady oscillators whose beeps are scheduled a moment ahead;
//   and one-shot effects (gun, launches, explosions, radio, chimes) played when the simulation reports an event.
// Nothing sounds until init() has been called from a user gesture: browsers only start audio then. A phone
// suspends the context when the page is hidden; every entry point copes with a context that is not running.
import { clamp } from '../model/rng.js';
import { HELI, GUN } from '../model/config.js';
import { say, readyVoice } from './voice.js';

const MASTER_GAIN = 0.8;
const SOUND_SPEED_MS = 340;
const MAX_DELAY_S = 3;                  // an explosion further than a kilometre is still heard within three seconds
const PAUSED_LEVEL = 0.22;              // the helicopter's own noise while the game is paused
const REPLAY_LEVEL = 0.6;
const DRIVE_EVERY_S = 0.05;             // the continuous voices are re-aimed twenty times a second: plenty for the ear
const LOOKAHEAD_S = 0.15;               // warning beeps are scheduled this far ahead of the audio clock

// the Mi-24: five blades at about 240 rpm, a three-blade tail rotor at about 1100 rpm
const BLADE_PASS_HZ = 20;
const TAIL_PASS_HZ = 56;
const TURBINE_HZ = 2150, TURBINE_IDLE_HZ = 620, TURBINE_DETUNE = 1.013;

const MISSILE_BEEP_EVERY_S = 0.13;
const RADAR_TICK_EVERY_S = 1.1;
const ATGM_BEEP_EVERY_S = 1.1;
const ATGM_SEEK_EVERY_S = 0.45;
const FUEL_CHIME_EVERY_S = 20;
const PULLUP_EVERY_S = 0.62;
const PULLUP_SINK_MS = 5;               // sinking faster than this...
const PULLUP_SECONDS = 3.2;             // ...with the ground less than this many seconds away
const EDGE_S = 0.006;                   // every beep fades in and out this fast, so none of them clicks

const EXPLOSION_REF_M = 350;            // at this distance an explosion is half as loud as at none
const AA_THUD_MIN_GAP_S = 0.12;         // however many guns fire, no more bursts than this are voiced
const NOISE_REF_BAND_HZ = 6000;         // filtered noise is levelled as if this much of it always got through
const QUIET = 0.008;                    // anything that would be quieter than this is not played at all

/** One pulse per cycle of a sawtooth, sharp at the front: the slap of each blade. */
function slapCurve() {
  const curve = new Float32Array(257);
  for (let i = 0; i < curve.length; i++) {
    const phase = i / (curve.length - 1);
    curve[i] = Math.pow(1 - phase, 5);
  }
  return curve;
}

/** A gentle clip after the limiter: whatever still gets past it is rounded off, not cut. */
function softClipCurve() {
  const curve = new Float32Array(513);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.5) / Math.tanh(1.5);
  }
  return curve;
}

export const audio = {
  ctx: null, sound: true,
  out: null, limiter: null, engineBus: null, fxBus: null, warnBus: null,
  noise: null,
  heli: null,          // the continuous voices
  gun: null,
  tones: null,         // the warning voices
  driveT: 0,
  hx: 0, hy: 0, hz: 0, hasHeli: false,
  gunGapS: 0.15, lastGunAt: -1, lastThudAt: -1,
  next: { missile: 0, radar: 0, atgm: 0, fuel: 0, pullup: 0 },
  missileFlip: false,

  /** Call from a user gesture. Creates the context the first time; after that it only wakes a suspended one. */
  init() {
    readyVoice();
    if (this.ctx) { this.wake(); return; }
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      this.ctx = new Context();
      this.build();
      this.wake();
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
      }
    } catch (error) {
      this.ctx = null;     // no sound is better than no game
    }
  },

  /** A phone suspends audio when the page is hidden; ask for it back (the browser may want a gesture first). */
  wake() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running' || typeof ctx.resume !== 'function') return;
    const asked = ctx.resume();
    if (asked && typeof asked.catch === 'function') asked.catch(() => {});
  },

  running() {
    return !!this.ctx && this.ctx.state === 'running';
  },

  setSound(on) {
    this.sound = !!on;
    if (this.out) this.out.gain.setTargetAtTime(this.sound ? MASTER_GAIN : 0, this.ctx.currentTime, 0.04);
  },

  /* ---------- building the graph ---------- */
  build() {
    const ctx = this.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.sound ? MASTER_GAIN : 0;
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -9;
    this.limiter.knee.value = 8;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.2;
    this.limiter.connect(clip);
    clip.connect(this.out);
    this.out.connect(ctx.destination);
    this.engineBus = this.bus(0);
    this.fxBus = this.bus(1);
    this.warnBus = this.bus(0.9);
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    this.buildHeli();
    this.buildTruck();
    this.buildGun();
    this.buildTones();
  },

  bus(level) {
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    gain.connect(this.limiter);
    return gain;
  },

  gain(level, to) {
    const node = this.ctx.createGain();
    node.gain.value = level;
    if (to) node.connect(to);
    return node;
  },

  filter(type, frequency, q, to) {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    if (to) node.connect(to);
    return node;
  },

  osc(type, frequency, to) {
    const node = this.ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    if (to) node.connect(to);
    node.start();
    return node;
  },

  /** The noise buffer played round and round, starting at a random place so no two voices are the same. */
  noiseLoop(to) {
    const node = this.ctx.createBufferSource();
    node.buffer = this.noise;
    node.loop = true;
    node.connect(to);
    node.start(0, Math.random() * 1.5);
    return node;
  },

  buildHeli() {
    const ctx = this.ctx;
    const bus = this.engineBus;
    // blade slap: low-passed noise, let through once per blade by a sharp pulse
    const slapGate = this.gain(0, bus);
    const slapFilter = this.filter('lowpass', 520, 0.8, slapGate);
    this.noiseLoop(slapFilter);
    const slapDepth = this.gain(0, slapGate.gain);
    const shaper = ctx.createWaveShaper();
    shaper.curve = slapCurve();
    shaper.connect(slapDepth);
    const blade = this.osc('sawtooth', BLADE_PASS_HZ, shaper);
    // the thump under it: the same sawtooth with everything above the first few harmonics taken off
    const thump = this.gain(0, bus);
    blade.connect(this.filter('lowpass', 110, 0.7, thump));
    // the steady rush of air through the disc
    const rush = this.gain(0, bus);
    this.noiseLoop(this.filter('lowpass', 240, 0.5, rush));
    // twin turbines: two tones a hair apart beat against each other, through a band that follows them
    const whine = this.gain(0, bus);
    const whineBand = this.filter('bandpass', TURBINE_HZ, 5, whine);
    const turbineA = this.osc('sawtooth', TURBINE_HZ, whineBand);
    const turbineB = this.osc('sawtooth', TURBINE_HZ * TURBINE_DETUNE, whineBand);
    const hiss = this.gain(0, bus);
    this.noiseLoop(this.filter('bandpass', 4200, 0.9, hiss));
    // tail rotor: a buzz, louder when the pedals work
    const tail = this.gain(0, bus);
    const tailOsc = this.osc('sawtooth', TAIL_PASS_HZ, this.filter('bandpass', 240, 1.2, tail));
    // wind over the airframe
    const wind = this.gain(0, bus);
    const windBand = this.filter('bandpass', 600, 0.5, wind);
    this.noiseLoop(windBand);
    this.heli = { blade, slapDepth, slapFilter, thump, rush, whine, whineBand, turbineA, turbineB, hiss, tail, tailOsc, wind, windBand };
  },

  /** A lorry's diesel, heard near the fuel truck: two rough tones through a filter that opens as it pulls. */
  buildTruck() {
    const level = this.gain(0, this.engineBus), band = this.filter('lowpass', 190, 0.8, level);
    this.truck = { level, band, low: this.osc('sawtooth', 31, band), high: this.osc('square', 46.5, this.gain(0.35, band)) };
  },
  driveTruck(noise, t) {
    const v = this.truck, near = noise && noise.on ? 40 / (40 + noise.distanceM) : 0, pace = noise ? noise.pace : 0;
    v.level.gain.setTargetAtTime(near * near * (0.35 + 0.35 * pace), t, 0.2);
    v.low.frequency.setTargetAtTime(24 + 26 * pace, t, 0.25);
    v.high.frequency.setTargetAtTime(36.4 + 39 * pace, t, 0.25);
    v.band.frequency.setTargetAtTime(170 + 330 * pace, t, 0.25);
  },

  /** The Yak-B: about 70 rounds a second is not heard as shots but as one tearing buzz. Opened by each burst. */
  buildGun() {
    const gate = this.gain(0, this.fxBus);
    const saw = this.osc('sawtooth', GUN.ROUNDS_PER_S, null);
    // noise chopped by the firing rate
    const chopped = this.gain(1.1, gate);
    this.noiseLoop(this.filter('bandpass', 1500, 0.7, chopped));
    saw.connect(this.gain(1.1, chopped.gain));
    // and the rate itself as a rasping tone
    saw.connect(this.filter('lowpass', 900, 0.7, this.gain(0.32, gate)));
    // the report rolling away after the burst
    const tail = this.gain(0, this.fxBus);
    this.noiseLoop(this.filter('lowpass', 380, 0.6, tail));
    this.gun = { gate, saw, tail };
  },

  /** A steady oscillator behind a closed gain: a beep is the gain opening for a moment. `softenHz` rounds a square wave off. */
  beeper(type, frequency, softenHz = 0) {
    const gate = this.gain(0, this.warnBus);
    const osc = this.osc(type, frequency, softenHz ? this.filter('lowpass', softenHz, 0.7, gate) : gate);
    return { osc, gate };
  },

  buildTones() {
    const missile = this.beeper('triangle', 1480);
    const radar = this.beeper('sine', 880);
    const atgm = this.beeper('square', 1050, 2600);
    // radar lock: a tone that climbs and starts again, three times a second
    const warble = this.beeper('triangle', 760);
    this.osc('sawtooth', 3.2, this.gain(190, warble.osc.frequency));
    // the R-60's seeker: a rough growl that rises as the lock comes, and goes smooth when it has it
    const growl = this.gain(0, this.warnBus);
    const rough = this.gain(0.6, growl);
    const growlOsc = this.osc('sawtooth', 220, this.filter('lowpass', 1100, 1, rough));
    const roughDepth = this.gain(0.4, rough.gain);
    this.osc('sine', 27, roughDepth);
    const pull = this.beeper('square', 700, 1800);
    this.tones = { missile, radar, atgm, warble, growl, growlOsc, roughDepth, pull };
  },

  /* ---------- one-shot sounds ---------- */
  /** A tone sliding from one pitch to another and dying away. */
  tone(from, to, seconds, type, volume, delay = 0, bus = this.fxBus) {
    if (volume < QUIET) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + seconds);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + EDGE_S);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + seconds + 0.03);
  },

  /** A note that holds and lets go: for chimes. */
  note(frequency, seconds, volume, delay = 0, type = 'sine', bus = this.fxBus) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.setTargetAtTime(0, t + seconds * 0.35, seconds * 0.25);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + seconds * 1.6 + 0.05);
  },

  /** Filtered noise whose colour slides from one cutoff to another as it dies away. */
  hiss(seconds, from, to, volume, delay = 0, kind = 'lowpass', q = 0.7, attack = 0.004) {
    if (volume < QUIET) return;
    // a narrow filter lets little of the noise through: make up for it, so `volume` means the same for every colour
    const band = kind === 'lowpass' ? from : kind === 'bandpass' ? from / q : NOISE_REF_BAND_HZ;
    const level = volume * clamp(Math.sqrt(NOISE_REF_BAND_HZ / band), 1, 8);
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = kind;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.fxBus);
    source.start(t, Math.random() * 1.5);
    source.stop(t + seconds + 0.05);
  },

  /** How far an event is from the helicopter's ears (0 when no helicopter is known). */
  distanceTo(e) {
    if (!this.hasHeli || typeof e.x !== 'number') return 0;
    return Math.hypot(e.x - this.hx, (e.y || 0) - this.hy, e.z - this.hz);
  },

  explosion(e) {
    const d = this.distanceTo(e);
    const delay = Math.min(MAX_DELAY_S, d / SOUND_SPEED_MS);
    const size = clamp((e.size || 8) / 14, 0.3, 2);
    const big = e.kind === 'big';
    const v = Math.min(1.1, size * (big ? 1.5 : 1)) * EXPLOSION_REF_M / (EXPLOSION_REF_M + d);
    if (v < QUIET) return;
    // air takes the top off a far blast: near, a crack and a boom; far, only the low part arrives
    const far = clamp(d / 4000, 0, 1);
    const top = 2600 - 2200 * far;
    const long = 0.7 + size * 0.5 + (big ? 1 : 0);
    if (e.kind === 'water') {
      this.hiss(long * 0.8, top * 0.6, 90, v * 0.5, delay);
      this.hiss(long * 1.6, 5000 - 3500 * far, 900, v * 0.35, delay + 0.05, 'bandpass', 0.6, 0.08);   // the plume falling back
      this.tone(70, 32, 0.5, 'sine', v * 0.5, delay);
    } else {
      if (d < 900) this.hiss(0.09, 6000, 1500, v * 0.5 * (1 - d / 900), delay, 'highpass', 0.7, 0.001);
      this.hiss(long, top, 55, v * 0.8, delay);
      this.tone(95, 30, 0.55 + size * 0.2, 'sine', v * 0.7, delay);
    }
    // the rumble that rolls on after it
    this.hiss(1.8 + size * 1.2 + (big ? 2 : 0), 170, 40, v * 0.45, delay + 0.08, 'lowpass', 0.5, 0.15);
    if (!big) return;
    // rounds cooking off for three seconds
    for (let i = 0; i < 9; i++) {
      const at = delay + 0.3 + Math.random() * 2.8;
      this.hiss(0.18 + Math.random() * 0.2, top * 0.8, 120, v * (0.15 + Math.random() * 0.25), at);
      this.tone(140, 50, 0.16, 'sine', v * 0.2, at);
    }
  },

  /** Our own gun: opens the buzz for as long as bursts keep coming, then lets the report roll away. */
  gunBurst() {
    const t = this.ctx.currentTime;
    if (this.lastGunAt >= 0 && t - this.lastGunAt < 0.4) this.gunGapS = clamp(t - this.lastGunAt, 0.04, 0.3);
    this.lastGunAt = t;
    const hold = this.gunGapS * 1.2;
    const { gate, saw, tail } = this.gun;
    // every burst is a hair different in pitch: the gun's rate wanders
    saw.frequency.setTargetAtTime(GUN.ROUNDS_PER_S * (0.96 + Math.random() * 0.08), t, 0.02);
    gate.gain.cancelScheduledValues(t);
    gate.gain.setTargetAtTime(0.5, t, 0.004);
    gate.gain.setTargetAtTime(0, t + hold, 0.025);
    tail.gain.cancelScheduledValues(t);
    tail.gain.setTargetAtTime(1.1, t, 0.03);
    tail.gain.setTargetAtTime(0, t + hold, 0.24);
  },

  /** Somebody else's gun, heard from the helicopter: a few dull thuds, late by the distance. */
  enemyGun(e) {
    const t = this.ctx.currentTime;
    if (t - this.lastThudAt < AA_THUD_MIN_GAP_S) return;
    this.lastThudAt = t;
    const d = this.distanceTo(e);
    const v = 0.5 * 500 / (500 + d);
    const delay = Math.min(MAX_DELAY_S, d / SOUND_SPEED_MS);
    for (let i = 0; i < 3; i++) {
      const at = delay + i * 0.075;
      this.tone(120, 48, 0.11, 'sine', v, at);
      this.hiss(0.09, 900 - 500 * clamp(d / 3000, 0, 1), 120, v * 0.6, at);
    }
  },

  launch(e) {
    const own = e.owner === -1 || e.owner === undefined;
    const d = own ? 0 : this.distanceTo(e);
    const v = (own ? 1 : 0.6) * 400 / (400 + d);
    const delay = own ? 0 : Math.min(MAX_DELAY_S, d / SOUND_SPEED_MS);
    if (e.kind === 's8') {
      // a rocket: a short sharp rip
      this.hiss(0.45, 3200, 500, v * 0.34, delay, 'bandpass', 0.8, 0.01);
      this.hiss(0.3, 700, 120, v * 0.25, delay);
      return;
    }
    // a missile: the motor lights with a bang and tears away from the rail
    this.hiss(0.12, 2400, 300, v * 0.4, delay);
    this.hiss(1.3, 900, 3200, v * 0.3, delay + 0.02, 'bandpass', 1.1, 0.05);
    this.hiss(1.6, 500, 90, v * 0.3, delay + 0.02, 'lowpass', 0.6, 0.04);
    this.tone(180, 60, 0.5, 'sawtooth', v * 0.08, delay);
  },

  flarePop() {
    const delay = Math.random() * 0.07;
    this.hiss(0.07, 1400, 500, 0.12, delay, 'bandpass', 1.2, 0.002);
    this.tone(320, 150, 0.08, 'sine', 0.07, delay);
    this.hiss(0.5, 3000, 1200, 0.025, delay + 0.03, 'bandpass', 0.8, 0.05);     // the fizz of it burning
  },

  radio() {
    // the squelch opening, a breath of the carrier, the squelch closing
    this.hiss(0.025, 3000, 2000, 0.16, 0, 'bandpass', 2, 0.001);
    this.hiss(0.16, 1900, 1700, 0.05, 0.02, 'bandpass', 2.5, 0.01);
    this.hiss(0.02, 2400, 1500, 0.1, 0.19, 'bandpass', 2, 0.001);
  },

  heliHit(e) {
    const v = clamp(0.25 + (e.dmg || 10) / 60, 0.25, 0.8);
    this.hiss(0.2, 3200, 300, v * 0.5, 0, 'lowpass', 0.8, 0.001);
    this.tone(210, 70, 0.2, 'square', v * 0.16);
    this.tone(1900, 1200, 0.25, 'sine', v * 0.05, 0.01);     // the airframe ringing
  },

  crash() {
    this.hiss(1.4, 2200, 60, 0.9, 0, 'lowpass', 0.7, 0.002);
    this.tone(80, 28, 0.9, 'sine', 0.7);
    this.hiss(3.5, 160, 40, 0.4, 0.1, 'lowpass', 0.5, 0.2);
  },

  ending(result) {
    if (result === 'won') {
      // a short rising call, the last note held
      this.note(523.25, 0.3, 0.1, 0, 'triangle');
      this.note(659.25, 0.3, 0.1, 0.16, 'triangle');
      this.note(783.99, 0.3, 0.1, 0.32, 'triangle');
      this.note(1046.5, 1.1, 0.12, 0.5, 'triangle');
      return;
    }
    this.note(392, 0.5, 0.1, 0, 'triangle');
    this.note(311.13, 0.5, 0.1, 0.28, 'triangle');
    this.note(233.08, 1.4, 0.12, 0.56, 'triangle');
    this.note(116.54, 1.6, 0.1, 0.56, 'sine');
  },

  fuelChime() {
    this.next.fuel = this.ctx.currentTime + FUEL_CHIME_EVERY_S;
    this.note(784, 0.35, 0.07, 0, 'sine', this.warnBus);
    this.note(587.33, 0.5, 0.07, 0.22, 'sine', this.warnBus);
  },

  /** "Pull up": two tones, low then high. Shared by the event and the frame check so it never doubles. */
  pullUp() {
    const t = this.ctx.currentTime;
    if (t < this.next.pullup) return;
    this.next.pullup = t + PULLUP_EVERY_S;
    this.pulse(this.tones.pull, t + 0.01, 0.2, 0.09, 720);
    this.pulse(this.tones.pull, t + 0.24, 0.26, 0.09, 1040);
  },

  warning(kind) {
    if (kind === 'fuel') {
      // the frame check may have chimed already this second
      if (this.ctx.currentTime >= this.next.fuel) this.fuelChime();
    }
    else if (kind === 'pullup') this.pullUp();
    else if (kind === 'gunhot') {
      // the breech stopping: a dry clack
      this.hiss(0.03, 4000, 1200, 0.2, 0, 'bandpass', 1.5, 0.001);
      this.tone(240, 120, 0.05, 'square', 0.07);
    } else if (kind === 'noammo') {
      this.hiss(0.02, 3000, 1500, 0.12, 0, 'bandpass', 2, 0.001);
      this.hiss(0.02, 3000, 1500, 0.1, 0.09, 'bandpass', 2, 0.001);
    } else if (kind === 'range') {
      this.tone(300, 240, 0.12, 'triangle', 0.08, 0, this.warnBus);
    } else if (kind === 'missile') {
      this.next.missile = 0;       // start the beeping at once, not at its next beat
    }
  },

  /** One simulation event. */
  event(e) {
    if (!e || !this.running()) return;
    switch (e.type) {
      case 'gun':
        if (e.from === -1) this.gunBurst(); else this.enemyGun(e);
        break;
      case 'launch': this.launch(e); break;
      case 'explode': this.explosion(e); break;
      case 'flare': this.flarePop(); break;
      case 'radio': this.radio(); say(e.text, !!e.urgent); break;
      case 'kill':
        if (e.by === 'wing') break;                 // (the second helicopter's: not the player's chime)
        this.note(880, 0.16, 0.06, 0.05);
        this.note(1318.5, 0.3, 0.06, 0.15);
        break;
      case 'hit': this.heliHit(e); break;
      case 'warn': this.warning(e.kind); break;
      case 'crash': this.crash(); break;
      case 'landed': this.tone(90, 45, 0.18, 'sine', 0.3); this.hiss(0.15, 500, 120, 0.12); break;
      case 'service':
        if (e.done) { this.note(659.25, 0.18, 0.06); this.note(987.77, 0.3, 0.06, 0.12); }
        break;
      case 'tanker':
        if (e.what === 'ready') { this.note(659.25, 0.18, 0.06); this.note(987.77, 0.3, 0.06, 0.12); }
        break;
      case 'objective':
        if (e.done) this.note(1046.5, 0.25, 0.05, 0, 'triangle');
        break;
      case 'end': this.ending(e.result); break;
      default: break;
    }
  },

  /** Menu sounds: 'click', 'open', 'close'. */
  ui(name) {
    if (!this.running()) return;
    if (name === 'open') this.tone(520, 880, 0.09, 'sine', 0.06);
    else if (name === 'close') this.tone(820, 480, 0.09, 'sine', 0.06);
    else this.tone(1200, 900, 0.03, 'triangle', 0.06);
  },

  /* ---------- every frame ---------- */
  /** Opens a beeper's gate for `seconds` at audio time `at`. Pulses of one beeper must not overlap. */
  pulse(voice, at, seconds, level, frequency) {
    voice.osc.frequency.setValueAtTime(frequency, at);
    const gate = voice.gate.gain;
    gate.setValueAtTime(0, at);
    gate.linearRampToValueAtTime(level, at + EDGE_S);
    gate.setValueAtTime(level, at + seconds - EDGE_S);
    gate.linearRampToValueAtTime(0, at + seconds);
  },

  /** The helicopter's own noise, from its state. `rotor` 0..1 carries the spool-up and the wind-down. */
  driveHeli(heli, t) {
    const v = this.heli;
    const rotor = clamp(heli.alive ? heli.rotor : 0, 0, 1);
    const speed = clamp(Math.abs(heli.speed) / HELI.MAX_SPEED_MS, 0, 1);
    // what loads the disc: bank, climb, hard yaw. Loaded blades slap louder and sharper.
    const load = clamp(Math.abs(heli.roll) / HELI.MAX_BANK_RAD * 0.8 + Math.max(0, heli.vs) / HELI.MAX_CLIMB_MS * 0.6
      + Math.abs(heli.yawRate) / HELI.MAX_YAW_RATE_HOVER_RAD * 0.25, 0, 1);
    const tau = 0.12;
    v.blade.frequency.setTargetAtTime(Math.max(0.5, BLADE_PASS_HZ * rotor), t, tau);
    v.slapDepth.gain.setTargetAtTime(rotor * (1.2 + 1.3 * load), t, tau);
    v.slapFilter.frequency.setTargetAtTime(380 + 300 * rotor + 900 * load, t, tau);
    v.thump.gain.setTargetAtTime(rotor * rotor * (0.2 + 0.1 * load), t, tau);
    v.rush.gain.setTargetAtTime(rotor * 0.6, t, tau);
    const turbine = TURBINE_IDLE_HZ + (TURBINE_HZ - TURBINE_IDLE_HZ) * rotor;
    v.turbineA.frequency.setTargetAtTime(turbine, t, tau);
    v.turbineB.frequency.setTargetAtTime(turbine * TURBINE_DETUNE, t, tau);
    v.whineBand.frequency.setTargetAtTime(turbine, t, tau);
    v.whine.gain.setTargetAtTime(rotor * rotor * 0.026, t, tau);
    v.hiss.gain.setTargetAtTime(rotor * 0.05, t, tau);
    v.tailOsc.frequency.setTargetAtTime(Math.max(1, TAIL_PASS_HZ * rotor), t, tau);
    v.tail.gain.setTargetAtTime(rotor * (0.12 + 0.1 * clamp(Math.abs(heli.yawRate) / HELI.MAX_YAW_RATE_HOVER_RAD, 0, 1)), t, tau);
    v.windBand.frequency.setTargetAtTime(450 + 1000 * speed, t, tau);
    v.wind.gain.setTargetAtTime(speed * speed * 0.5, t, tau);
  },

  /** The cockpit tones, from what the warning receiver and the seekers say. `heli` null: all of them fall silent. */
  driveWarnings(heli, t) {
    const tones = this.tones;
    const next = this.next;
    const horizon = t + LOOKAHEAD_S;
    const live = !!heli && heli.alive;
    const missiles = live && heli.warn.missiles > 0;
    if (missiles) {
      if (next.missile < t) next.missile = t + 0.01;
      while (next.missile < horizon) {
        this.missileFlip = !this.missileFlip;
        this.pulse(tones.missile, next.missile, 0.06, 0.1, this.missileFlip ? 1480 : 1760);
        next.missile += MISSILE_BEEP_EVERY_S;
      }
    }
    // radar: a slow tick while it searches, a climbing warble once it tracks. A missile in the air outranks both.
    const radar = live && !missiles ? heli.warn.radar : 0;
    if (radar === 1) {
      if (next.radar < t) next.radar = t + 0.01;
      while (next.radar < horizon) {
        this.pulse(tones.radar, next.radar, 0.03, 0.07, 880);
        next.radar += RADAR_TICK_EVERY_S;
      }
    }
    tones.warble.gate.gain.setTargetAtTime(radar === 2 ? 0.055 : 0, t, 0.03);
    // the R-60's seeker
    const seeking = live && heli.lockKind === 'aam' && heli.lock > 0.02;
    const locked = seeking && heli.lock >= 0.999;
    tones.growl.gain.setTargetAtTime(seeking ? (locked ? 0.075 : 0.06) : 0, t, 0.04);
    if (seeking) {
      tones.growlOsc.frequency.setTargetAtTime(locked ? 640 : 170 + 330 * clamp(heli.lock, 0, 1), t, 0.05);
      tones.roughDepth.gain.setTargetAtTime(locked ? 0 : 0.4, t, 0.04);
    }
    // the Shturm's sight: single low ticks while it settles on the target, then two quick beeps, again and again
    // while it holds
    if (live && heli.lockKind === 'atgm' && heli.lock > 0.02) {
      const held = heli.lock >= 0.999;
      if (next.atgm < t) next.atgm = t + 0.01;
      while (next.atgm < horizon) {
        this.pulse(tones.atgm, next.atgm, held ? 0.05 : 0.03, 0.035, held ? 1050 : 700);
        if (held) this.pulse(tones.atgm, next.atgm + 0.1, 0.05, 0.035, 1050);
        next.atgm += held ? ATGM_BEEP_EVERY_S : ATGM_SEEK_EVERY_S;
      }
    }
    if (!live) return;
    if (heli.fuelL < HELI.LOW_FUEL_L && !heli.landed && t >= next.fuel) this.fuelChime();
    const sinking = !heli.landed && !heli.landing && heli.vs < -PULLUP_SINK_MS && heli.agl < -heli.vs * PULLUP_SECONDS;
    if (sinking) this.pullUp();
  },

  /**
   * Every frame. `game.sim` may be null (menus); `game.mode` and `game.paused` set how loud the helicopter is:
   * full in flight, low when paused, quieter in a replay, faded out on the title and the other screens. truck: engine/tanker.js truckNoise.
   */
  frame(game, dt, truck = null) {
    if (!this.running()) return;
    const heli = game.sim ? game.sim.heli : null;
    this.hasHeli = !!heli;
    if (heli) { this.hx = heli.x; this.hy = heli.y; this.hz = heli.z; }
    this.driveT += dt;
    if (this.driveT < DRIVE_EVERY_S) return;
    this.driveT = 0;
    const t = this.ctx.currentTime;
    const flight = game.mode === 'flight';
    let level = 0;
    if (heli && flight) level = game.paused ? PAUSED_LEVEL : 1;
    else if (heli && game.mode === 'replay') level = REPLAY_LEVEL;
    this.engineBus.gain.setTargetAtTime(level, t, level > 0.5 ? 0.25 : 0.5);
    if (heli) this.driveHeli(heli, t);
    this.driveTruck(truck, t);
    this.driveWarnings(flight && !game.paused ? heli : null, t);
  },
};
