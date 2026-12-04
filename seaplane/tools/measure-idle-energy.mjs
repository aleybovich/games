// Measures the idle / engine-out energy behaviour of the flight physics (glide polar, level-flight
// deceleration at idle, dive and level-off over the water, stick-neutral trim speed) and the key
// performance figures (best glide, idle deceleration, level speeds, climb, take-off runs), headless
// through the test harness. Measurement only: nothing in the game files is changed. In the page, the
// terrain is replaced by deep water (window.terrainHeight) and the swell is switched off, so that long
// straight runs at 2-5 m are possible; still air, default aircraft (1900 kg) unless stated.
//   node tools/measure-idle-energy.mjs                  everything, as text tables
//   node tools/measure-idle-energy.mjs --summary        only the propeller forces and the performance summary
//   node tools/measure-idle-energy.mjs --cd0=0.05,0.06  the summary for these parasite drag coefficients
//                                                       (PHY.CD0 changed at run time), instead of the game's own
//   node tools/measure-idle-energy.mjs --json           the raw samples as JSON as well
// Run it after any change to the flight model; the targets it was tuned to are in PLAN.md 1.7.
import { launchGame } from '../tests/harness/game.mjs';
import { measureTakeoff } from '../tests/harness/flights.mjs';

const JSON_OUT = process.argv.includes('--json');
const SUMMARY_ONLY = process.argv.includes('--summary') || process.argv.some(arg => arg.startsWith('--cd0='));
const CD0_ARG = process.argv.find(arg => arg.startsWith('--cd0='));
const CD0_VALUES = CD0_ARG ? CD0_ARG.slice(6).split(',').map(Number) : [null];
const KT = 1.944;

