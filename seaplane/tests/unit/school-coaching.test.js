// Landing school's coaching, messages, autopilot and result (js/features/school/coach-model.js,
// caption-model.js, autopilot-model.js, lesson-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../js/features/school/config.js';
import { createCircuit, toLocal, toWorld } from '../../js/features/school/circuit-model.js';
import { createPhaseMachine, createTargets, jumpToPhase, phaseTargets } from '../../js/features/school/phase-model.js';
import { RULES, adviceText, coachAdvice, createCoach, resetCoach } from '../../js/features/school/coach-model.js';
import {
  createCaptions, interruptWith, offerMessage, queueMessage, readingTimeS, resetCaptions, tickCaptions,
} from '../../js/features/school/caption-model.js';
import { createAutopilot, crabHeadingDeg, primeAutopilot, stepAutopilot } from '../../js/features/school/autopilot-model.js';
import { lessonResult, phaseLabel, phaseSummary } from '../../js/features/school/lesson-model.js';

const circuit = createCircuit({ x: 0, z: 0, headingDeg: 0, side: 'left' }, CFG.CIRCUIT);
const glide = Math.tan(CFG.CIRCUIT.GLIDE_DEG * Math.PI / 180);

/** A flight on final, on the glide path at the approach speed, unless overridden. */
function onFinal(along, more = {}) {
  const cross = more.cross || 0;
  const p = toWorld(circuit, along, cross, {});
  const f = {
    x: p.x, z: p.z, along: 0, cross: 0, heightM: -along * glide, kt: 63, vsMs: -2.5, pitchDeg: 0, bankDeg: 0,
    headingDeg: 0, trackDeg: 0, gsMs: 32, flaps: 2, flapPos: 2, throttle: 0.23, onWater: false, airTimeS: 100,
    waterTimeS: 0, stall: false, windX: 0, windZ: 0, pitchRateRad: 0, ...more,
  };
  toLocal(circuit, f.x, f.z, f);
  return f;
}

function finalPhase(seconds = 10) {
  const m = createPhaseMachine();
  jumpToPhase(m, 'final');
  m.timeS = seconds;
  return m;
}

/** Runs the coach for `seconds` on one flight; returns the ids active at the end, most important first. */
function coachFor(f, m, seconds, coach = createCoach()) {
  const t = phaseTargets(m, f, circuit, CFG, createTargets());
  let active = [];
  for (let s = 0; s < seconds; s += 0.1) active = coachAdvice(coach, f, t, m, circuit, 0.1, CFG).map(rule => rule.id);
  return { active, text: id => adviceText(RULES.find(r => r.id === id), f, t, m, circuit, CFG) };
}

test('a good approach gets no corrections', () => {
  assert.deepEqual(coachFor(onFinal(-800), finalPhase(), 5).active, []);
});

test('too fast, too low and off the centreline on final, each with its words', () => {
  const fast = coachFor(onFinal(-800, { kt: 75 }), finalPhase(), 3);
  assert.deepEqual(fast.active, ['fast']);
  assert.equal(fast.text('fast'), 'A bit fast: ease the throttle back');
  const low = coachFor(onFinal(-800, { heightM: 800 * glide - 25 }), finalPhase(), 3);
  assert.deepEqual(low.active, ['low']);
  assert.equal(low.text('low'), 'Too low: add a little power');
  const right = coachFor(onFinal(-800, { cross: -40 }), finalPhase(), 3);
  assert.ok(right.active.includes('line-up'));
  assert.equal(right.text('line-up'), "Line up: you're right of the centreline");
  const left = coachFor(onFinal(-800, { cross: 40 }), finalPhase(), 3);
  assert.equal(left.text('line-up'), "Line up: you're left of the centreline");
});

test('a fault counts only once it has lasted: a gust is not a fault', () => {
  assert.deepEqual(coachFor(onFinal(-800, { kt: 75 }), finalPhase(), CFG.COACH.HOLD_S - 0.3).active, []);
  const coach = createCoach();
  coachFor(onFinal(-800, { kt: 75 }), finalPhase(), 3, coach);
  resetCoach(coach);
  assert.ok(coach.heldS.every(s => s === 0));
});

