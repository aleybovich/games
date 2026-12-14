// Sound, all synthesised: a 125 cc single-cylinder engine with CVT whine, the beep-beep horn, bumps, the hum of the
// city and other riders honking around you. DN.createAudio() -> { start(), engine(rpm, throttle, speed), horn(on),
// bump(strength), honk(distance, pan, car), muted }. Nothing plays until start() is called from a tap or key.
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  DN.createAudio = function () {
    let ctx = null, master, eng = {}, hornNodes = null, muted = false;
    try { muted = localStorage.getItem('dnmoto.muted') === '1'; } catch (e) { /* private mode */ }
    function noiseBuffer(c, seconds, brown) {
      const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate), d = b.getChannelData(0); let last = 0;
      for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
      return b;
    }
    function start() {
      if (ctx) { ctx.resume(); return; }
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8;
      const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
      // engine: a sawtooth and a square at the firing rate, through a resonant low-pass; plus intake noise and CVT whine
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5;
      const eg = ctx.createGain(); eg.gain.value = 0; lp.connect(eg); eg.connect(master);
      const a = ctx.createOscillator(); a.type = 'sawtooth'; const ga = ctx.createGain(); ga.gain.value = 0.55; a.connect(ga); ga.connect(lp);
      const b = ctx.createOscillator(); b.type = 'square'; const gb = ctx.createGain(); gb.gain.value = 0.22; b.connect(gb); gb.connect(lp);
      const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 2); n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2; const gn = ctx.createGain(); gn.gain.value = 0;
      n.connect(bp); bp.connect(gn); gn.connect(master);
      const w = ctx.createOscillator(); w.type = 'sine'; const gw = ctx.createGain(); gw.gain.value = 0; w.connect(gw); gw.connect(master);
      [a, b, n, w].forEach(o => o.start());
      eng = { a, b, lp, eg, bp, gn, w, gw };
      // the city: a low brown-noise hum
      const city = ctx.createBufferSource(); city.buffer = noiseBuffer(ctx, 4, true); city.loop = true;
      const cl = ctx.createBiquadFilter(); cl.type = 'lowpass'; cl.frequency.value = 420; const cg = ctx.createGain(); cg.gain.value = 0.16;
      city.connect(cl); cl.connect(cg); cg.connect(master); city.start();
    }
    function engine(rpm, throttle, speed) {
      if (!ctx) return; const t = ctx.currentTime, f = rpm / 120;
      eng.a.frequency.setTargetAtTime(f * 2, t, 0.03); eng.b.frequency.setTargetAtTime(f, t, 0.03);
      eng.lp.frequency.setTargetAtTime(180 + rpm * 0.11 + throttle * 500, t, 0.05);
      eng.eg.gain.setTargetAtTime(0.16 + throttle * 0.22 + Math.min(1, speed / 20) * 0.06, t, 0.05);
      eng.bp.frequency.setTargetAtTime(500 + rpm * 0.2, t, 0.05); eng.gn.gain.setTargetAtTime(0.012 + throttle * 0.05 + Math.min(1, speed / 22) * 0.05, t, 0.08);
      eng.w.frequency.setTargetAtTime(380 + speed * 46, t, 0.05); eng.gw.gain.setTargetAtTime(Math.min(1, speed / 6) * 0.018, t, 0.1);
    }
    function beep(freqs, gainV, pan, dur) {
      if (!ctx) return null; const t = ctx.currentTime;
      const g = ctx.createGain(); g.gain.value = 0; const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.8;
      f.connect(g); if (p) { p.pan.value = pan || 0; g.connect(p); p.connect(master); } else g.connect(master);
      const os = freqs.map(fr => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr; o.connect(f); o.start(); return o; });
      g.gain.setTargetAtTime(gainV, t, 0.01);
      if (dur) { g.gain.setTargetAtTime(0, t + dur, 0.02); os.forEach(o => o.stop(t + dur + 0.2)); }
      return { g, os };
    }
    function horn(onNow) {
      if (!ctx) return;
      if (onNow && !hornNodes) hornNodes = beep([415, 510], 0.22, 0);
      if (!onNow && hornNodes) { const t = ctx.currentTime; hornNodes.g.gain.setTargetAtTime(0, t, 0.02); hornNodes.os.forEach(o => o.stop(t + 0.2)); hornNodes = null; }
    }
    function honk(dist, pan, car) {
      if (!ctx) return; const v = 0.2 / (1 + dist / 12); if (v < 0.01) return;
      const base = car ? [330, 400] : [430 + Math.random() * 120, 540 + Math.random() * 120];
      beep(base, v, pan, 0.16); setTimeout(() => beep(base, v, pan, 0.22), 230);
    }
    function bump(strength) {
      if (!ctx) return; const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, 0.4); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const g = ctx.createGain(); g.gain.setValueAtTime(Math.min(0.9, 0.15 + strength * 0.08), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      s.connect(f); f.connect(g); g.connect(master); s.start();
    }
    return {
      start, engine, horn, honk, bump,
      get muted() { return muted; },
      set muted(m) { muted = m; try { localStorage.setItem('dnmoto.muted', m ? '1' : '0'); } catch (e) { /* ignore */ } if (master) master.gain.value = m ? 0 : 0.8; },
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