/* ------------------------------ page side ------------------------------ */
// One scripted flight. spec:
//   aglM, kt, flaps (0..2), engine 'idle' | 'failed' | 'throttle:<0..1>', seconds,
//   mode 'glide' (hold IAS targetKt) | 'hold' (hold height aglM) | 'neutral' (stick centred)
//        | 'attitude' (hold pitch attitudeDeg) | 'dive' (attitude diveDeg until levelAtM, then hold holdAglM)
//   stopKt  stop when the airspeed falls below this
function flyCase(spec) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const KTPMS = 1.944;
  const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
  if (!window.__origTerrain) window.__origTerrain = terrainHeight;
  window.terrainHeight = () => -60; // open deep water everywhere
  sim.env.wind = window.SeaplaneApi.calmWind;
  sim.env.sea.swellScale = 0;
  const fresh = window.SeaplaneApi.createAircraft();
  sim.aircraft.emptyMassKg = fresh.emptyMassKg;
  sim.aircraft.fuelKg = fresh.fuelKg;
  sim.aircraft.payloadKg = fresh.payloadKg;
  sim.aircraft.engine.running = true;
  sim.aircraft.engine.powerScale = 1;
  const svc = sim.service('aircraft');
  if (svc && svc.restoreEngine) svc.restoreEngine();
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: spec.aglM + 2.2, speed: spec.kt / KTPMS });
  // after the reset: the aircraft feature puts the default load back aboard on every reset
  if (spec.massKg) sim.aircraft.payloadKg = spec.massKg - sim.aircraft.emptyMassKg - sim.aircraft.fuelKg;
  st.flaps = spec.flaps; st.flapPos = spec.flaps; updateFlapsUI();
  let throttle = 0;
  if (spec.engine === 'failed') {
    if (svc && svc.failEngine) svc.failEngine({ reason: 'failure' }); else sim.aircraft.engine.running = false;
    st.rpm = 0;
  } else if (String(spec.engine).startsWith('throttle:')) {
    throttle = Number(spec.engine.split(':')[1]);
    st.rpm = 0.12 + 0.88 * throttle;
  } else {
    st.rpm = 0.12;
  }
  st.throttle = throttle;
  let touchdown = null;
  const stop = sim.on('touchdown', e => { touchdown = touchdown || { ...e }; });
  let phase = 'dive';
  let levelOff = null;
  let maxKt = 0;
  const h0 = spec.aglM;
  sim.debug.setPilot((dt, plane) => {
    const h = plane.pos.y - 2.2;
    const cmd = { pitch: 0, roll: clamp(-plane.bank * 2, 0.5), yaw: 0, throttle, flaps: spec.flaps };
    if (plane.onWater) { cmd.pitch = 0.1; cmd.throttle = 0; return cmd; }
    const holdHeight = target => {
      const vsT = clamp((target - h) * 0.5, 2.5);
      return clamp((vsT - plane.vs) * 0.12 - plane.angVel.x * 0.4, 1);
    };
    if (spec.mode === 'glide') cmd.pitch = clamp(-(spec.targetKt / KTPMS - plane.ias) * 0.08 - plane.angVel.x * 0.5, 0.5);
    else if (spec.mode === 'hold') cmd.pitch = holdHeight(h0);
    else if (spec.mode === 'attitude') cmd.pitch = clamp((spec.attitudeDeg * D2R - plane.pitch) * 3, 0.5);
    else if (spec.mode === 'dive') {
      if (phase === 'dive' && h < spec.levelAtM) phase = 'level';
      if (phase === 'dive') cmd.pitch = clamp((spec.diveDeg * D2R - plane.pitch) * 3, 0.5);
      else cmd.pitch = holdHeight(spec.holdAglM);
    }
    return cmd;
  });
  const samples = [];
  const sample = () => {
    const p = sim.plane;
    samples.push({
      t: +p.time.toFixed(2), kt: +p.kt.toFixed(2), h: +(p.pos.y - 2.2).toFixed(2), vs: +p.vs.toFixed(2),
      x: +p.pos.x.toFixed(1), z: +p.pos.z.toFixed(1), pitchDeg: +(p.pitch / D2R).toFixed(2), alphaDeg: +(p.alpha / D2R).toFixed(2),
      rpm: +p.rpm.toFixed(3), stall: p.stall, onWater: p.onWater, crashed: p.crashed,
    });
  };
  sample();
  const step = spec.step || 0.5;
  for (let t = 0; t < spec.seconds && sim.mode() === 'fly'; t += step) {
    sim.debug.advance(step);
    const p = sim.plane;
    maxKt = Math.max(maxKt, p.kt);
    if (spec.mode === 'dive' && phase === 'level' && !levelOff && p.vs > -0.5) {
      levelOff = { t: p.time, x: p.pos.x, z: p.pos.z, kt: p.kt, h: p.pos.y - 2.2 };
    }
    sample();
    if (p.crashed || (touchdown && spec.mode !== 'glide')) break;
    if (spec.stopKt && p.kt < spec.stopKt) break;
  }
  stop();
  sim.debug.setPilot(null);
  const snap = sim.debug.snapshot();
  return { spec, samples, touchdown, levelOff, maxKt, crashed: snap.crashed, crashReason: snap.crashReason };
}

// A short-field take-off from rest on open deep water and the climb after it: flaps 30, full power,
// rotate at 55 kt to `attitudeDeg` nose-up and hold it. Returns the climb gradient (height per metre over
// the ground) from 5 s to 25 s after lift-off and the mean airspeed then.
function takeoffAndClimb({ massKg, attitudeDeg }) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
  if (!window.__origTerrain) window.__origTerrain = terrainHeight;
  window.terrainHeight = () => -60;
  sim.env.wind = window.SeaplaneApi.calmWind;
  sim.env.sea.swellScale = 0;
  sim.debug.reset({ x: 0, z: 0, headingDeg: 0 });
  sim.aircraft.payloadKg = massKg - sim.aircraft.emptyMassKg - sim.aircraft.fuelKg;
  let rotated = false;
  sim.debug.setPilot((dt, plane) => {
    if (plane.kt > 55) rotated = true;
    const pitch = rotated ? clamp((attitudeDeg * D2R - plane.pitch) * 3, 0.5) : 0;
    return { pitch, roll: clamp(-plane.bank * 2, 0.5), yaw: 0, throttle: 1, flaps: 2 };
  });
  let liftoff = null;
  const stop = sim.on('takeoff', e => { liftoff = e; });
  for (let t = 0; t < 120 && !liftoff; t += 0.5) sim.debug.advance(0.5);
  stop();
  if (!liftoff) { sim.debug.setPilot(null); return null; }
  sim.debug.advance(Math.max(0, liftoff.time + 5 - sim.plane.time));
  const a = { x: sim.plane.pos.x, y: sim.plane.pos.y, z: sim.plane.pos.z };
  let ktSum = 0;
  for (let i = 0; i < 20; i++) { sim.debug.advance(1); ktSum += sim.plane.kt; }
  sim.debug.setPilot(null);
  const gradient = (sim.plane.pos.y - a.y) / Math.hypot(sim.plane.pos.x - a.x, sim.plane.pos.z - a.z);
  return { gradient, kt: ktSum / 20 };
}