test('the most important first: a stall before the speed, the speed before the height', () => {
  const stalling = coachFor(onFinal(-800, { kt: 50, stall: true, heightM: 30 }), finalPhase(), 3);
  assert.deepEqual(stalling.active.slice(0, 2), ['stall', 'too-slow']);
  const fastAndLow = coachFor(onFinal(-800, { kt: 75, heightM: 20 }), finalPhase(), 3);
  assert.deepEqual(fastAndLow.active, ['fast', 'low']);
  const ids = RULES.map(rule => rule.id);
  assert.ok(ids.indexOf('stall') < ids.indexOf('flaps') && ids.indexOf('flaps') < ids.indexOf('fast'));
  assert.ok(ids.indexOf('high') < ids.indexOf('line-up') && ids.indexOf('line-up') < ids.indexOf('track'));
});

test('downwind: below circuit height says climb back up; the flaps and the track are coached', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'downwind');
  m.levelled = true;
  m.timeS = 20;
  const p = toWorld(circuit, 400, circuit.widthM, {});
  const f = { ...onFinal(-800), x: p.x, z: p.z, heightM: circuit.heightM - 30, kt: 80, flaps: 0, flapPos: 0, throttle: 0.47, headingDeg: 180, trackDeg: 180 };
  toLocal(circuit, f.x, f.z, f);
  const low = coachFor(f, m, 3);
  assert.deepEqual(low.active, ['low']);
  assert.equal(low.text('low'), 'Below 800 ft: climb back up');
  const flaps = coachFor({ ...f, heightM: circuit.heightM, flaps: 1 }, m, 3);
  assert.equal(flaps.text('flaps'), 'Flaps up now');
  const wrongWay = coachFor({ ...f, heightM: circuit.heightM, headingDeg: 120, trackDeg: 120 }, m, 3);
  assert.deepEqual(wrongWay.active, ['track']);
  assert.equal(wrongWay.text('track'), 'Turn right to 180°');
});

test('messages: queued lines all get said, in order, each long enough to read', () => {
  const cfg = CFG.CAPTION;
  const s = createCaptions();
  queueMessage(s, { id: 'a', text: 'Full power' }, 0, cfg);
  queueMessage(s, { id: 'b', text: 'On the step: keep it straight' }, 0.5, cfg);
  assert.equal(tickCaptions(s, 1, cfg).id, 'a');
  assert.equal(tickCaptions(s, cfg.READ_S + 0.01, cfg).id, 'b', 'a waiting line cuts the one showing short, once read');
  assert.equal(tickCaptions(s, 20, cfg), null);
  assert.equal(queueMessage(s, { id: 'b', text: 'again' }, 20, cfg), true);
  assert.equal(queueMessage(s, { id: 'b', text: 'again' }, 20, cfg), false, 'not twice at once');
  assert.ok(readingTimeS('x'.repeat(200), cfg) <= cfg.MAX_S);
  assert.ok(readingTimeS('', cfg) >= cfg.MIN_S);
});

test('messages: corrections wait for a quiet gap and do not repeat too soon', () => {
  const cfg = CFG.CAPTION;
  const s = createCaptions();
  const fix = { id: 'fast', text: 'A bit fast', kind: 'fix' };
  queueMessage(s, { id: 'say', text: 'Turn final, line up' }, 0, cfg);
  assert.equal(offerMessage(s, fix, 1, 2.5, 10, cfg), false, 'not over a line being said');
  tickCaptions(s, 10, cfg);
  assert.equal(offerMessage(s, fix, 11, 2.5, 10, cfg), false, 'not before the quiet gap');
  assert.equal(offerMessage(s, fix, 12.6, 2.5, 10, cfg), true);
  tickCaptions(s, 20, cfg);
  assert.equal(offerMessage(s, fix, 22, 2.5, 10, cfg), false, 'not again within the repeat time');
  assert.equal(offerMessage(s, fix, 23, 2.5, 10, cfg), true);
  interruptWith(s, { id: 'you', text: 'You have control' }, 31, cfg);
  assert.equal(s.current.id, 'you');
  assert.equal(tickCaptions(s, 5, cfg), null, 'a clock that went back (a rewind) clears the messages');
  resetCaptions(s);
  assert.deepEqual([s.current, s.queue.length], [null, 0]);
});