/* ------------------------------ node side ------------------------------ */
const dist = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length;
function at(samples, t) {
  let best = samples[0];
  for (const s of samples) if (Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
  return best;
}
function crossTime(samples, kt) { // first time the speed falls through kt (linear interpolation)
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (a.kt >= kt && b.kt < kt) return a.t + (a.kt - kt) / (a.kt - b.kt) * (b.t - a.t);
  }
  return null;
}
/** Glide ratio and sink of a glide flown with flyCase: 15 s to settle, the rest measured. */
function glideOf(r) {
  const a = at(r.samples, 15), b = r.samples[r.samples.length - 1];
  const dh = a.h - b.h;
  const meanKt = mean(r.samples.filter(s => s.t >= 15).map(s => s.kt));
  return { meanKt, sink: dh / (b.t - a.t), ratio: dist(a, b) / dh };
}

async function propellerForces(game) {
  console.log('\n== Net propeller force at idle / engine dead (N, negative = drag), sea level ==');
  const rows = await game.evaluate(kts => kts.map(kt => {
    const v = kt / 1.944;
    const q = 0.5 * PHY.rho * v * v;
    const drag = q * propellerDragAreaM2(0);
    return { kt, idle: propellerThrustN(v, 0, 1) - drag, dead: propellerThrustN(v, 0, 0) - drag };
  }), [0, 10, 20, 40, 60, 70, 80, 100, 120]);
  for (const p of rows) console.log(`${p.kt} kt: idle ${p.idle.toFixed(0)} N, engine dead ${p.dead.toFixed(0)} N`);
}

async function glidePolar(run) {
  console.log('\n== Glide at idle (IAS held), 1900 kg, still air ==');
  console.log('flaps  engine  kt   sink m/s  sink fpm  glide ratio');
  const glide = { 0: [58, 62, 66, 70, 74, 78, 82, 86, 90, 100], 1: [54, 58, 62, 66, 70, 74, 78, 82], 2: [52, 56, 60, 64, 68, 72, 76] };
  const polar = [];
  for (const engine of ['idle', 'failed']) {
    for (const flaps of [0, 1, 2]) {
      for (const kt of glide[flaps]) {
        if (engine === 'failed' && flaps !== 0) continue;
        const r = await run({ mode: 'glide', aglM: 1500, kt, targetKt: kt, flaps, engine, seconds: 55, step: 1 });
        const row = { engine, flaps, kt, ...glideOf(r) };
        polar.push(row);
        console.log(`${[0, 15, 30][flaps].toString().padStart(4)}  ${engine.padEnd(6)}  ${row.meanKt.toFixed(1).padStart(5)}  ${row.sink.toFixed(2).padStart(6)}  ${(row.sink * 196.85).toFixed(0).padStart(6)}   ${row.ratio.toFixed(2)}`);
      }
    }
  }
  return polar;
}

async function idleDeceleration(run) {
  console.log('\n== Level flight at idle, height held: speed every second ==');
  const decel = [];
  for (const aglM of [600, 3]) {
    for (const engine of ['idle', 'failed']) {
      for (const flaps of [0, 2]) {
        for (const kt of [100, 80]) {
          if (engine === 'failed' && kt === 80) continue;
          const r = await run({ mode: 'hold', aglM, kt, flaps, engine, seconds: 60, step: 1, stopKt: 50 });
          const s = r.samples;
          const t100 = crossTime(s, 99.9) ?? 0, t80 = crossTime(s, 80), t70 = crossTime(s, 70), t60 = crossTime(s, 60);
          const first5 = (s[0].kt - at(s, 5).kt) / 5;
          const minH = Math.min(...s.filter(v => t60 == null || v.t <= t60).map(v => v.h));
          decel.push({ aglM, engine, flaps, startKt: kt, first5, t80, t70, t60, minH, touchdown: r.touchdown, crashed: r.crashed, crashReason: r.crashReason });
          const span = kt === 100 && t60 != null ? `100->60 kt in ${(t60 - t100).toFixed(1)} s (${(40 / (t60 - t100)).toFixed(2)} kt/s)` : t60 != null ? `80->60 kt in ${t60.toFixed(1)} s (${(20 / t60).toFixed(2)} kt/s)` : 'did not reach 60 kt';
          console.log(`h ${aglM} m, ${engine}, flaps ${[0, 15, 30][flaps]}, from ${kt} kt: first 5 s ${first5.toFixed(2)} kt/s; ${span}; lowest height above 60 kt ${minH.toFixed(1)} m${r.touchdown ? `; touchdown at ${r.touchdown.ias * KT | 0} kt` : ''}${r.crashed ? '; CRASH ' + r.crashReason : ''}`);
          console.log('   kt: ' + s.map(v => v.kt.toFixed(1)).join(' '));
        }
      }
    }
  }
  return decel;
}

async function diveAndLevelOff(run) {
  console.log('\n== 10 deg nose-down idle dive, level-off, hold 1.5 m over the water ==');
  const dives = [];
  for (const engine of ['idle', 'failed']) {
    for (const flaps of [0, 2]) {
      const r = await run({ mode: 'dive', aglM: 150, kt: 80, diveDeg: -10, levelAtM: 25, holdAglM: 1.5, flaps, engine, seconds: 120, step: 0.25 });
      const lo = r.levelOff, td = r.touchdown;
      const row = { engine, flaps, maxKt: r.maxKt, levelOff: lo, touchdown: td, crashed: r.crashed, crashReason: r.crashReason };
      if (lo && td) { row.floatM = Math.hypot(td.x - lo.x, td.z - lo.z); row.floatS = td.time - lo.t; }
      const stallAt = r.samples.find(s => s.stall && lo && s.t > lo.t);
      row.stallWarnT = stallAt ? stallAt.t - lo.t : null;
      dives.push(row);
      console.log(`${engine}, flaps ${[0, 15, 30][flaps]}: max ${r.maxKt.toFixed(1)} kt; level at ${lo ? lo.kt.toFixed(1) + ' kt, ' + lo.h.toFixed(1) + ' m' : '-'}; ` +
        (td ? `touchdown ${(td.ias * KT).toFixed(1)} kt, vs ${td.vs.toFixed(2)} m/s` + (row.floatS != null ? `, after ${row.floatS.toFixed(1)} s and ${row.floatM.toFixed(0)} m` : '') : 'no touchdown') +
        (row.stallWarnT != null ? `; stall warning ${row.stallWarnT.toFixed(1)} s after level-off` : '') + (r.crashed ? '; CRASH ' + r.crashReason : ''));
      const s = r.samples.filter((v, i) => i % 4 === 0);
      console.log('   t/kt/h: ' + s.map(v => `${v.t.toFixed(0)}:${v.kt.toFixed(0)}/${v.h.toFixed(1)}`).join(' '));
    }
  }
  return dives;
}