test('autopilot: the crab holds the track in a crosswind', () => {
  // flying north at 30 m/s, wind blowing toward the east (from the west) at 6 m/s: head a little west
  const heading = crabHeadingDeg(0, 30, 6, 0);
  assert.ok(heading > 340 && heading < 350, `${heading}`);
  assert.equal(crabHeadingDeg(90, 30, 0, 0), 90);
});

test('autopilot: smooth, bounded inputs; the bank rolls in at a steady rate', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'base');
  const f = { ...onFinal(-800), headingDeg: 180, trackDeg: 180, kt: 70, flaps: 1, flapPos: 1, throttle: 0.3, heightM: 150 };
  const p = toWorld(circuit, -circuit.finalM, circuit.widthM - 50, {});
  Object.assign(f, { x: p.x, z: p.z });
  toLocal(circuit, f.x, f.z, f);
  const t = phaseTargets(m, f, circuit, CFG, createTargets());
  const ap = primeAutopilot(createAutopilot(), f);
  const out = {};
  const dt = 1 / 60;
  let lastRoll = 0;
  let lastThrottle = f.throttle;
  for (let i = 0; i < 120; i++) {
    stepAutopilot(ap, f, t, circuit, dt, CFG, out);
    assert.ok(Math.abs(out.roll - lastRoll) <= CFG.AUTOPILOT.BANK_RATE_DEG_S * dt / CFG.AUTOPILOT.ROLL_FULL_BANK_DEG + 1e-9);
    assert.ok(Math.abs(out.throttle - lastThrottle) <= CFG.AUTOPILOT.THROTTLE_RATE_S * dt + 1e-9);
    assert.ok(Math.abs(out.pitch) <= CFG.AUTOPILOT.PITCH_INPUT_MAX);
    lastRoll = out.roll;
    lastThrottle = out.throttle;
  }
  assert.ok(out.roll < 0, 'a left-hand circuit turns left onto base');
  assert.ok(Math.abs(ap.bankDeg) <= CFG.AUTOPILOT.BANK_MAX_DEG);
  assert.equal(out.flaps, t.flaps);
});

test('autopilot: the flare only ever brings the stick back', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'flare');
  const out = {};
  for (const [heightM, vsMs, pitchDeg] of [[5, -2.5, -2], [3, -0.2, 3], [1, 0.5, 6], [0.5, -1, 4], [2, -0.5, 10]]) {
    const f = onFinal(-30, { heightM, vsMs, pitchDeg });
    const t = phaseTargets(m, f, circuit, CFG, createTargets());
    stepAutopilot(primeAutopilot(createAutopilot(), f), f, t, circuit, 1 / 60, CFG, out);
    assert.ok(out.pitch >= 0, `at ${heightM} m, ${vsMs} m/s, ${pitchDeg}°: ${out.pitch}`);
  }
});

test('the result: who flew, the grade and the numbers', () => {
  const graded = { grade: 'A', score: 95, feedback: 'Greaser: 60 ft/min.', sinkFpm: 60, speedKt: 55 };
  const watched = lessonResult({ landing: graded, offLineM: -3.4, lessonAtTouchdown: 'watch', tookPhase: null });
  assert.match(watched.text, /^That was a full circuit\. Greaser/);
  assert.deepEqual(watched.stats, [
    ['Landing', 'A · 95'], ['Sink', '60 ft/min'], ['Speed', '55 kt'], ['Off centreline', '3 m'], ['Flown by', 'the instructor'],
  ]);
  const took = lessonResult({ landing: graded, offLineM: 12, lessonAtTouchdown: 'guided', tookPhase: 'downwind' });
  assert.deepEqual(took.stats[4], ['Flown by', 'you, from downwind']);
  const all = lessonResult({ landing: { sinkFpm: 200, speedKt: 60 }, offLineM: 0, lessonAtTouchdown: 'guided', tookPhase: 'prepare' });
  assert.deepEqual(all.stats.at(-1), ['Flown by', 'you, all of it']);
  assert.equal(all.stats[0][0], 'Sink', 'no grade without the flight log');
  assert.equal(phaseLabel('abeam'), 'Downwind');
  assert.equal(phaseSummary('final', circuit, CFG), '63 kt · 500 ft/min');
});