async function stickNeutral(run) {
  console.log('\n== Power cut in cruise, then stick centred / nose held level ==');
  const neutral = [];
  for (const flaps of [0, 1, 2]) {
    for (const mode of ['neutral', 'attitude']) {
      const r = await run({ mode, attitudeDeg: 0, aglM: 800, kt: 84, flaps, engine: 'idle', seconds: 90, step: 1 });
      const s = r.samples;
      const last = s[s.length - 1];
      const tail = s.slice(-20);
      const meanKt = mean(tail.map(v => v.kt));
      const meanVs = mean(tail.map(v => v.vs));
      neutral.push({ flaps, mode, meanKt, meanVs, pitch: last.pitchDeg, alpha: last.alphaDeg });
      console.log(`flaps ${[0, 15, 30][flaps]}, ${mode === 'neutral' ? 'stick centred ' : 'nose held 0 deg'}: last 20 s ${meanKt.toFixed(1)} kt, vs ${meanVs.toFixed(2)} m/s, pitch ${last.pitchDeg.toFixed(1)} deg, alpha ${last.alphaDeg.toFixed(1)} deg`);
      console.log('   kt every 5 s: ' + s.filter((v, i) => i % 5 === 0).map(v => v.kt.toFixed(0)).join(' '));
    }
  }
  // stick centred with power on: the trim speed does not depend on the throttle
  for (const thr of [0.6, 1]) {
    const r = await run({ mode: 'neutral', aglM: 800, kt: 84, flaps: 0, engine: 'throttle:' + thr, seconds: 90, step: 1 });
    const tail = r.samples.slice(-20);
    console.log(`flaps 0, throttle ${thr}, stick centred: last 20 s ${mean(tail.map(v => v.kt)).toFixed(1)} kt, vs ${mean(tail.map(v => v.vs)).toFixed(2)} m/s`);
  }
  return neutral;
}

/** Best glide ratio over a set of held airspeeds. */
async function bestGlide(run, engine, kts) {
  let best = { ratio: 0 };
  for (const kt of kts) {
    const g = glideOf(await run({ mode: 'glide', aglM: 1500, kt, targetKt: kt, flaps: 0, engine, seconds: 55, step: 1 }));
    if (g.ratio > best.ratio) best = { ...g, kt };
  }
  return best;
}

/** Steady level speed (kt) at a throttle, height held at 600 m. */
async function levelSpeedKt(run, throttle) {
  const r = await run({ mode: 'hold', aglM: 600, kt: 84, flaps: 0, engine: 'throttle:' + throttle, seconds: 160, step: 2 });
  return mean(r.samples.slice(-10).map(v => v.kt));
}

/** Throttle that holds `kt` level, by linear interpolation between measured level speeds. */
async function throttleForLevelKt(run, kt) {
  const table = [];
  for (const thr of [0.35, 0.4, 0.45, 0.5, 0.55, 0.6]) table.push({ thr, kt: await levelSpeedKt(run, thr) });
  for (let i = 1; i < table.length; i++) {
    const a = table[i - 1], b = table[i];
    if (a.kt <= kt && b.kt >= kt) return { throttle: a.thr + (kt - a.kt) / (b.kt - a.kt) * (b.thr - a.thr), table };
  }
  return { throttle: null, table };
}

/** Climb rate (m/s) at full power with `kt` held, flaps 0. */
async function climbRateMs(run, kt, massKg) {
  const climb = await run({ mode: 'glide', aglM: 300, kt, targetKt: kt, flaps: 0, engine: 'throttle:1', seconds: 40, step: 1, massKg });
  const a = at(climb.samples, 10), b = climb.samples[climb.samples.length - 1];
  return (b.h - a.h) / (b.t - a.t);
}

/**
 * Climb gradients after short-field take-offs (takeoffAndClimb). The short lake mission's
 * CLIMB_GRADIENT_* are fitted to the 11-degree ones (js/features/missions/config.js).
 */
async function shortFieldClimbs(game) {
  console.log('\n== Climb after a short-field take-off: flaps 30, full power, nose held ==');
  const rows = [];
  for (const attitudeDeg of [11, 8]) {
    for (const massKg of [1900, 2100, 2300, 2500]) {
      const c = await game.evaluate(takeoffAndClimb, { massKg, attitudeDeg });
      if (!c) { console.log(`${attitudeDeg} deg nose-up, ${massKg} kg: no lift-off`); continue; }
      rows.push({ attitudeDeg, massKg, ...c });
      console.log(`${attitudeDeg} deg nose-up, ${massKg} kg: gradient ${c.gradient.toFixed(3)} at ${c.kt.toFixed(1)} kt`);
    }
  }
  return rows;
}

/** Take-off runs on the real water at home (the terrain and swell are put back for them). */
async function takeoffRuns(game) {
  await game.evaluate(() => { window.terrainHeight = window.__origTerrain || terrainHeight; window.SeaplaneSim.env.sea.swellScale = 1; });
  const runs = [];
  for (const [massKg, flaps] of [[1900, 1], [1900, 2], [2310, 1], [2310, 2]]) {
    const r = await game.evaluate(measureTakeoff, { massKg, flaps });
    runs.push({ massKg, flaps, runM: r ? r.runM : null, liftoffKt: r ? r.ias * KT : null, estimateM: r ? r.estimateM : null });
  }
  await game.evaluate(() => { window.SeaplaneSim.env.wind = window.SeaplaneApi.calmWind; });
  return runs;
}

async function performanceSummary(game, run, cd0) {
  const usedCd0 = await game.evaluate(v => { if (v != null) PHY.CD0 = v; return PHY.CD0; }, cd0);
  const best = await bestGlide(run, 'idle', [60, 64, 66, 68, 70, 72, 76, 80]);
  const bestFailed = await bestGlide(run, 'failed', [60, 64, 68, 72, 76]);
  const dec = {};
  for (const flaps of [0, 2]) {
    const r = await run({ mode: 'hold', aglM: 3, kt: 100, flaps, engine: 'idle', seconds: 60, step: 0.5, stopKt: 55 });
    dec[flaps] = crossTime(r.samples, 60);
  }
  const fullKt = await levelSpeedKt(run, 1);
  const cruise = await throttleForLevelKt(run, 84);
  const climb70 = await climbRateMs(run, 70);
  const climb70Heavy = await climbRateMs(run, 70, 2310);
  const climbs = await shortFieldClimbs(game);
  const takeoffs = await takeoffRuns(game);
  const fmt = (v, digits = 1) => v == null ? '-' : v.toFixed(digits);
  console.log(`\n== Performance summary, CD0 ${usedCd0} ==`);
  console.log(`best glide at idle, flaps 0:  ${best.ratio.toFixed(1)}:1 at ${best.kt} kt (sink ${best.sink.toFixed(2)} m/s)`);
  console.log(`best glide, engine dead:      ${bestFailed.ratio.toFixed(1)}:1 at ${bestFailed.kt} kt`);
  console.log(`idle, level at 3 m, 100->60 kt: flaps 0 ${fmt(dec[0])} s, flaps 30 ${fmt(dec[2])} s`);
  console.log(`level speed at full power:    ${fullKt.toFixed(1)} kt`);
  console.log(`level speeds by throttle:     ${cruise.table.map(r => `${r.thr}: ${r.kt.toFixed(1)} kt`).join(', ')}`);
  console.log(`throttle for 84 kt level:     ${fmt(cruise.throttle, 3)}`);
  console.log(`climb at 70 kt, full power:   1900 kg ${(climb70 * 196.85).toFixed(0)} fpm, 2310 kg ${(climb70Heavy * 196.85).toFixed(0)} fpm`);
  for (const t of takeoffs) {
    console.log(`take-off ${t.massKg} kg flaps ${[0, 15, 30][t.flaps]}: run ${fmt(t.runM, 0)} m, lift-off ${fmt(t.liftoffKt)} kt, estimate ${fmt(t.estimateM, 0)} m`);
  }
  return { cd0: usedCd0, best, bestFailed, dec, fullKt, cruise, climb70, climb70Heavy, climbs, takeoffs };
}

const all = [];
// Trim Manual at take-off trim: the scripted pilots measure the flight model itself, not what Auto trim adds.
const game = await launchGame({ storage: { 'ff.set.trim': '"manual"' } });
try {
  await game.startTask('free', { seed: 1 });
  const run = async spec => { const r = await game.evaluate(flyCase, spec); all.push(r); return r; };
  const gameCd0 = await game.evaluate(() => PHY.CD0);
  const result = {};
  await propellerForces(game);
  if (!SUMMARY_ONLY) {
    result.polar = await glidePolar(run);
    result.decel = await idleDeceleration(run);
    result.dives = await diveAndLevelOff(run);
    result.neutral = await stickNeutral(run);
  }
  result.summary = [];
  for (const cd0 of CD0_VALUES) result.summary.push(await performanceSummary(game, run, cd0));
  await game.evaluate(v => { PHY.CD0 = v; }, gameCd0);
  if (JSON_OUT) console.log(JSON.stringify({ ...result, raw: all }, null, 0));
} finally {
  await game.close();
}
